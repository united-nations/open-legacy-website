"""A clean checkout has compressed HARs; rerunning closure must retain them."""
import gzip
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
class RepairRetention(unittest.TestCase):
 def test_compressed_prior_survives(self):
  entries=[{'request':{'url':f'https://maxcdn.bootstrapcdn.com/font-awesome/4.7.0/fonts/fontawesome-webfont.{ext}?v=4.7.0'},'response':{'status':200,'content':{'size':4,'mimeType':'font/woff','text':'font'}}} for ext in ['woff','ttf','woff2','svg','eot']]
  har={'log':{'version':'1.2','entries':entries}}
  with tempfile.TemporaryDirectory() as directory:
   capture=Path(directory)
   for name in ['combined.har.gz','repairs.har.gz']:(capture/name).write_bytes(gzip.compress(json.dumps(har).encode()))
   subprocess.run([sys.executable,str(ROOT/'scripts/capture-repairs.py'),'--capture-dir',str(capture)],check=True)
   result=json.loads((capture/'repairs.har').read_text())
   self.assertEqual(result['log']['entries'],entries)
   self.assertEqual(len(json.loads((capture/'repair-manifest.json').read_text())['resources']),5)
if __name__=='__main__':unittest.main()
