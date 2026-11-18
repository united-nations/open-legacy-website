"""Regression checks for data-loss risks when consolidating browser captures."""
import gzip,json,os,shutil,subprocess,sys,tempfile,unittest
from pathlib import Path
SCRIPT=Path(__file__).resolve().parents[1]/'scripts/merge-captures.py'
def response(url,body):
 return {'request':{'url':url,'method':'GET'},'response':{'status':200,'content':{'text':body}},'startedDateTime':'2026-11-18T00:00:00Z'}
def har(entries):return json.dumps({'log':{'version':'1.2','entries':entries}}).encode()
class MergeTests(unittest.TestCase):
 def test_keeps_first_capture_deduplicates_and_prefers_fresh_recapture(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);(root/'scripts').mkdir();(root/'capture/documents').mkdir(parents=True)
   (root/'capture/documents/manifest.json').write_text('[]')
   shutil.copyfile(SCRIPT,root/'scripts/merge-captures.py')
   common=response('https://example.org/common','same')
   (root/'capture/a.har').write_bytes(har([response('https://example.org/first','first'),common]))
   stale=root/'capture/b.har.gz';stale.write_bytes(gzip.compress(har([response('https://example.org/stale','stale')])))
   fresh=root/'capture/b.har';fresh.write_bytes(har([common,response('https://example.org/latest','new')]))
   os.utime(stale,(1,1));os.utime(fresh,(2,2))
   subprocess.run([sys.executable,str(root/'scripts/merge-captures.py')],check=True,capture_output=True)
   merged=json.loads(gzip.decompress((root/'capture/combined.har.gz').read_bytes()))['log']['entries']
   self.assertEqual({x['request']['url'] for x in merged},{'https://example.org/first','https://example.org/common','https://example.org/latest'})
   self.assertEqual(len(merged),3)
if __name__=='__main__':unittest.main()
