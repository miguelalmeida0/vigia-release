"""Recompute every unfiltered pair independently, searching forward from cell centres."""
import json, math, itertools
from pathlib import Path
from heapq import heappush, heappop

# This second implementation is for the included, unrestricted sample only.
# Read the independently retrieved graph, not the app's computed paths.
root=Path(__file__).resolve().parent
r=json.loads((root/'coverage-sample.json').read_text(encoding='utf-8'))
network=json.loads((root/'coverage-roads.json').read_text(encoding='utf-8'))
if not __debug__:
    raise RuntimeError('Run without -O so the consistency checks are enabled')
assert r['mode']=='served' and not r['excludedIds'] and not r['checkpointSimulation']
vertices=network['vertices']
scale=111.195*math.cos(math.radians(r['origin'][1]))
def distance(a,b):
    return math.hypot((a[0]-b[0])*scale,(a[1]-b[1])*111.195)
graph=[[] for v in vertices]
for one,way in network['ways']:
    for a,b in zip(way,way[1:]):
        w=distance(vertices[a],vertices[b])
        graph[a].append((b,w))
        if not one: graph[b].append((a,w))
def snap(p):
    return min((distance(v,p),-i) for i,v in enumerate(vertices))
sites=[snap(h['coordinates']) for h in r['sites']]
assert all(delta<=.3 for delta,i in sites)
assert all(math.isclose(delta,site['offsetKm'],abs_tol=.000001) for (delta,_),site in zip(sites,r['sites']))
inside=[set() for h in sites]
threshold=r['roadLimitKm']
for idx,c in enumerate(r['cells']):
    offset,n=snap([c['lon'],c['lat']])
    assert offset<=.5
    queue=[(offset,-n)]
    seen={}
    while queue:
        cost,a=heappop(queue)
        if a in seen: continue
        seen[a]=cost
        for b,w in graph[a]:
            if b not in seen and cost+w<=threshold:
                heappush(queue,(cost+w,b))
    for j,(connector,node) in enumerate(sites):
        if seen.get(-node,math.inf)+connector<=threshold:inside[j].add(idx)
def total(indices):
    return sum(r['cells'][i]['residents'] for i in indices)
nearest=sorted(range(len(sites)),key=lambda i:distance(r['sites'][i]['coordinates'],r['origin']))[:2]
before=inside[nearest[0]]|inside[nearest[1]]
assert total(before)==r['nearest']['served']
scores=[]
for x,y in itertools.combinations(range(len(sites)),2):
    after=inside[x]|inside[y]
    scores.append((total(after),total(before-after),total(after-before),total(inside[x]&inside[y]),x,y))
print(network['at'],len(scores),'pairs')
assert len(scores)==r['pairs']
print('In range | Lost | Gained | Both | Index A | Index B')
front=[]
for row in sorted(scores,key=lambda s:(-s[0],s[1],-s[3])):
    if not front or row[1]<front[-1][1]:
        front.append(row)
        print(row)
assert len(front)==len(r['tradeoffs'])
for (served,lost,gained,backup,a,b),f in zip(front,r['tradeoffs']):
    assert [served,lost,backup]==[f['served'],f['lost'],f['backup']]
    assert [a,b]==f['ids']
    assert gained-lost==served-total(before)
print('Independent forward routing reproduced the six choices and all corresponding counts')
