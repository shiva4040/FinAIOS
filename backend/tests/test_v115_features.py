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
