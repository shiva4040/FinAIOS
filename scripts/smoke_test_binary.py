#!/usr/bin/env python3
"""
Cross-platform smoke test for compiled FinAIOS native binaries (Windows .exe & Linux finaios).
Launches desktop_entry or compiled binary with FINAI_NO_BROWSER=1 on a temporary port
and exercises live APIs across Auth, Categories, Transactions, CSV Import (multipart),
Income/Expense Analytics, Customers, Vendors, Invoices, Payments, PDF/CSV Reports,
Settings, Notifications, BYOK AI key encryption, and SQL Chatbot queries.
"""
from datetime import date, timedelta
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path


def req_raw(
    url: str,
    method: str = "GET",
    body: bytes | None = None,
    headers: dict | None = None,
) -> tuple[int, dict, bytes]:
    hdrs = dict(headers or {})
    r = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(r, timeout=12) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"{method} {url} -> HTTP {err.code}: {raw}")


def req_json(
    url: str,
    method: str = "GET",
    body: dict | None = None,
    token: str | None = None,
) -> tuple[int, dict | list]:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    code, _, raw = req_raw(url, method=method, body=data, headers=headers)
    text = raw.decode("utf-8")
    parsed = json.loads(text) if text.strip().startswith(("{", "[")) else {"raw": text}
    return code, parsed


def req_multipart_csv(url: str, filename: str, csv_bytes: bytes, token: str) -> tuple[int, dict]:
    boundary = f"----FinAIOSBoundary{uuid.uuid4().hex}"
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: text/csv\r\n\r\n"
    ).encode("utf-8") + csv_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": f"multipart/form-data; boundary={boundary}",
    }
    code, _, raw = req_raw(url, method="POST", body=body, headers=headers)
    return code, json.loads(raw.decode("utf-8"))


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: smoke_test_binary.py <path-to-binary-or-py> [port]")

    binary_path = sys.argv[1]
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8019
    base = f"http://127.0.0.1:{port}"

    env = os.environ.copy()
    env["FINAI_NO_BROWSER"] = "1"
    env["FINAI_PORT"] = str(port)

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
        # 1. Health & Ready
        for _ in range(45):
            if proc.poll() is not None:
                out = proc.stdout.read() if proc.stdout else ""
                raise RuntimeError(f"Binary exited early ({proc.returncode}):\n{out}")
            try:
                code, h = req_json(f"{base}/health")
                if code == 200 and h.get("status") == "healthy":
                    print(f"[SMOKE] /health OK -> {h}")
                    break
            except Exception:
                time.sleep(1.0)
        else:
            raise RuntimeError("Timed out waiting for FinAIOS /health")

        _, rdy = req_json(f"{base}/ready")
        assert rdy.get("status") == "ready"

        # 2. SPA route in default Light Mode
        _, _, html_bytes = req_raw(f"{base}/login")
        html = html_bytes.decode("utf-8", errors="replace")
        assert "FinAIOS" in html and 'class="light"' in html
        print("[SMOKE] /login SPA served FinAIOS Light Mode cleanly (200)")

        # 3. Auth register + /users/me + settings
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
        _, me = req_json(f"{base}/api/v1/users/me", token=token)
        assert me["email"] == "desktop_smoke@finaios.com"
        _, sett = req_json(f"{base}/api/v1/settings", token=token)
        assert sett["currency"] == "INR"
        print("[SMOKE] Auth, /users/me & /settings OK")

        # 4. System Categories persist + Customer/Vendor + Income/Expense CRUD + CSV Multipart Upload
        _, cats = req_json(f"{base}/api/v1/categories", token=token)
        assert isinstance(cats, list) and len(cats) >= 10
        salary_cat = next(c["id"] for c in cats if c["type"] == "income")
        exp_cat = next(c["id"] for c in cats if c["type"] == "expense")

        _, cust = req_json(
            f"{base}/api/v1/customers",
            method="POST",
            token=token,
            body={"name": "Smoke Client Co", "email": "client@smoke.example"},
        )
        _, vend = req_json(
            f"{base}/api/v1/vendors",
            method="POST",
            token=token,
            body={"name": "Smoke Vendor Ltd", "email": "vendor@smoke.example"},
        )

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
                "category_id": exp_cat,
                "transaction_date": today_str,
            },
        )
        _, patched = req_json(
            f"{base}/api/v1/transactions/{exp['id']}",
            method="PATCH",
            token=token,
            body={"description": "Smoke Server Cost Edited"},
        )
        assert patched["description"] == "Smoke Server Cost Edited"

        csv_sample = f"date,description,amount,type\n{today_str},CSV Extra Deposit,2000.00,income\n".encode("utf-8")
        _, csv_prev = req_multipart_csv(f"{base}/api/v1/transactions/preview-csv", "smoke.csv", csv_sample, token)
        assert "description" in csv_prev["headers"]
        _, csv_imp = req_multipart_csv(f"{base}/api/v1/transactions/import-csv", "smoke.csv", csv_sample, token)
        assert csv_imp["imported_count"] == 1
        print("[SMOKE] Categories, CRM, CRUD & Multipart CSV Import OK")

        # 5. Invoice + Send + Payment + ReportLab PDF & CSV Exports + Dashboard + Notifications
        _, inv = req_json(
            f"{base}/api/v1/invoices",
            method="POST",
            token=token,
            body={
                "customer_id": cust["id"],
                "issue_date": today_str,
                "due_date": (date.today() + timedelta(days=7)).isoformat(),
                "items": [{"description": "Audit Item", "quantity": "1", "unit_price": "10000.00", "tax_rate": "0.0"}],
            },
        )
        req_json(f"{base}/api/v1/invoices/{inv['id']}/send", method="POST", token=token)
        req_json(
            f"{base}/api/v1/payments",
            method="POST",
            token=token,
            body={
                "invoice_id": inv["id"],
                "amount": "10000.00",
                "payment_date": today_str,
                "payment_method": "Bank Transfer",
            },
        )

        _, _, inv_pdf = req_raw(
            f"{base}/api/v1/invoices/{inv['id']}/pdf",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert inv_pdf.startswith(b"%PDF")
        _, _, rep_pdf = req_raw(
            f"{base}/api/v1/reports/transactions/export/pdf",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert rep_pdf.startswith(b"%PDF")
        _, _, rep_csv = req_raw(
            f"{base}/api/v1/reports/transactions/export/csv",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert b"Smoke Test Revenue" in rep_csv

        _, dash = req_json(f"{base}/api/v1/dashboard/summary?period=this_month", token=token)
        assert float(dash["total_income"]) >= 27000.0
        assert float(dash["total_expenses"]) == 5000.0
        _, notifs = req_json(f"{base}/api/v1/notifications", token=token)
        assert notifs["total"] >= 1
        print(f"[SMOKE] Invoices, Payments, PDF/CSV Reports, Notifications & Dashboard OK (income={dash['total_income']}, expenses={dash['total_expenses']})")

        # 6. BYOK AI API Key save/mask/clear + Chatbot SQL verification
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

        _, chat = req_json(
            f"{base}/api/v1/assistant/chat",
            method="POST",
            token=token,
            body={"message": "What is my current balance?"},
        )
        assert "32,000" in chat["message"] or "22,000" in chat["message"], chat["message"]
        print("[SMOKE] BYOK AI API Key & Chatbot live SQL verification OK")

        # 7. Isolated local SQLite + generated secret key verification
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
