"""Start once, then open the local interface. No login credentials are copied."""

import fcntl
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
URL = "http://127.0.0.1:8792"


def running():
    try:
        with urllib.request.urlopen(URL + "/api/status", timeout=1) as response:
            data = json.load(response)
            return "ready" in data and "error" in data
    except (urllib.error.URLError, TimeoutError):
        return False


def main():
    state = ROOT / ".ugo"
    state.mkdir(exist_ok=True)
    # Two simultaneous launches must not start two sets of audio models.
    with (state / "launch.lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if not running():
            env = os.environ.copy()
            env.setdefault("UGO_WORKSPACE", str(ROOT.parent / "fine-tune"))
            env["PATH"] = f"{Path.home() / '.local/bin'}:/opt/homebrew/bin:" + env["PATH"]
            with (state / "server.log").open("a") as log:
                process = subprocess.Popen(
                    [str(ROOT / ".venv/bin/python"), "-m", "ugo"],
                    cwd=ROOT,
                    env=env,
                    stdin=subprocess.DEVNULL,
                    stdout=log,
                    stderr=log,
                    start_new_session=True,
                )
            for _ in range(50):
                if running():
                    break
                if process.poll() is not None:
                    raise RuntimeError(f"Ugo non si è avviato. Dettagli: {state / 'server.log'}")
                time.sleep(0.2)
            else:
                raise TimeoutError("Ugo non risponde. Controlla .ugo/server.log.")
    if "--no-browser" not in sys.argv:
        webbrowser.open(URL)
    print(f"Ugo è aperto su {URL}")


if __name__ == "__main__":
    main()
