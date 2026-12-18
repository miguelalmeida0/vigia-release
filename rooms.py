"""Capability-based exercise rooms. No clinical or personal data."""
import hashlib
import json
import re
import secrets
import sqlite3
import time
from pathlib import Path

DB = Path(__file__).with_name('.vigia-rooms.sqlite3')
KINDS = {'open','plan','accept','outage','restore','evidence','task','ack','done','handover','decision','withdraw','alert','drill','receipt'}

def validate(e, prior, clock):
    def check(ok):
        if not ok:
            raise ValueError('Invalid event')
    def number(x,low=0,high=1e9):
        return type(x) in (float,int) and low<=x<=high
    def point(p):
        return isinstance(p,list) and len(p)==2 and number(p[0],-180,180) and number(p[1],-85,85)
    def service(v):
        return v in ('Emergency','Trauma','Intensive care','Paediatrics','Maternity')
    kind=e.get('kind')
    actor=e.get('actor')
    check(kind in KINDS and isinstance(actor,str) and actor.strip() and len(actor)<=48)
    check((kind=='open')== (not prior) and type(e['at']) is int and 0<e['at']<=clock)
    check('history' not in e and ('linked' not in e or e['linked'] is None or type(e['linked']) is int))
    if kind=='open':
        a=e['area']
        check(isinstance(a['at'],str) and point(a['origin']) and 1<=len(a['routes'])<=4)
        for r in a['routes']:
            check(all(number(r[k]) for k in ('km','minutes','snap')))
            check(isinstance(r['h']['name'],str) and point([r['h']['lon'],r['h']['lat']]))
            check(len(r['line'])>=2 and all(map(point,r['line'])))
    if kind in ('open','plan','decision'):
        p=e['plan']
        check(service(p['service']) and point(p['pin']) and isinstance(p['label'],str))
        check(type(p['close']) is bool and p['delay'] in (0,30,60,180))
        check(number(p['radius'],0,10) and number(p['growth'],0,10))
        check(type(p['demand']) is int and number(p['demand'],1,50000) and number(p['limit'],1,300))
    if kind=='decision':
        check(e['minutes'] in (0,30,60,180) and number(e['expires'],0,clock+901000))
    if kind in ('task','handover','accept','outage','restore','decision'):
        check(isinstance(e['note'],str) and e['note'].strip())
        if kind!='decision':
            check(e['ttl'] in (15,30,60,180))
    if kind in ('accept','outage','restore','withdraw'):
        check(type(e['site']) is int and 0<=e['site']<len(prior[0]['area']['routes']) and service(e['service']))
        if kind=='accept':
            check(type(e['places']) is int and number(e['places'],0,9999))
        if e.get('linked') is not None:
            check(1<=e['linked']<=len(prior) and prior[e['linked']-1].get('cyber') is True)
    if kind in ('task','handover'):
        check(isinstance(e['to'],str) and e['to'].strip() and len(e['to'])<=40)
    if kind in ('ack','done'):
        ref=e['ref']
        check(type(ref) is int and 1<=ref<=len(prior))
        task=prior[ref-1]
        check(task['kind'] in ('task','handover') and task['to']==actor)
        check([x['kind'] for x in prior if x.get('ref')==ref]==(['ack'] if kind=='done' else []))
    if kind=='drill':
        import base64
        check(type(e['site']) is int and 0<=e['site']<len(prior[0]['area']['routes']) and service(e['service']))
        check(e['mode'] in ('Solo','Paired') and e['channel'] in ('Offline courier','Backup messaging','Radio relay'))
        check(type(e['seconds']) is int and e['seconds'] in (30,120,300,900))
        check(re.fullmatch('[a-f0-9]{48}',e['nonce']) and len(base64.b64decode(e['key'],validate=True))==32)
        check(not any(d.get('nonce')==e['nonce'] for d in prior))
        completed={d['nonce'] for d in prior if d['kind']=='receipt'}
        check(not any(d['kind']=='drill' and d['nonce'] not in completed and d['at']+1000*d['seconds']>=e['at'] for d in prior))
    if kind=='receipt':
        import base64
        matches=[d for d in prior if d.get('nonce')==e['nonce']]
        check(len(matches)==1 and matches[0]['kind']=='drill')
        d=matches[0]
        check(e['at']>=d['at'] and e['site']==d['site'] and e['service']==d['service'] and e['result'] in ('Acknowledged','Unable to relay'))
        packet=[d['nonce'],prior[0]['area']['routes'][d['site']]['h']['name'],d['service'],d['channel'],d['seconds'],d['at'],d['key'],d['mode']]
        try:
            from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
            from cryptography.exceptions import InvalidSignature
        except ImportError as exc:
            raise ValueError('Install cryptography to verify shared drills') from exc
        try:
            key=Ed25519PublicKey.from_public_bytes(base64.b64decode(d['key'],validate=True))
            key.verify(base64.b64decode(e['signature'],validate=True),json.dumps([packet,e['result']],ensure_ascii=False,separators=(',',':')).encode())
        except InvalidSignature as exc:
            raise ValueError('Invalid receipt signature') from exc
    json.dumps(e,allow_nan=False)

