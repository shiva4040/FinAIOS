from typing import Optional, List, Dict, Any
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1)
    conversation_id: Optional[str] = None
    currency: Optional[str] = "INR"
    input_channel: Optional[str] = "text"


class ChatResponse(BaseModel):
    conversation_id: str
    message: str
    tools_called: List[Dict[str, Any]] = []
    provider_used: str = "local"
    key_source: str = "none"
    tokens_used_this_turn: int = 0
    free_tokens_used: int = 0
    free_tokens_limit: int = 10000
    free_tokens_remaining: int = 10000
    trial_exhausted: bool = False
    plan_tier: str = "basic"
    plan_label: str = "Basic"
    created_at: datetime


class AIConfigResponse(BaseModel):
    configured: bool
    provider: str  # active provider: "gemini" | "openai" | "local"
    preferred_provider: str = "auto"  # "auto" | "gemini" | "openai"
    model: Optional[str] = None
    masked_key: Optional[str] = None
    source: str = "none"  # "user" | "environment" | "none"
    free_tokens_used: int = 0
    free_tokens_limit: int = 10000
    free_tokens_remaining: int = 10000
    trial_exhausted: bool = False
    plan_tier: str = "basic"
    plan_label: str = "Basic"


class AIConfigUpdate(BaseModel):
    provider: str = Field("auto", pattern="^(auto|gemini|openai)$")
    api_key: Optional[str] = Field(None, max_length=512)
    model: Optional[str] = Field(None, max_length=100)


class AIConfigTestRequest(BaseModel):
    provider: str = Field("auto", pattern="^(auto|gemini|openai)$")
    api_key: Optional[str] = Field(None, max_length=512)
    model: Optional[str] = Field(None, max_length=100)


class AIConfigTestResponse(BaseModel):
    ok: bool
    provider: str
    model: Optional[str] = None
    detail: str


class MessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    conversation_id: str
    role: str
    content: str
    created_at: datetime


class ConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    title: str
    created_at: datetime
    updated_at: datetime
    messages: List[MessageResponse] = []


class ConversationUpdate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
