#!/usr/bin/env python3
"""Convert the captured full-content HAR into portable WARC and WACZ archives.
Run `uv run python scripts/build-archive.py` from the repository root.
"""
import gzip
import tempfile
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
HAR = next((ROOT / filename for filename in ("capture/combined.har.gz", "capture/site.har.gz", "capture/site.har") if (ROOT / filename).exists()), ROOT / "capture/site.har.gz")
WARC = ROOT / "capture/open-un-org.warc.gz"
WACZ = ROOT / "site/open-un-org.wacz"

if not HAR.exists():
    sys.exit("capture/site.har is missing. Run the capture script first.")
data = json.loads(gzip.decompress(HAR.read_bytes()) if HAR.suffix == ".gz" else HAR.read_bytes())
entries = data["log"]["entries"]
if not entries:
    sys.exit("Refusing to build an empty capture")
# Browser redirect/no-content responses legitimately have no body.
missing = [e["request"]["url"] for e in entries
           if e["response"]["status"] == 200
           and e["response"]["content"].get("size", 0) > 0
           and "text" not in e["response"]["content"]]
if missing:
    sys.exit(f"HAR contains omitted response bodies: {missing[:10]}")
with tempfile.NamedTemporaryFile(suffix=".har", mode="w") as unpacked:
    json.dump(data, unpacked)
    unpacked.flush()
    subprocess.run(["har2warc", unpacked.name, str(WARC)], check=True)
subprocess.run(["wacz", "create", "--detect-pages", "--title",
                "UN Transparency Portal — archived November 2026",
                "--desc", "Executable capture of the legacy open.un.org public site.",
                "-o", str(WACZ), str(WARC)], check=True)
with zipfile.ZipFile(WACZ) as archive:
    if archive.testzip():
        sys.exit("WACZ integrity check failed")
    assert "datapackage.json" in archive.namelist()
report = {
    "harEntries": len(entries),
    "artifacts": [{"path": str(p.relative_to(ROOT)), "bytes": p.stat().st_size,
                   "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
                  for p in (HAR, WARC, WACZ)],
    "converters": {"har2warc": "1.0.4", "wacz": "0.6.0"},
    "viewer": {"package": "replaywebpage", "version": "2.5.4"},
}
(ROOT / "capture/build-manifest.json").write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps(report, indent=2))
