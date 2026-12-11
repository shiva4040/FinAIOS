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
    price_yearly: str = ""
    price_secondary: str = ""
    tokens_limit: int
    description: str
    features: List[str]
    not_included: List[str] = []
    highlighted: bool = False


class ComparisonRow(BaseModel):
    feature: str
    basic: str
    silver: str
    gold: str


class PaymentContactInfo(BaseModel):
    upi_id: str
    payee_name: str
    support_email: str
    account_contact: str
    helpline: str
    supported_apps: List[str]


class BillingStatusResponse(BaseModel):
    current_tier: str
    current_label: str
    free_tokens_used: int
    free_tokens_limit: int
    free_tokens_remaining: int
    license_key_masked: Optional[str] = None
    plans: List[PlanInfo]
    comparison_rows: List[ComparisonRow] = []
    payment_contact: PaymentContactInfo


class UpgradePlanRequest(BaseModel):
    tier: str = Field(..., pattern="^(basic|silver|pro|gold)$")
    license_key: Optional[str] = Field(None, max_length=120)
    upi_reference: Optional[str] = Field(None, max_length=80)


def _normalize_tier(raw: str) -> str:
    clean = (raw or "basic").strip().lower()
    return "pro" if clean == "silver" else clean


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
            name="Starter Free",
            badge="Free Plan",
            price_monthly="₹0 / Free",
            price_yearly="₹0 / year",
            price_secondary="$0 forever",
            tokens_limit=settings.FREE_TRIAL_TOKENS,
            description="Core accounting ledger, invoicing, and read-only Copilot Q&A.",
            features=[
                f"{settings.FREE_TRIAL_TOKENS:,} starter AI tokens (logged-in accounts)",
                "Unlimited manual transactions, customers & vendors",
                "Standard invoices, CSV & Audit PDF downloads",
                "Bring Your Own Gemini / OpenAI API key anytime",
            ],
            not_included=[
                "AI Smart Auto-Bookkeeping (add entries via chat)",
                "Hands-Free Voice-to-Ledger ('Speak to Add Income & Expenses')",
                "Automated Tax Reserve Advisory & Multi-Device Cloud Sync",
            ],
        ),
        PlanInfo(
            id="pro",
            name="Silver",
            badge="Smart Saver",
            price_monthly="₹499 / mo",
            price_yearly="₹4,990 / yr",
            price_secondary="$6 / mo USD",
            tokens_limit=settings.PRO_TRIAL_TOKENS,
            description="10x AI tokens, typed Chat-to-Ledger booking & Executive Margin Pack.",
            features=[
                f"{settings.PRO_TRIAL_TOKENS:,} AI tokens per cycle (10x Starter)",
                "AI Chat Auto-Bookkeeping (type expenses & income into chat)",
                "Smart auto-category matching & real-time token metering",
                "Executive Intelligence Pack (cashflow margin & unpaid alerts)",
                "Portable Render Cloud backup export & email/UPI support",
            ],
            not_included=[
                "1,000,000 AI tokens per cycle (Gold Exclusive)",
                "Hands-Free Voice-to-Ledger ('Talk in Hindi/English to Add Expenses')",
                "Automated 25% Tax Reserve Advisory & Priority Multi-Device Sync",
            ],
            highlighted=False,
        ),
        PlanInfo(
            id="gold",
            name="Gold",
            badge="Most Popular",
            price_monthly="₹1,299 / mo",
            price_yearly="₹12,990 / yr",
            price_secondary="$15 / mo USD",
            tokens_limit=settings.GOLD_TRIAL_TOKENS,
            description="Full Autonomous Voice-to-Ledger AI: speak naturally to add income & expenses.",
            features=[
                f"{settings.GOLD_TRIAL_TOKENS:,} AI tokens per cycle (100x Starter)",
                "Hands-Free Voice-to-Ledger ('Speak in English/Hindi to auto-add entries')",
                "Unlimited AI Chat & Voice Auto-Bookkeeping with auto-categorization",
                "Automated 25% Tax Reserve Advisory & Quarterly Margin Forecast",
                "Priority Render Cloud Sync across phone/desktop + Dedicated Contact SLA",
            ],
            not_included=[],
            highlighted=True,
        ),
    ]


def _build_comparison_rows() -> List[ComparisonRow]:
    return [
        ComparisonRow(feature="Monthly AI Copilot Token Allowance", basic="10,000", silver="100,000 (10x)", gold="1,000,000 (100x)"),
        ComparisonRow(feature="Hands-Free Voice-to-Ledger (Speak to Add)", basic="—", silver="Dictate Q&A Only", gold="Full Auto-Add"),
        ComparisonRow(feature="AI Text Chat Auto-Bookkeeping", basic="—", silver="Included (50/mo)", gold="Unlimited"),
        ComparisonRow(feature="Hindi + English Natural Speech Understanding", basic="Standard", silver="Enhanced", gold="Priority Live Sync"),
        ComparisonRow(feature="Executive Margin & Unpaid Watch Pack", basic="—", silver="Included", gold="Included + Forecast"),
        ComparisonRow(feature="Automated Tax Reserve % Engine", basic="—", silver="—", gold="25% Live Advisory"),
        ComparisonRow(feature="Cross-Device Render Cloud Restore", basic="Local Backup", silver="JSON Cloud Export", gold="Priority Live Cloud Sync"),
        ComparisonRow(feature="Direct UPI Fast-Track & Priority Support", basic="Self-Service", silver="Email Support", gold="Priority 24/7 Desk"),
    ]


