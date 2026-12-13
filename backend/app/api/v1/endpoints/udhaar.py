import io
import json
from datetime import datetime, timezone
from decimal import Decimal
from typing import List, Optional
from urllib.parse import quote
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.models.user import User
from app.models.udhaar import PaymentProfile, UdhaarEntry

router = APIRouter(tags=["Udhaar & Payment Profile"])


class BankAccountSchema(BaseModel):
    id: Optional[str] = None
    bank_name: str = Field(..., min_length=1, max_length=100)
    account_holder: str = Field(..., min_length=1, max_length=120)
    account_number: str = Field(..., min_length=4, max_length=32)
    ifsc_code: str = Field("", max_length=20)


class CardSchema(BaseModel):
    id: Optional[str] = None
    label: str = Field(..., min_length=1, max_length=80)
    network: str = Field("Visa", max_length=30)
    last4: str = Field(..., min_length=4, max_length=4)
    expiry: str = Field("", max_length=10)
    card_type: str = Field("Debit", max_length=20)


class PaymentProfilePayload(BaseModel):
    upi_id: Optional[str] = Field(None, max_length=120)
    payee_name: Optional[str] = Field(None, max_length=120)
    payment_gmail: Optional[str] = Field(None, max_length=255)
    bank_accounts: List[BankAccountSchema] = []
    cards: List[CardSchema] = []


