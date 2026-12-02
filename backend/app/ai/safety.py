import re
from datetime import date, timedelta
from typing import Optional, Tuple
import calendar

MONTH_NAMES = {
    "january": 1, "jan": 1,
    "february": 2, "feb": 2,
    "march": 3, "mar": 3,
    "april": 4, "apr": 4,
    "may": 5,
    "june": 6, "jun": 6,
    "july": 7, "jul": 7,
    "august": 8, "aug": 8,
    "september": 9, "sep": 9, "sept": 9,
    "october": 10, "oct": 10,
    "november": 11, "nov": 11,
    "december": 12, "dec": 12,
}

FINAI_DOMAIN_KEYWORDS = {
    "finai", "finance", "financial", "money", "balance", "cash", "cashflow",
    "cash flow", "income", "revenue", "earn", "earned", "earning", "salary",
    "expense", "expenses", "spend", "spent", "spending", "cost", "burn",
    "transaction", "transactions", "ledger", "entry", "entries", "payment",
    "payments", "paid", "unpaid", "invoice", "invoices", "billing", "bill",
    "receivable", "receivables", "overdue", "due", "customer", "customers",
    "client", "clients", "vendor", "vendors", "supplier", "suppliers",
    "category", "categories", "report", "reports", "summary", "summarize",
    "runway", "profit", "margin", "net", "tax", "gst", "csv", "import",
    "export", "budget", "month", "year", "week", "today", "yesterday",
    "quarter", "compare", "comparison", "largest", "biggest", "top",
    "consulting", "retainer", "project", "owner", "coder", "builder",
    "developer", "creator", "author", "provider", "shiva", "satyam",
    "chaurasia", "feature", "features", "help", "currency", "inr", "usd",
}

GREETING_WORDS = {
    "hello", "hi", "hey", "greetings", "good morning", "good evening",
    "good afternoon", "namaste",
}

FOLLOWUP_HINTS = {
    "why", "more", "details", "detail", "explain", "breakdown", "break down",
    "elaborate", "list", "show", "yes", "ok", "okay", "how",
}


def is_project_attribution_query(query: str) -> bool:
    """Detects questions asking who owns, coded, built, or provided FinAI."""
    q = query.lower().strip()
    attribution_nouns = (
        "owner", "own", "owns", "coder", "code", "coded", "builder", "build",
        "built", "developer", "develop", "developed", "creator", "create",
        "created", "maker", "made", "author", "provider", "provide", "provided",
        "who is satyam", "who is shiva", "satyam", "chaurasia", "credits",
    )
    return any(term in q for term in attribution_nouns)


def is_in_finai_domain(query: str, has_prior_context: bool = False) -> bool:
    """
    Returns True if the message relates to FinAI project info, financial data,
    greetings, or (when continuing an active chat) short follow-up prompts.
    """
    q = query.lower().strip()
    if not q:
        return False

    if q in GREETING_WORDS or any(q.startswith(g + " ") for g in GREETING_WORDS):
        return True

    if is_project_attribution_query(q):
        return True

    # Check domain keywords or month names
    if any(kw in q for kw in FINAI_DOMAIN_KEYWORDS):
        return True
    if any(re.search(rf"\b{m}\b", q) for m in MONTH_NAMES):
        return True

    # Allow brief contextual follow-ups inside an existing FinAI conversation
    if has_prior_context and len(q.split()) <= 5 and any(h in q for h in FOLLOWUP_HINTS):
        return True

    return False


def parse_natural_date_range(query: str, ref_date: Optional[date] = None) -> Tuple[Optional[date], Optional[date]]:
    """
    Parses natural language date expressions from user query.
    Returns (start_date, end_date).
    """
    now = ref_date or date.today()
    q = query.lower()

    if "today" in q:
        return now, now

    if "yesterday" in q:
        y = now - timedelta(days=1)
        return y, y

    if "this week" in q:
        start = now - timedelta(days=now.weekday())
        return start, now

    if "last week" in q:
        start = now - timedelta(days=now.weekday() + 7)
        end = start + timedelta(days=6)
        return start, end

    if "this month" in q:
        start = date(now.year, now.month, 1)
        return start, now

    if "last month" in q:
        if now.month == 1:
            y = now.year - 1
            m = 12
        else:
            y = now.year
            m = now.month - 1
        _, last_d = calendar.monthrange(y, m)
        return date(y, m, 1), date(y, m, last_d)

    if "this year" in q:
        return date(now.year, 1, 1), now

    if "last year" in q:
        y = now.year - 1
        return date(y, 1, 1), date(y, 12, 31)

    # Check for Month Name (e.g., "September 2026" or "September")
    for name, month_num in MONTH_NAMES.items():
        # Match word boundary
        pattern = rf"\b{name}\b(?:\s+(\d{{4}}))?"
        match = re.search(pattern, q)
        if match:
            year_val = int(match.group(1)) if match.group(1) else now.year
            _, last_d = calendar.monthrange(year_val, month_num)
            return date(year_val, month_num, 1), date(year_val, month_num, last_d)

    return None, None
