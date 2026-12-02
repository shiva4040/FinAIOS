from datetime import datetime, timezone
import secrets
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.models.user import User
from app.models.notification import Notification
from app.repositories.preference_repo import PreferenceRepository
from app.ai.assistant import FinancialAssistant, PLAN_CATALOG

router = APIRouter(prefix="/billing", tags=["Plans & Subscriptions"])


class PlanInfo(BaseModel):
    id: str
    name: str
    badge: str
    price_monthly: str
    tokens_limit: int
    description: str
    features: List[str]
    highlighted: bool = False


class BillingStatusResponse(BaseModel):
    current_tier: str
    current_label: str
    free_tokens_used: int
    free_tokens_limit: int
    free_tokens_remaining: int
    license_key_masked: Optional[str] = None
    plans: List[PlanInfo]


class UpgradePlanRequest(BaseModel):
    tier: str = Field(..., pattern="^(basic|pro|gold)$")
    license_key: Optional[str] = Field(None, max_length=120)


def _mask_license(key: Optional[str]) -> Optional[str]:
    if not key:
        return None
    clean = key.strip()
    if len(clean) <= 8:
        return "****"
    return f"{clean[:6]}••••{clean[-4:]}"


def _build_plans_list() -> List[PlanInfo]:
    return [
        PlanInfo(
            id="basic",
            name="Basic",
            badge="Starter",
            price_monthly="Free",
            tokens_limit=settings.FREE_TRIAL_TOKENS,
            description="Essential private financial ledger, invoicing, and starter AI tokens.",
            features=[
                f"{settings.FREE_TRIAL_TOKENS:,} starter AI tokens included",
                "Unlimited local transactions, customers & vendors",
                "Standard invoices, CSV & PDF reports",
                "Bring Your Own Gemini / OpenAI API key anytime",
            ],
        ),
        PlanInfo(
            id="pro",
            name="Pro",
            badge="Most Popular",
            price_monthly="$12 / mo",
            tokens_limit=settings.PRO_TRIAL_TOKENS,
            description="Expanded AI token capacity and executive multi-ledger intelligence.",
            features=[
                f"{settings.PRO_TRIAL_TOKENS:,} starter AI tokens (10x Basic)",
                "Pro Executive Insights & Cashflow Pack unlocked",
                "Priority AI tool-calling analytics & forecasting",
                "Unlimited personal BYOK API usage + auto-updates",
            ],
            highlighted=True,
        ),
        PlanInfo(
            id="gold",
            name="Gold Premium",
            badge="Enterprise",
            price_monthly="$29 / mo",
            tokens_limit=settings.GOLD_TRIAL_TOKENS,
            description="Maximum enterprise AI allocation, priority features, and full suite access.",
            features=[
                f"{settings.GOLD_TRIAL_TOKENS:,} AI tokens (100x Basic)",
                "Gold Executive Intelligence & Tax Reserve Advisories",
                "Early access to cross-platform OS releases",
                "Dedicated multi-device backup & priority updates",
            ],
        ),
    ]


@router.get("/plans", response_model=BillingStatusResponse)
async def get_plans_status(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    pref_repo = PreferenceRepository(session)
    pref = await pref_repo.get_by_user_id(current_user.id)
    tier = (pref.plan_tier or "basic").lower()
    if tier not in PLAN_CATALOG:
        tier = "basic"
    _, _, used, limit, remaining, _ = FinancialAssistant.compute_trial_state(pref)
    return BillingStatusResponse(
        current_tier=tier,
        current_label=PLAN_CATALOG[tier]["label"],
        free_tokens_used=used,
        free_tokens_limit=limit,
        free_tokens_remaining=remaining,
        license_key_masked=_mask_license(pref.plan_license_key),
        plans=_build_plans_list(),
    )


@router.post("/upgrade", response_model=BillingStatusResponse)
async def upgrade_plan(
    req: UpgradePlanRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    tier = req.tier.lower()
    if tier not in PLAN_CATALOG:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid subscription tier.")

    pref_repo = PreferenceRepository(session)
    pref = await pref_repo.get_by_user_id(current_user.id)

    new_limit = FinancialAssistant.limit_for_tier(tier)
    license_val = (req.license_key or "").strip() or (
        None if tier == "basic" else f"FINAIOS-{tier.upper()}-{secrets.token_hex(4).upper()}"
    )

    pref.plan_tier = tier
    pref.ai_free_tokens_limit = new_limit
    pref.plan_license_key = license_val
    pref.plan_updated_at = datetime.now(timezone.utc)

    session.add(
        Notification(
            user_id=current_user.id,
            type="success",
            title=f"Plan Updated: {PLAN_CATALOG[tier]['label']}",
            message=f"Your workspace is now on {PLAN_CATALOG[tier]['label']} with {new_limit:,} AI tokens.",
        )
    )
    await session.commit()

    _, _, used, limit, remaining, _ = FinancialAssistant.compute_trial_state(pref)
    return BillingStatusResponse(
        current_tier=tier,
        current_label=PLAN_CATALOG[tier]["label"],
        free_tokens_used=used,
        free_tokens_limit=limit,
        free_tokens_remaining=remaining,
        license_key_masked=_mask_license(pref.plan_license_key),
        plans=_build_plans_list(),
    )


@router.get("/executive-pack")
async def get_executive_pack(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Pro & Gold Premium exclusive strategic financial summary endpoint."""
    pref_repo = PreferenceRepository(session)
    pref = await pref_repo.get_by_user_id(current_user.id)
    tier = (pref.plan_tier or "basic").lower()
    if tier == "basic":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Upgrade to Pro or Gold Premium to unlock the Executive Intelligence Pack.",
        )

    assistant = FinancialAssistant(session=session, user_id=current_user.id)
    bal = await assistant.executor.execute_tool("get_balance", {"currency": pref.currency or "INR"})
    inv = await assistant.executor.execute_tool("get_invoices", {"status": "unpaid"})
    return {
        "tier": tier,
        "plan_label": PLAN_CATALOG.get(tier, PLAN_CATALOG["pro"])["label"],
        "balance": bal,
        "unpaid_invoices": inv,
        "gold_priority_advisory": tier == "gold",
    }
