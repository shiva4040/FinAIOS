import pytest
from httpx import AsyncClient

from app.ai.assistant import FinancialAssistant
from app.core.config import settings


@pytest.mark.asyncio
async def test_permissions_policy_allows_mic(client: AsyncClient):
    res = await client.get("/health")
    assert res.status_code == 200
    assert "microphone=(self)" in res.headers.get("permissions-policy", "")


def test_gemini_lite_model_alias_and_candidates():
    assert settings.GEMINI_MODEL == "gemini-2.5-flash-lite"
    candidates = FinancialAssistant.gemini_candidate_models("gemini-3.5-flash-lite")
    assert candidates[0] == "gemini-2.5-flash-lite"
    assert "gemini-2.5-flash" in candidates
    assert "gemini-3.8-flash" in candidates


@pytest.mark.asyncio
async def test_auth_providers_and_login_tracking(client: AsyncClient):
    prov = await client.get("/api/v1/auth/providers")
    assert prov.status_code == 200
    assert "google_enabled" in prov.json()

    reg = await client.post(
        "/api/v1/auth/register",
        json={"name": "Normal User", "email": "normaluser@finaios.in", "password": "StrongPassword1!"},
    )
    assert reg.status_code == 201
    token = reg.json()["tokens"]["access_token"]

    # Normal users must be forbidden from developer admin overview
    admin_denied = await client.get("/api/v1/admin/overview", headers={"Authorization": f"Bearer {token}"})
    assert admin_denied.status_code == 403

    # Normal user cannot unlock Silver/Gold without UPI UTR or License Key
    blocked_up = await client.post(
        "/api/v1/billing/upgrade",
        json={"tier": "gold"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert blocked_up.status_code == 402


@pytest.mark.asyncio
async def test_developer_admin_access_and_cloud_sync(client: AsyncClient):
    dev_reg = await client.post(
        "/api/v1/auth/register",
        json={"name": "Shiva Dev", "email": "shiva19503@gmail.com", "password": "DevPassword1!"},
    )
    assert dev_reg.status_code == 201
    dev_token = dev_reg.json()["tokens"]["access_token"]

    # Authorized developer account can inspect active users & Render/SQLite metrics
    overview = await client.get("/api/v1/admin/overview", headers={"Authorization": f"Bearer {dev_token}"})
    assert overview.status_code == 200
    body = overview.json()
    assert body["summary"]["total_users"] >= 1
    assert any(u["email"] == "shiva19503@gmail.com" and u["is_currently_logged_in"] for u in body["users"])

    # Upgrade to Gold and verify AI auto-bookkeeping writes real income into ledger + updates average_monthly
    up = await client.post(
        "/api/v1/billing/upgrade",
        json={"tier": "gold"},
        headers={"Authorization": f"Bearer {dev_token}"},
    )
    assert up.status_code == 200
    assert up.json()["current_tier"] == "gold"

    chat_res = await client.post(
        "/api/v1/assistant/chat",
        json={"message": "Add 2500 income for consulting today", "currency": "INR"},
        headers={"Authorization": f"Bearer {dev_token}"},
    )
    assert chat_res.status_code == 200
    assert "2,500" in chat_res.json()["message"]

    inc_sum = await client.get("/api/v1/income/summary?currency=INR", headers={"Authorization": f"Bearer {dev_token}"})
    assert inc_sum.status_code == 200
    assert float(inc_sum.json()["total"]) >= 2500.0
    assert float(inc_sum.json()["average_monthly"]) > 0

    # Export portable JSON snapshot and verify restore endpoint works cleanly
    snap = await client.get("/api/v1/system/cloud-sync/export", headers={"Authorization": f"Bearer {dev_token}"})
    assert snap.status_code == 200
    snap_json = snap.json()
    assert snap_json["schema"] == "finaios.account.snapshot.v1"
    assert len(snap_json["transactions"]) >= 1

    imp = await client.post(
        "/api/v1/system/cloud-sync/import",
        json=snap_json,
        headers={"Authorization": f"Bearer {dev_token}"},
    )
    assert imp.status_code == 200
    assert imp.json()["restored"] is True

    # Live update download progress endpoint returns tracked state
    from app.api.v1.endpoints import system as system_ep

    system_ep._set_install_state(
        status="downloading",
        progress=48,
        downloaded_bytes=18_874_368,
        total_bytes=39_359_942,
        target_version="1.1.5",
        asset_name="FinAIOS-Windows-x64.exe",
        message="Downloading FinAIOS v1.1.5: 18.0 MB / 37.5 MB (48%)",
    )
    upd_status = await client.get("/api/v1/system/updates/status", headers={"Authorization": f"Bearer {dev_token}"})
    assert upd_status.status_code == 200
    assert upd_status.json()["status"] == "downloading"
    assert upd_status.json()["progress"] == 48
    system_ep._set_install_state(status="idle", progress=0, downloaded_bytes=0, total_bytes=0, error=None)


@pytest.mark.asyncio
async def test_admin_password_gate_subscription_and_otp_reset(client: AsyncClient, monkeypatch):
    dev_reg = await client.post(
        "/api/v1/auth/register",
        json={"name": "Shiva Admin", "email": "shiva19503@gmail.com", "password": "AdminPass123!"},
    )
    assert dev_reg.status_code == 201
    dev_token = dev_reg.json()["tokens"]["access_token"]
    dev_id = dev_reg.json()["user"]["id"]

    # Wrong password rejected
    bad_verify = await client.post(
        "/api/v1/admin/verify",
        json={"password": "WrongPassword!"},
        headers={"Authorization": f"Bearer {dev_token}"},
    )
    assert bad_verify.status_code == 401

    # Valid account password accepted
    ok_verify = await client.post(
        "/api/v1/admin/verify",
        json={"password": "AdminPass123!"},
        headers={"Authorization": f"Bearer {dev_token}"},
    )
    assert ok_verify.status_code == 200
    assert ok_verify.json()["verified"] is True

    # Admin can activate Gold & reset credits for any user
    sub_res = await client.post(
        f"/api/v1/admin/users/{dev_id}/subscription",
        json={"plan_tier": "gold", "reset_credits": True},
        headers={"Authorization": f"Bearer {dev_token}"},
    )
    assert sub_res.status_code == 200
    assert sub_res.json()["plan_tier"] == "gold"
    assert sub_res.json()["ai_credits_used"] == 0

    # Forgot password -> 6-digit OTP -> verify OTP -> reset password -> login with new password
    captured = {}

    async def fake_send_otp(to_email: str, otp_code: str, expires_minutes: int) -> bool:
        captured["otp"] = otp_code
        return True

    monkeypatch.setattr("app.api.v1.endpoints.auth.send_password_reset_otp_email", fake_send_otp)

    fg = await client.post("/api/v1/auth/forgot-password", json={"email": "shiva19503@gmail.com"})
    assert fg.status_code == 200
    assert len(captured["otp"]) == 6 and captured["otp"].isdigit()

    ver = await client.post(
        "/api/v1/auth/verify-reset-otp",
        json={"email": "shiva19503@gmail.com", "otp": captured["otp"]},
    )
    assert ver.status_code == 200

    rst = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": captured["otp"], "new_password": "NewStrongPass99!"},
    )
    assert rst.status_code == 200

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": "shiva19503@gmail.com", "password": "NewStrongPass99!"},
    )
    assert login_res.status_code == 200
