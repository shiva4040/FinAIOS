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
