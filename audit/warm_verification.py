"""Reproduce the matched Day 1 comparison offline. Run from the Vigia folder.
Optional argument is the server's exported .json.gz file for prospective scoring.
"""
import gzip
import json
import random
import sys
from pathlib import Path
from statistics import quantiles
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import forecast as f


def compare(rows,block=7,iterations=5000):
    """Resample whole calendar weeks, keeping all stations on each date together."""
    matched=[r for r in rows if r['days']==1 and r.get('persistence')]
    start=min(f.iso(r['target']) for r in matched)
    end=max(f.iso(r['target']) for r in matched)
    n=(end-start).days+1
    counts=[[0]*5 for _ in range(n)]
    for r in matched:
        day=counts[(f.iso(r['target'])-start).days]
        warm=r['actual']>r['cut']
        three=r['persistence']['three']
        now=r['chance']>=f.THRESHOLD
        day[0]+=warm
        day[1]+=warm and now
        day[2]+=warm and three
        day[3]+=now
        day[4]+=three
    rng=random.Random(417)
    recalls=[]
    precisions=[]
    for _ in range(iterations):
        sample=[]
        while len(sample)<n:
            i=rng.randrange(n)
            sample.extend(counts[(i+j)%n] for j in range(block))
        events,new,old,flags,prior=map(sum,zip(*sample[:n]))
        if events:
            recalls.append(100*(new-old)/events)
        if flags and prior:
            precisions.append(100*(new/flags-old/prior))
    def interval(values):
        q=quantiles(values,n=40,method='inclusive')
        return [round(q[0],1),round(q[-1],1)]
    return dict(blockDays=block,replicates=iterations,calendarDays=n,matched=len(matched),
                recallChangePP95=interval(recalls),precisionChangePP95=interval(precisions))


def main():
    if len(sys.argv)>1:
        bundle=json.loads(gzip.decompress(Path(sys.argv[1]).read_bytes()))
        if bundle['summary']['version']!=f.VERSION:raise ValueError('Forecast version mismatch')
        issues=bundle['issues']
        if len(set(r['id'] for r in issues))!=len(issues):raise ValueError('Duplicate issue')
        for row in issues:
            if row['issued'][:10]>=row['target'] or (row['verified'] and row['verified'][:10]<=row['target']):
                raise ValueError('Issue or verification time is invalid')
        print(json.dumps(dict(recorded=len(issues),verified=f.summaries(issues)),indent=2))
        return
    seed=f.load_seed()
    end=max(f.iso(r['run']) for r in seed['runs'])
    _,rows=f.history(seed['runs'],seed['stations'],end,True)
    daily=[r for r in rows if r['days']==1]
    result=dict(version=f.VERSION,archiveThrough=str(end),replay=f.summaries(daily)['all-1'],
                exploratoryCutoffs={str(c):f.score(daily,c)['persistence']['adjusted']
                                    for c in (.3,.4,.5,.6,.7,.8)},
                pairedUncertainty=[compare(daily,block) for block in (7,14)])
    print(json.dumps(result,indent=2))


if __name__=='__main__':main()
