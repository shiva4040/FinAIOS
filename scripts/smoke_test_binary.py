#!/usr/bin/env python3
"""
Cross-platform smoke test for compiled FinAIOS native binaries (Windows .exe & Linux finaios).
Launches the binary with FINAI_NO_BROWSER=1 on a temporary port and exercises live APIs,
SQLite persistence, BYOK AI key encryption/masking, CRUD, and dashboard data integrity.
"""
from datetime import date
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


def req_json(url: str, method: str = "GET", body: dict | None = None, token: str | None = None) -> tuple[int, dict]:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    r = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=10) as resp:
            raw = resp.read().decode("utf-8")
            parsed = json.loads(raw) if raw.strip().startswith(("{", "[")) else {"raw": raw}
            return resp.status, parsed
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"{method} {url} -> HTTP {err.code}: {raw}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: smoke_test_binary.py <path-to-binary> [port]")

    binary_path = sys.argv[1]
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8019
    base = f"http://127.0.0.1:{port}"

    env = os.environ.copy()
    env["FINAI_NO_BROWSER"] = "1"
    env["FINAI_PORT"] = str(port)

    # Isolate HOME/USERPROFILE so we leave no test debris in developer home
    tmp_home = Path(__file__).resolve().parent.parent / ".smoke_home"
    if tmp_home.exists():
        shutil.rmtree(tmp_home, ignore_errors=True)
    tmp_home.mkdir(parents=True, exist_ok=True)
    env["HOME"] = str(tmp_home)
    env["USERPROFILE"] = str(tmp_home)

    cmd = [sys.executable, binary_path] if binary_path.endswith(".py") else [binary_path]
    proc = subprocess.Popen(
        cmd,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    try:
        # 1. Wait until /health returns 200
        health_ok = False
        for _ in range(45):
            if proc.poll() is not None:
                out = proc.stdout.read() if proc.stdout else ""
                raise RuntimeError(f"Binary exited early ({proc.returncode}):\n{out}")
            try:
                code, h = req_json(f"{base}/health")
                if code == 200 and h.get("status") == "healthy":
                    health_ok = True
                    print(f"[SMOKE] /health OK -> {h}")
                    break
            except Exception:
                time.sleep(1.0)
        if not health_ok:
            raise RuntimeError("Timed out waiting for compiled FinAIOS /health endpoint")

        # 2. Check frontend SPA route
        with urllib.request.urlopen(f"{base}/login", timeout=8) as r:
            assert r.status == 200
            html = r.read().decode("utf-8", errors="replace")
            assert "FinAIOS" in html
        print("[SMOKE] /login SPA served FinAIOS cleanly (200)")

        # 3. Register user & check workspace DB + generated JWT key
        _, reg = req_json(
            f"{base}/api/v1/auth/register",
            method="POST",
            body={
                "name": "Desktop Verifier",
                "email": "desktop_smoke@finaios.com",
                "password": "Password123!",
            },
        )
        token = reg["tokens"]["access_token"]
        print("[SMOKE] Auth /register OK")

        # 4. System Categories persist & Live CRUD: Income + Expense + Dashboard check
        _, cats = req_json(f"{base}/api/v1/categories", token=token)
        assert isinstance(cats, list) and len(cats) > 0
        salary_cat = next((c["id"] for c in cats if c["type"] == "income"), None)
        today_str = date.today().isoformat()
        _, inc = req_json(
            f"{base}/api/v1/income",
            method="POST",
            token=token,
            body={
                "type": "income",
                "amount": "25000.00",
                "description": "Smoke Test Revenue",
                "category_id": salary_cat,
                "transaction_date": today_str,
            },
        )
        _, exp = req_json(
            f"{base}/api/v1/expenses",
            method="POST",
            token=token,
            body={
                "type": "expense",
                "amount": "5000.00",
                "description": "Smoke Server Cost",
                "transaction_date": today_str,
            },
        )
        _, dash = req_json(f"{base}/api/v1/dashboard/summary?period=this_month", token=token)
        assert float(dash["total_income"]) == 25000.0
        assert float(dash["total_expenses"]) == 5000.0
        print(f"[SMOKE] CRUD & Dashboard OK (income={dash['total_income']}, expenses={dash['total_expenses']})")

        # 5. BYOK AI Config save / mask / clear
        _, cfg_put = req_json(
            f"{base}/api/v1/assistant/config",
            method="PUT",
            token=token,
            body={
                "provider": "auto",
                "api_key": "AIzaSySmokeTestKey1234567890",
            },
        )
        assert cfg_put["provider"] == "gemini"
        assert cfg_put["source"] == "user"
        assert cfg_put["masked_key"] == "AIza••••••7890"
        _, cfg_del = req_json(f"{base}/api/v1/assistant/config", method="DELETE", token=token)
        assert cfg_del["source"] != "user"
        print("[SMOKE] BYOK AI API Key encryption/mask/clear OK")

        # 6. Chatbot SQL query
        _, chat = req_json(
            f"{base}/api/v1/assistant/chat",
            method="POST",
            token=token,
            body={"message": "What is my current balance?"},
        )
        assert "20,000" in chat["message"]
        print("[SMOKE] AI Chatbot live SQL balance verified")

        # 7. Verify local ~/.finai workspace files exist
        db_file = tmp_home / ".finai" / "finai.db"
        env_file = tmp_home / ".finai" / ".env"
        assert db_file.is_file() and db_file.stat().st_size > 0
        assert env_file.is_file()
        env_text = env_file.read_text(encoding="utf-8")
        assert "finai_super_secret_jwt_key" not in env_text
        print(f"[SMOKE] Isolated local SQLite DB ({db_file.stat().st_size} bytes) + random JWT secret verified!")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except Exception:
            proc.kill()
        shutil.rmtree(tmp_home, ignore_errors=True)


if __name__ == "__main__":
    main()