class UdhaarItemSchema(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    qty: float = Field(1, gt=0)
    rate: float = Field(..., ge=0)
    tax_percent: float = Field(0, ge=0, le=100)


class UdhaarCreateRequest(BaseModel):
    customer_name: str = Field(..., min_length=1, max_length=150)
    customer_phone: str = Field(..., min_length=5, max_length=40)
    customer_email: Optional[str] = Field(None, max_length=255)
    due_date: Optional[str] = Field(None, max_length=20)
    paid_amount: float = Field(0, ge=0)
    notes: Optional[str] = Field(None, max_length=500)
    items: List[UdhaarItemSchema] = Field(..., min_length=1)


class UdhaarPaymentRequest(BaseModel):
    amount: float = Field(..., gt=0)
    method: str = Field("UPI", max_length=40)
    note: Optional[str] = Field(None, max_length=200)


def _safe_json_loads(raw: Optional[str], fallback):
    try:
        return json.loads(raw) if raw else fallback
    except Exception:
        return fallback


def _compute_status(total: float, paid: float, due_date: Optional[str]) -> str:
    remaining = round(total - paid, 2)
    if remaining <= 0.01:
        return "paid"
    if due_date:
        try:
            today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
            if due_date < today_str:
                return "overdue"
        except Exception:
            pass
    if paid > 0:
        return "partial"
    return "pending"


def _serialize_udhaar(entry: UdhaarEntry) -> dict:
    total = float(entry.total_amount or 0)
    paid = float(entry.paid_amount or 0)
    remaining = max(0.0, round(total - paid, 2))
    return {
        "id": entry.id,
        "customer_name": entry.customer_name,
        "customer_phone": entry.customer_phone,
        "customer_email": entry.customer_email,
        "items": _safe_json_loads(entry.items_json, []),
        "payments": _safe_json_loads(entry.payments_json, []),
        "subtotal": float(entry.subtotal or 0),
        "tax_total": float(entry.tax_total or 0),
        "total_amount": total,
        "paid_amount": paid,
        "remaining_amount": remaining,
        "due_date": entry.due_date,
        "notes": entry.notes,
        "status": _compute_status(total, paid, entry.due_date),
        "created_at": entry.created_at.isoformat() if entry.created_at else None,
    }


@router.get("/payment-profile")
async def get_payment_profile(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Return user's own UPI, Gmail, Bank Accounts, and Cards for Udhaar QR receipts."""
    res = await session.execute(select(PaymentProfile).where(PaymentProfile.user_id == current_user.id))
    profile = res.scalar_one_or_none()
    if not profile:
        return {
            "upi_id": "",
            "payee_name": current_user.name or "FinAIOS Merchant",
            "payment_gmail": current_user.email or "",
            "bank_accounts": [],
            "cards": [],
        }
    return {
        "upi_id": profile.upi_id or "",
        "payee_name": profile.payee_name or current_user.name or "FinAIOS Merchant",
        "payment_gmail": profile.payment_gmail or current_user.email or "",
        "bank_accounts": _safe_json_loads(profile.bank_accounts_json, []),
        "cards": _safe_json_loads(profile.cards_json, []),
    }


@router.put("/payment-profile")
async def update_payment_profile(
    payload: PaymentProfilePayload,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Save user's UPI ID, Payment Gmail, Bank Accounts, and Cards."""
    res = await session.execute(select(PaymentProfile).where(PaymentProfile.user_id == current_user.id))
    profile = res.scalar_one_or_none()
    if not profile:
        profile = PaymentProfile(user_id=current_user.id)
        session.add(profile)

    profile.upi_id = (payload.upi_id or "").strip()
    profile.payee_name = (payload.payee_name or current_user.name or "").strip()
    profile.payment_gmail = (payload.payment_gmail or current_user.email or "").strip()
    profile.bank_accounts_json = json.dumps([b.model_dump() for b in payload.bank_accounts])
    profile.cards_json = json.dumps([c.model_dump() for c in payload.cards])
    await session.commit()
    await session.refresh(profile)

    return {
        "upi_id": profile.upi_id or "",
        "payee_name": profile.payee_name or "",
        "payment_gmail": profile.payment_gmail or "",
        "bank_accounts": _safe_json_loads(profile.bank_accounts_json, []),
        "cards": _safe_json_loads(profile.cards_json, []),
    }


@router.get("/udhaar")
async def list_udhaar(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """List all Udhaar Khata entries and summary totals."""
    res = await session.execute(
        select(UdhaarEntry)
        .where(UdhaarEntry.user_id == current_user.id)
        .order_by(UdhaarEntry.created_at.desc())
    )
    entries = [_serialize_udhaar(e) for e in res.scalars().all()]
    total_udhaar = round(sum(e["total_amount"] for e in entries), 2)
    total_paid = round(sum(e["paid_amount"] for e in entries), 2)
    total_remaining = round(sum(e["remaining_amount"] for e in entries), 2)
    overdue_count = sum(1 for e in entries if e["status"] == "overdue")
    return {
        "entries": entries,
        "summary": {
            "total_udhaar": total_udhaar,
            "total_paid": total_paid,
            "total_remaining": total_remaining,
            "overdue_count": overdue_count,
            "count": len(entries),
        },
    }


@router.post("/udhaar", status_code=status.HTTP_201_CREATED)
async def create_udhaar(
    payload: UdhaarCreateRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Create a new itemized Udhaar Khata entry."""
    computed_items = []
    subtotal = 0.0
    tax_total = 0.0
    for item in payload.items:
        base = round(item.qty * item.rate, 2)
        tax_amt = round(base * (item.tax_percent / 100.0), 2)
        line_total = round(base + tax_amt, 2)
        subtotal += base
        tax_total += tax_amt
        computed_items.append(
            {
                "name": item.name.strip(),
                "qty": item.qty,
                "rate": round(item.rate, 2),
                "tax_percent": round(item.tax_percent, 2),
                "tax_amount": tax_amt,
                "line_total": line_total,
            }
        )

    grand_total = round(subtotal + tax_total, 2)
    paid_init = min(round(payload.paid_amount, 2), grand_total)
    payments = []
    if paid_init > 0:
        payments.append(
            {
                "amount": paid_init,
                "method": "Initial Deposit",
                "note": "Paid at creation",
                "date": datetime.now(timezone.utc).isoformat(),
            }
        )

    entry = UdhaarEntry(
        user_id=current_user.id,
        customer_name=payload.customer_name.strip(),
        customer_phone=payload.customer_phone.strip(),
        customer_email=(payload.customer_email or "").strip() or None,
        items_json=json.dumps(computed_items),
        payments_json=json.dumps(payments),
        subtotal=Decimal(str(round(subtotal, 2))),
        tax_total=Decimal(str(round(tax_total, 2))),
        total_amount=Decimal(str(grand_total)),
        paid_amount=Decimal(str(paid_init)),
        due_date=(payload.due_date or "").strip() or None,
        notes=(payload.notes or "").strip() or None,
    )
    session.add(entry)
    await session.flush()
    try:
        from datetime import date as _date
        from app.services.transaction_service import TransactionService
        from app.schemas.transaction import TransactionCreate
        from app.repositories.category_repo import CategoryRepository

        cat_repo = CategoryRepository(session)
        cats = await cat_repo.list_for_user(current_user.id, category_type="expense")
        udhaar_cat = next((c for c in cats if "udhaar" in c.name.lower()), cats[0] if cats else None)
        tx_svc = TransactionService(session)
        item_summary = ", ".join(i.name for i in payload.items[:3])
        await tx_svc.create_transaction(
            user_id=current_user.id,
            data=TransactionCreate(
                type="expense",
                amount=total,
                currency="INR",
                description=f"Udhaar: {payload.customer_name.strip()} ({item_summary})"[:180],
                transaction_date=_date.today(),
                payment_method="Udhaar",
                category_id=udhaar_cat.id if udhaar_cat else None,
                notes="Synced from Udhaar Khata",
            ),
        )
        if paid > Decimal("0.00"):
            inc_cats = await cat_repo.list_for_user(current_user.id, category_type="income")
            rec_cat = next((c for c in inc_cats if "udhaar" in c.name.lower()), inc_cats[0] if inc_cats else None)
            await tx_svc.create_transaction(
                user_id=current_user.id,
                data=TransactionCreate(
                    type="income",
                    amount=paid,
                    currency="INR",
                    description=f"Udhaar Deposit: {payload.customer_name.strip()}"[:180],
                    transaction_date=_date.today(),
                    payment_method="Cash/UPI",
                    category_id=rec_cat.id if rec_cat else None,
                    notes="Synced from Udhaar Khata deposit",
                ),
            )
    except Exception:
        pass
    await session.commit()
    await session.refresh(entry)
    return _serialize_udhaar(entry)


@router.post("/udhaar/{entry_id}/payments")
async def record_udhaar_payment(
    entry_id: str,
    payload: UdhaarPaymentRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Record a deposit/payment toward an Udhaar entry."""
    res = await session.execute(
        select(UdhaarEntry).where(UdhaarEntry.id == entry_id, UdhaarEntry.user_id == current_user.id)
    )
    entry = res.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Udhaar record not found")

    total = float(entry.total_amount or 0)
    current_paid = float(entry.paid_amount or 0)
    new_paid = min(total, round(current_paid + payload.amount, 2))
    added = round(new_paid - current_paid, 2)
    if added <= 0:
        raise HTTPException(status_code=400, detail="Udhaar is already fully settled")

    payments = _safe_json_loads(entry.payments_json, [])
    payments.append(
        {
            "amount": added,
            "method": payload.method,
            "note": payload.note or "",
            "date": datetime.now(timezone.utc).isoformat(),
        }
    )
    entry.paid_amount = Decimal(str(new_paid))
    entry.payments_json = json.dumps(payments)
    try:
        from datetime import date as _date
        from app.services.transaction_service import TransactionService
        from app.schemas.transaction import TransactionCreate
        from app.repositories.category_repo import CategoryRepository

        cat_repo = CategoryRepository(session)
        inc_cats = await cat_repo.list_for_user(current_user.id, category_type="income")
        rec_cat = next((c for c in inc_cats if "udhaar" in c.name.lower()), inc_cats[0] if inc_cats else None)
        tx_svc = TransactionService(session)
        await tx_svc.create_transaction(
            user_id=current_user.id,
            data=TransactionCreate(
                type="income",
                amount=Decimal(str(added)),
                currency="INR",
                description=f"Udhaar Received: {entry.customer_name}"[:180],
                transaction_date=_date.today(),
                payment_method=payload.method or "UPI / Cash",
                category_id=rec_cat.id if rec_cat else None,
                notes="Synced from Udhaar Khata payment",
            ),
        )
    except Exception:
        pass
    await session.commit()
    await session.refresh(entry)
    return _serialize_udhaar(entry)


@router.delete("/udhaar/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_udhaar(
    entry_id: str,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    res = await session.execute(
        select(UdhaarEntry).where(UdhaarEntry.id == entry_id, UdhaarEntry.user_id == current_user.id)
    )
    entry = res.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Udhaar record not found")
    await session.delete(entry)
    await session.commit()


@router.get("/udhaar/{entry_id}/receipt-pdf")
async def download_udhaar_receipt_pdf(
    entry_id: str,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Generate a receipt-style PDF with itemized rate/tax, paid/due totals, and merchant UPI QR code."""
    res = await session.execute(
        select(UdhaarEntry).where(UdhaarEntry.id == entry_id, UdhaarEntry.user_id == current_user.id)
    )
    entry = res.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Udhaar record not found")

    prof_res = await session.execute(select(PaymentProfile).where(PaymentProfile.user_id == current_user.id))
    profile = prof_res.scalar_one_or_none()
    upi_id = (profile.upi_id if profile and profile.upi_id else "") or ""
    payee_name = (profile.payee_name if profile and profile.payee_name else current_user.name or "Merchant")

    data = _serialize_udhaar(entry)

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.graphics.barcode import qr
    from reportlab.graphics.shapes import Drawing

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm)
    styles = getSampleStyleSheet()
    story = [
        Paragraph(f"<b>{payee_name} — Udhaar Receipt &amp; Statement</b>", styles["Title"]),
        Spacer(1, 6),
        Paragraph(
            f"<b>Customer:</b> {data['customer_name']} &nbsp;&nbsp;|&nbsp;&nbsp; "
            f"<b>Phone:</b> {data['customer_phone']} &nbsp;&nbsp;|&nbsp;&nbsp; "
            f"<b>Due Date:</b> {data['due_date'] or 'N/A'}",
            styles["Normal"],
        ),
        Spacer(1, 10),
    ]

    table_rows = [["Item", "Qty", "Rate (INR)", "Tax %", "Total (INR)"]]
    for it in data["items"]:
        table_rows.append(
            [
                str(it.get("name", "")),
                str(it.get("qty", 1)),
                f"{float(it.get('rate', 0)):,.2f}",
                f"{float(it.get('tax_percent', 0)):.1f}%",
                f"{float(it.get('line_total', 0)):,.2f}",
            ]
        )
    table_rows.append(["", "", "", "Subtotal", f"{data['subtotal']:,.2f}"])
    table_rows.append(["", "", "", "Tax", f"{data['tax_total']:,.2f}"])
    table_rows.append(["", "", "", "Total Udhaar", f"{data['total_amount']:,.2f}"])
    table_rows.append(["", "", "", "Paid / Deposited", f"{data['paid_amount']:,.2f}"])
    table_rows.append(["", "", "", "Balance Due", f"{data['remaining_amount']:,.2f}"])

    tbl = Table(table_rows, colWidths=[68 * mm, 18 * mm, 28 * mm, 28 * mm, 32 * mm])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("FONTNAME", (-2, -1), (-1, -1), "Helvetica-Bold"),
                ("BACKGROUND", (-2, -1), (-1, -1), colors.HexColor("#eef2ff")),
            ]
        )
    )
    story.append(tbl)
    story.append(Spacer(1, 14))

    if upi_id and data["remaining_amount"] > 0:
        upi_uri = (
            f"upi://pay?pa={quote(upi_id)}&pn={quote(payee_name)}"
            f"&am={data['remaining_amount']:.2f}&cu=INR&tn={quote('Udhaar Receipt ' + data['customer_name'])}"
        )
        qr_widget = qr.QrCodeWidget(upi_uri)
        bounds = qr_widget.getBounds()
        w = bounds[2] - bounds[0]
        h = bounds[3] - bounds[1]
        d = Drawing(110, 110, transform=[110.0 / w, 0, 0, 110.0 / h, 0, 0])
        d.add(qr_widget)
        story.append(Paragraph(f"<b>Scan QR to Pay Balance via UPI ({upi_id}):</b>", styles["Normal"]))
        story.append(Spacer(1, 6))
        story.append(d)
    elif not upi_id:
        story.append(Paragraph("Tip: Add your UPI ID in Payment Profile to embed a live payment QR code.", styles["Italic"]))

    doc.build(story)
    pdf_bytes = buf.getvalue()
    buf.close()
    safe_name = "".join(c if c.isalnum() else "_" for c in data["customer_name"])[:30]
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="udhaar_receipt_{safe_name}.pdf"'},
    )
