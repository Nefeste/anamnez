"""Монтаж исходных записей 1.1.16. Параметры запуска в assets/audio/LICENSES.md."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np
import pyloudnorm
from scipy import signal
import soundfile as sf

WAV = 22050
MASTER = 48000
HERE = Path(__file__).resolve().parent


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def peak(x):
    return np.max(np.abs(x))


def scale(x, target):
    return x * (target / max(peak(x), 1e-9))


def trim(x, start, end, rate=MASTER):
    return x[round(rate * start):round(rate * end)].copy()


def fade(x, rate, attack=0.005, release=0.03):
    for side, seconds in [(x, attack), (x[::-1], release)]:
        n = min(len(x) // 2, round(rate * seconds))
        if n:
            env = np.sin(np.linspace(0, np.pi / 2, n)) ** 2
            side[:n] *= env[:, None] if x.ndim > 1 else env
    return x


def band(x, hz, kind="highpass", rate=MASTER):
    sos = signal.butter(2, hz, btype=kind, fs=rate, output="sos")
    return signal.sosfilt(sos, x, axis=0)


def loop(x, first, length, overlap, rate):
    # Сводим совпадающие фразы. Шов файла приходится на непрерывный участок после перехода.
    n, k, w = [round(t * rate) for t in [first, length, overlap]]
    assert 0 <= n and n + k + w <= len(x)
    result = x[n + w:n + w + k].copy()
    t = np.linspace(0, np.pi / 2, w)
    if x.ndim == 2:
        t = t[:, None]
    result[-w:] = result[-w:] * np.cos(t) + x[n:n + w] * np.sin(t)
    return result


def music(name, src, out, master_dir):
    # Во время приёма слышимость мелодии на маленьком динамике важнее низкого баса.
    start, length, blend, low, detail, goal = {
        "menu": (4.55, 121.55, 1.1, 49, 0.32, -19.5),
        "shift": (9.3, 140.0, 1.4, 83, 1.8, -20.0),
        "briefing": (3.85, 84.825, 1.1, 53, 0.24, -20.0),
    }[name]
    y = band(src, low)
    y += detail * band(y, 335)
    x = loop(y, start, length, blend, MASTER)
    # Сохраняем стерео, слегка усиливаем середину для монофонического динамика.
    x = 0.82 * x + 0.18 * x.mean(axis=1, keepdims=True)
    # Начало файла в самой тихой паузе рядом со стыком, в том числе на декодере с задержкой.
    rest = {"menu": 0.63, "shift": -0.75, "briefing": -0.01}[name]
    x = np.roll(x, -round(rest * MASTER), axis=0)
    fade(x, MASTER, 0.004, 0.004)
    measured = pyloudnorm.Meter(MASTER).integrated_loudness(x)
    x *= min(10 ** ((goal - measured) / 20), 0.82 / peak(x))
    path = master_dir / ("music-" + name + ".wav")
    sf.write(path, x, MASTER, subtype="PCM_24")
    mp3 = out / ("music-" + name + ".mp3")
    subprocess.run(["ffmpeg", "-v", "error", "-n", "-i", str(path), "-map_metadata", "-1",
                    "-codec:a", "libmp3lame", "-b:a", "128k", "-write_xing", "1", str(mp3)], check=True)


def effects(read, base, out):
    def put(name, samples, target, cutoff=9100):
        x = signal.resample_poly(band(samples, cutoff, "lowpass"), 147, 320)
        x = fade(scale(x, target), WAV, 0.002, 0.016)
        sf.write(out / (name + ".wav"), x, WAV, subtype="PCM_16")

    # Громкость коротких звуков задана по пику. Для них интегральное значение неустойчиво.
    paper = band(read("paper"), 110)
    slide = trim(paper, 0.226, 0.626)
    # У исходного листа заметный шелест начинался через 176 мс после нажатия.
    slide *= np.interp(np.arange(len(slide)) / MASTER, [0, 0.072, 0.15], [2.35, 2.3, 1.0])
    put("page", fade(slide, MASTER, 0.004, 0.055), 0.32)
    put("tap", trim(paper, 4.05, 4.206), 0.28, 5800)
    put("stamp", trim(paper, 6.018, 6.42), 0.4)
    put("tubes", trim(band(read("tubes"), 190), 6.212, 6.79), 0.39, 7400)
    motor = trim(band(read("xray"), 85), 0.333, 1.62)
    # Негромкое вращение терялось между более громкими щелчками затвора.
    motor *= np.interp(np.arange(len(motor)) / MASTER, [0, 0.12, 0.26, 0.83, 0.96, 1.3],
                       [0.72, 0.72, 2.4, 2.4, 1.0, 1.0])
    put("xray", motor, 0.42)
    page = scale(fade(trim(paper, 0.06, 0.57), MASTER), 0.19)
    notice = trim(band(read("ready"), 120), 0.065, 0.735)
    notice[:len(page)] += page * peak(notice)
    put("ready", notice, 0.43)
    door = band(read("door"), 140)
    arrival = fade(trim(door, 0.853, 1.71), MASTER, 0.01, 0.18)
    step = fade(trim(door, 4.34, 4.688), MASTER, 0.016, 0.06)
    arrival[-len(step):] += scale(step, peak(arrival) * 0.51)
    put("arrived", arrival, 0.34, 6400)
    cuff = read("cuff")
    air = band(cuff, 145)
    pumps = np.zeros(round(1.88 * MASTER))
    for i, at in enumerate([0.355, 1.968, 2.512, 3.072, 3.653]):
        squeeze = fade(trim(air, at, at + 0.152), MASTER, 0.006, 0.028)
        start = round([0.005, 0.203, 0.406, 0.601, 0.82][i] * MASTER)
        pumps[start:start + len(squeeze)] = scale(squeeze, [0.33, 0.35, 0.37, 0.35, 0.32][i])
    hiss = fade(trim(band(cuff, 1050), 5.33, 6.13), MASTER, 0.045, 0.29)
    pumps[-len(hiss):] = scale(hiss, 0.132)
    put("cuff", pumps, 0.39)

    # Сохраняем тихий дальний план из предыдущего выпуска и добавляем движение коридора.
    old, rate = sf.read(base)
    assert rate == WAV and len(old) == 40 * WAV
    hallway = loop(band(read("hall"), 100), 1.36, 40, 1.35, MASTER)
    hallway = signal.resample_poly(hallway, 147, 320)
    x = band(old, 145, rate=WAV) * 0.35 + scale(hallway, 0.50)
    # Совмещаем края без разрыва амплитуды.
    edge = int(0.015 * WAV)
    x[:edge] += (x[-1] - x[0]) * np.linspace(1, 0, edge) ** 2
    sf.write(out / "ambient.wav", scale(x, 0.48), WAV, subtype="PCM_16")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("source", type=Path, help="папка исходных стереозаписей")
    args.add_argument("previous", type=Path, help="ambient.wav из 1.1.15")
    args.add_argument("output", type=Path, help="новая папка вне игры")
    options = args.parse_args()
    hashes = json.loads((HERE / "sources.json").read_text())
    base = options.previous
    if digest(base) != hashes["ambient-1.1.15"]:
        raise ValueError("Нужен исходный фон 1.1.15")
    out, masters = options.output / "audio", options.output / "masters"
    out.mkdir(parents=True)
    masters.mkdir()

    def read(name):
        path = options.source / name / (name + ".wav")
        if digest(path) != hashes[name]:
            raise ValueError("Исходник изменён: " + name)
        data, rate = sf.read(path, always_2d=True, dtype="float32")
        if rate != MASTER or data.shape[1] != 2:
            raise ValueError("Исходник должен быть стерео 48 кГц")
        return data if name in ("menu", "shift", "briefing") else data.mean(axis=1)

    for name in ("menu", "shift", "briefing"):
        music(name, read(name), out, masters)
    effects(read, base, out)
    for item in sorted(out.glob("*")):
        print(digest(item), item.name)


if __name__ == "__main__":
    main()
