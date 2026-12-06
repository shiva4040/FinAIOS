import pytest
from decimal import Decimal
from datetime import date, timedelta
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.preference import UserPreference
from app.models.user import User


async def register_and_headers(client: AsyncClient, email: str, name: str) -> dict:
    reg = await client.post("/api/v1/auth/register", json={
        "name": name,
        "email": email,
        "password": "Password123!",
    })
    assert reg.status_code == 201, reg.text
    token = reg.json()["tokens"]["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_health_and_ready_endpoints(client: AsyncClient):
    res_health = await client.get("/health")
    assert res_health.status_code == 200
    body = res_health.json()
    assert body["status"] == "healthy"
    assert body["app"] == "FinAIOS"

    res_ready = await client.get("/ready")
    assert res_ready.status_code == 200
    assert res_ready.json()["status"] == "ready"


@pytest.mark.asyncio
async def test_byok_ai_config_encrypts_masks_and_clears_safely(
    client: AsyncClient, db_session: AsyncSession
):
    email = "byok_user@finai.com"
    headers = await register_and_headers(client, email, "BYOK User")

    # 1. Put a user Gemini API key
    fake_gemini = "AIzaSyTestUserSecretKey1234567890"
    res_put = await client.put("/api/v1/assistant/config", headers=headers, json={
        "provider": "auto",
        "api_key": fake_gemini,
        "model": "gemini-3.5-flash-lite",
    })
    assert res_put.status_code == 200, res_put.text
    cfg = res_put.json()
    assert cfg["configured"] is True
    assert cfg["provider"] == "gemini"
    assert cfg["source"] == "user"
    assert cfg["masked_key"] == "AIza••••••7890"
    assert fake_gemini not in str(cfg)

    # 2. Verify stored DB value is encrypted and never stores plaintext key
    user = (await db_session.execute(select(User).where(User.email == email))).scalar_one()
    pref = (
        await db_session.execute(select(UserPreference).where(UserPreference.user_id == user.id))
    ).scalar_one()
    assert pref.ai_api_key_encrypted is not None
    assert pref.ai_api_key_encrypted.startswith("v1:")
    assert fake_gemini not in pref.ai_api_key_encrypted

    # 3. Verify GET never returns raw key
    res_get = await client.get("/api/v1/assistant/config", headers=headers)
    assert res_get.status_code == 200
    assert fake_gemini not in res_get.text
    assert res_get.json()["masked_key"] == "AIza••••••7890"

    # 4. Update with an OpenAI key via auto-detection
    fake_openai = "sk-test-openai-secret-key-987654"
    res_put_oai = await client.put("/api/v1/assistant/config", headers=headers, json={
        "provider": "auto",
        "api_key": fake_openai,
    })
    assert res_put_oai.status_code == 200
    assert res_put_oai.json()["provider"] == "openai"
    assert res_put_oai.json()["masked_key"] == "sk-t••••••7654"

    # 5. Short invalid key rejected cleanly
    res_bad = await client.put("/api/v1/assistant/config", headers=headers, json={
        "provider": "auto",
        "api_key": "short",
    })
    assert res_bad.status_code == 400

    # 6. Test endpoint returns structured failure cleanly without 500 on fake key
    res_test = await client.post("/api/v1/assistant/config/test", headers=headers, json={
        "provider": "openai",
        "api_key": fake_openai,
    })
    assert res_test.status_code == 200
    assert res_test.json()["ok"] is False
    assert res_test.json()["provider"] == "openai"

    # 7. Clear personal API key
    res_del = await client.delete("/api/v1/assistant/config", headers=headers)
    assert res_del.status_code == 200
    assert res_del.json()["source"] != "user"


@pytest.mark.asyncio
async def test_full_end_to_end_api_and_data_lifecycle(client: AsyncClient):
    headers = await register_and_headers(client, "e2e_audit@finai.com", "E2E Audit User")
    today_str = str(date.today())

    # 1. Category CRUD
    cat_res = await client.post("/api/v1/categories", headers=headers, json={
        "name": "Software Hosting",
        "type": "expense",
        "color": "#4f46e5",
    })
    assert cat_res.status_code in (200, 201), cat_res.text
    cat_id = cat_res.json()["id"]

    # 2. Customer & Vendor CRUD
    cust_res = await client.post("/api/v1/customers", headers=headers, json={
        "name": "Acme Robotics",
        "email": "billing@acmerobotics.example",
    })
    assert cust_res.status_code in (200, 201), cust_res.text
    cust_id = cust_res.json()["id"]

    vend_res = await client.post("/api/v1/vendors", headers=headers, json={
        "name": "Cloud Provider",
        "email": "support@cloudprovider.example",
    })
    assert vend_res.status_code in (200, 201), vend_res.text
    vend_id = vend_res.json()["id"]

    # 3. Income & Expense CRUD
    inc_res = await client.post("/api/v1/income", headers=headers, json={
        "type": "income",
        "amount": "50000.00",
        "description": "Q4 Retainer",
        "transaction_date": today_str,
        "customer_id": cust_id,
    })
    assert inc_res.status_code in (200, 201), inc_res.text

    exp_res = await client.post("/api/v1/expenses", headers=headers, json={
        "type": "expense",
        "amount": "12000.00",
        "description": "Linux Cluster Node",
        "transaction_date": today_str,
        "category_id": cat_id,
        "vendor_id": vend_id,
    })
    assert exp_res.status_code in (200, 201), exp_res.text
    exp_id = exp_res.json()["id"]

    # Edit transaction and verify data updated
    patch_res = await client.patch(f"/api/v1/transactions/{exp_id}", headers=headers, json={
        "amount": "10000.00",
        "description": "Linux Cluster Node Updated",
    })
    assert patch_res.status_code == 200, patch_res.text
    assert Decimal(str(patch_res.json()["amount"])) == Decimal("10000.00")

    # 4. Invoice + Partial Payment
    inv_res = await client.post("/api/v1/invoices", headers=headers, json={
        "customer_id": cust_id,
        "issue_date": today_str,
        "due_date": str(date.today() + timedelta(days=14)),
        "items": [{"description": "Platform License", "quantity": "1", "unit_price": "25000.00", "tax_rate": "0.0"}],
    })
    assert inv_res.status_code in (200, 201), inv_res.text
    inv_id = inv_res.json()["id"]

    pay_res = await client.post("/api/v1/payments", headers=headers, json={
        "invoice_id": inv_id,
        "amount": "10000.00",
        "payment_date": today_str,
        "payment_method": "Bank Transfer",
    })
    assert pay_res.status_code in (200, 201), pay_res.text

    # 5. Verify Dashboard & Chatbot Data Consistency
    dash_res = await client.get("/api/v1/dashboard/summary?period=this_month", headers=headers)
    assert dash_res.status_code == 200
    dash = dash_res.json()
    assert Decimal(str(dash["total_income"])) >= Decimal("50000.00")
    assert Decimal(str(dash["total_expenses"])) == Decimal("10000.00")

    chat_res = await client.post("/api/v1/assistant/chat", headers=headers, json={
        "message": "What is my current balance?",
    })
    assert chat_res.status_code == 200, chat_res.text
    chat_body = chat_res.json()
    assert len(chat_body["tools_called"]) >= 1
    conv_id = chat_body["conversation_id"]

    # 6. Notifications & Settings APIs
    assert (await client.get("/api/v1/notifications", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/settings", headers=headers)).status_code == 200

    # 7. Cleanup deletions verify full DELETE support
    assert (await client.delete(f"/api/v1/assistant/conversations/{conv_id}", headers=headers)).status_code == 200
    assert (await client.delete(f"/api/v1/transactions/{exp_id}", headers=headers)).status_code == 200
    assert (await client.delete(f"/api/v1/vendors/{vend_id}", headers=headers)).status_code == 200


@pytest.mark.asyncio
async def test_guest_free_tokens_env_quota_and_byok_fallback(
    client: AsyncClient, db_session: AsyncSession, monkeypatch
):
    from types import SimpleNamespace
    from app.core.config import settings
    from app.ai.assistant import FinancialAssistant

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "AQ.TestDefaultEnvGeminiKey12345")
    monkeypatch.setattr(settings, "FREE_TRIAL_TOKENS", 500)

    # Verify non-AIza .env GEMINI_API_KEY (e.g. AQ.*) routes to Gemini cleanly
    _, resolved_prov, _, resolved_src, _ = FinancialAssistant.resolve_runtime_from_values(
        raw_api_key=None, preferred_provider="auto", fallback_to_env=True
    )
    assert resolved_prov == "gemini"
    assert resolved_src == "environment"

    email = "member-trial@finaios.in"
    headers = await register_and_headers(client, email, "Member Trial User")

    # 1. Initial config uses default .env key with full starter token allocation
    cfg_res = await client.get("/api/v1/assistant/config", headers=headers)
    assert cfg_res.status_code == 200
    cfg = cfg_res.json()
    assert cfg["configured"] is True
    assert cfg["source"] == "environment"
    assert cfg["provider"] == "gemini"
    assert cfg["free_tokens_limit"] == 500
    assert cfg["free_tokens_remaining"] == 500
    assert cfg["trial_exhausted"] is False

    # 2. Mock LLM chat calls consuming 300 tokens twice (exhausting 500 limit)
    calls = {"count": 0}

    class FakeCompletions:
        async def create(self, **kwargs):
            calls["count"] += 1
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(content="Mocked AI balance analysis", tool_calls=None)
                    )
                ],
                usage=SimpleNamespace(total_tokens=300),
            )

    class FakeClient:
        chat = SimpleNamespace(completions=FakeCompletions())

    monkeypatch.setattr(
        FinancialAssistant,
        "resolve_runtime_from_values",
        classmethod(lambda cls, raw_api_key, preferred_provider="auto", custom_model=None, fallback_to_env=True: (
            (FakeClient(), "gemini", "gemini-3.5-flash-lite", "user", raw_api_key)
            if raw_api_key
            else (
                (FakeClient(), "gemini", "gemini-3.5-flash-lite", "environment", settings.GEMINI_API_KEY)
                if fallback_to_env
                else (None, "local", None, "none", None)
            )
        )),
    )

    chat1 = await client.post("/api/v1/assistant/chat", headers=headers, json={"message": "What is my current balance?"})
    assert chat1.status_code == 200
    b1 = chat1.json()
    assert b1["provider_used"] == "gemini"
    assert b1["key_source"] == "environment"
    assert b1["tokens_used_this_turn"] == 300
    assert b1["free_tokens_used"] == 300
    assert b1["free_tokens_remaining"] == 200
    assert b1["trial_exhausted"] is False

    chat2 = await client.post("/api/v1/assistant/chat", headers=headers, json={"message": "Summarize my monthly expenses."})
    assert chat2.status_code == 200
    b2 = chat2.json()
    assert b2["free_tokens_used"] == 600
    assert b2["free_tokens_remaining"] == 0
    assert b2["trial_exhausted"] is True

    # 3. Third chat without personal key must NOT call env LLM; returns trial_exhausted prompt
    prev_calls = calls["count"]
    chat3 = await client.post("/api/v1/assistant/chat", headers=headers, json={"message": "Check my net income."})
    assert chat3.status_code == 200
    b3 = chat3.json()
    assert calls["count"] == prev_calls
    assert b3["provider_used"] == "local"
    assert b3["trial_exhausted"] is True
    assert "Free Starter Trial Completed" in b3["message"]

    # 4. Adding personal API key unlocks unlimited cloud AI chat without deducting trial tokens
    put_res = await client.put("/api/v1/assistant/config", headers=headers, json={
        "provider": "gemini",
        "api_key": "AIzaSyPersonalUnlimitedKey999999",
    })
    assert put_res.status_code == 200
    assert put_res.json()["source"] == "user"
    assert put_res.json()["trial_exhausted"] is False

    chat4 = await client.post("/api/v1/assistant/chat", headers=headers, json={"message": "Check net balance again."})
    assert chat4.status_code == 200
    b4 = chat4.json()
    assert calls["count"] == prev_calls + 1
    assert b4["key_source"] == "user"
    assert b4["trial_exhausted"] is False


