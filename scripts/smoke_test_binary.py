#!/usr/bin/env python3
"""
Cross-platform smoke test for compiled FinAIOS cloud launcher binaries (Windows .exe & Linux finaios)
and live Render backend health verification.
"""
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

CLOUD_HEALTH_URL = os.environ.get("FINAI_CLOUD_HEALTH_URL", "https://finaios.onrender.com/health")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: smoke_test_binary.py <path-to-binary-or-py>")

    binary_path = sys.argv[1]
    env = os.environ.copy()
    env["FINAI_NO_BROWSER"] = "1"

    cmd = [sys.executable, binary_path] if binary_path.endswith(".py") else [binary_path]
    res = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=30)
    if res.returncode != 0:
        raise SystemExit(f"Binary exited {res.returncode}: {res.stdout}\n{res.stderr}")
    if "cloud shell ready" not in (res.stdout or "").lower():
        raise SystemExit(f"Unexpected launcher output: {res.stdout}")
    print(f"Launcher verified: {res.stdout.strip()}")

    last_err = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(CLOUD_HEALTH_URL, timeout=45) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                assert resp.status == 200 and data.get("status") == "healthy", f"Unhealthy cloud API: {data}"
                print(f"Cloud Render backend verified: {data}")
                return
        except Exception as exc:
            last_err = exc
    raise SystemExit(f"Cloud Render health check failed after retries: {last_err}")


if __name__ == "__main__":
    main()
