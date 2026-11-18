#!/usr/bin/env python3
"""Combine all browser captures and captured linked documents, retaining unique responses."""
import base64,gzip,hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
CAP=ROOT/'capture'
files=sorted(p for p in CAP.iterdir() if (p.name.endswith('.har') or p.name.endswith('.har.gz')) and not p.name.startswith('combined'))
# A recapture may be newer than a previously compressed copy.
latest={}
for p in files:
 key=p.name.removesuffix('.gz')
 if key not in latest or p.stat().st_mtime>latest[key].stat().st_mtime:latest[key]=p
files=sorted(latest.values())
data=None;seen=set();entries=[];sources=[]
for path in files:
 raw=path.read_bytes();sources.append({'file':path.name,'sha256':hashlib.sha256(raw).hexdigest()})
 content=gzip.decompress(raw) if path.suffix=='.gz' else raw
 har=json.loads(content)
 if data is None:data={**har,'log':{**har['log'],'entries':[]}}
 for e in har['log']['entries']:
  # Include response content in identity: a changed resource remains represented.
  key=(e['request']['url'],e['request']['method'],json.dumps(e['request'].get('postData')),e['response']['status'],hashlib.sha256(e['response']['content'].get('text','').encode()).hexdigest())
  if key in seen:continue
  seen.add(key);entries.append(e)
if data is None:raise SystemExit('No HAR captures found')
for doc in json.loads((CAP/'documents/manifest.json').read_text()):
 body=(CAP/'documents'/doc['file']).read_bytes()
 assert hashlib.sha256(body).hexdigest()==doc['sha256']
 entries.append({'startedDateTime':doc['capturedAt'],'time':0,'request':{'method':'GET','url':doc['sourceUrl'],'httpVersion':'HTTP/1.1','headers':[],'queryString':[],'cookies':[],'headersSize':-1,'bodySize':0},'response':{'status':doc['status'],'statusText':'OK' if doc['status']==200 else 'Forbidden','httpVersion':'HTTP/1.1','headers':[{'name':'Content-Type','value':doc['contentType']}],'cookies':[],'content':{'size':len(body),'mimeType':doc['contentType'],'text':base64.b64encode(body).decode(),'encoding':'base64'},'redirectURL':'','headersSize':-1,'bodySize':len(body)},'cache':{},'timings':{'send':0,'wait':0,'receive':0}})
data['log']['entries']=sorted(entries,key=lambda e:e['startedDateTime'])
out=CAP/'combined.har.gz'
out.write_bytes(gzip.compress(json.dumps(data).encode(),mtime=0))
(CAP/'merge-manifest.json').write_text(json.dumps({'sources':sources,'responses':len(entries),'output':out.name,'sha256':hashlib.sha256(out.read_bytes()).hexdigest()},indent=2)+'\n')
print(f'Combined {len(files)} captures: {len(entries)} unique responses')