@pytest.mark.asyncio
async def test_subscription_tiers_basic_pro_gold_and_executive_pack(client: AsyncClient):
    """Starter tier locks Executive Pack; Silver (100K) and Gold (1M) unlock comparison matrix, UPI & pack."""
    from app.core.config import settings

    headers = await register_and_headers(client, "tieruser@finaios.in", "Tier Tester")

    plans_res = await client.get("/api/v1/billing/plans", headers=headers)
    assert plans_res.status_code == 200
    plans_data = plans_res.json()
    assert plans_data["current_tier"] == "basic"
    assert plans_data["current_label"] == "Starter Free"
    assert plans_data["free_tokens_limit"] == settings.FREE_TRIAL_TOKENS
    assert [p["id"] for p in plans_data["plans"]] == ["basic", "pro", "gold"]
    assert len(plans_data["comparison_rows"]) >= 5
    assert plans_data["payment_contact"]["upi_id"] == "finaios@upi"

    locked = await client.get("/api/v1/billing/executive-pack", headers=headers)
    assert locked.status_code == 403

    pro_res = await client.post(
        "/api/v1/billing/upgrade",
        headers=headers,
        json={"tier": "silver", "upi_reference": "432198765432"},
    )
    assert pro_res.status_code == 200
    pro_data = pro_res.json()
    assert pro_data["current_tier"] == "pro"
    assert pro_data["current_label"] == "Silver"
    assert pro_data["free_tokens_limit"] == settings.PRO_TRIAL_TOKENS
    assert "UPI-" in (pro_data["license_key_masked"] or "")

    unlocked_pro = await client.get("/api/v1/billing/executive-pack", headers=headers)
    assert unlocked_pro.status_code == 200
    assert unlocked_pro.json()["tier"] == "pro"
    assert unlocked_pro.json()["recommended_tax_reserve_pct"] == 18

    gold_res = await client.post(
        "/api/v1/billing/upgrade",
        headers=headers,
        json={"tier": "gold", "upi_reference": "987654321098"},
    )
    assert gold_res.status_code == 200
    gold_data = gold_res.json()
    assert gold_data["current_tier"] == "gold"
    assert gold_data["current_label"] == "Gold"
    assert gold_data["free_tokens_limit"] == settings.GOLD_TRIAL_TOKENS
    assert gold_data["free_tokens_remaining"] == settings.GOLD_TRIAL_TOKENS

    unlocked_gold = await client.get("/api/v1/billing/executive-pack", headers=headers)
    assert unlocked_gold.status_code == 200
    assert unlocked_gold.json()["tier"] == "gold"
    assert unlocked_gold.json()["recommended_tax_reserve_pct"] == 25


