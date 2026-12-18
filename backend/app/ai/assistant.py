import base64
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone, date
from decimal import Decimal
import json
import ssl
import certifi
import httpx
from sqlalchemy.ext.asyncio import AsyncSession
from openai import AsyncOpenAI

from app.core.config import settings
from app.core.logging import logger
from app.core.secret_box import decrypt_secret, is_placeholder_key, mask_secret
from app.models.conversation import AIConversation
from app.repositories.conversation_repo import ConversationRepository
from app.repositories.preference_repo import PreferenceRepository
from app.ai.prompts import (
    SYSTEM_FINANCIAL_ASSISTANT_PROMPT,
    PROJECT_ATTRIBUTION_TEXT,
    OFF_TOPIC_REFUSAL_TEXT,
)
from app.ai.tools import FINANCIAL_TOOLS_SCHEMA, FinancialToolExecutor
from app.ai.safety import (
    parse_natural_date_range,
    is_project_attribution_query,
    is_in_finai_domain,
    is_greeting_query,
    is_assistant_identity_query,
    tokenize_clean,
    fuzzy_contains,
)
from app.schemas.ai import ChatResponse
from app.utils.money import format_currency_inr


PLAN_CATALOG = {
    "basic": {"label": "Starter Free", "multiplier": 1},
    "pro": {"label": "Silver", "multiplier": 10},
    "gold": {"label": "Gold", "multiplier": 100},
}


