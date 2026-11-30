"""Runs test/index.html in headless Chrome and exits non-zero on failure.

Usage: python3 test/run.py [--chrome PATH]
The browser defaults to $CHROME, then Chrome Canary, Chrome or Chromium.
"""
import argparse
import functools
import html
import http.server
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CANDIDATES = [
    "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "google-chrome-unstable", "google-chrome", "chromium", "chromium-browser",
]


def find_chrome(explicit):
    for c in [explicit, os.environ.get("CHROME"), *CANDIDATES]:
        if c and (Path(c).exists() or shutil.which(c)):
            return c
    sys.exit("No Chrome found; pass --chrome or set $CHROME.")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--chrome")
    args = parser.parse_args()
    chrome = find_chrome(args.chrome)

    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    profile = tempfile.mkdtemp(prefix="domviewer-test-")
    try:
        url = f"http://127.0.0.1:{server.server_port}/test/"
        out = subprocess.run(
            [chrome, "--headless", "--disable-gpu", "--no-first-run",
             f"--user-data-dir={profile}", "--virtual-time-budget=10000",
             "--dump-dom", url],
            capture_output=True, text=True, timeout=60).stdout
    finally:
        server.shutdown()
        shutil.rmtree(profile, ignore_errors=True)

    if "data-done" not in out:
        print(out[-2000:] or "No output from Chrome.")
        sys.exit("Tests didn't finish.")
    for item in re.findall(r'<li class="(?:pass|fail)">(.*?)</li>', out, re.S):
        print(html.unescape(item))
    summary = re.search(r'<p id="summary">(.*?)</p>', out, re.S)
    print(html.unescape(summary.group(1)) if summary else "")
    sys.exit(0 if 'data-status="pass"' in out else 1)


if __name__ == "__main__":
    main()
