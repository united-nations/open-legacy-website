#!/usr/bin/env python3
"""Capture the CSS dependency closure, including browser-specific fallback fonts."""
import argparse, base64, datetime, gzip, json, re, urllib.error, urllib.parse, urllib.request
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--capture-dir',type=Path,default=ROOT/'capture')
CAP=parser.parse_args().capture_dir
source = CAP / 'combined.har.gz'
data = json.loads(gzip.decompress(source.read_bytes()))
entries = data['log']['entries']
existing = {e['request']['url'] for e in entries if e['response']['status'] == 200}
queue = [(e['request']['url'], e['response']['content']) for e in entries if 'css' in e['response']['content'].get('mimeType', '') and e['response']['status'] == 200]
repair_paths=[p for p in (CAP/'repairs.har',CAP/'repairs.har.gz') if p.exists()]
repair_path=max(repair_paths,key=lambda p:p.stat().st_mtime_ns) if repair_paths else None
prior_bytes=repair_path.read_bytes() if repair_path else b''
if repair_path and repair_path.suffix=='.gz':prior_bytes=gzip.decompress(prior_bytes)
prior=json.loads(prior_bytes)['log']['entries'] if prior_bytes else []
repairs=list(prior)
ledger=[{'url':e['request']['url'],'status':e['response']['status'],'bytes':e['response']['content']['size'],'contentType':e['response']['content']['mimeType']} for e in prior]
existing.update(e['request']['url'] for e in prior if e['response']['status']==200)
scanned=set(); queued=set()
# Include optional fallback versions even if the current browser does not request them.
fontbase='https://maxcdn.bootstrapcdn.com/font-awesome/4.7.0/fonts/fontawesome-webfont.'
seed=[fontbase+ext+'?v=4.7.0' for ext in ['woff','ttf','woff2','svg','eot']]

def fetch(url):
 if url in existing or url in queued:return
 queued.add(url)
 stamp=datetime.datetime.now(datetime.timezone.utc).isoformat()
 try:
  request=urllib.request.Request(url,headers={'Origin':'https://open.un.org','User-Agent':'Mozilla/5.0'})
  try:response=urllib.request.urlopen(request,timeout=60)
  except urllib.error.HTTPError as error:response=error
  with response:
   body=response.read();mime=response.headers.get('Content-Type','application/octet-stream')
   headers=[{'name':k,'value':v} for k,v in response.headers.items()]
   record={'startedDateTime':stamp,'time':0,'request':{'method':'GET','url':url,'httpVersion':'HTTP/1.1','headers':[{'name':'Origin','value':'https://open.un.org'}],'queryString':[],'cookies':[],'headersSize':-1,'bodySize':0},'response':{'status':response.status,'statusText':response.reason,'httpVersion':'HTTP/1.1','headers':headers,'cookies':[],'content':{'size':len(body),'mimeType':mime,'text':base64.b64encode(body).decode(),'encoding':'base64'},'redirectURL':'','headersSize':-1,'bodySize':len(body)},'cache':{},'timings':{'send':0,'wait':0,'receive':0}}
   repairs.append(record);ledger.append({'url':url,'status':response.status,'bytes':len(body),'contentType':mime})
   print(response.status,len(body),url,flush=True)
   if response.status==200:
    existing.add(url)
    if 'css' in mime:queue.append((url,record['response']['content']))
 except Exception as error:
  ledger.append({'url':url,'error':str(error)})
  print('ERROR',url,error,flush=True)

for url in seed:fetch(url)
while queue:
 url,content=queue.pop(0)
 if url in scanned:continue
 scanned.add(url)
 body=content.get('text','')
 if content.get('encoding')=='base64':body=base64.b64decode(body).decode('utf-8',errors='replace')
 body=re.sub(r'/\*.*?\*/','',body,flags=re.S)
 values=re.findall(r'url\(\s*([^)]+?)\s*\)',body,re.I)
 values += re.findall(r'@import\s+[\'"]([^\'"]+)[\'"]',body,re.I)
 for value in values:
  value=value.strip().strip('\'"')
  if not value or value.startswith(('data:','#','about:')):continue
  # CSS escapes in normal unquoted URLs, e.g. escaped parentheses.
  value=re.sub(r'\\(.)',r'\1',value)
  resolved=urllib.parse.urldefrag(urllib.parse.urljoin(url,value))[0]
  if resolved.startswith(('http://','https://')):fetch(resolved)
(CAP/'repairs.har').write_text(json.dumps({'log':{'version':'1.2','creator':{'name':'css-dependency-closure','version':'1'},'entries':repairs}}))
(CAP/'repair-manifest.json').write_text(json.dumps({'scannedStylesheets':sorted(scanned),'resources':ledger},indent=2)+'\n')