@pytest.mark.asyncio
async def test_system_auto_updater_version_comparison(client: AsyncClient, monkeypatch):
    """System updater detects newer GitHub releases and exposes install metadata."""
    from types import SimpleNamespace
    from app.api.v1.endpoints import system as system_ep

    headers = await register_and_headers(client, "updater@finaios.in", "Updater Tester")
    system_ep._CACHE["ts"] = 0.0
    system_ep._CACHE["data"] = None

    fake_release = {
        "tag_name": "v9.9.9",
        "html_url": "https://github.com/shiva4040/finAI/releases/tag/v9.9.9",
        "body": "Test auto-updater release notes",
        "assets": [
            {
                "name": "FinAIOS-Windows-x64.exe",
                "browser_download_url": "https://github.com/shiva4040/finAI/releases/download/v9.9.9/FinAIOS-Windows-x64.exe",
            },
            {
                "name": "FinAIOS-Linux-x64.deb",
                "browser_download_url": "https://github.com/shiva4040/finAI/releases/download/v9.9.9/FinAIOS-Linux-x64.deb",
            },
            {
                "name": "FinAIOS-macOS.dmg",
                "browser_download_url": "https://github.com/shiva4040/finAI/releases/download/v9.9.9/FinAIOS-macOS.dmg",
            },
        ],
    }

    class _FakeHttpxClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, url, **kwargs):
            return SimpleNamespace(
                status_code=200,
                json=lambda: fake_release,
                headers={},
            )

    monkeypatch.setattr(system_ep.httpx, "Client", _FakeHttpxClient)

    check_res = await client.get("/api/v1/system/updates?force=true", headers=headers)
    assert check_res.status_code == 200
    payload = check_res.json()
    assert payload["update_available"] is True
    assert payload["latest_version"] == "9.9.9"
    assert payload["download_url"].startswith("https://github.com/shiva4040/finAI/")


