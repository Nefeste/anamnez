"""Verify the captured artifacts of both runs from an offline checkout. Python 3.10+."""
import hashlib
import json
import re
import struct
from pathlib import Path

HERE = Path(__file__).resolve().parent
IMAGES = HERE.parents[2] / "specs/img"
RAW = {
    "current": "bdc6dead01fc6a8a27e40edc44b418d8744dc9b94ab0f865e24ce0c381e2abfe",
    "control": "accd4c4c0d3093e7a49286464a1be9afbe42f959100076e0d511a02786ddbc03",
}


def load(path):
    return json.loads(path.read_bytes())


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_run(name, identity, gallery):
    run = HERE / name
    meta = load(run/"evidence.json")
    assert identity["version"] == meta["version"] == gallery["version"]
    assert name == gallery["name"]
    assert identity["web"] == meta["web"] and not meta["errors"]
    assert meta["viewport"] == {"width":360, "height":740}
    assert meta["base"] == 88 and meta["code"] == identity["code"]
    review = "verdict.md" if name == "current" else "comparison.md"
    assert digest(run/review) == RAW[name]
    for n, value in meta["originals"].items():
        assert digest(run/n) == value, n
    log = (run/"actions.log").read_text(encoding="utf-8")
    index = (run/"README.md").read_text(encoding="utf-8")
    actions = re.findall(r"^\d+ (P\d+) saved$", log, re.M)
    assert actions == ["P"+str(i) for i in range(1,meta["actions"]+1)]
    frames = meta["frames"]
    assert [k for k in frames if k[1:].isdigit()] == ["P0",*actions]
    assert [v[0] for v in gallery["frames"]] == list(frames)
    images = IMAGES / ("dec29-"+name)
    used=set()
    for k, data in frames.items():
        file = data["file"]
        path = images/file
        assert re.fullmatch(r"P\d+[abcd]?\.png",file)
        assert digest(path) == data["sha256"], path
        assert struct.unpack(">II",path.read_bytes()[16:24]) == (360,740)
        assert f"[{k}](../../../../specs/img/dec29-{name}/{file})" in index
        if not k[1:].isdigit():
            assert re.search(r"^\d+ "+k+r" \d+\.\.\d+ ms$",log,re.M)
        used.add(file)
    assert {p.name for p in images.glob('*.png')} == used
    assert all(re.fullmatch('P[0-9]+[abcd]?',k) for k in frames)
    for k in re.findall(r"\bP\d+[abcd]?\b",(run/"diary.md").read_text(encoding="utf-8")):
        assert k in frames
    clips = {t["frame"]:t for t in meta["tracks"]}
    assert list(clips) == actions
    for i, chunk in enumerate(meta["chunks"],1):
        assert digest(run/chunk["name"]) == chunk["sha256"]
        pos=0
        for row in meta["tracks"]:
            if row["chunk"] == i:
                assert row["sample"] == pos
                pos += row["count"]
        assert abs(pos/24000-chunk["seconds"]) < .00001
    for path in run.glob("*.wav"):
        assert digest(path)==clips[path.stem]["sha256"]
    for k, file, begin, duration, chunk, number in gallery["frames"]:
        assert frames[k]["file"]==file
        assert 0<=number<=5
        if k!="P0":
            segment=clips[re.match(r'P\d+',k)[0]]
            assert abs(begin*24000-segment["sample"]) < .1
            assert abs(duration*24000-segment["count"]) < .1
            assert meta["chunks"][segment["chunk"]-1]["name"]==chunk
    if name=="current":
        assert "hidden -> visible" in log
        assert all(clips["P"+str(i)]["peak"]==0 for i in [71,72,73,74,76,78])
        assert all(clips["P"+str(i)]["peak"]>0 for i in [5,13,14,92,93])
    print(name, len(actions), "actions", len(frames), "frames", len(used), "unique")
    return frames


def main():
    images = load(HERE/"builds.json")
    assert images[0]["assets"]==images[1]["assets"] and images[0]["db"]==images[1]["db"]
    page = (HERE/"replay.html").read_text(encoding="utf-8")
    data=json.loads(re.search(r'<script id="source" type="application/json">(.*?)</script>',page,re.S)[1])
    groups=[]
    for i,name in enumerate(["current","control"]):
        groups.append(verify_run(name,images[i],data["tracks"][i]))
    assert len(data["rounds"]) == 5
    pairs=0
    for game in data["rounds"]:
        for label, first, second in game["steps"]:
            assert "P"+str(first) in groups[0] and "P"+str(second) in groups[1],label
            pairs+=1
    assert pairs==43
    results=load(HERE/"compare.json")
    assert [c["cases"] for c in results["census"]]==[24,30]
    assert [i for i in results["sameNumberAndTalk"] if i<=5]==[1,2,3,5]
    assert results["newPairNumbers"]==[4,8,13,18,23,28]
    assert sum(t["long"]==t["limit"] for t in results["queues"])==8
    assert [r["round"] for r in results["queues"]if r["available"]>r["limit"]]==[7,13]
    film=load(HERE/"marks/observed.json")
    assert film["js"]==images[0]["web"] and not film["errors"]
    assert [t.get("film",{}).get("answer") for t in film["trials"]]==["hit","hit","miss",None]
    assert film["trials"][-1]["checkDisabled"]
    checks=load(HERE/"marks/output.json")
    for file,code in checks.items():
        assert digest(IMAGES/"dec29-check"/file)==code
    print("Verified both runs,",pairs,"comparison pairs and the four independent taps.")


if __name__ == "__main__":
    main()
