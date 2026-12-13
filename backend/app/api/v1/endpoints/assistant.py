import re
from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.core.dependencies import get_current_user
from app.models.user import User
from app.schemas.ai import (
    ChatRequest,
    ChatResponse,
    ConversationResponse,
    MessageResponse,
    ConversationUpdate,
    AIConfigResponse,
    AIConfigUpdate,
    AIConfigTestRequest,
    AIConfigTestResponse,
)
from app.schemas.auth import GenericMessageResponse
from app.repositories.conversation_repo import ConversationRepository
from app.repositories.preference_repo import PreferenceRepository
from app.core.secret_box import encrypt_secret, decrypt_secret
from app.ai.assistant import FinancialAssistant
from app.core.exceptions import NotFoundException, BadRequestException

router = APIRouter(prefix="/assistant", tags=["AI Financial Assistant"])


def _ensure_registered_user(user: User) -> None:
    """Restrict AI Chatbot & Voice endpoints to logged-in non-guest accounts."""
    email = (user.email or "").strip().lower()
    name = (user.name or "").strip().lower()
    if name == "guest workspace" or re.match(r"^guest-[a-z0-9]+@finaios\.in$", email):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="AI Chatbot is disabled in Guest mode. Please create a free account or sign in to use FinAIOS Copilot.",
        )


