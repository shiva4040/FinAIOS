import hmac
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import decode_access_token
from app.db.database import check_db_connected
from app.db.session import get_db
from app.models.invoice import Invoice
from app.models.preference import UserPreference
from app.models.token import RefreshToken
from app.models.transaction import Transaction
from app.models.user import User

router = APIRouter(prefix="/admin", tags=["Developer Admin"])
_optional_bearer = HTTPBearer(auto_error=False)


def _allowed_admin_emails() -> set[str]:
    raw = str(settings.ADMIN_EMAILS or "")
    emails = {part.strip().lower() for part in raw.split(",") if part.strip()}
    emails.add("shiva19503@gmail.com")
    return emails


async def require_developer_admin(
    request: Request,
    x_admin_key: Optional[str] = Header(None, alias="X-Admin-Key"),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_optional_bearer),
    session: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    configured_secret = (settings.ADMIN_SECRET_KEY or "").strip()
    if configured_secret and x_admin_key and hmac.compare_digest(x_admin_key.strip(), configured_secret):
        return {"mode": "admin_key", "email": "developer@finaios.in"}

    if credentials and credentials.credentials:
        try:
            payload = decode_access_token(credentials.credentials)
        except Exception:
            payload = None
        if payload and payload.get("type") == "access" and payload.get("sub"):
            res = await session.execute(select(User).where(User.id == payload["sub"]))
            user = res.scalars().first()
            if user and user.is_active:
                email_lower = (user.email or "").strip().lower()
                local_part = email_lower.split("@", 1)[0]
                if email_lower in _allowed_admin_emails() or local_part in {"shiva19503"}:
                    return {"mode": "developer_user", "email": user.email, "user_id": user.id}

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Restricted developer administration endpoint.",
    )


@router.get("/overview")
async def get_admin_overview(
    admin_actor: Dict[str, Any] = Depends(require_developer_admin),
    session: AsyncSession = Depends(get_db),
):
    """
    Developer-only live telemetry across Render PostgreSQL / SQLite:
    lists registered accounts, currently active logged-in sessions, last login timestamps,
    auth providers (Google / Email), and activity counts.
    """
    now = datetime.now(timezone.utc)
    day_ago = now - timedelta(hours=24)

    db_connected = await check_db_connected()
    db_url = str(settings.DATABASE_URL or "")
    db_engine = "PostgreSQL (Render Cloud)" if "postgres" in db_url.lower() else "SQLite"

    users_res = await session.execute(select(User).order_by(desc(User.last_login_at), desc(User.created_at)))
    users = list(users_res.scalars().all())

    pref_res = await session.execute(select(UserPreference))
    prefs_by_user = {p.user_id: p for p in pref_res.scalars().all()}

    tx_counts_res = await session.execute(
        select(Transaction.user_id, func.count(Transaction.id))
        .where(Transaction.is_deleted == False)
        .group_by(Transaction.user_id)
    )
    tx_counts = {row[0]: int(row[1]) for row in tx_counts_res.all()}

    inv_counts_res = await session.execute(
        select(Invoice.user_id, func.count(Invoice.id)).group_by(Invoice.user_id)
    )
    inv_counts = {row[0]: int(row[1]) for row in inv_counts_res.all()}

    token_res = await session.execute(
        select(RefreshToken).where(RefreshToken.is_revoked == False).order_by(desc(RefreshToken.created_at))
    )
    active_tokens_by_user: Dict[str, List[RefreshToken]] = {}
    total_active_sessions = 0
    for tok in token_res.scalars().all():
        exp = tok.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp > now:
            active_tokens_by_user.setdefault(tok.user_id, []).append(tok)
            total_active_sessions += 1

    logins_24h = 0
    logged_in_users_now = 0
    user_rows = []
    for u in users:
        u_tokens = active_tokens_by_user.get(u.id, [])
        is_online = len(u_tokens) > 0
        if is_online:
            logged_in_users_now += 1
        last_login = u.last_login_at
        if last_login and last_login.tzinfo is None:
            last_login = last_login.replace(tzinfo=timezone.utc)
        if last_login and last_login >= day_ago:
            logins_24h += 1

        pref = prefs_by_user.get(u.id)
        user_rows.append(
            {
                "id": u.id,
                "name": u.name,
                "email": u.email,
                "avatar_url": u.avatar_url,
                "auth_provider": getattr(u, "auth_provider", "email") or "email",
                "plan_tier": getattr(pref, "plan_tier", "basic") if pref else "basic",
                "is_active": u.is_active,
                "is_verified": u.is_verified,
                "is_currently_logged_in": is_online,
                "active_sessions": len(u_tokens),
                "last_login_at": last_login.isoformat() if last_login else None,
                "last_login_ip": getattr(u, "last_login_ip", None),
                "transactions_count": tx_counts.get(u.id, 0),
                "invoices_count": inv_counts.get(u.id, 0),
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
        )

    return {
        "authorized_as": admin_actor["email"],
        "database_engine": db_engine,
        "database_connected": db_connected,
        "generated_at": now.isoformat(),
        "summary": {
            "total_users": len(users),
            "currently_logged_in_users": logged_in_users_now,
            "active_sessions": total_active_sessions,
            "logins_last_24h": logins_24h,
            "google_users": sum(1 for r in user_rows if r["auth_provider"] == "google"),
            "total_transactions": sum(tx_counts.values()),
            "total_invoices": sum(inv_counts.values()),
        },
        "users": user_rows,
    }
