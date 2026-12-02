from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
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


@router.post("/chat", response_model=ChatResponse)
async def chat(
    req: ChatRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db)
):
    """
    Ask financial questions in natural language.
    Answers are computed using actual database records via controlled tool-calling.
    """
    assistant = FinancialAssistant(session=session, user_id=current_user.id)
    return await assistant.chat(
        message=req.message,
        conversation_id=req.conversation_id,
        currency=req.currency or "INR"
    )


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
    client, provider, model, _, _ = FinancialAssistant.resolve_runtime_from_values(
        raw_api_key=candidate_key,
        preferred_provider=req.provider or pref.ai_provider or "auto",
        custom_model=req.model or pref.ai_model,
        fallback_to_env=bool(pasted_key) or has_personal_key or (remaining > 0),
    )
    if not client:
        return AIConfigTestResponse(
            ok=False,
            provider="local",
            model=None,
            detail="No API key provided or saved. Paste your Gemini or OpenAI key first.",
        )

    try:
        # Lightweight verification ping using chat completions or model lookup
        resp = await client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": "Reply with OK"}],
            max_tokens=8,
            temperature=0,
        )
        reply = (resp.choices[0].message.content or "").strip() if resp.choices else "OK"
        return AIConfigTestResponse(
            ok=True,
            provider=provider,
            model=model,
            detail=f"Connected cleanly to {provider.upper()} ({model}). Probe response: {reply[:40]}",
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