@router.post("/chat", response_model=ChatResponse)
async def chat(
    req: ChatRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    """
    Ask financial questions in natural language (registered accounts only).
    Answers are computed using actual database records via controlled tool-calling.
    """
    _ensure_registered_user(current_user)
    channel = "voice" if (req.input_channel or "").strip().lower() == "voice" else "text"
    assistant = FinancialAssistant(session=session, user_id=current_user.id, input_channel=channel)
    return await assistant.chat(
        message=req.message,
        conversation_id=req.conversation_id,
        currency=req.currency or "INR"
    )


@router.post("/voice")
async def voice_chat(
    audio: UploadFile = File(...),
    conversation_id: Optional[str] = Form(None),
    currency: Optional[str] = Form("INR"),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Transcribe spoken voice audio via Gemini/OpenAI and run it through the FinAIOS Copilot.
    """
    _ensure_registered_user(current_user)
    audio_bytes = await audio.read()
    if not audio_bytes or len(audio_bytes) < 64:
        raise BadRequestException("Recorded audio clip is empty. Please speak clearly and try again.")
    if len(audio_bytes) > 10 * 1024 * 1024:
        raise BadRequestException("Voice clip exceeds 10 MB limit.")

    assistant = FinancialAssistant(session=session, user_id=current_user.id, input_channel="voice")
    try:
        transcript = await assistant.transcribe_voice_audio(
            audio_bytes=audio_bytes,
            mime_type=audio.content_type or "audio/webm",
        )
    except ValueError as exc:
        raise BadRequestException(str(exc))
    except Exception as exc:
        raise BadRequestException(f"Voice transcription failed: {str(exc)}")

    if not transcript:
        raise BadRequestException("Could not detect clear speech in the audio clip. Please try again.")

    chat_res = await assistant.chat(
        message=transcript,
        conversation_id=conversation_id or None,
        currency=currency or "INR",
    )
    payload = chat_res.model_dump()
    payload["transcript"] = transcript
    return payload


class TTSRequest(BaseModel):
    text: str
    lang: Optional[str] = "hi-IN"


@router.post("/tts")
async def text_to_speech(
    req: TTSRequest,
    current_user: User = Depends(get_current_user),
):
    """
    Generate natural human-like neural speech MP3 (Hindi SwaraNeural / English NeerjaNeural)
    so Listen & Voice Replies work across Android WebView, Desktop WebView2, and all browsers.
    """
    _ensure_registered_user(current_user)
    clean_text = (req.text or "").strip()[:1200]
    if not clean_text:
        raise BadRequestException("Text is required for speech synthesis.")

    has_devanagari = any("\u0900" <= ch <= "\u097f" for ch in clean_text)
    is_hi = has_devanagari or (req.lang or "").lower().startswith("hi")
    voice = "hi-IN-SwaraNeural" if is_hi else "en-IN-NeerjaNeural"

    try:
        import edge_tts

        communicate = edge_tts.Communicate(clean_text, voice, rate="-2%")
        chunks = []
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                chunks.append(chunk["data"])
        audio_bytes = b"".join(chunks)
        if audio_bytes:
            return Response(content=audio_bytes, media_type="audio/mpeg")
    except Exception:
        pass

    # Fallback: Google TTS MP3 stream via httpx
    try:
        import certifi
        import httpx

        tl = "hi" if is_hi else "en"
        async with httpx.AsyncClient(timeout=10.0, verify=certifi.where(), follow_redirects=True) as client:
            r = await client.get(
                "https://translate.google.com/translate_tts",
                params={"ie": "UTF-8", "client": "tw-ob", "tl": tl, "q": clean_text[:200]},
                headers={"User-Agent": "Mozilla/5.0"},
            )
            if r.status_code == 200 and r.content:
                return Response(content=r.content, media_type="audio/mpeg")
    except Exception:
        pass

    raise HTTPException(status_code=503, detail="Neural speech service temporarily unavailable.")


@router.get("/conversations", response_model=List[ConversationResponse])
async def list_conversations(
    limit: int = Query(20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    repo = ConversationRepository(session)
    convs = await repo.list_conversations(user_id=current_user.id, limit=limit)
    return [ConversationResponse.model_validate(c) for c in convs]


@router.get("/conversations/{id}", response_model=ConversationResponse)
async def get_conversation(
    id: str,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    repo = ConversationRepository(session)
    conv = await repo.get_conversation(conversation_id=id, user_id=current_user.id)
    if not conv:
        raise NotFoundException("Conversation", id)
    return ConversationResponse.model_validate(conv)


@router.get("/conversations/{id}/messages", response_model=List[MessageResponse])
async def get_conversation_messages(
    id: str,
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    repo = ConversationRepository(session)
    conv = await repo.get_conversation(conversation_id=id, user_id=current_user.id)
    if not conv:
        raise NotFoundException("Conversation", id)
    messages = await repo.get_messages(conversation_id=id, limit=limit)
    return [MessageResponse.model_validate(m) for m in messages]


@router.patch("/conversations/{id}", response_model=ConversationResponse)
async def update_conversation(
    id: str,
    req: ConversationUpdate,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    repo = ConversationRepository(session)
    conv = await repo.get_conversation(conversation_id=id, user_id=current_user.id)
    if not conv:
        raise NotFoundException("Conversation", id)
    updated = await repo.update_title(conv, req.title.strip())
    await session.commit()
    return ConversationResponse.model_validate(updated)


@router.delete("/conversations/{id}", response_model=GenericMessageResponse)
async def delete_conversation(
    id: str,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    repo = ConversationRepository(session)
    conv = await repo.get_conversation(conversation_id=id, user_id=current_user.id)
    if not conv:
        raise NotFoundException("Conversation", id)
    await repo.delete_conversation(conv)
    await session.commit()
    return GenericMessageResponse(message="Conversation deleted successfully")


@router.get("/config", response_model=AIConfigResponse)
async def get_ai_config(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    """Get active AI chatbot provider & masked API key configuration."""
    assistant = FinancialAssistant(session=session, user_id=current_user.id)
    summary = await assistant.get_config_summary()
    return AIConfigResponse(**summary)


@router.put("/config", response_model=AIConfigResponse)
async def update_ai_config(
    req: AIConfigUpdate,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    """Save or update user's pasted Gemini / OpenAI API key for AI chatbots."""
    pref_repo = PreferenceRepository(session)
    pref = await pref_repo.get_by_user_id(current_user.id)

    fields = {"ai_provider": req.provider}
    if req.model is not None:
        fields["ai_model"] = req.model.strip() or None
    if req.api_key is not None:
        trimmed = req.api_key.strip()
        if trimmed:
            if len(trimmed) < 10:
                raise BadRequestException("API key looks too short. Paste a valid Gemini or OpenAI API key.")
            fields["ai_api_key_encrypted"] = encrypt_secret(trimmed)

    await pref_repo.update(pref, **fields)
    await session.commit()

    assistant = FinancialAssistant(session=session, user_id=current_user.id)
    summary = await assistant.get_config_summary()
    return AIConfigResponse(**summary)


@router.post("/config/test", response_model=AIConfigTestResponse)
async def test_ai_config(
    req: AIConfigTestRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    """Verify connectivity of either a newly pasted API key or the saved user key."""
    pref_repo = PreferenceRepository(session)
    pref = await pref_repo.get_by_user_id(current_user.id)

    has_personal_key, _, _, _, remaining, trial_exhausted = FinancialAssistant.compute_trial_state(pref)
    pasted_key = (req.api_key or "").strip()
    if not pasted_key and trial_exhausted:
        return AIConfigTestResponse(
            ok=False,
            provider="local",
            model=None,
            detail="Your free starter trial tokens are exhausted. Paste your own Gemini or OpenAI API key to verify and continue.",
        )

    candidate_key = pasted_key or decrypt_secret(pref.ai_api_key_encrypted)
    client, provider, model, _, resolved_key = FinancialAssistant.resolve_runtime_from_values(
        raw_api_key=candidate_key,
        preferred_provider=req.provider or pref.ai_provider or "auto",
        custom_model=req.model or pref.ai_model,
        fallback_to_env=bool(pasted_key) or has_personal_key or (remaining > 0),
    )
    if not client or not resolved_key:
        return AIConfigTestResponse(
            ok=False,
            provider="local",
            model=None,
            detail="No API key provided or saved. Paste your Gemini or OpenAI key first.",
        )

    if provider == "gemini":
        import certifi
        import httpx

        candidates = FinancialAssistant.gemini_candidate_models(req.model or model)
        last_err = "Unable to verify Gemini API key"
        try:
            async with httpx.AsyncClient(timeout=15.0, verify=certifi.where()) as http_client:
                # Verify key validity via /v1beta/models first (consumes zero generateContent quota)
                models_resp = await http_client.get(
                    "https://generativelanguage.googleapis.com/v1beta/models",
                    headers={"x-goog-api-key": resolved_key},
                )
                if models_resp.status_code == 200:
                    available = {
                        str(m.get("name", "")).replace("models/", "")
                        for m in (models_resp.json().get("models") or [])
                    }
                    chosen = next((c for c in candidates if c in available), candidates[0] if candidates else model)
                    return AIConfigTestResponse(
                        ok=True,
                        provider="gemini",
                        model=chosen,
                        detail=f"Gemini API key verified cleanly (active model: {chosen}).",
                    )
                try:
                    err_json = models_resp.json()
                    last_err = (err_json.get("error") or {}).get("message") or models_resp.text[:180]
                except Exception:
                    last_err = models_resp.text[:180]
        except Exception as exc:
            last_err = str(exc)[:180]
        return AIConfigTestResponse(
            ok=False,
            provider="gemini",
            model=candidates[0] if candidates else model,
            detail=f"Verification failed for GEMINI: {last_err}",
        )

    try:
        # Verify OpenAI key via models.list() without consuming chat completion quota
        await client.models.list()
        return AIConfigTestResponse(
            ok=True,
            provider=provider,
            model=model,
            detail=f"{provider.upper()} API key verified cleanly (active model: {model}).",
        )
    except Exception as exc:
        return AIConfigTestResponse(
            ok=False,
            provider=provider,
            model=model,
            detail=f"Verification failed for {provider.upper()}: {str(exc)[:180]}",
        )


@router.delete("/config", response_model=AIConfigResponse)
async def clear_ai_config(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    """Remove the user's saved AI API key and return to default mode."""
    pref_repo = PreferenceRepository(session)
    pref = await pref_repo.get_by_user_id(current_user.id)
    pref.ai_api_key_encrypted = None
    pref.ai_provider = "auto"
    pref.ai_model = None
    await session.commit()

    assistant = FinancialAssistant(session=session, user_id=current_user.id)
    summary = await assistant.get_config_summary()
    return AIConfigResponse(**summary)