@pytest.mark.asyncio
async def test_chatbot_greetings_intro_typos_and_voice_pipeline(client: AsyncClient, monkeypatch):
    """Chatbot handles greetings, 'introduce yourself', misspelled prompts, and voice uploads cleanly."""
    from app.ai.assistant import FinancialAssistant
    from app.ai.prompts import OFF_TOPIC_REFUSAL_TEXT
    from app.ai.safety import is_in_finai_domain, is_project_attribution_query

    # Verify domain & attribution filters allow intro, broken grammar, and typos while blocking unrelated queries
    assert is_in_finai_domain("hi!") is True
    assert is_in_finai_domain("introduce yourself") is True
    assert is_in_finai_domain("introdce urself") is True
    assert is_in_finai_domain("how many I spends total money") is True
    assert is_in_finai_domain("totl expnse ths mnth") is True
    assert is_in_finai_domain("balnce") is True
    assert is_project_attribution_query("how do I create an invoice") is False
    assert is_project_attribution_query("who built finaios") is True
    assert is_in_finai_domain("give me a pepperoni pizza recipe") is False

    headers = await register_and_headers(client, "chatbotopt@finaios.in", "Chatbot Tester")
    await client.post("/api/v1/expenses", headers=headers, json={
        "type": "expense",
        "amount": "2450.00",
        "description": "Cloud API Credits",
        "transaction_date": "2026-12-01",
    })

    # Force deterministic mode for offline reproducible checks of intro, typo, and broken-grammar handlers
    monkeypatch.setattr(
        FinancialAssistant,
        "resolve_runtime_from_values",
        classmethod(lambda cls, *args, **kwargs: (None, "local", None, "none", None)),
    )

    r_hi = await client.post("/api/v1/assistant/chat", headers=headers, json={"message": "hii!"})
    assert r_hi.status_code == 200
    assert r_hi.json()["message"] != OFF_TOPIC_REFUSAL_TEXT
    assert "FinAIOS Copilot" in r_hi.json()["message"]

    r_intro = await client.post("/api/v1/assistant/chat", headers=headers, json={"message": "introduce yourself"})
    assert r_intro.status_code == 200
    assert r_intro.json()["message"] != OFF_TOPIC_REFUSAL_TEXT
    assert "FinAIOS Copilot" in r_intro.json()["message"]

    r_typo = await client.post(
        "/api/v1/assistant/chat",
        headers=headers,
        json={"message": "how many i spnds totl mony"},
    )
    assert r_typo.status_code == 200
    assert "2,450" in r_typo.json()["message"]

    r_offtopic = await client.post(
        "/api/v1/assistant/chat",
        headers=headers,
        json={"message": "give me a pepperoni pizza recipe"},
    )
    assert r_offtopic.status_code == 200
    assert r_offtopic.json()["message"] == OFF_TOPIC_REFUSAL_TEXT

    # Voice endpoint transcribes uploaded clip and feeds FinancialAssistant.chat seamlessly
    async def fake_transcribe(self, audio_bytes: bytes, mime_type: str = "audio/webm") -> str:
        assert len(audio_bytes) >= 64
        return "how many I spends total money"

    monkeypatch.setattr(FinancialAssistant, "transcribe_voice_audio", fake_transcribe)
    voice_res = await client.post(
        "/api/v1/assistant/voice",
        headers=headers,
        files={"audio": ("clip.webm", b"RIFF" + b"\x00" * 120, "audio/webm")},
        data={"currency": "INR"},
    )
    assert voice_res.status_code == 200
    vp = voice_res.json()
    assert vp["transcript"] == "how many I spends total money"
    assert "2,450" in vp["message"]


