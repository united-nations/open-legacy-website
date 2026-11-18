#!/usr/bin/env python3
"""Prove every successful captured body survived WACZ packaging unchanged."""
import base64,gzip,hashlib,io,json,zipfile
from pathlib import Path
from warcio.archiveiterator import ArchiveIterator
ROOT=Path(__file__).resolve().parents[1]
source=next((ROOT/name for name in ('capture/combined.har.gz','capture/site.har.gz','capture/site.har') if (ROOT/name).exists()),None)
if source is None:raise SystemExit('No HAR capture found')
raw=source.read_bytes()
har=json.loads(gzip.decompress(raw) if source.suffix=='.gz' else raw)
def digest(body):return hashlib.sha256(body).hexdigest()
expected=set()
for e in har['log']['entries']:
 if e['response']['status']!=200:continue
 c=e['response']['content'];text=c.get('text','')
 b=base64.b64decode(text) if c.get('encoding')=='base64' else text.encode()
 expected.add((e['request']['url'],digest(b)))
archive=ROOT/'site/open-un-org.wacz';actual=set()
with zipfile.ZipFile(archive) as z:
 assert z.testzip() is None
 for name in z.namelist():
  if name.endswith('.warc.gz'):
   for record in ArchiveIterator(io.BytesIO(z.read(name))):
    if record.rec_type=='response' and record.http_headers.get_statuscode()=='200':actual.add((record.rec_headers.get_header('WARC-Target-URI'),digest(record.content_stream().read())))
missing=expected-actual
if missing:raise SystemExit(f'{len(missing)} captured bodies not found unchanged in archive: {sorted(missing)[:10]}')
report={'source':str(source.relative_to(ROOT)),'sourceSha256':digest(source.read_bytes()),'archiveSha256':digest(archive.read_bytes()),'uniqueSuccessfulBodiesVerified':len(expected),'missing':[]}
(ROOT/'capture/integrity-validation.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
