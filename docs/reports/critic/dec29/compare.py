"""A short, reproducible census of the two decks. All counts concern the game, not players."""
from pathlib import Path
from collections import Counter
import json

def read(name):
    return json.loads((Path('checks') / (name+'-decks.json')).read_bytes())

a,b=read('old'),read('game')
assert a['version']=='1.1.17' and b['version']=='1.1.18' and a['content']==b['content']=='7fdd9f95'
assert a['films']==b['films'] and a['lots']==b['lots']
def same(x,y):
    return x['publicInput']==y['publicInput']

def counts(d):
    cases=d['cases']
    options=[q for c in cases for q in c['branches']]
    def clinical(c):
        return set(c['pair'])
    def questions(c):
        return {row['question'] for row in c['branches']}
    def sig(xs):
        return tuple(sorted(xs))
    def overlap(f):
        return [r['round'] for i,r in enumerate(cases) if f(r)&f(cases[i-1])]
    return dict(version=d['version'],code=d['code'],cases=len(cases),
        pairs=len({sig(clinical(c))for c in cases}),questions=len({i['question']for i in options}),
        questionPairs=len({sig(questions(c))for c in cases}),sameTarget=sum(c['branches'][0]['growing']==c['branches'][1]['growing'] for c in cases),
        adjacentWithRepeat=overlap(clinical),adjacentWithSameQuestion=overlap(questions),
        growthAlsoLeads=sum(q['leader']==q['growing']for q in options),
        growthStillBehind=sum(q['leader']!='tie' and q['leader']!=q['growing']for q in options),
        levelAfterGrowth=sum(q['leader']=='tie'for q in options),equalGaps=sum(c['newCheck']=='tie' for c in cases))

def talk(n,c):
    return dict(round=n,pair=c['pair'],start=c['initial'],replies=[dict(question=q['question'],after=q['score'],gainedBy=q['growing'],margin=q['margin'])for q in c['branches']])
table=[]
for r in b['lots']:
    assert len(r['choices'])==6 and len([v for v in r['choices'] if v['finish']<=r['target']])==1
    table.append(dict(round=r['round'],limit=r['target'],long=r['longResult'],available=r['availableResult'],
        solution=[v+1 for v in r['solution']]))
same_index=[i+1 for i,(x,y) in enumerate(zip(a['cases'],b['cases']))if same(x,y)]
f=lambda d:{sig:row['round'] for row in d['cases'] if (sig:=tuple(sorted(row['pair'])))}
seen_old=f(a)
added=[v['round'] for v in b['cases']if tuple(sorted(v['pair']))not in seen_old]
assert len(added)==6
index=dict(census=[counts(a),counts(b)],sameNumberAndTalk=same_index,
    newPairNumbers=added,filmNames=[r['name'] for r in b['films']],queues=table,
    longestFirst=sum(t['long']==t['limit']for t in table),
    longestAmongAvailable=sum(t['available']==t['limit'] for t in table),
    unchangedFirstCycle=[r['round']for r in a['cases']if any(same(r,c)for c in b['cases'])],
    talks={d['version']:[talk(i+1,c)for i,c in enumerate(d['cases'])]for d in (a,b)})
Path('checks/compare.json').write_text(json.dumps(index,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in index.items()if k not in ('talks','queues','filmNames')},ensure_ascii=False))