@pytest.mark.asyncio
async def test_guest_workspace_restricted_from_chatbot(client: AsyncClient):
    """Guest workspaces cannot call AI chatbot or voice endpoints and receive 403 Forbidden."""
    guest_headers = await register_and_headers(client, "guest-demo99@finaios.in", "Guest Workspace")

    res_chat = await client.post("/api/v1/assistant/chat", headers=guest_headers, json={"message": "hi"})
    assert res_chat.status_code == 403

    res_voice = await client.post(
        "/api/v1/assistant/voice",
        headers=guest_headers,
        files={"audio": ("clip.webm", b"RIFF" + b"\x00" * 120, "audio/webm")},
    )
    assert res_voice.status_code == 403


@pytest.mark.asyncio
async def test_user_profile_photo_upi_and_address_persistence(client: AsyncClient):
    """Profile updates persist avatar_url, UPI ID, phone, company, GST, address, and bio."""
    headers = await register_and_headers(client, "profileplus@finaios.in", "Profile Tester")

    patch_res = await client.patch(
        "/api/v1/users/me",
        headers=headers,
        json={
            "name": "Updated Profile",
            "avatar_url": "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
            "upi_id": "finuser@okicici",
            "phone": "+91 98765 00001",
            "company_name": "Apex Ledger Studio",
            "gst_number": "27ABCDE1234F1Z5",
            "address": "42 Marine Drive, Mumbai 400001",
            "bio": "Finance Manager",
        },
    )
    assert patch_res.status_code == 200
    data = patch_res.json()
    assert data["name"] == "Updated Profile"
    assert data["upi_id"] == "finuser@okicici"
    assert data["phone"] == "+91 98765 00001"
    assert data["company_name"] == "Apex Ledger Studio"
    assert data["gst_number"] == "27ABCDE1234F1Z5"
    assert data["address"] == "42 Marine Drive, Mumbai 400001"
    assert data["bio"] == "Finance Manager"
    assert data["avatar_url"].startswith("data:image/jpeg;base64,")