class FinancialAssistant:
    GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"

    def __init__(self, session: AsyncSession, user_id: str, input_channel: str = "text"):
        self.session = session
        self.user_id = user_id
        self.input_channel = input_channel
        self.repo = ConversationRepository(session)
        self.pref_repo = PreferenceRepository(session)
        self.executor = FinancialToolExecutor(session, user_id, input_channel=input_channel)
        self.client: Optional[AsyncOpenAI] = None
        self.model_name: Optional[str] = None
        self.last_transcription_tokens: int = 0
        self.active_provider: str = "local"
        self.key_source: str = "none"
        self.free_tokens_used: int = 0
        self.free_tokens_limit: int = max(0, int(settings.FREE_TRIAL_TOKENS))
        self.free_tokens_remaining: int = max(0, int(settings.FREE_TRIAL_TOKENS))
        self.trial_exhausted: bool = False
        self.plan_tier: str = "basic"
        self.plan_label: str = "Basic"

    @classmethod
    def resolve_runtime_from_values(
        cls,
        raw_api_key: Optional[str],
        preferred_provider: str = "auto",
        custom_model: Optional[str] = None,
        fallback_to_env: bool = True,
    ) -> tuple[Optional[AsyncOpenAI], str, Optional[str], str, Optional[str]]:
        """
        Resolves (client, active_provider, model_name, source, raw_key_used).
        Shared helper for chat execution, /config inspection, and live key verification.
        """
        key = None if is_placeholder_key(raw_api_key) else raw_api_key.strip()
        source = "user" if key else "none"
        env_provider: Optional[str] = None

        if not key and fallback_to_env:
            env_gemini = None if is_placeholder_key(settings.GEMINI_API_KEY) else settings.GEMINI_API_KEY.strip()
            env_openai = None if is_placeholder_key(settings.OPENAI_API_KEY) else settings.OPENAI_API_KEY.strip()
            if preferred_provider == "openai" and env_openai:
                key = env_openai
                source = "environment"
                env_provider = "openai"
            elif preferred_provider == "gemini" and env_gemini:
                key = env_gemini
                source = "environment"
                env_provider = "gemini"
            elif env_gemini:
                key = env_gemini
                source = "environment"
                env_provider = "gemini"
            elif env_openai:
                key = env_openai
                source = "environment"
                env_provider = "openai"

        if not key:
            return None, "local", None, "none", None

        use_gemini = (
            preferred_provider == "gemini"
            or env_provider == "gemini"
            or (preferred_provider == "auto" and (key.startswith("AIza") or key.startswith("AQ.")))
        )
        if use_gemini:
            raw_m = (custom_model or "").strip()
            alias_map = {
                "": settings.GEMINI_MODEL,
                "gemini-lite": "gemini-2.5-flash-lite",
                "gemini lite": "gemini-2.5-flash-lite",
                "flash-lite": "gemini-2.5-flash-lite",
                "gemini-3.5-flash-lite": "gemini-2.5-flash-lite",
                "gemini-2.0-flash": "gemini-2.5-flash-lite",
                "gemini-2.0-flash-lite": "gemini-2.5-flash-lite",
                "gemini-1.5-flash": "gemini-2.5-flash-lite",
            }
            model = alias_map.get(raw_m.lower(), raw_m) or "gemini-2.5-flash-lite"
            ssl_ctx = ssl.create_default_context(cafile=certifi.where())
            http_client = httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=6.0), verify=ssl_ctx)
            client = AsyncOpenAI(
                api_key=key,
                base_url=cls.GEMINI_OPENAI_BASE_URL,
                http_client=http_client,
                timeout=12.0,
                max_retries=0,
            )
            return client, "gemini", model, source, key

        model = (custom_model or "").strip() or settings.OPENAI_MODEL
        ssl_ctx = ssl.create_default_context(cafile=certifi.where())
        http_client = httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=6.0), verify=ssl_ctx)
        client = AsyncOpenAI(api_key=key, http_client=http_client, timeout=12.0, max_retries=0)
        return client, "openai", model, source, key

    @staticmethod
    def gemini_candidate_models(preferred: Optional[str]) -> List[str]:
        raw = (preferred or "").strip()
        if raw.lower() in {
            "",
            "gemini-lite",
            "gemini lite",
            "flash-lite",
            "gemini-3.5-flash-lite",
            "gemini-2.0-flash",
            "gemini-2.0-flash-lite",
            "gemini-1.5-flash",
        }:
            raw = "gemini-2.5-flash-lite"
        defaults = ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3.8-flash"]
        ordered: List[str] = []
        for candidate in [raw, *defaults]:
            if candidate and candidate not in ordered:
                ordered.append(candidate)
        return ordered

    @staticmethod
    def limit_for_tier(tier: Optional[str]) -> int:
        clean = (tier or "basic").lower()
        if clean == "gold":
            return max(0, int(settings.GOLD_TRIAL_TOKENS))
        if clean == "pro":
            return max(0, int(settings.PRO_TRIAL_TOKENS))
        return max(0, int(settings.FREE_TRIAL_TOKENS))

    @classmethod
    def compute_trial_state(cls, pref) -> tuple[bool, bool, int, int, int, bool]:
        """Returns (has_personal_key, has_env_key, used, limit, remaining, trial_exhausted)."""
        user_key = decrypt_secret(pref.ai_api_key_encrypted)
        has_personal_key = not is_placeholder_key(user_key)
        has_env_key = (
            not is_placeholder_key(settings.GEMINI_API_KEY)
            or not is_placeholder_key(settings.OPENAI_API_KEY)
        )
        tier = (getattr(pref, "plan_tier", None) or "basic").lower()
        tier_default = cls.limit_for_tier(tier)
        limit = (
            min(int(pref.ai_free_tokens_limit), tier_default)
            if (pref.ai_free_tokens_limit is not None and tier == "basic")
            else (int(pref.ai_free_tokens_limit) if pref.ai_free_tokens_limit is not None else tier_default)
        )
        used = max(0, int(pref.ai_free_tokens_used or 0))
        remaining = max(0, limit - used)
        trial_exhausted = (not has_personal_key) and has_env_key and (remaining <= 0)
        return has_personal_key, has_env_key, used, limit, remaining, trial_exhausted

    async def get_config_summary(self) -> Dict[str, Any]:
        pref = await self.pref_repo.get_by_user_id(self.user_id)
        tier = (getattr(pref, "plan_tier", None) or "basic").lower()
        if tier not in PLAN_CATALOG:
            tier = "basic"
        has_personal_key, _, used, limit, remaining, trial_exhausted = self.compute_trial_state(pref)
        user_key = decrypt_secret(pref.ai_api_key_encrypted)
        _, provider, model, source, active_key = self.resolve_runtime_from_values(
            raw_api_key=user_key,
            preferred_provider=pref.ai_provider or "auto",
            custom_model=pref.ai_model,
            fallback_to_env=(remaining > 0) or has_personal_key,
        )
        return {
            "configured": bool(active_key),
            "provider": provider,
            "preferred_provider": pref.ai_provider or "auto",
            "model": model,
            "masked_key": mask_secret(active_key),
            "source": source,
            "free_tokens_used": used,
            "free_tokens_limit": limit,
            "free_tokens_remaining": remaining,
            "trial_exhausted": trial_exhausted,
            "plan_tier": tier,
            "plan_label": PLAN_CATALOG[tier]["label"],
        }

    async def _init_runtime_for_user(self):
        pref = await self.pref_repo.get_by_user_id(self.user_id)
        tier = (getattr(pref, "plan_tier", None) or "basic").lower()
        if tier not in PLAN_CATALOG:
            tier = "basic"
        has_personal_key, _, used, limit, remaining, trial_exhausted = self.compute_trial_state(pref)
        user_key = decrypt_secret(pref.ai_api_key_encrypted)
        client, provider, model, source, active_key = self.resolve_runtime_from_values(
            raw_api_key=user_key,
            preferred_provider=pref.ai_provider or "auto",
            custom_model=pref.ai_model,
            fallback_to_env=(remaining > 0) or has_personal_key,
        )
        self.client = client
        self.active_provider = provider
        self.model_name = model
        self.key_source = source
        self.free_tokens_used = used
        self.free_tokens_limit = limit
        self.free_tokens_remaining = remaining
        self.trial_exhausted = trial_exhausted
        self.plan_tier = tier
        self.plan_label = PLAN_CATALOG[tier]["label"]
        self._active_api_key: Optional[str] = active_key or getattr(client, "api_key", None)
        return pref

    async def transcribe_voice_audio(self, audio_bytes: bytes, mime_type: str = "audio/webm") -> str:
        """
        Transcribes uploaded voice audio using the user's Gemini or OpenAI API key
        (or trial environment key) so voice commands work reliably across browsers and desktop builds.
        """
        await self._init_runtime_for_user()
        if self.trial_exhausted or not self._active_api_key:
            raise ValueError("Voice transcription requires an active Gemini or OpenAI API key.")

        clean_mime = (mime_type or "audio/webm").split(";")[0].strip().lower() or "audio/webm"
        if clean_mime in ("audio/x-m4a", "audio/m4a"):
            clean_mime = "audio/mp4"

        if self.active_provider == "gemini":
            b64 = base64.b64encode(audio_bytes).decode("ascii")
            payload = {
                "contents": [
                    {
                        "parts": [
                            {
                                "text": (
                                    "Transcribe the spoken user audio verbatim. "
                                    "If the user speaks Hindi, write it in Devanagari Hindi script (हिन्दी). "
                                    "If the user speaks English, write it in English. "
                                    "Return ONLY the spoken words (no quotes, prefixes, or commentary)."
                                )
                            },
                            {"inlineData": {"mimeType": clean_mime, "data": b64}},
                        ]
                    }
                ],
                "generationConfig": {"temperature": 0.0, "maxOutputTokens": 256},
            }
            last_error = "Voice transcription request failed"
            async with httpx.AsyncClient(timeout=25.0, verify=certifi.where()) as http_client:
                for candidate_model in self.gemini_candidate_models(self.model_name):
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{candidate_model}:generateContent"
                    resp = await http_client.post(
                        url,
                        headers={"x-goog-api-key": self._active_api_key},
                        json=payload,
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        usage_meta = data.get("usageMetadata") or {}
                        self.last_transcription_tokens = int(
                            usage_meta.get("totalTokenCount")
                            or (int(usage_meta.get("promptTokenCount") or 0) + int(usage_meta.get("candidatesTokenCount") or 0))
                            or 0
                        )
                        candidates = data.get("candidates") or []
                        parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
                        transcript = " ".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
                        return transcript
                    try:
                        err_json = resp.json()
                        last_error = (err_json.get("error") or {}).get("message") or resp.text[:180]
                    except Exception:
                        last_error = resp.text[:180]
                    lower_err = last_error.lower()
                    should_retry = (
                        resp.status_code in (404, 429)
                        or "no longer available" in lower_err
                        or "not found" in lower_err
                        or "deprecated" in lower_err
                        or "not supported" in lower_err
                        or "quota" in lower_err
                    )
                    if not should_retry:
                        break
            if settings.OPENAI_API_KEY and not is_placeholder_key(settings.OPENAI_API_KEY):
                try:
                    oai_client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
                    ext = "webm" if "webm" in clean_mime else ("mp4" if "mp4" in clean_mime else ("wav" if "wav" in clean_mime else "mp3"))
                    resp = await oai_client.audio.transcriptions.create(
                        model="whisper-1",
                        file=(f"voice.{ext}", audio_bytes, clean_mime),
                    )
                    return (getattr(resp, "text", None) or "").strip()
                except Exception:
                    pass
            if "quota" in last_error.lower() or "rate-limit" in last_error.lower():
                raise ValueError(
                    "Your Gemini Free Tier daily quota is exhausted for this API key. "
                    "Add a fresh Gemini or OpenAI key in Chatbot API to continue voice transcription."
                )
            raise ValueError(last_error)

        if self.client is not None:
            ext = "webm" if "webm" in clean_mime else ("wav" if "wav" in clean_mime else "mp3")
            resp = await self.client.audio.transcriptions.create(
                model="whisper-1",
                file=(f"voice.{ext}", audio_bytes, clean_mime),
            )
            return (getattr(resp, "text", None) or "").strip()

        return ""

    def _calculate_turn_tokens(self, api_tokens: int, tools_called: list) -> int:
        """
        Real API load + task-complexity token billing:
        - Light chat/voice uses fewer tokens.
        - Heavy SQL writes/edits/analytics consume significantly more tokens.
        - Tier weight: basic (1.5x, depletes fastest), pro/Silver (1.0x), gold (0.75x).
        """
        heavy_tools = {
            "record_transaction",
            "record_udhaar",
            "update_udhaar",
            "update_transaction",
            "compare_periods",
            "get_financial_summary",
            "get_expenses_by_category",
            "get_largest_expenses",
        }
        tool_names = [tc.get("tool") for tc in (tools_called or []) if isinstance(tc, dict)]
        heavy_count = sum(1 for name in tool_names if name in heavy_tools)
        light_count = max(0, len(tool_names) - heavy_count)

        base_api = max(0, int(api_tokens or 0)) + max(0, int(self.last_transcription_tokens or 0))
        if base_api <= 0:
            base_api = 45 if self.input_channel == "voice" else 20

        complexity_cost = (heavy_count * (220 if self.input_channel == "voice" else 150)) + (light_count * 35)
        raw_total = base_api + complexity_cost

        tier = (getattr(self, "plan_tier", "basic") or "basic").lower()
        if tier == "gold":
            weighted = int(round(raw_total * 0.75))
        elif tier == "pro":
            weighted = int(round(raw_total * 1.0))
        else:
            weighted = int(round(raw_total * 1.5))

        floor = 50 if self.input_channel == "voice" else 20
        return max(floor, weighted)

    async def chat(
        self,
        message: str,
        conversation_id: Optional[str] = None,
        currency: str = "INR"
    ) -> ChatResponse:
        pref = await self._init_runtime_for_user()

        # 1. Retrieve or create conversation
        if conversation_id:
            conv = await self.repo.get_conversation(conversation_id, self.user_id)
            if not conv:
                conv = await self.repo.create_conversation(self.user_id, title=message[:50])
        else:
            conv = await self.repo.create_conversation(self.user_id, title=message[:50])

        # 2. Add user message
        await self.repo.add_message(conv.id, "user", message)
        await self.session.commit()

        # 3. Retrieve recent history (max 24 messages for strong multi-turn context)
        past_messages = await self.repo.get_messages(conv.id, limit=24)

        tools_called = []
        assistant_reply = ""
        provider_used = "local"
        tokens_spent = 0

        # Strict domain & attribution optimization before incurring LLM latency/tokens
        if is_project_attribution_query(message):
            assistant_reply = PROJECT_ATTRIBUTION_TEXT
        elif not is_in_finai_domain(message, has_prior_context=len(past_messages) > 1):
            assistant_reply = OFF_TOPIC_REFUSAL_TEXT
        elif self.trial_exhausted:
            assistant_reply, tools_called = await self._run_deterministic_flow(message, currency, past_messages)
            assistant_reply = (
                f"{assistant_reply}\n\n---\n"
                f"**Free Starter Trial Completed (0 / {self.free_tokens_limit:,} tokens remaining).** "
                f"To keep using cloud AI chat, click **Paste AI API Key** above (or go to **Settings -> AI Chatbot**) "
                f"and follow the quick step-by-step guide to add your own Gemini or OpenAI API key."
            )
        else:
            # Fast-path: execute clear add/udhaar/confirm commands directly in <50ms without waiting on external LLM latency
            fast_res = await self._try_fast_write_flow(message, currency, past_messages)
            if fast_res is not None:
                assistant_reply, tools_called = fast_res
                provider_used = "local-fast"
                if self.key_source != "user":
                    effective_tokens = self._calculate_turn_tokens(0, tools_called)
                    tokens_spent = effective_tokens
                    pref.ai_free_tokens_used = self.free_tokens_used + effective_tokens
                    await self.session.flush()
                    self.free_tokens_used = int(pref.ai_free_tokens_used)
                    self.free_tokens_remaining = max(0, self.free_tokens_limit - self.free_tokens_used)
                    self.trial_exhausted = self.free_tokens_remaining <= 0
            elif self.client:
                try:
                    import asyncio as _asyncio
                    assistant_reply, tools_called, tokens_spent = await _asyncio.wait_for(
                        self._run_openai_flow(past_messages, currency),
                        timeout=15.0,
                    )
                    assistant_reply = (assistant_reply or "").strip()
                    if not assistant_reply:
                        assistant_reply, det_tools = await self._run_deterministic_flow(message, currency, past_messages)
                        tools_called = tools_called or det_tools
                    provider_used = self.active_provider
                    if self.key_source != "user":
                        effective_tokens = self._calculate_turn_tokens(tokens_spent, tools_called)
                        tokens_spent = effective_tokens
                        pref.ai_free_tokens_used = self.free_tokens_used + effective_tokens
                        await self.session.flush()
                        self.free_tokens_used = int(pref.ai_free_tokens_used)
                        self.free_tokens_remaining = max(0, self.free_tokens_limit - self.free_tokens_used)
                        self.trial_exhausted = self.free_tokens_remaining <= 0
                except Exception as e:
                    logger.warning(f"LLM API call failed or unavailable: {str(e)}. Falling back to deterministic tool execution.")
                    assistant_reply, tools_called = await self._run_deterministic_flow(message, currency, past_messages)
                    if self.key_source != "user":
                        effective_tokens = self._calculate_turn_tokens(0, tools_called)
                        tokens_spent = effective_tokens
                        pref.ai_free_tokens_used = self.free_tokens_used + effective_tokens
                        await self.session.flush()
                        self.free_tokens_used = int(pref.ai_free_tokens_used)
                        self.free_tokens_remaining = max(0, self.free_tokens_limit - self.free_tokens_used)
                        self.trial_exhausted = self.free_tokens_remaining <= 0
            else:
                assistant_reply, tools_called = await self._run_deterministic_flow(message, currency, past_messages)
                if self.key_source != "user":
                    effective_tokens = self._calculate_turn_tokens(0, tools_called)
                    tokens_spent = effective_tokens
                    pref.ai_free_tokens_used = self.free_tokens_used + effective_tokens
                    await self.session.flush()
                    self.free_tokens_used = int(pref.ai_free_tokens_used)
                    self.free_tokens_remaining = max(0, self.free_tokens_limit - self.free_tokens_used)
                    self.trial_exhausted = self.free_tokens_remaining <= 0

        # 4. Save assistant message
        await self.repo.add_message(conv.id, "assistant", assistant_reply)
        await self.session.commit()

        return ChatResponse(
            conversation_id=conv.id,
            message=assistant_reply,
            tools_called=tools_called,
            provider_used=provider_used,
            key_source=self.key_source,
            tokens_used_this_turn=tokens_spent,
            free_tokens_used=self.free_tokens_used,
            free_tokens_limit=self.free_tokens_limit,
            free_tokens_remaining=self.free_tokens_remaining,
            trial_exhausted=self.trial_exhausted,
            plan_tier=self.plan_tier,
            plan_label=self.plan_label,
            created_at=datetime.now(timezone.utc)
        )

    async def _try_fast_write_flow(self, user_query: str, currency: str, past_messages: list = None) -> Optional[tuple[str, list]]:
        """
        Lightweight <50ms fast-path for clear add/udhaar/edit-free booking commands
        so users never wait on external LLM round-trips when recording entries.
        """
        import re as _re
        q = (user_query or "").lower().strip()
        if not q or len(q) > 180:
            return None
        # Let LLM handle explicit edit/update/delete or multi-sentence analytical requests
        if any(w in q for w in ("edit", "update", "change", "delete", "remove", "modify", "एडिट", "बदल", "अपडेट", "हटा", "डिलीट")):
            return None
        q_norm = q.translate(str.maketrans("०१२३४५६७८९", "0123456789"))
        has_amt = bool(_re.search(r"(?:₹|\$|rs\.?|inr|usd)?\s*\d[\d,]*(?:\.\d{1,2})?", q_norm))
        has_write = any(
            kw in q_norm
            for kw in (
                "add", "record", "log", "spent", "spend", "paid", "bought", "earned", "received",
                "credited", "debited", "deduct", "deducted",
                "income", "kharch", "kharcha", "mila", "mili", "aayi", "aa gayi", "kamai", "udhaar", "udhar", "baaki", "baki",
                "ऐड", "एड", "जोड़", "जोड", "डाल", "खर्च", "खर्चा", "एक्सपेंस", "इनकम", "उधार", "उधर", "बाकी",
                "लिया", "दिया", "खरीदा", "खाए", "खाया", "पिया", "कमाई", "आय", "कर दो", "करदो",
                "आ गई", "आ गया", "मिली", "कट", "कटी", "कट गई", "कट चुकी",
            )
        )
        is_q = any(w in q_norm for w in ("how much", "total", "what is", "show", "kitna", "kitne", "कितना", "कितने", "?"))
        if has_write and has_amt and not is_q:
            reply, tools_called = await self._run_deterministic_flow(user_query, currency, past_messages)
            if tools_called or reply:
                return reply, tools_called
        # Fast-path for direct greetings and simple ledger totals/balance/udhaar lookups (<100ms)
        if is_greeting_query(q_norm):
            reply, tools_called = await self._run_deterministic_flow(user_query, currency, past_messages)
            if reply:
                return reply, tools_called
        is_simple_read = (
            len(q_norm) <= 80
            and not any(w in q_norm for w in ("why", "advise", "suggest", "compare", "plan", "forecast", "explain", "analyze", "analyse", "क्यों", "सुझाव", "तुलना"))
            and any(
                kw in q_norm
                for kw in (
                    "how much did i spend", "total spend", "total expense", "total expenses",
                    "total income", "how much did i earn", "my balance", "net balance",
                    "current balance", "udhaar", "udhar", "baaki", "baki",
                    "कितना खर्च", "कुल खर्च", "कुल आय", "मेरा बैलेंस", "बैलेंस कितना", "उधार",
                )
            )
        )
        if is_simple_read:
            reply, tools_called = await self._run_deterministic_flow(user_query, currency, past_messages)
            if tools_called or reply:
                return reply, tools_called
        return None

    async def _run_openai_flow(self, messages_history: list, currency: str) -> tuple[str, list, int]:
        from datetime import date as _date
        today_str = _date.today().isoformat()
        sys_prompt = (
            f"{SYSTEM_FINANCIAL_ASSISTANT_PROMPT}\n\n"
            f"Today's date is {today_str}. "
            "Be warm, friendly, and conversational across English, Hindi, Hinglish, and complex regional/global phrasing (including 'kal'/yesterday, 'parso'/2 days ago, 'aaj'/today, 'tankha'/'pagar'=salary, 'hisaab'/'khata'=ledger, 'len-den'=udhaar). "
            "Voice & Typo Tolerance: Users often speak via voice-to-text or make typos/slips (e.g., misheard words or mid-sentence self-corrections like 'nahi mera matlab...'). Always infer their true financial intent from context, honor self-corrections, clean up raw voice phrasing into a neat, accurate `description` and the best-matching `category` (such as Salary, Food & Dining, Travel & Commute, Utilities & Bills, etc.), and if the user corrects a previously recorded entry, immediately call `update_transaction` to fix its category, description, or amount. "
            "IMPORTANT: Always read the full conversation history carefully so you remember prior details, pending questions (like phone number, due date, category, or amount), and user follow-up replies without forgetting context. "
            "Understand natural Hindi/Hinglish financial expressions: "
            "(1) 'मेरी सैलरी आ गई है' / 'salary credited' means Income (category: Salary) — if the amount is given, immediately call `record_transaction(type='income')`; if the amount is missing, ask for the amount warmly and remember it is Salary Income when they reply. "
            "(2) 'मेरी 60000 सैलरी कट चुकी है' / 'सैलरी से पैसे कट गए' / 'deducted' means either recording an Expense/Deduction (`record_transaction(type='expense')`) or reducing/updating a recent Salary/Income entry (`update_transaction`) if they are correcting or deducting from it — perform the exact ledger action right away and report the updated balance clearly. "
            "Explain answers clearly, step-by-step, and warmly in the user's language (Hindi, Hinglish, or English). "
            "Whenever the user asks to add or edit an Expense, Income, or Udhaar entry with all required details "
            "(amount, description/item, and customer name for Udhaar), IMMEDIATELY call `record_transaction`, `record_udhaar`, "
            "`update_udhaar`, or `update_transaction` to save it right away. "
            "If the amount, description/item, or customer name is missing, ask one short friendly question to get it."
        )
        msgs: list[Any] = [{"role": "system", "content": sys_prompt}]
        for m in messages_history:
            msgs.append({"role": m.role, "content": m.content})

        response = None
        last_exc = None
        models_to_try = (
            self.gemini_candidate_models(self.model_name)
            if self.active_provider == "gemini"
            else [self.model_name]
        )
        for cand_model in models_to_try:
            try:
                response = await self.client.chat.completions.create(
                    model=cand_model,
                    messages=msgs,
                    tools=FINANCIAL_TOOLS_SCHEMA,
                    tool_choice="auto",
                    temperature=0.35,
                    max_tokens=1024,
                )
                self.model_name = cand_model
                break
            except Exception as exc:
                last_exc = exc
                if "404" in str(exc) or "not found" in str(exc).lower():
                    continue
                raise
        if response is None and last_exc is not None:
            raise last_exc
        tokens_spent = int(getattr(getattr(response, "usage", None), "total_tokens", 0) or 0)
        msg_choice = response.choices[0].message
        tools_called = []

        if msg_choice.tool_calls:
            msgs.append(msg_choice)
            for tc in msg_choice.tool_calls:
                fn_name = tc.function.name
                try:
                    fn_args = json.loads(tc.function.arguments) if tc.function.arguments else {}
                except Exception:
                    fn_args = {}
                if "currency" not in fn_args:
                    fn_args["currency"] = currency

                # Execute backend tool
                result = await self.executor.execute_tool(fn_name, fn_args)
                tools_called.append({"tool": fn_name, "args": fn_args, "result": result})

                msgs.append({
                    "role": "tool",
                    "tool_call_id": tc.id,
                    "content": json.dumps(result)
                })

            # Instant conversational response for direct write/edit tools (skips 2nd LLM round-trip for speed)
            if len(tools_called) == 1 and tools_called[0]["tool"] in ("record_transaction", "record_udhaar", "update_udhaar", "update_transaction"):
                t_name = tools_called[0]["tool"]
                res = tools_called[0]["result"] or {}
                is_hi = any("\u0900" <= ch <= "\u097f" for ch in (past_messages[-1].content if past_messages else ""))
                if t_name == "record_transaction" and res.get("recorded"):
                    if is_hi:
                        fast_msg = f"जी, {res.get('formatted_amount')} की {res.get('type')} एंट्री ({res.get('description')}) आपके खाते में जोड़ दी है। नया बैलेंस {res.get('formatted_new_balance')} है।"
                    else:
                        fast_msg = f"Done! Added {res.get('formatted_amount')} {res.get('type')} for {res.get('description')}. Your new balance is {res.get('formatted_new_balance')}."
                    return fast_msg, tools_called, max(tokens_spent, 20)
                if t_name == "record_udhaar" and res.get("recorded"):
                    needs_contact = res.get("is_new_person") and (not res.get("customer_phone") or res.get("customer_phone") == "N/A" or not res.get("due_date"))
                    if is_hi:
                        if needs_contact:
                            fast_msg = f"जी, {res.get('customer_name')} का नया उधार खाता बनाकर {res.get('formatted_amount')} ({res.get('item_name')}) जोड़ दिए हैं। क्या आप {res.get('customer_name')} का मोबाइल नंबर और Due Date बताना चाहेंगे?"
                        else:
                            fast_msg = f"जी, {res.get('customer_name')} के उधार खाते में {res.get('formatted_amount')} ({res.get('item_name')}) जोड़ दिए हैं। कुल बकाया {res.get('formatted_remaining')} है।"
                    else:
                        if needs_contact:
                            fast_msg = f"Done! Created {res.get('customer_name')}'s new Udhaar account with {res.get('formatted_amount')} ({res.get('item_name')}). Would you like to add their phone number and due date?"
                        else:
                            fast_msg = f"Done! Recorded {res.get('formatted_amount')} Udhaar for {res.get('customer_name')} ({res.get('item_name')}). Remaining due: {res.get('formatted_remaining')}."
                    return fast_msg, tools_called, max(tokens_spent, 20)
                if t_name == "update_udhaar" and res.get("updated"):
                    if is_hi:
                        fast_msg = f"जी, {res.get('customer_name')} का उधार खाता अपडेट कर दिया है। अब बकाया {res.get('formatted_remaining')} है।"
                    else:
                        fast_msg = f"Updated {res.get('customer_name')}'s Udhaar account. Remaining balance: {res.get('formatted_remaining')}."
                    return fast_msg, tools_called, max(tokens_spent, 20)
                if t_name == "update_transaction" and res.get("updated"):
                    if is_hi:
                        fast_msg = f"जी, ट्रांजेक्शन ({res.get('description')}, {res.get('formatted_amount')}) अपडेट कर दिया है।"
                    else:
                        fast_msg = f"Updated transaction: {res.get('description')} ({res.get('formatted_amount')})."
                    return fast_msg, tools_called, max(tokens_spent, 20)

            # Get final answer from model
            second_resp = await self.client.chat.completions.create(
                model=self.model_name,
                messages=msgs,
                temperature=0.35,
                max_tokens=512,
            )
            tokens_spent += int(getattr(getattr(second_resp, "usage", None), "total_tokens", 0) or 0)
            final_text = (second_resp.choices[0].message.content or "").strip() or "I have processed your request."
            if tokens_spent <= 0:
                char_sum = sum(len(str(m.get("content", ""))) for m in msgs if isinstance(m, dict))
                tokens_spent = max(1, (char_sum + len(final_text)) // 4)
            return final_text, tools_called, tokens_spent

        final_text = (msg_choice.content or "").strip() or "I have processed your request."
        if tokens_spent <= 0:
            char_sum = sum(len(str(m.get("content", ""))) for m in msgs if isinstance(m, dict))
            tokens_spent = max(1, (char_sum + len(final_text)) // 4)
        return final_text, tools_called, tokens_spent

    async def _run_deterministic_flow(self, user_query: str, currency: str, past_messages: list = None) -> tuple[str, list]:
        """
        Deterministic, typo-tolerant fallback analyzer that handles introductions, greetings,
        and natural language intents using real database calculations when offline or exhausted.
        """
        q = user_query.lower().strip()
        tokens = tokenize_clean(q)
        start_d, end_d = parse_natural_date_range(q)
        tools_called = []

        # 0A. Self-introduction / "who are you" / "what can you do"
        if is_assistant_identity_query(q):
            res = await self.executor.execute_tool("get_balance", {"currency": currency})
            tools_called.append({"tool": "get_balance", "result": res})
            reply = (
                "Hello! I'm **FinAIOS Copilot**, your intelligent AI financial assistant inside **FinAIOS** (built by Shiva).\n\n"
                "I can understand natural questions, voice input, and even quick typos to help you:\n"
                "- **Check Balances & Cash Flow:** Ask *\"What's my current balance?\"* or *\"Summarize this month\"*\n"
                "- **Track Spending & Income:** Ask *\"How much total money did I spend?\"* or *\"Top expense category\"*\n"
                "- **Manage Invoices & Transactions:** Ask *\"Show my latest 5 transactions\"* or *\"Any overdue invoices?\"*\n\n"
                f"Your current synchronized liquid balance is **{res['formatted_balance']}**. What would you like to check?"
            )
            return reply, tools_called

        # 0B. Greetings & polite closings
        if is_greeting_query(q):
            res = await self.executor.execute_tool("get_balance", {"currency": currency})
            tools_called.append({"tool": "get_balance", "result": res})
            reply = (
                f"Hi there! I'm your **FinAIOS Copilot**. Your live ledger balance is currently **{res['formatted_balance']}**.\n\n"
                "Ask me anything about your income, spending, transactions, or overdue invoices—or tap the microphone icon to talk!"
            )
            return reply, tools_called

        # 0C. Conversational Confirmation & Natural-Language Ledger / Udhaar Booking
        import re as _re
        from datetime import date as _date, timedelta as _td

        # Normalize Devanagari numerals (०-९) and common Hindi/English number words
        q_norm = q.translate(str.maketrans("०१२३४५६७८९", "0123456789"))
        _word_nums = {
            "दस": "10", "बीस": "20", "तीस": "30", "चालीस": "40", "पचास": "50",
            "साठ": "60", "सत्तर": "70", "अस्सी": "80", "नब्बे": "90", "सौ": "100",
            "दो सौ": "200", "पांच सौ": "500", "पाँच सौ": "500", "हजार": "1000", "हज़ार": "1000",
            "ten": "10", "twenty": "20", "thirty": "30", "forty": "40", "fifty": "50",
            "hundred": "100", "thousand": "1000",
        }
        for _w, _d in sorted(_word_nums.items(), key=lambda x: -len(x[0])):
            q_norm = q_norm.replace(_w, _d)

        confirm_words = {
            "yes", "yeah", "yep", "ok", "okay", "confirm", "save", "haan", "ha", "han",
            "kar do", "kardo", "add kar do", "thik hai", "theek hai", "sahi hai",
            "हाँ", "हां", "जी", "जी हाँ", "ठीक है", "कर दो", "सेव करो", "सेव कर दो", "जोड़ दो", "सही है",
        }
        cancel_words = {"no", "nahi", "cancel", "mat karo", "mat", "rehne do", "नहीं", "मत करो", "रद्द"}

        # Check if previous assistant message proposed a <!--DRAFT:{...}-->
        last_draft = None
        if past_messages:
            for prev_m in reversed(past_messages):
                if getattr(prev_m, "role", "") == "assistant":
                    m_draft = _re.search(r"<!--DRAFT:(\{.*?\})-->", getattr(prev_m, "content", "") or "")
                    if m_draft:
                        try:
                            last_draft = json.loads(m_draft.group(1))
                        except Exception:
                            last_draft = None
                    break

        if last_draft and (q_norm.strip() in confirm_words or any(w in q_norm for w in ("haan", "yes", "confirm", "kar do", "kardo", "save", "हाँ", "हां", "कर दो", "जोड़ दो", "सेव"))):
            tool_name = last_draft.get("tool", "record_transaction")
            tool_args = last_draft.get("args", {})
            res = await self.executor.execute_tool(tool_name, tool_args)
            tools_called.append({"tool": tool_name, "result": res})
            if res.get("recorded"):
                if tool_name == "record_udhaar":
                    reply = (
                        f"Ji bilkul! Maine **{res['customer_name']}** ke naam **{res['formatted_amount']}** ka Udhaar "
                        f"(*{res['item_name']}*) save kar diya hai."
                    )
                else:
                    reply = (
                        f"Ji bilkul! Maine **{res['formatted_amount']}** ka **{res['type'].capitalize()}** "
                        f"(*{res['description']}*, {res['date']}) add kar diya hai.\n\n"
                        f"Aapka naya net balance **{res['formatted_new_balance']}** hai."
                    )
            else:
                reply = res.get("error") or "Maaf kijiye, abhi entry save nahi ho paayi. Kripya dobara koshish karein."
            return reply, tools_called

        if last_draft and q_norm.strip() in cancel_words:
            return "Theek hai, maine yeh entry cancel kar di hai. Jab chahein nayi entry bol sakte hain!", tools_called

        amt_match = _re.search(r"(?:₹|\$|rs\.?|inr|usd)?\s*(\d[\d,]*(?:\.\d{1,2})?)", q_norm)
        has_write_intent = any(
            kw in q_norm
            for kw in (
                "add", "record", "log", "spent", "spend", "paid", "bought", "le gaya", "liya", "diya",
                "kharida", "earned", "received", "income", "kharch", "kharcha", "mila", "mile", "dala",
                "kamai", "udhaar", "udhar", "baaki", "baki",
                "ऐड", "एड", "जोड़", "जोड", "डाल", "खर्च", "खर्चा", "एक्सपेंस", "इनकम", "उधार", "बाकी",
                "लिया", "दिया", "ले गया", "खरीदा", "खाए", "खाया", "पिया", "मिला", "कमाई", "आय",
                "कर दो", "करदो",
            )
        )
        is_question_query = any(w in q_norm for w in ("how much", "total", "what is", "show", "kitna", "kitne", "कितना", "कितने", "?"))
        is_hi_query = any("\u0900" <= ch <= "\u097f" for ch in q)
        if has_write_intent and not is_question_query:
            if not amt_match:
                return (
                    (
                        "मैं यह एंट्री जोड़ने के लिए तैयार हूँ, बस राशि बताएं (जैसे ₹20 या ₹500)।"
                        if is_hi_query
                        else 'I am ready to add this entry — please tell me the amount (e.g., ₹20 or ₹500).'
                    ),
                    tools_called,
                )
            raw_num = amt_match.group(1).replace(",", "")
            try:
                parsed_amt = float(raw_num)
            except ValueError:
                parsed_amt = 0.0
            if parsed_amt > 0:
                tx_date = _date.today()
                if any(w in q_norm for w in ("parso", "day before yesterday", "परसों")):
                    tx_date = tx_date - _td(days=2)
                elif any(w in q_norm for w in ("kal", "yesterday", "कल")):
                    tx_date = tx_date - _td(days=1)

                is_udhaar = any(kw in q_norm for kw in ("udhaar", "udhar", "baaki", "baki", "credit khata", "उधार", "उधर", "बाकी"))
                is_income_entry = any(
                    kw in q_norm
                    for kw in ("income", "earn", "earned", "salary", "received", "client", "retainer", "mila", "mile", "kamai", "revenue", "आय", "इनकम", "मिला", "कमाई")
                )
                clean_desc = _re.sub(
                    r"\b(please|add|record|log|today|aaj|kal|parso|yesterday|raat|ko|ne|ka|ki|ke|mein|me|maine|i|spent|paid|bought|earned|received|le|gaya|tha|liya|diya|kar|do|kardo|an|a|the|for|on|of|rupees|rupaye|rs|inr|usd|udhaar|udhar|expense|income)\b",
                    " ",
                    q_norm,
                )
                for hi_stop in (
                    "ऐड कर दो", "जोड़ दो", "कर दो", "करदो", "ऐड", "एड", "जोड़", "जोड",
                    "एक्सपेंस में", "एक्सपेंस", "इनकम में", "इनकम", "खर्च में", "खर्चा", "खर्च",
                    "रुपये", "रुपए", "कल", "आज", "परसों", "रात", "उसको", "इसको", "इसे",
                    "खाए हैं", "खाया है", "खाए", "खाया", "ले गया", "लिया", "दिया", "था", "हैं", "है",
                    "उधार", "में", "को", "ने", "का", "की", "के",
                ):
                    clean_desc = clean_desc.replace(hi_stop, " ")
                clean_desc = _re.sub(r"[₹$,\d]", " ", clean_desc)
                clean_desc = _re.sub(r"\s+", " ", clean_desc).strip()

                if not clean_desc:
                    return (
                        (
                            f"₹{parsed_amt:g} किस चीज़ या व्यक्ति के लिए जोड़ने हैं? कृपया विवरण बताएं।"
                            if is_hi_query
                            else f"What is this ₹{parsed_amt:g} entry for? Please share a short description."
                        ),
                        tools_called,
                    )

                if is_udhaar:
                    cust_name = (clean_desc.split()[0].title() if clean_desc else "Customer")
                    item_name = clean_desc.title() or "Udhaar Item"
                    res = await self.executor.execute_tool(
                        "record_udhaar",
                        {
                            "customer_name": cust_name,
                            "customer_phone": "N/A",
                            "item_name": item_name[:120],
                            "amount": parsed_amt,
                            "paid_amount": 0,
                        },
                    )
                    tools_called.append({"tool": "record_udhaar", "result": res})
                    if res.get("recorded"):
                        needs_contact = res.get("is_new_person") and (not res.get("customer_phone") or res.get("customer_phone") == "N/A" or not res.get("due_date"))
                        if is_hi_query:
                            if needs_contact:
                                reply = f"जी, {res['customer_name']} का नया उधार खाता बनाकर {res['formatted_amount']} ({res['item_name']}) जोड़ दिए हैं। क्या आप {res['customer_name']} का मोबाइल नंबर और Due Date बताना चाहेंगे?"
                            else:
                                reply = f"जी, {res['customer_name']} के उधार खाते में {res['formatted_amount']} ({res['item_name']}) जोड़ दिए हैं।"
                        else:
                            reply = (
                                f"Done! Created {res['customer_name']}'s new Udhaar account with {res['formatted_amount']} ({res['item_name']}). Would you like to add their phone number and due date?"
                                if needs_contact
                                else f"Done! Added {res['formatted_amount']} Udhaar for {res['customer_name']} ({res['item_name']})."
                            )
                    else:
                        reply = res.get("error") or ("क्षमा करें, अभी उधार सेव नहीं हो पाया।" if is_hi_query else "Could not save Udhaar entry.")
                else:
                    tx_type = "income" if is_income_entry else "expense"
                    desc_final = clean_desc[:120].title()
                    res = await self.executor.execute_tool(
                        "record_transaction",
                        {
                            "type": tx_type,
                            "amount": parsed_amt,
                            "description": desc_final,
                            "category_name": desc_final,
                            "transaction_date": tx_date.isoformat(),
                            "currency": currency,
                        },
                    )
                    tools_called.append({"tool": "record_transaction", "result": res})
                    if res.get("recorded"):
                        if is_hi_query:
                            type_hi = "आय" if tx_type == "income" else "खर्च"
                            reply = f"जी, {res['formatted_amount']} का {type_hi} ({res['description']}) जोड़ दिया है। आपका नया बैलेंस {res['formatted_new_balance']} है।"
                        else:
                            reply = f"Done! Added {res['formatted_amount']} {tx_type} ({res['description']}). Your new balance is {res['formatted_new_balance']}."
                    else:
                        reply = res.get("error") or ("क्षमा करें, अभी एंट्री सेव नहीं हो पाई।" if is_hi_query else "Could not save transaction.")
                return reply, tools_called

        # 1. Transactions List (e.g. "Show my five latest transactions")
        if fuzzy_contains(tokens, {"transaction", "transactions", "entries", "ledger", "recent", "history"}):
            limit = 5
            word_nums = {"three": 3, "five": 5, "ten": 10, "two": 2}
            for word in tokens:
                if word.isdigit():
                    limit = max(1, min(20, int(word)))
                    break
                if word in word_nums:
                    limit = word_nums[word]
                    break

            args = {"limit": limit, "currency": currency}
            if start_d and end_d:
                args["start_date"] = str(start_d)
                args["end_date"] = str(end_d)

            res = await self.executor.execute_tool("get_transactions", args)
            tools_called.append({"tool": "get_transactions", "result": res})
            if res["count"] == 0:
                reply = "No transactions found in your records for this period."
            else:
                lines = [f"- **{t['date']}**: {t['description']} ({t['category']}) — {t['formatted_amount']} [{t['type'].upper()}]" for t in res["transactions"]]
                reply = f"Here are your latest {res['count']} transaction(s):\n\n" + "\n".join(lines)
            return reply, tools_called

        # 2. Overdue / Unpaid Invoices
        if "overdue" in q or "unpaid" in q or "owe me" in q or fuzzy_contains(tokens, {"receivable", "receivables", "pending"}):
            res = await self.executor.execute_tool("get_overdue_invoices", {})
            tools_called.append({"tool": "get_overdue_invoices", "result": res})
            if res["count"] == 0:
                reply = "You currently have no overdue invoices. All customer accounts are fully settled."
            else:
                lines = [f"- **#{i['invoice_number']}** ({i['customer']}): {i['formatted_balance']} (Due: {i['due_date']})" for i in res["invoices"]]
                reply = f"You have {res['count']} overdue invoice(s) totaling outstanding balance:\n\n" + "\n".join(lines)
            return reply, tools_called

        # 3. Period Comparison
        if fuzzy_contains(tokens, {"compare", "comparison", "growth"}) or "vs last month" in q:
            from datetime import timedelta
            today = date.today()
            first_this_month = today.replace(day=1)
            last_month_end = first_this_month - timedelta(days=1)
            first_last_month = last_month_end.replace(day=1)

            tx_type = "income" if fuzzy_contains(tokens, {"income", "revenue", "earn", "earned"}) else "expense"
            res = await self.executor.execute_tool("compare_periods", {
                "current_start": str(first_this_month),
                "current_end": str(today),
                "previous_start": str(first_last_month),
                "previous_end": str(last_month_end),
                "type": tx_type,
                "currency": currency
            })
            tools_called.append({"tool": "compare_periods", "result": res})
            reply = (
                f"**Period Comparison ({tx_type.capitalize()})**:\n"
                f"- **This Month (MTD)**: {res['formatted_current']}\n"
                f"- **Prior Month**: {res['formatted_previous']}\n"
                f"- **Change**: {res['percentage_change']}"
            )
            return reply, tools_called

        # 4. Net Balance
        if fuzzy_contains(tokens, {"balance", "liquidity", "remaining"}) or "net worth" in q:
            res = await self.executor.execute_tool("get_balance", {"currency": currency})
            tools_called.append({"tool": "get_balance", "result": res})
            reply = (
                f"Your net liquid balance is **{res['formatted_balance']}** "
                f"(Total Lifetime Income: {format_currency_inr(Decimal(res['total_income']))}, "
                f"Total Lifetime Expenses: {format_currency_inr(Decimal(res['total_expenses']))})."
            )
            return reply, tools_called

        # 5. Largest Expenses
        if fuzzy_contains(tokens, {"largest", "biggest", "highest"}) and fuzzy_contains(tokens, {"expense", "expenses", "spend", "spending", "cost"}):
            args = {"limit": 5, "currency": currency}
            if start_d and end_d:
                args["start_date"] = str(start_d)
                args["end_date"] = str(end_d)
            res = await self.executor.execute_tool("get_largest_expenses", args)
            tools_called.append({"tool": "get_largest_expenses", "result": res})
            if not res["expenses"]:
                reply = "No expense transactions found for the specified period."
            else:
                top_item = res["expenses"][0]
                reply = f"Your largest expense is **{top_item['formatted']}** for '{top_item['description']}' ({top_item['category']}) on {top_item['date']}."
            return reply, tools_called

        # 6. Category Expenses
        if fuzzy_contains(tokens, {"category", "categories", "food", "travel"}) or "spend the most" in q:
            args = {"currency": currency}
            if start_d and end_d:
                args["start_date"] = str(start_d)
                args["end_date"] = str(end_d)
            res = await self.executor.execute_tool("get_expenses_by_category", args)
            tools_called.append({"tool": "get_expenses_by_category", "result": res})
            if not res["categories"]:
                reply = "No category expense data found in your records."
            else:
                top_cat = res["categories"][0]
                lines = [f"- **{c['category']}**: {c['formatted']} ({c['percentage']})" for c in res["categories"][:5]]
                reply = (
                    f"The category with your highest spending is **{top_cat['category']}** at **{top_cat['formatted']}** "
                    f"({top_cat['percentage']} of total expenses).\n\n**Top Categories**:\n" + "\n".join(lines)
                )
            return reply, tools_called

        # 7. Total Income
        if fuzzy_contains(tokens, {"earn", "earned", "earning", "income", "received", "revenue", "salary", "kamai"}):
            args = {"currency": currency}
            if start_d and end_d:
                args["start_date"] = str(start_d)
                args["end_date"] = str(end_d)
            res = await self.executor.execute_tool("get_total_income", args)
            tools_called.append({"tool": "get_total_income", "result": res})
            period_text = f"between {start_d} and {end_d}" if start_d else "to date"
            reply = f"You earned **{res['formatted_income']}** {period_text}."
            return reply, tools_called

        # 8. Total Expenses / Spending (handles typos/grammar like "how many I spends total money", "kharcha", "spnd")
        if fuzzy_contains(tokens, {"spend", "spends", "spent", "spending", "expense", "expenses", "cost", "burn", "kharcha", "karch"}):
            args = {"currency": currency}
            if start_d and end_d:
                args["start_date"] = str(start_d)
                args["end_date"] = str(end_d)
            res = await self.executor.execute_tool("get_total_expenses", args)
            tools_called.append({"tool": "get_total_expenses", "result": res})
            period_text = f"between {start_d} and {end_d}" if start_d else "to date"
            reply = f"Your total spending is **{res['formatted_expenses']}** {period_text}."
            return reply, tools_called

        # 9. Invoices
        if fuzzy_contains(tokens, {"invoice", "invoices", "billing"}):
            res = await self.executor.execute_tool("get_invoices", {"limit": 5})
            tools_called.append({"tool": "get_invoices", "result": res})
            if res["total_invoices"] == 0:
                reply = "You do not have any invoices registered in your system."
            else:
                lines = [f"- **#{inv['invoice_number']}** ({inv['customer']}): Total {inv['formatted_total']}, Balance {inv['formatted_balance']} [{inv['status']}]" for inv in res["invoices"]]
                reply = f"You have {res['total_invoices']} total invoice(s):\n\n" + "\n".join(lines)
            return reply, tools_called

        # 10. Default Financial Summary
        args = {"currency": currency}
        if start_d and end_d:
            args["start_date"] = str(start_d)
            args["end_date"] = str(end_d)
        res = await self.executor.execute_tool("get_financial_summary", args)
        tools_called.append({"tool": "get_financial_summary", "result": res})
        reply = (
            f"**FinAIOS Financial Summary**:\n"
            f"- **Total Recognized Income**: {res['formatted_income']}\n"
            f"- **Total Operational Expenses**: {res['formatted_expenses']}\n"
            f"- **Net Operating Cash Flow**: {res['formatted_net_cashflow']}\n\n"
            f"All metrics are calculated directly from your verified ledger entries."
        )
        return reply, tools_called
