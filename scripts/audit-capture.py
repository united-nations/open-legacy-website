#!/usr/bin/env python3
"""Verify source capture completeness and produce a resource ledger."""
import base64,gzip,hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
source=ROOT/'capture/combined.har.gz'
if not source.exists():source=ROOT/'capture/site.har'
raw=(gzip.decompress(source.read_bytes()) if source.suffix=='.gz' else source.read_bytes()) if source.exists() else gzip.decompress(source.with_suffix('.har.gz').read_bytes())
entries=json.loads(raw)['log']['entries']
inv=json.loads((ROOT/'capture/inventory.json').read_text())
success={e['request']['url'] for e in entries if e['response']['status']==200}
missing=[url for url in inv['canonicalPages'] if ('https://open.un.org'+url if url.startswith('/') else url) not in success]
if missing:raise SystemExit(f'Missing canonical pages: {missing}')
ledger=[]
for entry in entries:
 response=entry['response'];content=response['content'];text=content.get('text','')
 body=base64.b64decode(text) if content.get('encoding')=='base64' else text.encode()
 if response['status']==200 and content.get('size',0)>0 and not body:raise SystemExit('Missing body: '+entry['request']['url'])
 ledger.append({'url':entry['request']['url'],'status':response['status'],'mimeType':content.get('mimeType'), 'bytes':len(body),'sha256':hashlib.sha256(body).hexdigest()})
report={'canonicalPages':len(inv['canonicalPages']),'responses':len(entries),'uniqueUrls':len({e['request']['url'] for e in entries}), 'resources':ledger}
(ROOT/'capture/resource-ledger.json').write_text(json.dumps(report,indent=2)+'\n')
print(f"Verified {report['canonicalPages']} canonical pages and {report['uniqueUrls']} unique captured URLs")

# Check responsive and ordinary media references, including variants a browser
# may not request at the capture viewport.
from html.parser import HTMLParser
from urllib.parse import urljoin,urldefrag
media=set()
class MediaParser(HTMLParser):
 def handle_starttag(self,tag,attributes):
  if tag not in ('img','source','audio','video'):return
  attrs=dict(attributes)
  refs=[attrs.get('src'),attrs.get('poster')]
  refs += [item.strip().split(' ')[0] for item in attrs.get('srcset','').split(',') if item.strip()]
  for ref in refs:
   if ref and not ref.startswith('data:'):media.add(urldefrag(urljoin('https://open.un.org/',ref))[0])
html_files=list((ROOT/'capture/original-pages').glob('*.html'))
for path in html_files:MediaParser().feed(path.read_text())
missing_media=sorted(media-success)
(ROOT/'capture/html-media-audit.json').write_text(json.dumps({'htmlFiles':len(html_files),'mediaUrls':sorted(media),'missing':missing_media},indent=2)+'\n')
if missing_media:raise SystemExit(f'Missing original media: {missing_media}')
print(f'Verified all {len(media)} media URLs referenced by {len(html_files)} original HTML captures')
