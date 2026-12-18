import calendar
from datetime import date, timedelta
import difflib
import re
from typing import Iterable, Optional, Tuple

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
    "finai", "finaios", "finance", "financial", "money", "balance", "cash", "cashflow",
    "cash flow", "income", "revenue", "earn", "earned", "earning", "salary", "profit",
    "expense", "expenses", "spend", "spends", "spent", "spending", "cost", "burn",
    "transaction", "transactions", "ledger", "entry", "entries", "payment",
    "payments", "paid", "unpaid", "invoice", "invoices", "billing", "bill",
    "receivable", "receivables", "overdue", "due", "customer", "customers",
    "client", "clients", "vendor", "vendors", "supplier", "suppliers",
    "category", "categories", "report", "reports", "summary", "summarize",
    "runway", "margin", "net", "tax", "gst", "csv", "import",
    "export", "budget", "month", "year", "week", "today", "yesterday",
    "quarter", "compare", "comparison", "largest", "biggest", "top", "total",
    "consulting", "retainer", "project", "account", "wallet", "bank",
    "pro", "gold", "premium", "plan", "plans", "subscription", "upgrade",
    "token", "tokens", "api", "key", "gemini", "openai", "voice", "mic",
    "update", "updater", "version", "notification", "notifications",
    "feature", "features", "help", "currency", "inr", "usd", "shiva",
    "add", "added", "record", "recorded", "log", "logged", "book", "save",
    "receive", "received", "bought", "buy", "purchase", "purchased", "pay",
    # Hinglish / conversational financial terms often spoken via voice
    "kharcha", "karch", "kharch", "paisa", "paise", "kamai", "udhar", "udhaar", "hisab", "baki", "baaki",
    "rupay", "rupaye", "rupee", "rupees", "kitna", "kitne", "aaj", "kal", "parso", "maine", "mila", "mile", "dala", "dal",
    "le gaya", "liya", "diya", "kharida", "paani",
    # Devanagari Hindi voice transcription keywords
    "खर्च", "खर्चा", "आय", "कमाई", "उधार", "बाकी", "रुपये", "रुपए", "पैसे", "पैसा",
    "आज", "कल", "परसों", "जोड़", "जोड", "डाल", "ले गया", "लिया", "दिया", "मिला",
    "हिसाब", "लेनदेन", "बैलेंस", "पानी", "सेव", "हाँ", "हां", "नहीं", "ठीक",
    "बदल", "एडिट", "अपडेट", "हटा", "डिलीट", "खाता", "बिल", "इनवॉइस", "नंबर", "तारीख", "डेट",
    "edit", "update", "change", "delete", "remove", "modify", "ledger", "khata",
}

GREETING_WORDS = {
    "hello", "hi", "hii", "hiii", "helo", "hey", "heyy", "hola", "yo",
    "greetings", "good morning", "good evening", "good afternoon", "namaste",
    "how are you", "whats up", "what's up", "thanks", "thank you", "thx", "ty",
}

IDENTITY_HINTS = {
    "introduce", "introduction", "yourself", "urself", "who are you",
    "what are you", "about you", "tell me about yourself", "what can you do",
    "how can you help", "your capabilities", "your name", "assistant", "copilot",
    "chatbot", "guide", "how to use",
}

FOLLOWUP_HINTS = {
    "why", "more", "details", "detail", "explain", "breakdown", "break down",
    "elaborate", "list", "show", "yes", "ok", "okay", "how", "what", "when",
    "which", "total", "all", "again", "please", "pls",
    "हाँ", "हां", "जी", "ठीक", "कर दो", "सेव", "नहीं", "haan", "ha", "kar do", "kardo",
}

FUZZY_DOMAIN_VOCAB = tuple(
    sorted(
        {
            w
            for w in (
                set(FINAI_DOMAIN_KEYWORDS)
                | {"hello", "greetings", "namaste", "thanks", "introduce", "yourself", "assistant", "copilot", "chatbot"}
                | set(MONTH_NAMES.keys())
            )
            if " " not in w and len(w) >= 4
        }
    )
)


def tokenize_clean(query: str) -> list[str]:
    return re.findall(r"[a-z0-9\u0900-\u097F']+", (query or "").lower())


def fuzzy_contains(tokens: Iterable[str], targets: Iterable[str], cutoff: float = 0.74) -> bool:
    token_list = list(tokens)
    target_set = set(targets)
    if any(t in target_set for t in token_list):
        return True
    for tok in token_list:
        if len(tok) < 4:
            continue
        if difflib.get_close_matches(tok, target_set, n=1, cutoff=cutoff):
            return True
    return False


def is_greeting_query(query: str) -> bool:
    clean = re.sub(r"[^a-z0-9'\s]", " ", (query or "").lower()).strip()
    clean = re.sub(r"\s+", " ", clean)
    if not clean:
        return False
    if clean in GREETING_WORDS:
        return True
    words = clean.split()
    if len(words) <= 4 and any(words[0] == g for g in GREETING_WORDS if " " not in g):
        return True
    if any(clean.startswith(g) for g in GREETING_WORDS if " " in g):
        return True
    return len(words) <= 2 and fuzzy_contains(words, {"hello", "greetings", "namaste", "thanks"}, cutoff=0.75)


def is_assistant_identity_query(query: str) -> bool:
    q = re.sub(r"[^a-z0-9'\s]", " ", (query or "").lower()).strip()
    if any(h in q for h in IDENTITY_HINTS):
        return True
    tokens = tokenize_clean(q)
    return fuzzy_contains(tokens, {"introduce", "introduction", "yourself", "capabilities", "copilot"}, cutoff=0.72)


def is_project_attribution_query(query: str) -> bool:
    """Detects questions explicitly asking who built, coded, or created FinAIOS."""
    q = (query or "").lower().strip()
    if "who is shiva" in q or "about shiva" in q:
        return True
    attribution_patterns = (
        r"\bwho\b.{0,30}\b(cod(?:e|ed)|buil(?:d|t)|develop(?:ed)?|creat(?:e|ed)|mad(?:e)|mak(?:e|er)|author|own(?:s|er)?|provid(?:e|ed))\b",
        r"\b(coder|builder|developer|creator|maker|author)\b.{0,20}\b(of|for)?\s*(finai|finaios|this|app|chatbot|assistant|ai)?\b",
        r"\bcredits\b",
    )
    return any(re.search(pat, q) for pat in attribution_patterns)


def is_in_finai_domain(query: str, has_prior_context: bool = False) -> bool:
    """
    Returns True if the message relates to FinAI project info, assistant intro,
    financial data (even with typos/voice phrasing), greetings, or chat follow-ups.
    """
    q = (query or "").lower().strip()
    if not q:
        return False

    if is_greeting_query(q) or is_assistant_identity_query(q) or is_project_attribution_query(q):
        return True

    # Multi-word keyword & substring check
    if any(kw in q for kw in FINAI_DOMAIN_KEYWORDS):
        return True
    if any(re.search(rf"\b{m}\b", q) for m in MONTH_NAMES):
        return True

    # Typo-tolerant token fuzzy matching so misspellings like "totl expnse" or "balnce" pass to Gemini
    tokens = tokenize_clean(q)
    if fuzzy_contains(tokens, FUZZY_DOMAIN_VOCAB, cutoff=0.72):
        return True

    # Any message containing numbers, currency symbols, or non-ASCII (Hindi/Indic/global scripts) passes to Gemini
    if re.search(r"[\d₹$€£]|[^\x00-\x7F]", q):
        return True

    # Allow contextual follow-ups inside an existing conversation
    if has_prior_context and len(tokens) <= 40:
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