def exchange(payload):
    room = payload.get('room')
    if not isinstance(room,str) or not re.fullmatch('[a-f0-9]{48}',room):
        raise ValueError('Case key required')
    key = hashlib.sha256(room.encode()).hexdigest()
    event = payload.get('event')
    version = payload.get('version')
    if type(version) is not int or version < 0:
        raise ValueError('Invalid revision')
    db=sqlite3.connect(DB,timeout=5)
    try:
        db.execute('CREATE TABLE IF NOT EXISTS events(room TEXT, rev INTEGER, body TEXT, PRIMARY KEY(room,rev))')
        db.execute('BEGIN IMMEDIATE' if event else 'BEGIN')
        size=db.execute('SELECT COALESCE(MAX(rev),0) FROM events WHERE room=?',(key,)).fetchone()[0]
        if not size and not (event and event.get('kind')=='open'):
            return 404, {'error':'Case not found. Check the code.'}
        status=200
        if event:
            if size!=version:
                status=409
            else:
                root=size==0
                event=dict(event)
                history=event.pop('history',[]) if root else []
                batch=[event,*history]
                if size+len(batch)>1000 or len(json.dumps(batch))>(600000 if root else 18000):
                    raise ValueError('Case or entry limit reached')
                prior=[json.loads(r[0]) for r in db.execute('SELECT body FROM events WHERE room=? ORDER BY rev',(key,))]
                clock=int(time.time()*1000)
                for entry in batch:
                    entry=dict(entry)
                    entry.update(rev=len(prior)+1,at=min(clock,entry.get('at',clock)) if root else clock,id=secrets.token_hex(8))
                    validate(entry,prior,clock)
                    prior.append(entry)
                    db.execute('INSERT INTO events VALUES(?,?,?)',(key,len(prior),json.dumps(entry)))
                size=len(prior)
        rows=[json.loads(r[0]) for r in db.execute('SELECT body FROM events WHERE room=? AND rev>? ORDER BY rev',(key,version))]
        db.commit()
        return status,dict(events=rows,version=size,clock=int(time.time()*1000))
    finally:
        db.close()

def respond(handler):
    try:
        n=int(handler.headers.get('Content-Length',0))
        if not 0<n<=620000 or handler.headers.get('Content-Type')!='application/json':
            return handler.send_error(400)
        payload=json.loads(handler.rfile.read(n),parse_constant=lambda s: int(s))
        status,data=exchange(payload)
    except (KeyError,IndexError,ValueError,TypeError,AttributeError,OverflowError,RecursionError):
        status,data=400,{'error':'Invalid case entry or size limit exceeded.'}
    except sqlite3.Error:
        status,data=503,{'error':'Case store offline.'}
    body=json.dumps(data).encode()
    handler.send_response(status)
    handler.send_header('Content-Type','application/json')
    handler.send_header('Cache-Control','no-store')
    handler.send_header('Content-Length',str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)