@pytest.mark.asyncio
async def test_database_backup_status_download_and_restore(client: AsyncClient, monkeypatch, tmp_path):
    """Backup endpoints snapshot real SQLite DB into persistent backup dir, download it, and restore cleanly."""
    import sqlite3
    from app.api.v1.endpoints import system as system_ep

    active_db = tmp_path / "active_finai.db"
    persist_dir = tmp_path / "Documents" / "FinAIOS Backups"
    persist_dir.mkdir(parents=True, exist_ok=True)
    persist_backup = persist_dir / "finaios_auto_backup.db"

    def _init_sample_db(path):
        c = sqlite3.connect(str(path))
        c.execute("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT)")
        c.execute("CREATE TABLE transactions (id TEXT PRIMARY KEY, amount TEXT)")
        c.execute("INSERT INTO users VALUES ('u1', 'saved@finaios.in')")
        c.execute("INSERT INTO transactions VALUES ('t1', '5000.00')")
        c.commit()
        c.close()

    _init_sample_db(active_db)
    monkeypatch.setattr(system_ep, "_resolve_active_sqlite_path", lambda: active_db)
    monkeypatch.setattr(system_ep, "_persistent_backup_file", lambda: persist_backup)

    headers = await register_and_headers(client, "backupuser@finaios.in", "Backup User")
    status_res = await client.get("/api/v1/system/backup/status", headers=headers)
    assert status_res.status_code == 200
    st = status_res.json()
    assert st["users_count"] == 1
    assert st["transactions_count"] == 1
    assert persist_backup.is_file()

    dl_res = await client.get("/api/v1/system/backup/download", headers=headers)
    assert dl_res.status_code == 200
    assert dl_res.content.startswith(b"SQLite format 3\x00")

    restore_res = await client.post(
        "/api/v1/system/backup/restore",
        headers=headers,
        files={"file": ("FinAIOS-Database-Backup.db", dl_res.content, "application/x-sqlite3")},
    )
    assert restore_res.status_code == 200
    assert restore_res.json()["restored"] is True
    assert restore_res.json()["users_count"] == 1




