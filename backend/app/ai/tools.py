from typing import List, Dict, Any, Optional
from datetime import date, datetime, timezone
import json
from decimal import Decimal
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, func, desc
from sqlalchemy.orm import selectinload

from app.models.transaction import Transaction
from app.models.invoice import Invoice
from app.models.customer import Customer
from app.models.vendor import Vendor
from app.models.payment import Payment
from app.models.udhaar import UdhaarEntry
from app.repositories.transaction_repo import TransactionRepository
from app.repositories.invoice_repo import InvoiceRepository
from app.repositories.customer_repo import CustomerRepository
from app.repositories.vendor_repo import VendorRepository
from app.repositories.payment_repo import PaymentRepository
from app.repositories.category_repo import CategoryRepository
from app.repositories.preference_repo import PreferenceRepository
from app.services.transaction_service import TransactionService
from app.schemas.transaction import TransactionCreate
from app.utils.money import (
    money_decimal,
    calculate_net_cashflow,
    calculate_percentage_change,
    format_currency_inr,
)

# OpenAI Tool Specifications
FINANCIAL_TOOLS_SCHEMA = [
    {
        "type": "function",
        "function": {
            "name": "get_total_income",
            "description": "Calculates total income for the authenticated user within an optional date range.",
            "parameters": {
                "type": "object",
                "properties": {
                    "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "end_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "currency": {"type": "string", "default": "INR"}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_total_expenses",
            "description": "Calculates total expenses for the authenticated user within an optional date range.",
            "parameters": {
                "type": "object",
                "properties": {
                    "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "end_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "currency": {"type": "string", "default": "INR"}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_balance",
            "description": "Calculates current net balance (total income minus total expenses) and operating liquidity.",
            "parameters": {
                "type": "object",
                "properties": {
                    "currency": {"type": "string", "default": "INR"}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_transactions",
            "description": "Retrieves the user's latest or filtered financial transactions.",
            "parameters": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "default": 5, "description": "Number of transactions to return"},
                    "transaction_type": {"type": "string", "enum": ["income", "expense", "all"], "default": "all"},
                    "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "end_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "category": {"type": "string", "description": "Filter by category name"},
                    "currency": {"type": "string", "default": "INR"}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_expenses_by_category",
            "description": "Returns expense breakdown grouped by category with amounts and percentages.",
            "parameters": {
                "type": "object",
                "properties": {
                    "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "end_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "currency": {"type": "string", "default": "INR"}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_largest_expenses",
            "description": "Finds the largest expense transactions for the user within a period.",
            "parameters": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "default": 5},
                    "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "end_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "currency": {"type": "string", "default": "INR"}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_monthly_summary",
            "description": "Returns monthly income, expense, and net cash flow trends for the past months.",
            "parameters": {
                "type": "object",
                "properties": {
                    "months": {"type": "integer", "default": 6},
                    "currency": {"type": "string", "default": "INR"}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "compare_periods",
            "description": "Compares income or expense between current period and previous period.",
            "parameters": {
                "type": "object",
                "properties": {
                    "current_start": {"type": "string", "description": "YYYY-MM-DD"},
                    "current_end": {"type": "string", "description": "YYYY-MM-DD"},
                    "previous_start": {"type": "string", "description": "YYYY-MM-DD"},
                    "previous_end": {"type": "string", "description": "YYYY-MM-DD"},
                    "type": {"type": "string", "enum": ["income", "expense"]},
                    "currency": {"type": "string", "default": "INR"}
                },
                "required": ["current_start", "current_end", "previous_start", "previous_end"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_customers",
            "description": "Retrieves the list of registered corporate clients and their accounts receivable balance.",
            "parameters": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "default": 10}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_vendors",
            "description": "Retrieves the list of registered vendors and expense partners.",
            "parameters": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "default": 10}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_invoices",
            "description": "Lists customer invoices, optionally filtered by status (Draft, Sent, Paid, Partial, Overdue).",
            "parameters": {
                "type": "object",
                "properties": {
                    "status": {"type": "string", "enum": ["All", "Draft", "Sent", "Paid", "Partial", "Overdue"]},
                    "limit": {"type": "integer", "default": 10}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_overdue_invoices",
            "description": "Returns all invoices that are currently past their due date and have unpaid balance.",
            "parameters": {"type": "object", "properties": {}}
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_payment_summaries",
            "description": "Summarizes all recorded customer payments received across invoices.",
            "parameters": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "default": 10}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_financial_summary",
            "description": "Provides total income, total expenses, net cash flow, and outstanding balances.",
            "parameters": {
                "type": "object",
                "properties": {
                    "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "end_date": {"type": "string", "description": "YYYY-MM-DD"},
                    "currency": {"type": "string", "default": "INR"}
                }
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "record_transaction",
            "description": "Records a new income or expense entry into the user's live ledger immediately when requested via text or voice.",
            "parameters": {
                "type": "object",
                "properties": {
                    "type": {"type": "string", "enum": ["income", "expense"], "description": "Transaction direction"},
                    "amount": {"type": "number", "description": "Positive numeric amount"},
                    "description": {"type": "string", "description": "Short clear description of the income or expense"},
                    "category_name": {"type": "string", "description": "Best matching category name (e.g. Food, Travel, Consulting, Sales)"},
                    "transaction_date": {"type": "string", "description": "YYYY-MM-DD, defaults to today"},
                    "payment_method": {"type": "string", "default": "upi"},
                    "currency": {"type": "string", "default": "INR"}
                },
                "required": ["type", "amount", "description"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "record_udhaar",
            "description": "Records a new Udhaar Khata (customer credit) entry immediately when requested via text or voice.",
            "parameters": {
                "type": "object",
                "properties": {
                    "customer_name": {"type": "string", "description": "Customer full name"},
                    "customer_phone": {"type": "string", "description": "Customer phone number (or 'N/A' if not given)"},
                    "customer_email": {"type": "string", "description": "Optional customer email"},
                    "item_name": {"type": "string", "description": "Item or reason for udhaar"},
                    "amount": {"type": "number", "description": "Total udhaar amount"},
                    "paid_amount": {"type": "number", "default": 0, "description": "Initial deposit paid"},
                    "due_date": {"type": "string", "description": "Optional YYYY-MM-DD due date"},
                    "notes": {"type": "string", "description": "Optional notes"}
                },
                "required": ["customer_name", "item_name", "amount"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "update_udhaar",
            "description": "Edits an existing Udhaar person/entry or records a payment/deposit against their Udhaar account.",
            "parameters": {
                "type": "object",
                "properties": {
                    "customer_name": {"type": "string", "description": "Customer name to match"},
                    "udhaar_id": {"type": "string", "description": "Optional exact Udhaar entry ID"},
                    "add_payment": {"type": "number", "description": "Optional payment/deposit amount received from this customer"},
                    "customer_phone": {"type": "string", "description": "Updated phone number"},
                    "customer_email": {"type": "string", "description": "Updated email"},
                    "due_date": {"type": "string", "description": "Updated YYYY-MM-DD due date"},
                    "notes": {"type": "string", "description": "Updated notes"}
                },
                "required": ["customer_name"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "update_transaction",
            "description": "Edits an existing income or expense transaction in the SQL ledger.",
            "parameters": {
                "type": "object",
                "properties": {
                    "transaction_id": {"type": "string", "description": "Optional transaction ID (if omitted, updates the latest matching transaction)"},
                    "match_description": {"type": "string", "description": "Description keyword to find the latest transaction to edit"},
                    "amount": {"type": "number", "description": "New amount"},
                    "description": {"type": "string", "description": "New description"},
                    "type": {"type": "string", "enum": ["income", "expense"], "description": "New transaction type"}
                }
            }
        }
    }
]


class FinancialToolExecutor:
    def __init__(self, session: AsyncSession, user_id: str, input_channel: str = "text"):
        self.session = session
        self.user_id = user_id
        self.input_channel = input_channel
        self.tx_repo = TransactionRepository(session)
        self.inv_repo = InvoiceRepository(session)
        self.cust_repo = CustomerRepository(session)
        self.vend_repo = VendorRepository(session)
        self.pay_repo = PaymentRepository(session)
        self.cat_repo = CategoryRepository(session)
        self.pref_repo = PreferenceRepository(session)

    async def _find_or_create_category(self, name: str, tx_type: str):
        try:
            cats = await self.cat_repo.list_for_user(self.user_id, category_type=tx_type)
        except Exception:
            cats = []
        if not cats:
            return None
        target = name.strip().lower()
        for c in cats:
            if target in (c.name or "").lower():
                return c
        return cats[0]

    async def execute_tool(self, tool_name: str, args: Dict[str, Any]) -> Dict[str, Any]:
        """
        Safely executes approved financial tool strictly scoped to authenticated user_id.
        All financial arithmetic strictly uses Decimal.
        """
        def parse_d(d_str):
            if not d_str:
                return None
            try:
                return date.fromisoformat(d_str)
            except Exception:
                return None

        currency = args.get("currency", "INR").upper()

        if tool_name == "get_total_income":
            s = parse_d(args.get("start_date"))
            e = parse_d(args.get("end_date"))
            tot = await self.tx_repo.get_total_sum(self.user_id, "income", s, e, currency)
            return {
                "currency": currency,
                "total_income": str(tot),
                "formatted_income": format_currency_inr(tot),
                "start_date": str(s) if s else None,
                "end_date": str(e) if e else None
            }

        elif tool_name == "get_total_expenses":
            s = parse_d(args.get("start_date"))
            e = parse_d(args.get("end_date"))
            tot = await self.tx_repo.get_total_sum(self.user_id, "expense", s, e, currency)
            return {
                "currency": currency,
                "total_expenses": str(tot),
                "formatted_expenses": format_currency_inr(tot),
                "start_date": str(s) if s else None,
                "end_date": str(e) if e else None
            }

        elif tool_name == "get_balance":
            inc = await self.tx_repo.get_total_sum(self.user_id, "income", None, None, currency)
            exp = await self.tx_repo.get_total_sum(self.user_id, "expense", None, None, currency)
            bal = inc - exp
            return {
                "currency": currency,
                "total_income": str(inc),
                "total_expenses": str(exp),
                "net_balance": str(bal),
                "formatted_balance": format_currency_inr(bal)
            }

        elif tool_name == "get_transactions":
            s = parse_d(args.get("start_date"))
            e = parse_d(args.get("end_date"))
            limit = int(args.get("limit", 5))
            tx_type = args.get("transaction_type", "all").lower()
            if tx_type == "all":
                tx_type = None

            items, total = await self.tx_repo.list_paginated(
                user_id=self.user_id,
                tx_type=tx_type,
                start_date=s,
                end_date=e,
                page=1,
                page_size=min(limit, 50)
            )
            return {
                "total_matched": total,
                "count": len(items),
                "transactions": [
                    {
                        "id": t.id,
                        "date": str(t.transaction_date),
                        "type": t.type.value if hasattr(t.type, "value") else str(t.type),
                        "description": t.description,
                        "category": t.category.name if t.category else "General",
                        "amount": str(t.amount),
                        "formatted_amount": format_currency_inr(t.amount),
                        "payment_method": t.payment_method.value if hasattr(t.payment_method, "value") else str(t.payment_method)
                    }
                    for t in items
                ]
            }

        elif tool_name == "get_expenses_by_category":
            s = parse_d(args.get("start_date"))
            e = parse_d(args.get("end_date"))
            breakdown = await self.tx_repo.get_breakdown_by_category(self.user_id, "expense", s, e, currency)
            return {
                "currency": currency,
                "categories": [
                    {
                        "category": b["category_name"],
                        "amount": str(b["amount"]),
                        "formatted": format_currency_inr(b["amount"]),
                        "percentage": str(b["percentage"]) + "%"
                    }
                    for b in breakdown
                ]
            }

        elif tool_name == "get_largest_expenses":
            s = parse_d(args.get("start_date"))
            e = parse_d(args.get("end_date"))
            limit = int(args.get("limit", 5))
            largest = await self.tx_repo.get_largest_expenses(self.user_id, s, e, limit, currency)
            return {
                "currency": currency,
                "expenses": [
                    {
                        "description": item.description,
                        "amount": str(item.amount),
                        "formatted": format_currency_inr(item.amount),
                        "date": str(item.transaction_date),
                        "category": item.category.name if item.category else "Uncategorized"
                    }
                    for item in largest
                ]
            }

        elif tool_name == "get_monthly_summary":
            months_count = int(args.get("months", 6))
            monthly_data = await self.tx_repo.get_monthly_cashflow_data(self.user_id, months=months_count)
            return {
                "currency": currency,
                "months": [
                    {
                        "month": m["month"],
                        "income": str(m["income"]),
                        "formatted_income": format_currency_inr(m["income"]),
                        "expenses": str(m["expenses"]),
                        "formatted_expenses": format_currency_inr(m["expenses"]),
                        "net_flow": str(m["net_flow"]),
                        "formatted_net_flow": format_currency_inr(m["net_flow"])
                    }
                    for m in monthly_data
                ]
            }

        elif tool_name == "get_customers":
            limit = int(args.get("limit", 10))
            custs, total = await self.cust_repo.list_paginated(user_id=self.user_id, page=1, page_size=limit)
            return {
                "total_customers": total,
                "customers": [
                    {
                        "id": c.id,
                        "name": c.name,
                        "email": c.email,
                        "phone": c.phone or "-"
                    }
                    for c in custs
                ]
            }

        elif tool_name == "get_vendors":
            limit = int(args.get("limit", 10))
            vends, total = await self.vend_repo.list_paginated(user_id=self.user_id, page=1, page_size=limit)
            return {
                "total_vendors": total,
                "vendors": [
                    {
                        "id": v.id,
                        "name": v.name,
                        "contact_person": v.contact_person or "-",
                        "category": v.category or "-"
                    }
                    for v in vends
                ]
            }

        elif tool_name == "get_invoices":
            st = args.get("status", "All")
            filter_status = None if st == "All" else st
            limit = int(args.get("limit", 10))
            invs, total = await self.inv_repo.list_paginated(
                user_id=self.user_id,
                status=filter_status,
                page=1,
                page_size=limit
            )
            return {
                "total_invoices": total,
                "invoices": [
                    {
                        "invoice_number": inv.invoice_number,
                        "customer": inv.customer.name if inv.customer else "-",
                        "issue_date": str(inv.issue_date),
                        "due_date": str(inv.due_date),
                        "total_amount": str(inv.total_amount),
                        "formatted_total": format_currency_inr(inv.total_amount),
                        "balance_due": str(inv.balance_due),
                        "formatted_balance": format_currency_inr(inv.balance_due),
                        "status": inv.status.value if hasattr(inv.status, "value") else str(inv.status)
                    }
                    for inv in invs
                ]
            }

        elif tool_name == "get_overdue_invoices":
            today = date.today()
            stmt = (
                select(Invoice)
                .options(selectinload(Invoice.customer))
                .where(
                    Invoice.user_id == self.user_id,
                    Invoice.due_date < today,
                    Invoice.balance_due > Decimal("0.00"),
                    Invoice.status != "Cancelled"
                )
            )
            res = await self.session.execute(stmt)
            overdue_list = list(res.scalars().all())
            return {
                "count": len(overdue_list),
                "invoices": [
                    {
                        "invoice_number": inv.invoice_number,
                        "customer": inv.customer.name if inv.customer else "-",
                        "balance_due": str(inv.balance_due),
                        "formatted_balance": format_currency_inr(inv.balance_due),
                        "due_date": str(inv.due_date)
                    }
                    for inv in overdue_list
                ]
            }

        elif tool_name == "get_payment_summaries":
            limit = int(args.get("limit", 10))
            payments, total = await self.pay_repo.list_paginated(user_id=self.user_id, page=1, page_size=limit)
            return {
                "total_payments_count": total,
                "payments": [
                    {
                        "id": p.id,
                        "invoice_id": p.invoice_id,
                        "payment_date": str(p.payment_date),
                        "amount": str(p.amount),
                        "formatted_amount": format_currency_inr(p.amount),
                        "payment_method": p.payment_method.value if hasattr(p.payment_method, "value") else str(p.payment_method),
                        "reference_number": p.reference_number or "-"
                    }
                    for p in payments
                ]
            }

        elif tool_name == "get_financial_summary":
            s = parse_d(args.get("start_date"))
            e = parse_d(args.get("end_date"))
            inc = await self.tx_repo.get_total_sum(self.user_id, "income", s, e, currency)
            exp = await self.tx_repo.get_total_sum(self.user_id, "expense", s, e, currency)
            net = calculate_net_cashflow(inc, exp)
            return {
                "currency": currency,
                "total_income": str(inc),
                "formatted_income": format_currency_inr(inc),
                "total_expenses": str(exp),
                "formatted_expenses": format_currency_inr(exp),
                "net_cashflow": str(net),
                "formatted_net_cashflow": format_currency_inr(net),
                "start_date": str(s) if s else None,
                "end_date": str(e) if e else None
            }

        elif tool_name == "compare_periods":
            c_s = parse_d(args.get("current_start"))
            c_e = parse_d(args.get("current_end"))
            p_s = parse_d(args.get("previous_start"))
            p_e = parse_d(args.get("previous_end"))
            tx_type = args.get("type", "expense")

            cur_tot = await self.tx_repo.get_total_sum(self.user_id, tx_type, c_s, c_e, currency)
            prev_tot = await self.tx_repo.get_total_sum(self.user_id, tx_type, p_s, p_e, currency)
            pct = calculate_percentage_change(cur_tot, prev_tot)
            return {
                "type": tx_type,
                "currency": currency,
                "current_amount": str(cur_tot),
                "formatted_current": format_currency_inr(cur_tot),
                "previous_amount": str(prev_tot),
                "formatted_previous": format_currency_inr(prev_tot),
                "percentage_change": str(pct) + "%"
            }

        elif tool_name == "record_transaction":
            tx_type = "income" if str(args.get("type", "expense")).lower() == "income" else "expense"
            try:
                amt = money_decimal(args.get("amount", 0))
            except Exception:
                amt = Decimal("0.00")
            if amt <= Decimal("0.00"):
                return {"recorded": False, "error": "Amount must be greater than zero."}

            desc_text = str(args.get("description") or f"AI {tx_type.capitalize()} Entry").strip()[:240]
            tx_date = parse_d(args.get("transaction_date")) or date.today()
            method_raw = str(args.get("payment_method") or "upi").strip().lower()
            if method_raw not in {"bank_transfer", "card", "corporate_card", "upi", "cash", "stripe", "wire_transfer", "cheque", "other"}:
                method_raw = "upi"

            cats = await self.cat_repo.list_for_user(self.user_id, category_type=tx_type)
            wanted_cat = str(args.get("category_name") or "").strip().lower()
            chosen_cat = None
            if wanted_cat and cats:
                for c in cats:
                    if wanted_cat in c.name.lower() or c.name.lower() in wanted_cat:
                        chosen_cat = c
                        break
            if not chosen_cat and cats:
                chosen_cat = cats[0]

            tx_service = TransactionService(self.session)
            created = await tx_service.create_transaction(
                user_id=self.user_id,
                data=TransactionCreate(
                    type=tx_type,
                    amount=amt,
                    currency=currency,
                    description=desc_text,
                    transaction_date=tx_date,
                    payment_method=method_raw,
                    category_id=chosen_cat.id if chosen_cat else None,
                    notes=f"Recorded automatically via FinAIOS Copilot ({self.input_channel})",
                ),
            )
            inc = await self.tx_repo.get_total_sum(self.user_id, "income", None, None, currency)
            exp = await self.tx_repo.get_total_sum(self.user_id, "expense", None, None, currency)
            bal = inc - exp
            return {
                "recorded": True,
                "transaction_id": created.id,
                "type": tx_type,
                "amount": str(created.amount),
                "formatted_amount": format_currency_inr(created.amount),
                "description": created.description,
                "category": chosen_cat.name if chosen_cat else "General",
                "date": str(created.transaction_date),
                "formatted_new_balance": format_currency_inr(bal),
            }

        elif tool_name == "record_udhaar":
            try:
                amt = money_decimal(args.get("amount", 0))
            except Exception:
                amt = Decimal("0.00")
            if amt <= Decimal("0.00"):
                return {"recorded": False, "error": "Udhaar amount must be greater than zero."}

            try:
                paid_amt = min(amt, money_decimal(args.get("paid_amount", 0)))
            except Exception:
                paid_amt = Decimal("0.00")

            cust_name = str(args.get("customer_name") or "Customer").strip()[:140]
            cust_phone = str(args.get("customer_phone") or "N/A").strip()[:40]
            cust_email = str(args.get("customer_email") or "").strip()[:140] or None
            item_name = str(args.get("item_name") or "Udhaar Item").strip()[:140]
            due_date = str(args.get("due_date") or "").strip()[:20] or None
            notes_text = str(args.get("notes") or f"Added via FinAIOS Copilot ({self.input_channel})").strip()[:400]

            # Reuse existing person's contact details if they already have an Udhaar account
            existing_person = (
                await self.session.execute(
                    select(UdhaarEntry)
                    .where(
                        UdhaarEntry.user_id == self.user_id,
                        func.lower(UdhaarEntry.customer_name) == cust_name.lower(),
                    )
                    .order_by(desc(UdhaarEntry.created_at))
                    .limit(1)
                )
            ).scalar_one_or_none()
            if existing_person:
                if (not cust_phone or cust_phone == "N/A") and existing_person.customer_phone and existing_person.customer_phone != "N/A":
                    cust_phone = existing_person.customer_phone
                if not cust_email and existing_person.customer_email:
                    cust_email = existing_person.customer_email

            items = [{
                "name": item_name,
                "qty": 1,
                "rate": float(amt),
                "tax_percent": 0.0,
                "tax_amount": 0.0,
                "line_total": float(amt),
            }]
            payments = []
            if paid_amt > Decimal("0.00"):
                payments.append({
                    "amount": float(paid_amt),
                    "method": "Initial Deposit",
                    "note": f"Recorded via FinAIOS Copilot ({self.input_channel})",
                    "date": datetime.now(timezone.utc).isoformat(),
                })

            entry = UdhaarEntry(
                user_id=self.user_id,
                customer_name=cust_name,
                customer_phone=cust_phone,
                customer_email=cust_email,
                items_json=json.dumps(items),
                payments_json=json.dumps(payments),
                subtotal=amt,
                tax_total=Decimal("0.00"),
                total_amount=amt,
                paid_amount=paid_amt,
                due_date=due_date,
                notes=notes_text,
            )
            self.session.add(entry)
            await self.session.flush()

            # Sync Udhaar into Expenses/Dashboard ledger
            tx_service = TransactionService(self.session)
            udhaar_cat = await self._find_or_create_category("Udhaar", "expense")
            await tx_service.create_transaction(
                user_id=self.user_id,
                data=TransactionCreate(
                    type="expense",
                    amount=amt,
                    currency="INR",
                    description=f"Udhaar: {cust_name} ({item_name})",
                    transaction_date=date.today(),
                    payment_method="Udhaar",
                    category_id=udhaar_cat.id if udhaar_cat else None,
                    notes=f"Synced from Udhaar Khata ({self.input_channel})",
                ),
            )
            if paid_amt > Decimal("0.00"):
                rec_cat = await self._find_or_create_category("Udhaar Recovery", "income")
                await tx_service.create_transaction(
                    user_id=self.user_id,
                    data=TransactionCreate(
                        type="income",
                        amount=paid_amt,
                        currency="INR",
                        description=f"Udhaar Deposit: {cust_name}",
                        transaction_date=date.today(),
                        payment_method="Cash/UPI",
                        category_id=rec_cat.id if rec_cat else None,
                        notes="Synced from Udhaar Khata initial deposit",
                    ),
                )
            remaining = max(Decimal("0.00"), amt - paid_amt)
            return {
                "recorded": True,
                "is_new_person": existing_person is None,
                "udhaar_id": entry.id,
                "customer_name": cust_name,
                "customer_phone": cust_phone,
                "item_name": item_name,
                "formatted_amount": format_currency_inr(amt),
                "formatted_remaining": format_currency_inr(remaining),
                "due_date": due_date,
            }

        elif tool_name == "update_udhaar":
            uid = str(args.get("udhaar_id") or "").strip()
            cust_name = str(args.get("customer_name") or "").strip()
            stmt = select(UdhaarEntry).where(UdhaarEntry.user_id == self.user_id)
            if uid:
                stmt = stmt.where(UdhaarEntry.id == uid)
            elif cust_name:
                stmt = stmt.where(func.lower(UdhaarEntry.customer_name) == cust_name.lower())
            stmt = stmt.order_by(desc(UdhaarEntry.created_at)).limit(1)
            entry = (await self.session.execute(stmt)).scalar_one_or_none()
            if not entry:
                return {"updated": False, "error": f"No Udhaar entry found for '{cust_name or uid}'."}

            if args.get("customer_phone"):
                entry.customer_phone = str(args["customer_phone"]).strip()[:40]
            if args.get("customer_email"):
                entry.customer_email = str(args["customer_email"]).strip()[:140]
            if args.get("due_date"):
                entry.due_date = str(args["due_date"]).strip()[:20]
            if args.get("notes"):
                entry.notes = str(args["notes"]).strip()[:400]

            add_pay = Decimal("0.00")
            if args.get("add_payment") is not None:
                try:
                    add_pay = max(Decimal("0.00"), money_decimal(args["add_payment"]))
                except Exception:
                    add_pay = Decimal("0.00")
            if add_pay > Decimal("0.00"):
                try:
                    payments = json.loads(entry.payments_json or "[]")
                except Exception:
                    payments = []
                payments.append({
                    "amount": float(add_pay),
                    "method": "Copilot Update",
                    "note": f"Updated via FinAIOS Copilot ({self.input_channel})",
                    "date": datetime.now(timezone.utc).isoformat(),
                })
                entry.payments_json = json.dumps(payments)
                entry.paid_amount = min(entry.total_amount, money_decimal(entry.paid_amount) + add_pay)
                tx_service = TransactionService(self.session)
                rec_cat = await self._find_or_create_category("Udhaar Recovery", "income")
                await tx_service.create_transaction(
                    user_id=self.user_id,
                    data=TransactionCreate(
                        type="income",
                        amount=add_pay,
                        currency="INR",
                        description=f"Udhaar Received: {entry.customer_name}",
                        transaction_date=date.today(),
                        payment_method="UPI / Cash",
                        category_id=rec_cat.id if rec_cat else None,
                        notes="Synced from Udhaar payment",
                    ),
                )

            await self.session.flush()
            remaining = max(Decimal("0.00"), money_decimal(entry.total_amount) - money_decimal(entry.paid_amount))
            return {
                "updated": True,
                "udhaar_id": entry.id,
                "customer_name": entry.customer_name,
                "customer_phone": entry.customer_phone,
                "formatted_paid": format_currency_inr(entry.paid_amount),
                "formatted_remaining": format_currency_inr(remaining),
            }

        elif tool_name == "update_transaction":
            tid = str(args.get("transaction_id") or "").strip()
            match_desc = str(args.get("match_description") or "").strip()
            stmt = select(Transaction).where(
                Transaction.user_id == self.user_id,
                Transaction.is_deleted == False,
            )
            if tid:
                stmt = stmt.where(Transaction.id == tid)
            elif match_desc:
                stmt = stmt.where(func.lower(Transaction.description).contains(match_desc.lower()))
            stmt = stmt.order_by(desc(Transaction.created_at)).limit(1)
            tx = (await self.session.execute(stmt)).scalar_one_or_none()
            if not tx:
                return {"updated": False, "error": "Matching transaction not found."}

            if args.get("amount") is not None:
                try:
                    new_amt = money_decimal(args["amount"])
                    if new_amt > Decimal("0.00"):
                        tx.amount = new_amt
                except Exception:
                    pass
            if args.get("description"):
                tx.description = str(args["description"]).strip()[:200]
            if args.get("type") in ("income", "expense"):
                tx.type = args["type"]
            await self.session.flush()
            return {
                "updated": True,
                "transaction_id": tx.id,
                "type": tx.type,
                "formatted_amount": format_currency_inr(tx.amount),
                "description": tx.description,
            }

        return {"error": f"Unknown tool: {tool_name}"}
