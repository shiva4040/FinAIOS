import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { assistantApi } from '../api/assistant';
import { apiClient } from '../api/client';
import { AIConfigPanel } from '../components/ai/AIConfigPanel';
import { GlassCard } from '../components/common/GlassCard';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { MarkdownRenderer } from '../components/common/MarkdownRenderer';
import {
  Sparkles,
  Send,
  Plus,
  Trash2,
  Edit2,
  Check,
  X,
  Bot,
  User,
  Lightbulb,
  MessageSquare,
  Copy,
  RotateCcw,
  AlertCircle,
  Cpu,
  Layers,
  ArrowRight,
  KeyRound,
  Mic,
  Square,
  Volume2,
  VolumeX,
  Lock,
} from 'lucide-react';

export const AIAssistantPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { t } = useTheme();
  const { currency } = useFinance();
  const { showToast } = useToast();

  const isGuestAccount =
    (user?.name || '').trim().toLowerCase() === 'guest workspace' ||
    /^guest-[a-z0-9]+@finaios\.in$/i.test((user?.email || '').trim());

  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [errorState, setErrorState] = useState(null); // { message, lastQuery }
  const [copiedMsgId, setCopiedMsgId] = useState(null);

  // Conversation Renaming State
  const [editingConvId, setEditingConvId] = useState(null);
  const [editTitleInput, setEditTitleInput] = useState('');

  // Conversation Deletion State
  const [deletingConvId, setDeletingConvId] = useState(null);

  // User-Supplied AI API Key Drawer
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [aiConfig, setAiConfig] = useState(null);
  const [lastTurnTokens, setLastTurnTokens] = useState(0);

  // Voice Input & Speech Playback
  const [isRecording, setIsRecording] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState(''); // '' | 'listening' | 'transcribing'
  const [speakingMsgId, setSpeakingMsgId] = useState(null);

  const chatContainerRef = useRef(null);
  const chatBottomRef = useRef(null);
  const isAtBottomRef = useRef(true);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const mediaStreamRef = useRef(null);

  // Load conversations on mount (only for non-guest signed-in accounts)
  const loadConversations = useCallback(async () => {
    if (!apiClient.getToken() || isGuestAccount) {
      return;
    }
    try {
      const convList = await assistantApi.getConversations(30);
      setConversations(convList);
      if (convList.length > 0 && !activeConvId) {
        setActiveConvId(convList[0].id);
      }
    } catch (err) {
      console.error('Failed to load conversations:', err);
    }
  }, [activeConvId, isGuestAccount]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (!apiClient.getToken() || isGuestAccount) return;
    assistantApi.getConfig().then(setAiConfig).catch(() => {});
  }, [isGuestAccount]);

  // Load messages whenever activeConvId changes
  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }

    if (!apiClient.getToken()) {
      return;
    }

    let isMounted = true;
    const fetchMessages = async () => {
      setIsLoadingHistory(true);
      setErrorState(null);
      try {
        const msgs = await assistantApi.getMessages(activeConvId, 50);
        if (isMounted) {
          setMessages(msgs);
        }
      } catch (err) {
        console.error('Failed to load messages for conversation', activeConvId, err);
        if (isMounted) {
          showToast({
            title: 'History Error',
            message: 'Failed to load conversation history.',
            type: 'error',
          });
        }
      } finally {
        if (isMounted) {
          setIsLoadingHistory(false);
        }
      }
    };

    fetchMessages();
    return () => {
      isMounted = false;
    };
  }, [activeConvId, showToast]);

  // Auto-scroll handler
  const handleScroll = () => {
    if (!chatContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
    isAtBottomRef.current = scrollHeight - scrollTop - clientHeight < 60;
  };

  useEffect(() => {
    if (isAtBottomRef.current) {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isSubmitting]);

  // Preloaded query from navigation state
  useEffect(() => {
    if (location.state?.preloadedQuery) {
      handleSendMessage(location.state.preloadedQuery);
    }
  }, [location.state]);

  // Send message
  const handleSendMessage = async (textToSend) => {
    const text = (textToSend || inputMessage).trim();
    if (!text || isSubmitting) return;

    setErrorState(null);
    setInputMessage('');

    // Optimistically append user message
    const tempUserMsg = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setIsSubmitting(true);
    isAtBottomRef.current = true;

    try {
      const response = await assistantApi.chat(text, activeConvId, currency || 'INR');
      
      const assistantMsg = {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        content: response.message,
        tools_called: response.tools_called,
        tokens_used: response.tokens_used_this_turn || 0,
        created_at: response.created_at || new Date().toISOString(),
      };

      setMessages((prev) => [...prev, assistantMsg]);
      if (typeof response.tokens_used_this_turn === 'number') {
        setLastTurnTokens(response.tokens_used_this_turn);
      }

      // If this was a new conversation, update active ID and refresh conversation list
      if (!activeConvId || response.conversation_id !== activeConvId) {
        setActiveConvId(response.conversation_id);
      }

      if (typeof response.free_tokens_remaining === 'number') {
        setAiConfig((prev) => ({
          ...(prev || {}),
          configured: !response.trial_exhausted && (response.key_source === 'user' || response.key_source === 'environment'),
          source: response.key_source || prev?.source || 'none',
          plan_tier: response.plan_tier || prev?.plan_tier || 'basic',
          plan_label: response.plan_label || prev?.plan_label || 'Starter Free',
          free_tokens_used: response.free_tokens_used ?? prev?.free_tokens_used ?? 0,
          free_tokens_limit: response.free_tokens_limit ?? prev?.free_tokens_limit ?? 10000,
          free_tokens_remaining: response.free_tokens_remaining,
          trial_exhausted: Boolean(response.trial_exhausted),
        }));
      }

      if (response.trial_exhausted) {
        setShowApiConfig(true);
        showToast({
          title: 'Starter Tokens Exhausted',
          message: 'Follow the guide below to add your own free Gemini or OpenAI API key.',
          type: 'warning',
        });
      }

      await loadConversations();
    } catch (err) {
      console.error('AI chat failed:', err);
      const errMsg = err?.message || 'Failed to connect to FinAIOS Assistant. Please try again.';
      setErrorState({ message: errMsg, lastQuery: text });
      setInputMessage(text); // Preserve user text for easy recovery
      showToast({
        title: 'Assistant Request Failed',
        message: errMsg,
        type: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleCreateNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setErrorState(null);
    setInputMessage('');
  };

  const handleStartRename = (conv) => {
    setEditingConvId(conv.id);
    setEditTitleInput(conv.title);
  };

  const handleSaveRename = async (convId) => {
    if (!editTitleInput.trim()) return;
    try {
      await assistantApi.updateConversation(convId, editTitleInput.trim());
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: editTitleInput.trim() } : c))
      );
      setEditingConvId(null);
      showToast({ title: 'Conversation Renamed', type: 'success' });
    } catch (err) {
      console.error('Rename failed:', err);
      showToast({ title: 'Error', message: 'Failed to rename conversation.', type: 'error' });
    }
  };

  const handleDeleteConversation = async () => {
    if (!deletingConvId) return;
    try {
      await assistantApi.deleteConversation(deletingConvId);
      setConversations((prev) => prev.filter((c) => c.id !== deletingConvId));
      if (activeConvId === deletingConvId) {
        setActiveConvId(null);
        setMessages([]);
      }
      showToast({ title: 'Conversation Deleted', type: 'info' });
    } catch (err) {
      console.error('Delete failed:', err);
      showToast({ title: 'Error', message: 'Failed to delete conversation.', type: 'error' });
    } finally {
      setDeletingConvId(null);
    }
  };

  const handleCopyMessage = (msgId, content) => {
    navigator.clipboard.writeText(content);
    setCopiedMsgId(msgId);
    showToast({ title: 'Copied to clipboard', type: 'info', duration: 2000 });
    setTimeout(() => setCopiedMsgId(null), 2000);
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {}
      try {
        mediaRecorderRef.current?.stop?.();
      } catch {}
      try {
        mediaStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      } catch {}
      try {
        window.speechSynthesis?.cancel?.();
      } catch {}
    };
  }, []);

  const handleSpeakMessage = (msgId, content) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      showToast({ title: 'Speech unavailable', message: 'Text-to-speech is not supported here.', type: 'info' });
      return;
    }
    if (speakingMsgId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = String(content || '')
      .replace(/[*_`#>-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.02;
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
  };

  const stopVoiceCapture = () => {
    try {
      recognitionRef.current?.stop?.();
    } catch {}
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    } else {
      setIsRecording(false);
      setVoiceStatus('');
    }
  };

  const startAudioRecorderFallback = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast({
        title: 'Microphone Unavailable',
        message: 'Grant microphone permission to use voice prompts.',
        type: 'warning',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);
        const chunks = audioChunksRef.current;
        if (!chunks.length) {
          setVoiceStatus('');
          return;
        }
        const audioBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        setVoiceStatus('transcribing');
        setIsSubmitting(true);
        try {
          const response = await assistantApi.voiceChat(audioBlob, activeConvId, currency || 'INR');
          const spokenPrompt = response.transcript || 'Voice message';
          const userMsg = {
            id: `voice-user-${Date.now()}`,
            role: 'user',
            content: spokenPrompt,
            created_at: new Date().toISOString(),
          };
          const assistantMsg = {
            id: `voice-bot-${Date.now()}`,
            role: 'assistant',
            content: response.message,
            tools_called: response.tools_called,
            tokens_used: response.tokens_used_this_turn || 0,
            created_at: response.created_at || new Date().toISOString(),
          };
          setMessages((prev) => [...prev, userMsg, assistantMsg]);
          if (typeof response.tokens_used_this_turn === 'number') {
            setLastTurnTokens(response.tokens_used_this_turn);
          }
          if (!activeConvId || response.conversation_id !== activeConvId) {
            setActiveConvId(response.conversation_id);
          }
          if (typeof response.free_tokens_remaining === 'number') {
            setAiConfig((prev) => ({
              ...(prev || {}),
              free_tokens_used: response.free_tokens_used ?? prev?.free_tokens_used ?? 0,
              free_tokens_limit: response.free_tokens_limit ?? prev?.free_tokens_limit ?? 10000,
              free_tokens_remaining: response.free_tokens_remaining,
              trial_exhausted: Boolean(response.trial_exhausted),
            }));
          }
          await loadConversations();
        } catch (err) {
          showToast({
            title: 'Voice Recognition Failed',
            message: err?.message || 'Could not process voice audio.',
            type: 'error',
          });
        } finally {
          setIsSubmitting(false);
          setVoiceStatus('');
        }
      };
      recorder.start();
      setIsRecording(true);
      setVoiceStatus('listening');
    } catch (err) {
      setIsRecording(false);
      setVoiceStatus('');
      showToast({
        title: 'Microphone Permission Needed',
        message: err?.message || 'Allow microphone access to speak to FinAIOS Copilot.',
        type: 'warning',
      });
    }
  };

  const handleToggleVoice = async () => {
    if (isRecording) {
      stopVoiceCapture();
      return;
    }

    const SpeechRecognitionCtor =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognitionCtor) {
      await startAudioRecorderFallback();
      return;
    }

    let finalTranscript = '';
    try {
      const recognition = new SpeechRecognitionCtor();
      recognitionRef.current = recognition;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = navigator.language || 'en-IN';

      recognition.onstart = () => {
        setIsRecording(true);
        setVoiceStatus('listening');
      };
      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const textPart = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscript += `${textPart} `;
          } else {
            interim += textPart;
          }
        }
        const merged = `${finalTranscript}${interim}`.trim();
        if (merged) setInputMessage(merged);
      };
      recognition.onerror = async (event) => {
        setIsRecording(false);
        setVoiceStatus('');
        if (event.error === 'network' || event.error === 'service-not-allowed') {
          await startAudioRecorderFallback();
        } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
          showToast({
            title: 'Voice Input Notice',
            message: `Speech error (${event.error}). Trying audio upload or type your question.`,
            type: 'info',
          });
        }
      };
      recognition.onend = () => {
        setIsRecording(false);
        setVoiceStatus('');
        const spoken = finalTranscript.trim();
        if (spoken) {
          handleSendMessage(spoken);
        }
      };
      recognition.start();
    } catch {
      await startAudioRecorderFallback();
    }
  };

  const suggestedPrompts = [
    'Introduce yourself and how you can help.',
    'How much total money did I spend?',
    'Show my five latest transactions.',
    'Which category has the highest expenses?',
    'Compare this month with last month.',
    'Show my unpaid invoices.',
    'What is my current net balance?',
  ];

  if (isGuestAccount) {
    return (
      <div className="max-w-xl mx-auto py-12 animate-fade-in">
        <GlassCard className="p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-500 dark:text-indigo-400">
            <Lock className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {t('guestLockedTitle')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {t('guestLockedDesc')}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="primary"
              onClick={async () => {
                await logout();
                navigate('/signup');
              }}
            >
              {t('createFreeAccount')}
            </Button>
            <Button
              variant="secondary"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
            >
              {t('signInAccount')}
            </Button>
          </div>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="h-[calc(100dvh-7.5rem)] sm:h-[calc(100dvh-8.5rem)] lg:h-[calc(100dvh-9.5rem)] min-h-[520px] flex flex-col gap-3 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 sm:p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-500 dark:text-indigo-400">
            <Sparkles className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-sans flex items-center gap-2">
              {t('copilotTitle')}
              <Badge variant="purple" size="sm">
                Live DB
              </Badge>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {t('copilotSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={KeyRound}
            onClick={() => setShowApiConfig((prev) => !prev)}
          >
            {aiConfig?.source === 'user'
              ? `API: ${aiConfig.provider.toUpperCase()}`
              : 'Chatbot API'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={Plus}
            onClick={handleCreateNewConversation}
          >
            {t('newChat')}
          </Button>
        </div>
      </div>

      {/* Clear Live Token Consumption Bar */}
      {aiConfig && aiConfig.source !== 'user' && (
        <div className="px-4 py-2.5 rounded-xl glass-panel border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-3 flex-1 min-w-[200px]">
            <span className="font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {t('liveTokenMeter')} ({aiConfig.plan_label || 'Starter Free'})
            </span>
            <div className="flex-1 max-w-xs h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  aiConfig.trial_exhausted ? 'bg-rose-500' : 'bg-indigo-500'
                }`}
                style={{
                  width: `${Math.min(
                    100,
                    Math.max(
                      0,
                      ((aiConfig.free_tokens_remaining ?? 0) /
                        Math.max(1, aiConfig.free_tokens_limit ?? 10000)) *
                        100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            {lastTurnTokens > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/25">
                Last reply: -{lastTurnTokens.toLocaleString()} {t('tokensUsedTurn')}
              </span>
            )}
            <span className="text-slate-600 dark:text-slate-300 font-semibold">
              {(aiConfig.free_tokens_used ?? 0).toLocaleString()} used •{' '}
              {(aiConfig.free_tokens_remaining ?? 0).toLocaleString()} /{' '}
              {(aiConfig.free_tokens_limit ?? 10000).toLocaleString()} {t('tokensRemaining')}
            </span>
            <Link
              to="/settings/plans"
              className="text-indigo-600 dark:text-indigo-400 font-sans font-semibold hover:underline"
            >
              Silver / Gold →
            </Link>
          </div>
        </div>
      )}

      {showApiConfig && (
        <GlassCard className="p-4 sm:p-5 shrink-0 animate-fade-in">
          <AIConfigPanel
            compact
            onConfigChange={(next) => setAiConfig(next)}
          />
        </GlassCard>
      )}

      {/* Main Chat Layout: Sidebar + Chat Window */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 flex-1 min-h-0">
        {/* Left Drawer: Conversations List (Hidden on small mobile when chatting) */}
        <GlassCard className="hidden lg:flex flex-col p-3.5 space-y-3 overflow-hidden">
          <div className="flex items-center justify-between px-2 pt-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5" />
              Chat History
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              {conversations.length}
            </span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
            {conversations.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No past conversations.
              </div>
            ) : (
              conversations.map((conv) => {
                const isActive = conv.id === activeConvId;
                const isEditing = conv.id === editingConvId;

                return (
                  <div
                    key={conv.id}
                    onClick={() => !isEditing && setActiveConvId(conv.id)}
                    className={`group relative flex items-center justify-between p-2.5 rounded-xl text-xs transition-all cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 w-full" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={editTitleInput}
                          onChange={(e) => setEditTitleInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveRename(conv.id);
                            if (e.key === 'Escape') setEditingConvId(null);
                          }}
                          className="w-full bg-slate-900 border border-indigo-500/50 rounded px-2 py-1 text-slate-100 text-xs focus:outline-none"
                          autoFocus
                        />
                        <button
                          onClick={() => handleSaveRename(conv.id)}
                          className="p-1 hover:text-emerald-400 text-slate-400"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setEditingConvId(null)}
                          className="p-1 hover:text-rose-400 text-slate-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex-1 min-w-0 pr-2">
                          <p className="font-medium truncate">{conv.title || 'Untitled Chat'}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            {new Date(conv.created_at).toLocaleDateString()}
                          </p>
                        </div>

                        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleStartRename(conv);
                            }}
                            className="p-1 hover:text-indigo-300 text-slate-500"
                            title="Rename chat"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeletingConvId(conv.id);
                            }}
                            className="p-1 hover:text-rose-400 text-slate-500"
                            title="Delete chat"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </GlassCard>

        {/* Right Pane: Active Chat Window */}
        <GlassCard className="lg:col-span-3 flex flex-col p-0 overflow-hidden relative border border-slate-200/80 dark:border-white/10">
          {/* Messages Container */}
          <div
            ref={chatContainerRef}
            onScroll={handleScroll}
            className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5"
          >
            {messages.length === 0 && !isLoadingHistory ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8">
                <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-4 shadow-glass">
                  <Bot className="w-7 h-7" />
                </div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Welcome, {user?.name || 'Treasury Officer'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  FinAIOS analyzes your real transactions, invoices, and payment ledger entries—and understands natural speech, voice prompts, and typos.
                </p>

                {/* Suggested Prompts */}
                <div className="w-full mt-6 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                    Try asking:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                    {suggestedPrompts.slice(0, 4).map((prompt, idx) => (
                      <button
                        key={idx}
                        onClick={() => handleSendMessage(prompt)}
                        className="p-2.5 rounded-xl glass-subtle hover:bg-indigo-50 dark:hover:bg-slate-800/60 hover:border-indigo-500/30 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-slate-100 transition-all flex items-center justify-between group"
                      >
                        <span className="truncate">{prompt}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-500 dark:group-hover:text-indigo-400 group-hover:translate-x-0.5 transition-all shrink-0 ml-1.5" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg, index) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id || index}
                    data-message-role={msg.role}
                    className={`flex items-start gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
                  >
                    {/* Avatar */}
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-xs shadow-sm ${
                        isUser
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 text-indigo-400 border border-indigo-500/20'
                      }`}
                    >
                      {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                    </div>

                    {/* Message Bubble */}
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-2xl p-4 shadow-sm relative group ${
                        isUser
                          ? 'bg-indigo-600 text-white rounded-tr-none'
                          : 'bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/60 text-slate-800 dark:text-slate-200 rounded-tl-none'
                      }`}
                    >
                      {/* Tool Call Badges if Assistant */}
                      {!isUser && msg.tools_called && msg.tools_called.length > 0 && (
                        <div className="flex items-center gap-1.5 mb-2.5 flex-wrap">
                          {msg.tools_called.map((tc, tcIdx) => (
                            <span
                              key={tcIdx}
                              className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                            >
                              <Cpu className="w-2.5 h-2.5" />
                              {tc.tool}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Content */}
                      {isUser ? (
                        <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      ) : (
                        <MarkdownRenderer content={msg.content} />
                      )}

                      {/* Copy & Meta Footer */}
                      <div className="flex items-center justify-between gap-3 mt-2 pt-2 border-t border-slate-200/70 dark:border-white/5 text-[10px] text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-2">
                          <span>
                            {msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                          </span>
                          {!isUser && msg.tokens_used > 0 && (
                            <span className="font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-indigo-600 dark:text-indigo-300">
                              {msg.tokens_used.toLocaleString()} {t('tokensUsedTurn')}
                            </span>
                          )}
                        </div>

                        {!isUser && (
                          <div className="flex items-center gap-3 opacity-80 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={() => handleSpeakMessage(msg.id || index, msg.content)}
                              className="hover:text-indigo-500 dark:hover:text-indigo-300 transition-colors flex items-center gap-1"
                              title={speakingMsgId === (msg.id || index) ? 'Stop speaking' : 'Listen aloud'}
                            >
                              {speakingMsgId === (msg.id || index) ? (
                                <VolumeX className="w-3 h-3 text-rose-500" />
                              ) : (
                                <Volume2 className="w-3 h-3" />
                              )}
                              <span>{speakingMsgId === (msg.id || index) ? 'Stop' : 'Listen'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyMessage(msg.id || index, msg.content)}
                              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors flex items-center gap-1"
                              title="Copy response"
                            >
                              {copiedMsgId === (msg.id || index) ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>Copy</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {/* Submitting Loading Indicator */}
            {isSubmitting && (
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/20 flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4 animate-spin" />
                </div>
                <div className="bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/60 rounded-2xl rounded-tl-none p-3.5 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 shadow-sm">
                  <div className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
                  <span>
                    {voiceStatus === 'transcribing'
                      ? 'Understanding your voice with Gemini...'
                      : 'FinAIOS Copilot is checking your live ledger...'}
                  </span>
                </div>
              </div>
            )}

            {/* Error Message & Retry Action */}
            {errorState && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-300">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span className="truncate">{errorState.message}</span>
                </div>
                {errorState.lastQuery && (
                  <Button
                    variant="outline"
                    size="sm"
                    icon={RotateCcw}
                    onClick={() => handleSendMessage(errorState.lastQuery)}
                    className="shrink-0 text-xs py-1"
                  >
                    Retry
                  </Button>
                )}
              </div>
            )}

            <div ref={chatBottomRef} />
          </div>

          {/* Bottom Chat Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="p-3 sm:p-4 border-t border-slate-200/80 dark:border-white/10 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md shrink-0"
          >
            {voiceStatus && (
              <div className="mb-2 flex items-center justify-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-300">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                <span>
                  {voiceStatus === 'listening'
                    ? 'Listening... speak naturally (click stop when done)'
                    : 'Transcribing and analyzing your voice with Gemini...'}
                </span>
              </div>
            )}
            <div className="flex items-end gap-2">
              <textarea
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask FinAIOS anything, use voice, or type naturally..."
                rows={1}
                disabled={isSubmitting}
                className="flex-1 resize-none max-h-32 min-h-[44px] py-2.5 px-3.5 rounded-xl glass-input text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60 transition-colors"
              />

              <button
                type="button"
                onClick={handleToggleVoice}
                disabled={isSubmitting}
                className={`h-[44px] w-[44px] shrink-0 flex items-center justify-center rounded-xl border transition-all shadow-sm ${
                  isRecording
                    ? 'bg-rose-500 hover:bg-rose-600 text-white border-rose-500 animate-pulse'
                    : 'bg-slate-100 hover:bg-indigo-50 dark:bg-white/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/10'
                }`}
                title={isRecording ? 'Stop voice input' : 'Speak to FinAIOS Copilot'}
                aria-label={isRecording ? 'Stop voice input' : 'Start voice input'}
              >
                {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <button
                type="submit"
                disabled={!inputMessage.trim() || isSubmitting}
                className="h-[44px] w-[44px] shrink-0 flex items-center justify-center rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white transition-all shadow-md"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[10px] text-slate-500 mt-1.5 text-center">
              FinAIOS Copilot uses Gemini AI + live SQL tools for accurate answers from your ledger.
            </p>
          </form>
        </GlassCard>
      </div>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deletingConvId}
        onClose={() => setDeletingConvId(null)}
        onConfirm={handleDeleteConversation}
        title="Delete Conversation"
        message="Are you sure you want to delete this conversation and all associated financial query logs? This action cannot be undone."
        confirmText="Delete Chat"
        type="danger"
      />
    </div>
  );
};