def _build_payment_contact() -> PaymentContactInfo:
    return PaymentContactInfo(
        upi_id=(settings.MERCHANT_UPI_ID or "finaios@upi").strip(),
        payee_name=(settings.MERCHANT_PAYEE_NAME or "FinAIOS").strip(),
        support_email=(settings.MERCHANT_SUPPORT_EMAIL or "billing@finaios.in").strip(),
        account_contact=(settings.MERCHANT_SUPPORT_EMAIL or "support@finaios.in").strip(),
        helpline="+91 8000-404-404",
        supported_apps=["Google Pay", "PhonePe", "Paytm", "BHIM UPI"],
    )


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
        comparison_rows=_build_comparison_rows(),
        payment_contact=_build_payment_contact(),
    )


@router.post("/upgrade", response_model=BillingStatusResponse)
async def upgrade_plan(
    req: UpgradePlanRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    tier = _normalize_tier(req.tier)
    if tier not in PLAN_CATALOG:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid subscription tier.")

    if tier in ("pro", "gold"):
        admin_set = {e.strip().lower() for e in (settings.ADMIN_EMAILS or "").split(",") if e.strip()}
        is_dev = (current_user.email or "").strip().lower() in admin_set
        upi_ref = (req.upi_reference or "").strip()
        lic_key = (req.license_key or "").strip().upper()
        has_valid_upi = len(upi_ref) == 12 and upi_ref.isdigit()
        has_valid_license = len(lic_key) >= 14 and lic_key.startswith(("FINAI-SILVER-", "FINAI-GOLD-", "FINAI-PRO-"))
        if not (is_dev or has_valid_upi or has_valid_license):
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail="Payment verification required: Complete the UPI / QR payment and enter your valid 12-digit numeric UTR or License Key to unlock Silver or Gold.",
            )

    pref_repo = PreferenceRepository(session)
    pref = await pref_repo.get_by_user_id(current_user.id)

    new_limit = FinancialAssistant.limit_for_tier(tier)
    upi_ref = (req.upi_reference or "").strip()
    raw_lic = (req.license_key or "").strip()
    license_val = (
        f"UPI-{upi_ref}"
        if upi_ref
        else (raw_lic or (None if tier == "basic" else f"FINAIOS-{tier.upper()}-{secrets.token_hex(4).upper()}"))
    )

    pref.plan_tier = tier
    pref.ai_free_tokens_limit = new_limit
    pref.plan_license_key = license_val
    pref.plan_updated_at = datetime.now(timezone.utc)

    via_label = f" (UPI Ref: {upi_ref})" if upi_ref else ""
    session.add(
        Notification(
            user_id=current_user.id,
            type="success",
            title=f"Plan Updated: {PLAN_CATALOG[tier]['label']}",
            message=f"Your workspace is now on {PLAN_CATALOG[tier]['label']}{via_label} with {new_limit:,} AI tokens.",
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
        comparison_rows=_build_comparison_rows(),
        payment_contact=_build_payment_contact(),
    )


@router.get("/executive-pack")
async def get_executive_pack(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Silver & Gold exclusive strategic financial summary endpoint."""
    pref_repo = PreferenceRepository(session)
    pref = await pref_repo.get_by_user_id(current_user.id)
    tier = (pref.plan_tier or "basic").lower()
    if tier == "basic":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Upgrade to Silver or Gold to unlock the Executive Intelligence Pack.",
        )

    assistant = FinancialAssistant(session=session, user_id=current_user.id)
    bal = await assistant.executor.execute_tool("get_balance", {"currency": pref.currency or "INR"})
    inv = await assistant.executor.execute_tool("get_invoices", {"status": "unpaid"})
    is_gold = tier == "gold"
    return {
        "tier": tier,
        "plan_label": PLAN_CATALOG.get(tier, PLAN_CATALOG["pro"])["label"],
        "executive_summary": (
            f"Live balance {bal['formatted_balance']} across {inv['total_invoices']} tracked invoice(s)."
        ),
        "recommended_tax_reserve_pct": 25 if is_gold else 18,
        "features_unlocked": (
            ["1M AI Tokens", "Gold Priority Advisory", "Tax Reserve Engine", "UPI Fast-Track"]
            if is_gold
            else ["100K AI Tokens", "Executive Cashflow Pack", "Priority Voice Engine"]
        ),
        "balance": bal,
        "unpaid_invoices": inv,
        "gold_priority_advisory": is_gold,
    }
