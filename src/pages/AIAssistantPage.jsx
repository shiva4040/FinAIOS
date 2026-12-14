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
  MicOff,
  Square,
  Volume2,
  VolumeX,
  Lock,
  Menu,
  MoreVertical,
  History,
  Crown,
  Search,
  ChevronDown,
  ChevronRight,
  Gauge,
  Paperclip,
} from 'lucide-react';

export const AIAssistantPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { t, language } = useTheme();
  const { currency, userSettings, fetchTransactions, fetchFinancialSummary, fetchNotifications } = useFinance();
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
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState(''); // '' | 'listening' | 'muted' | 'transcribing'
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [attachedFile, setAttachedFile] = useState(null);

  // History Drawer (3-line toggle) & 3-dot per-conversation action menu
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [openMenuConvId, setOpenMenuConvId] = useState(null);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showUsagePanel, setShowUsagePanel] = useState(false);
  const [switchingModel, setSwitchingModel] = useState(false);

  const chatContainerRef = useRef(null);
  const chatBottomRef = useRef(null);
  const isAtBottomRef = useRef(true);
  const hasInitializedConvRef = useRef(false);
  const voiceTimerRef = useRef(null);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const mediaStreamRef = useRef(null);
  const skipVoiceAutoSendRef = useRef(false);
  const ttsAudioRef = useRef(null);
  const manualStopRef = useRef(false);
  const isMicMutedRef = useRef(false);
  const accumulatedTranscriptRef = useRef('');
  const speechRecBrokenRef = useRef(false);
  const silenceTimeoutRef = useRef(null);
  const handsFreeVoiceRef = useRef(false);
  const vadCleanupRef = useRef(null);
  const fileInputRef = useRef(null);

  // Load conversations on mount cleanly WITHOUT snapping back when New Chat resets activeConvId to null
  const loadConversations = useCallback(async () => {
    if (!apiClient.getToken() || isGuestAccount) {
      return;
    }
    try {
      const convList = await assistantApi.getConversations(30);
      setConversations(convList);
      hasInitializedConvRef.current = true;
    } catch (err) {
      console.error('Failed to load conversations:', err);
    }
  }, [isGuestAccount]);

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
  const handleSendMessage = async (textToSend, { fromVoice = false } = {}) => {
    const rawText = (textToSend || inputMessage).trim();
    if ((!rawText && !attachedFile) || isSubmitting) return;
    const attachPrefix = attachedFile
      ? `[Attachment: ${attachedFile.name}]${attachedFile.previewText ? `\n${attachedFile.previewText}` : ''}\n`
      : '';
    const text = `${attachPrefix}${rawText || `Analyze attached file: ${attachedFile?.name}`}`.trim();
    setAttachedFile(null);

    // Auto-stop active microphone / speech recognition when user clicks Send
    if (isRecording || recognitionRef.current || (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive')) {
      skipVoiceAutoSendRef.current = true;
      stopVoiceCapture();
    }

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
      const response = await assistantApi.chat(
        text,
        activeConvId,
        currency || 'INR',
        fromVoice ? 'voice' : 'text'
      );
      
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
        hasInitializedConvRef.current = true;
        setActiveConvId(response.conversation_id);
      }

      if (
        response.tools_called?.some(
          (tc) => (tc.tool === 'record_transaction' || tc.tool === 'record_udhaar') && tc.result?.recorded
        )
      ) {
        Promise.allSettled([
          fetchTransactions?.(),
          fetchFinancialSummary?.(),
          fetchNotifications?.(),
        ]);
      }

      if (fromVoice && response.message) {
        handleSpeakMessage(assistantMsg.id, response.message);
      }

      if (typeof response.free_tokens_remaining === 'number') {
        setAiConfig((prev) => ({
          ...(prev || {}),
          configured: !response.trial_exhausted && (response.key_source === 'user' || response.key_source === 'environment'),
          source: response.key_source || prev?.source || 'none',
          plan_tier: response.plan_tier || prev?.plan_tier || 'basic',
          plan_label: response.plan_label || prev?.plan_label || 'Starter Free',
          free_tokens_used: response.free_tokens_used ?? prev?.free_tokens_used ?? 0,
          free_tokens_limit: response.free_tokens_limit ?? prev?.free_tokens_limit ?? 1000,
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
    hasInitializedConvRef.current = true;
    setActiveConvId(null);
    setMessages([]);
    setErrorState(null);
    setInputMessage('');
    setOpenMenuConvId(null);
    setShowHistoryDrawer(false);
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
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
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

  const stopVoiceTimer = () => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    setVoiceSeconds(0);
  };

  const startVoiceTimer = () => {
    stopVoiceTimer();
    voiceTimerRef.current = setInterval(() => {
      setVoiceSeconds((s) => s + 1);
    }, 1000);
  };

  const formatTimer = (sec) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const stopAllSpeech = () => {
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.src = '';
      } catch {}
      ttsAudioRef.current = null;
    }
    try {
      window.FinaiosNative?.stopSpeaking?.();
    } catch {}
    try {
      window.speechSynthesis?.cancel?.();
    } catch {}
  };

  const handleSpeakMessage = async (msgId, content) => {
    const cleanText = String(content || '')
      .replace(/<!--DRAFT:\{.*?\}-->/g, '')
      .replace(/[*_`#>-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanText) return;
    const hasDevanagari = /[\u0900-\u097F]/.test(cleanText);
    const langCode = hasDevanagari ? 'hi-IN' : 'en-IN';

    if (speakingMsgId === msgId) {
      stopAllSpeech();
      setSpeakingMsgId(null);
      return;
    }
    stopAllSpeech();
    setSpeakingMsgId(msgId);

    // 1. Server-side natural neural voice (SwaraNeural / NeerjaNeural) — works on every Android APK, Desktop & Web
    try {
      const blob = await assistantApi.speakTts(cleanText, langCode);
      const audioUrl = URL.createObjectURL(blob);
      const audio = new Audio(audioUrl);
      ttsAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(audioUrl);
        ttsAudioRef.current = null;
        setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
        if (handsFreeVoiceRef.current && !manualStopRef.current && !isMicMutedRef.current) {
          setTimeout(() => {
            if (handsFreeVoiceRef.current && !manualStopRef.current && !isMicMutedRef.current) {
              handleToggleVoice();
            }
          }, 220);
        }
      };
      audio.onerror = () => {
        URL.revokeObjectURL(audioUrl);
        ttsAudioRef.current = null;
        setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
      };
      await audio.play();
      return;
    } catch {
      // Fall through to native / browser speech synthesis if offline
    }

    // 2. Android Native TextToSpeech bridge
    if (typeof window !== 'undefined' && window.FinaiosNative?.speak) {
      window.FinaiosNative.speak(cleanText, langCode);
      setTimeout(() => setSpeakingMsgId((cur) => (cur === msgId ? null : cur)), Math.min(20000, Math.max(2500, cleanText.length * 65)));
      return;
    }

    // 3. Browser Web SpeechSynthesis fallback
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    try {
      window.speechSynthesis.resume?.();
    } catch {}
    const utterance = new SpeechSynthesisUtterance(cleanText);
    const voices = window.speechSynthesis.getVoices?.() || [];
    const pickBestVoice = (list) => {
      if (!list.length) return null;
      const hiNatural = list.find((v) => /Swara|Madhur|Google.*हिन्दी|Google.*Hindi/i.test(v.name) && /Natural|Online|Google/i.test(v.name));
      const hiAny = list.find((v) => /hi-IN|Hindi|Swara|Lekha|Heera|Kalpana/i.test(`${v.lang} ${v.name}`));
      const enNatural = list.find((v) => /Neerja|Aria|Jenny|Guy|Samantha|Google US English|Google UK English/i.test(v.name));
      const enAny = list.find((v) => /en-IN|en-US|en-GB/i.test(v.lang));
      if (hasDevanagari) return hiNatural || hiAny || enNatural || enAny;
      return enNatural || hiNatural || enAny || hiAny;
    };
    const preferredVoice = pickBestVoice(voices);
    if (preferredVoice) {
      utterance.voice = preferredVoice;
      utterance.lang = preferredVoice.lang;
    } else {
      utterance.lang = hasDevanagari ? 'hi-IN' : 'en-IN';
    }
    utterance.rate = 0.96;
    utterance.pitch = 1.0;
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    setTimeout(() => {
      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeakingMsgId(null);
      }
    }, 40);
  };

  const stopVoiceCapture = () => {
    handsFreeVoiceRef.current = false;
    manualStopRef.current = true;
    isMicMutedRef.current = false;
    setIsMicMuted(false);
    if (silenceTimeoutRef.current) {
      clearTimeout(silenceTimeoutRef.current);
      silenceTimeoutRef.current = null;
    }
    try {
      vadCleanupRef.current?.();
      vadCleanupRef.current = null;
    } catch {}
    stopVoiceTimer();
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

  const handleToggleMute = () => {
    if (!isRecording) return;
    const nextMuted = !isMicMutedRef.current;
    isMicMutedRef.current = nextMuted;
    setIsMicMuted(nextMuted);
    if (nextMuted) {
      setVoiceStatus('muted');
      try {
        recognitionRef.current?.stop?.();
      } catch {}
      try {
        if (mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.pause?.();
        }
      } catch {}
    } else {
      setVoiceStatus('listening');
      try {
        if (mediaRecorderRef.current?.state === 'paused') {
          mediaRecorderRef.current.resume?.();
        } else {
          recognitionRef.current?.start?.();
        }
      } catch {}
    }
  };

  const pickAudioMimeType = () => {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
    for (const mime of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) return mime;
      } catch {}
    }
    return '';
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
      const mimeType = pickAudioMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        try {
          vadCleanupRef.current?.();
          vadCleanupRef.current = null;
        } catch {}
        stopVoiceTimer();
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);
        if (skipVoiceAutoSendRef.current) {
          skipVoiceAutoSendRef.current = false;
          audioChunksRef.current = [];
          setVoiceStatus('');
          return;
        }
        const chunks = audioChunksRef.current;
        if (!chunks.length) {
          setVoiceStatus('');
          return;
        }
        const resolvedMime = recorder.mimeType || mimeType || 'audio/webm';
        const audioBlob = new Blob(chunks, { type: resolvedMime });
        if (audioBlob.size < 128) {
          setVoiceStatus('');
          showToast({
            title: 'No Speech Captured',
            message: 'Speak a little closer to your microphone and try again.',
            type: 'info',
          });
          return;
        }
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
            hasInitializedConvRef.current = true;
            setActiveConvId(response.conversation_id);
          }
          if (typeof response.free_tokens_remaining === 'number') {
            setAiConfig((prev) => ({
              ...(prev || {}),
              free_tokens_used: response.free_tokens_used ?? prev?.free_tokens_used ?? 0,
              free_tokens_limit: response.free_tokens_limit ?? prev?.free_tokens_limit ?? 1000,
              free_tokens_remaining: response.free_tokens_remaining,
              trial_exhausted: Boolean(response.trial_exhausted),
            }));
          }
          if (response.tools_called?.some((tc) => (tc.tool === 'record_transaction' || tc.tool === 'record_udhaar') && tc.result?.recorded)) {
            Promise.allSettled([
              fetchTransactions?.(),
              fetchFinancialSummary?.(),
              fetchNotifications?.(),
            ]);
          }
          if (response.message) {
            handleSpeakMessage(assistantMsg.id, response.message);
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
      recorder.start(250);
      setIsRecording(true);
      setVoiceStatus('listening');
      startVoiceTimer();

      // Voice Activity Detection (auto-stop & send after ~1.6s silence once user has spoken)
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          const dataArr = new Uint8Array(analyser.frequencyBinCount);
          let spokeAtLeastOnce = false;
          let lastSpeechTs = Date.now();
          let active = true;
          const iv = setInterval(() => {
            if (!active || isMicMutedRef.current || recorder.state !== 'recording') return;
            analyser.getByteTimeDomainData(dataArr);
            let sumSq = 0;
            for (let i = 0; i < dataArr.length; i += 1) {
              const v = (dataArr[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / dataArr.length);
            if (rms > 0.02) {
              spokeAtLeastOnce = true;
              lastSpeechTs = Date.now();
            } else if (spokeAtLeastOnce && Date.now() - lastSpeechTs > 1000) {
              active = false;
              clearInterval(iv);
              try {
                if (recorder.state === 'recording') recorder.stop();
              } catch {}
            }
          }, 180);
          vadCleanupRef.current = () => {
            active = false;
            clearInterval(iv);
            try {
              ctx.close();
            } catch {}
          };
        }
      } catch {}
    } catch (err) {
      stopVoiceTimer();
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

    manualStopRef.current = false;
    handsFreeVoiceRef.current = true;
    accumulatedTranscriptRef.current = '';

    const isDesktopShell = typeof window !== 'undefined' && Boolean(window.pywebview);
    const SpeechRecognitionCtor =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (isDesktopShell || speechRecBrokenRef.current || !SpeechRecognitionCtor) {
      await startAudioRecorderFallback();
      return;
    }

    let finalTranscript = '';
    let latestTranscript = '';
    let handedOffToRecorder = false;
    try {
      const recognition = new SpeechRecognitionCtor();
      recognitionRef.current = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'hi-IN';

      recognition.onstart = () => {
        setIsRecording(true);
        setVoiceStatus('listening');
        if (!voiceTimerRef.current) {
          startVoiceTimer();
        }
      };
      recognition.onresult = (event) => {
        let fullFinal = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const textPart = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            fullFinal += `${textPart} `;
          } else {
            interim += textPart;
          }
        }
        finalTranscript = fullFinal;
        const combined = `${accumulatedTranscriptRef.current} ${fullFinal}${interim}`.replace(/\s+/g, ' ').trim();
        latestTranscript = combined;
        setInputMessage(combined);

        if (silenceTimeoutRef.current) {
          clearTimeout(silenceTimeoutRef.current);
          silenceTimeoutRef.current = null;
        }
        if (combined && !isMicMutedRef.current && !manualStopRef.current) {
          silenceTimeoutRef.current = setTimeout(() => {
            const toSend = (accumulatedTranscriptRef.current || latestTranscript).trim();
            if (toSend && !isMicMutedRef.current && !manualStopRef.current) {
              accumulatedTranscriptRef.current = '';
              finalTranscript = '';
              latestTranscript = '';
              skipVoiceAutoSendRef.current = true;
              try {
                recognition.stop();
              } catch {}
              handleSendMessage(toSend, { fromVoice: true });
            }
          }, 900);
        }
      };
      recognition.onerror = async (event) => {
        if (event.error === 'no-speech' && !manualStopRef.current) {
          return;
        }
        if (['network', 'service-not-allowed', 'not-allowed', 'language-not-supported', 'audio-capture'].includes(event.error)) {
          speechRecBrokenRef.current = true;
          handedOffToRecorder = true;
          stopVoiceTimer();
          setIsRecording(false);
          setVoiceStatus('');
          await startAudioRecorderFallback();
        } else if (event.error !== 'aborted') {
          handedOffToRecorder = true;
          stopVoiceTimer();
          setIsRecording(false);
          setVoiceStatus('');
          showToast({
            title: 'Voice Input Notice',
            message: `Speech error (${event.error}). Starting audio recorder instead...`,
            type: 'info',
          });
          await startAudioRecorderFallback();
        }
      };
      recognition.onend = async () => {
        if (handedOffToRecorder) return;
        if (finalTranscript.trim()) {
          accumulatedTranscriptRef.current = `${accumulatedTranscriptRef.current} ${finalTranscript}`.replace(/\s+/g, ' ').trim();
          finalTranscript = '';
        }
        if (isMicMutedRef.current && !manualStopRef.current && !skipVoiceAutoSendRef.current) {
          return;
        }
        if (!manualStopRef.current && !skipVoiceAutoSendRef.current) {
          const pendingSpoken = (accumulatedTranscriptRef.current || latestTranscript).trim();
          if (pendingSpoken) {
            accumulatedTranscriptRef.current = '';
            finalTranscript = '';
            latestTranscript = '';
            stopVoiceTimer();
            setIsRecording(false);
            setVoiceStatus('');
            handleSendMessage(pendingSpoken, { fromVoice: true });
            return;
          }
          try {
            recognition.start();
            return;
          } catch {
            // Fall through to finish if restart is blocked
          }
        }
        stopVoiceTimer();
        setIsRecording(false);
        setVoiceStatus('');
        if (skipVoiceAutoSendRef.current) {
          skipVoiceAutoSendRef.current = false;
          return;
        }
        const spoken = (accumulatedTranscriptRef.current || latestTranscript).trim();
        if (spoken) {
          handleSendMessage(spoken, { fromVoice: true });
        } else if (!manualStopRef.current) {
          await startAudioRecorderFallback();
        } else {
          showToast({
            title: 'No Speech Detected',
            message: 'Tap the mic and speak clearly, then tap Stop to send.',
            type: 'info',
          });
        }
      };
      recognition.start();
    } catch {
      speechRecBrokenRef.current = true;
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

  const filteredConversations = conversations.filter((conv) => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return (conv.title || 'Untitled Chat').toLowerCase().includes(q);
  });

  const activeTier = (aiConfig?.plan_tier || userSettings?.plan_tier || 'basic').toLowerCase();
  const tierVisual =
    activeTier === 'gold'
      ? {
          label: 'Gold',
          pillClass:
            'bg-gradient-to-r from-amber-500/20 to-yellow-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
          barClass: 'bg-gradient-to-r from-amber-500 to-yellow-400',
          cap: 'Voice + Chat Auto-Ledger Active',
        }
      : activeTier === 'pro'
        ? {
            label: 'Silver',
            pillClass:
              'bg-gradient-to-r from-indigo-500/20 to-violet-500/20 text-indigo-800 dark:text-indigo-300 border-indigo-500/40',
            barClass: 'bg-gradient-to-r from-indigo-500 to-violet-500',
            cap: 'Chat Auto-Ledger Active',
          }
        : {
            label: 'Starter Free',
            pillClass:
              'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-white/15',
            barClass: 'bg-indigo-500',
            cap: 'Read-Only Q&A Trial',
          };

  const renderConversationRow = (conv) => {
    const isActive = conv.id === activeConvId;
    const isEditing = conv.id === editingConvId;
    const isMenuOpen = conv.id === openMenuConvId;

    return (
      <div
        key={conv.id}
        onClick={() => {
          if (isEditing) return;
          hasInitializedConvRef.current = true;
          setActiveConvId(conv.id);
          setOpenMenuConvId(null);
          setShowHistoryDrawer(false);
        }}
        className={`group relative flex items-center justify-between p-2.5 rounded-xl text-xs transition-all cursor-pointer ${
          isActive
            ? 'bg-indigo-50 dark:bg-indigo-600/20 text-indigo-700 dark:text-indigo-200 border border-indigo-300 dark:border-indigo-500/40 shadow-sm'
            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/50 border border-transparent'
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
              className="w-full bg-white dark:bg-slate-900 border border-indigo-500/60 rounded px-2 py-1 text-slate-900 dark:text-slate-100 text-xs focus:outline-none"
              autoFocus
            />
            <button
              type="button"
              onClick={() => handleSaveRename(conv.id)}
              className="p-1 hover:text-emerald-500 text-slate-500"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setEditingConvId(null)}
              className="p-1 hover:text-rose-500 text-slate-500"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
            <div className="flex-1 min-w-0 pr-2">
              <p className="font-medium truncate">{conv.title || 'Untitled Chat'}</p>
              <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                {new Date(conv.created_at).toLocaleDateString()}
              </p>
            </div>

            <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setOpenMenuConvId((prev) => (prev === conv.id ? null : conv.id))}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
                title="Chat options"
                aria-label="Chat options"
              >
                <MoreVertical className="w-3.5 h-3.5" />
              </button>

              {isMenuOpen && (
                <div className="absolute right-0 top-7 w-32 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/15 shadow-xl p-1 z-40 animate-fade-in">
                  <button
                    type="button"
                    onClick={() => {
                      handleStartRename(conv);
                      setOpenMenuConvId(null);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-white/10"
                  >
                    <Edit2 className="w-3 h-3 text-indigo-500" />
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeletingConvId(conv.id);
                      setOpenMenuConvId(null);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="h-[calc(100dvh-7.5rem)] sm:h-[calc(100dvh-8.5rem)] lg:h-[calc(100dvh-9.5rem)] min-h-[520px] flex flex-col gap-3 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setShowHistoryDrawer((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-indigo-50 dark:bg-white/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/10 transition-colors shrink-0"
            title="Toggle Chat History Drawer"
            aria-label="Toggle Chat History"
          >
            <Menu className="w-4 h-4" />
            <span className="hidden sm:inline text-xs font-semibold">History</span>
            {conversations.length > 0 && (
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                {conversations.length}
              </span>
            )}
          </button>

          <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-500 dark:text-indigo-400">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-sans flex flex-wrap items-center gap-2">
              {t('copilotTitle')}
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live User{user?.name ? ` • ${user.name.split(' ')[0]}` : ''}
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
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

      {/* Polished Workspace Plan Tier & Live Token Status Bar */}
      {aiConfig && (
        <div className="px-4 py-2.5 rounded-2xl glass-panel border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 shadow-sm">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
            <Link
              to="/settings/plans"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-transform hover:scale-[1.02] ${tierVisual.pillClass}`}
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{tierVisual.label}</span>
            </Link>

            <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              {aiConfig.source === 'user'
                ? `BYOK Active (${aiConfig.provider?.toUpperCase()} • ${aiConfig.model || 'Auto'})`
                : tierVisual.cap}
            </span>

            {aiConfig.source !== 'user' && (
              <div className="flex items-center gap-2 flex-1 min-w-[140px] max-w-xs">
                <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      aiConfig.trial_exhausted ? 'bg-rose-500' : tierVisual.barClass
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(
                          0,
                          ((aiConfig.free_tokens_remaining ?? 0) /
                            Math.max(1, aiConfig.free_tokens_limit ?? 1000)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px]">
            {aiConfig.source !== 'user' && (
              <span className="text-slate-600 dark:text-slate-300 font-semibold">
                {Math.min(
                  100,
                  Math.max(
                    0,
                    Math.round(
                      ((aiConfig.free_tokens_remaining ?? 0) /
                        Math.max(1, aiConfig.free_tokens_limit ?? 1000)) *
                        100
                    )
                  )
                )}% credits left
              </span>
            )}
            <Link
              to="/settings/plans"
              className="px-2.5 py-1 rounded-lg font-sans text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition-colors"
            >
              {activeTier === 'gold' ? 'Gold Unlocked ✓' : 'Silver / Gold Plans →'}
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

      {/* Main Chat Layout: History Sidebar + Active Chat Window */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 flex-1 min-h-0 relative">
        {/* Mobile / Toggled History Slide-over Drawer */}
        {showHistoryDrawer && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
              onClick={() => setShowHistoryDrawer(false)}
            />
            <div className="relative w-72 max-w-[85vw] h-full bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-white/10 p-4 flex flex-col gap-3 z-10 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <History className="w-4 h-4 text-indigo-500" />
                  Chat History ({conversations.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowHistoryDrawer(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search past chats..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg glass-input text-xs text-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
                {filteredConversations.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">No conversations found.</div>
                ) : (
                  filteredConversations.map(renderConversationRow)
                )}
              </div>
            </div>
          </div>
        )}

        {/* Desktop Left Drawer: Conversations List */}
        <GlassCard className={`${showHistoryDrawer ? 'hidden' : 'hidden lg:flex'} flex-col p-3.5 space-y-3 overflow-hidden`}>
          <div className="flex items-center justify-between px-1 pt-0.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-indigo-500" />
              Chat History
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              {conversations.length}
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search chats..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg glass-input text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
            {filteredConversations.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No past conversations.
              </div>
            ) : (
              filteredConversations.map(renderConversationRow)
            )}
          </div>
        </GlassCard>

        {/* Right Pane: Active Chat Window */}
        <GlassCard className={`${showHistoryDrawer ? 'lg:col-span-4' : 'lg:col-span-3'} flex flex-col p-0 overflow-hidden relative border border-slate-200/80 dark:border-white/10`}>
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
                        <>
                          <MarkdownRenderer content={String(msg.content || '').replace(/<!--DRAFT:\{.*?\}-->/g, '').trim()} />
                          {String(msg.content || '').includes('<!--DRAFT:') && index === messages.length - 1 && (
                            <div className="flex flex-wrap items-center gap-2 mt-3 pt-2.5 border-t border-slate-200/70 dark:border-white/10">
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => handleSendMessage('Yes, confirm and save')}
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                              >
                                Confirm &amp; Save (हाँ)
                              </button>
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => handleSendMessage('No, cancel')}
                                className="px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors disabled:opacity-50"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </>
                      )}

                      {/* Copy & Meta Footer */}
                      <div className="flex items-center justify-between gap-3 mt-2 pt-2 border-t border-slate-200/70 dark:border-white/5 text-[10px] text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-2">
                          <span>
                            {msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                          </span>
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
                    ? `Listening (${formatTimer(voiceSeconds)}) — tap Mute to pause or Stop to send`
                    : voiceStatus === 'muted'
                    ? `Mic Muted (${formatTimer(voiceSeconds)}) — tap Unmute to continue`
                    : 'Transcribing your voice and updating FinAIOS...'}
                </span>
              </div>
            )}
            {attachedFile && (
              <div className="mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-xs text-indigo-700 dark:text-indigo-200">
                <span className="truncate font-medium">Attached: {attachedFile.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachedFile(null)}
                  className="p-0.5 hover:text-rose-500"
                  aria-label="Remove attachment"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf,.csv,.txt"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  let previewText = '';
                  if (file.type.startsWith('text/') || /\.(csv|txt)$/i.test(file.name)) {
                    try {
                      previewText = (await file.text()).slice(0, 1500);
                    } catch {}
                  }
                  setAttachedFile({ name: file.name, type: file.type, previewText });
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSubmitting}
                className="h-[44px] w-[44px] shrink-0 flex items-center justify-center rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 hover:bg-indigo-50 dark:bg-white/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 transition-colors"
                title="Attach receipt, CSV, or file"
                aria-label="Attach file"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <textarea
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask FinAIOS anything, use voice, or type naturally..."
                rows={1}
                disabled={isSubmitting}
                className="flex-1 resize-none max-h-32 min-h-[44px] py-2.5 px-3.5 rounded-xl glass-input text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60 transition-colors"
              />

              {isRecording && (
                <button
                  type="button"
                  onClick={handleToggleMute}
                  disabled={isSubmitting}
                  className={`h-[44px] w-[44px] shrink-0 flex items-center justify-center rounded-xl border transition-all shadow-sm ${
                    isMicMuted
                      ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/10'
                  }`}
                  title={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                  aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                >
                  {isMicMuted ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                </button>
              )}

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
                disabled={(!inputMessage.trim() && !attachedFile) || isSubmitting}
                className="h-[44px] w-[44px] shrink-0 flex items-center justify-center rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white transition-all shadow-md"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[10px] text-slate-500 mt-1.5 text-center">
              FinAIOS Copilot uses Gemini AI + live SQL tools for accurate answers from your ledger.
            </p>
            {(() => {
              const currentTier = (aiConfig?.plan_tier || user?.plan_tier || 'basic').toLowerCase();
              const hasCustomKey = Boolean(aiConfig?.has_custom_key || aiConfig?.source === 'user');
              const activeModelId = aiConfig?.model_name || 'gemini-2.5-flash-lite';
              const totalLimit = Math.max(1, aiConfig?.free_tokens_limit ?? 1000);
              const usedTokens = Math.max(0, aiConfig?.free_tokens_used ?? 0);
              const remainingTokens = Math.max(
                0,
                aiConfig?.free_tokens_remaining ?? totalLimit - usedTokens
              );
              const weeklyPctLeft = Math.max(0, Math.min(100, Math.round((remainingTokens / totalLimit) * 100)));
              const isPremiumTier = currentTier === 'pro' || currentTier === 'gold';
              const nowMs = Date.now();
              const BURST_MS = 3 * 3600 * 1000;
              const PLAN_MS = (isPremiumTier ? 7 * 24 : 24) * 3600 * 1000;

              let burstResetAt = nowMs + BURST_MS;
              let burstOffset = 0;
              let planResetAt = nowMs + PLAN_MS;
              try {
                const storedBurstAt = Number(localStorage.getItem('finaios_burst_reset_at') || 0);
                if (!storedBurstAt || storedBurstAt <= nowMs) {
                  burstResetAt = nowMs + BURST_MS;
                  burstOffset = usedTokens;
                  localStorage.setItem('finaios_burst_reset_at', String(burstResetAt));
                  localStorage.setItem('finaios_burst_offset', String(burstOffset));
                } else {
                  burstResetAt = storedBurstAt;
                  burstOffset = Number(localStorage.getItem('finaios_burst_offset') || 0);
                }
                const storedPlanAt = Number(localStorage.getItem('finaios_plan_reset_at') || 0);
                if (!storedPlanAt || storedPlanAt <= nowMs) {
                  planResetAt = nowMs + PLAN_MS;
                  localStorage.setItem('finaios_plan_reset_at', String(planResetAt));
                } else {
                  planResetAt = storedPlanAt;
                }
              } catch {}

              const formatResetIn = (targetMs) => {
                const diff = Math.max(0, targetMs - nowMs);
                const totalMins = Math.floor(diff / 60000);
                const days = Math.floor(totalMins / (24 * 60));
                const hrs = Math.floor((totalMins % (24 * 60)) / 60);
                const mins = totalMins % 60;
                if (days > 0) return `Resets in ${days}d ${hrs}h`;
                if (hrs > 0) return `Resets in ${hrs}h ${mins}m`;
                return `Resets in ${Math.max(1, mins)}m`;
              };

              const burstQuota = Math.max(250, Math.round(totalLimit * 0.25));
              const burstUsed = Math.min(burstQuota, Math.max(0, usedTokens - burstOffset));
              const dailyPctLeft = Math.max(0, Math.min(100, Math.round(((burstQuota - burstUsed) / burstQuota) * 100)));
              const planResetLabel = formatResetIn(planResetAt);
              const burstResetLabel = formatResetIn(burstResetAt);

              const modelCatalog = [
                { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', badge: 'Free Default', provider: 'gemini', locked: false },
                { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', badge: 'Silver Pro', provider: 'gemini', locked: !hasCustomKey && currentTier === 'basic' },
                { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', badge: 'Gold AI', provider: 'gemini', locked: !hasCustomKey && currentTier !== 'gold' },
                { id: 'gpt-4o-mini', label: 'GPT-4o Mini', badge: 'BYOK / Gold', provider: 'openai', locked: !hasCustomKey && currentTier !== 'gold' },
              ];
              const activeMeta = modelCatalog.find((m) => m.id === activeModelId) || {
                id: activeModelId,
                label: activeModelId,
                badge: currentTier === 'gold' ? 'Gold' : currentTier === 'pro' ? 'Silver' : 'Free',
              };

              const handleSelectModel = async (item) => {
                if (item.locked) {
                  setShowModelMenu(false);
                  navigate('/settings/plans');
                  return;
                }
                setSwitchingModel(true);
                try {
                  const updated = await assistantApi.updateConfig({
                    provider: item.provider,
                    model: item.id,
                  });
                  setAiConfig((prev) => ({ ...(prev || {}), ...updated, model_name: item.id }));
                  setShowModelMenu(false);
                  showToast({
                    title: 'Model Switched',
                    message: `Now using ${item.label}.`,
                    type: 'success',
                  });
                } catch (err) {
                  showToast({
                    title: 'Model Switch Failed',
                    message: err?.message || 'Unable to switch active model.',
                    type: 'error',
                  });
                } finally {
                  setSwitchingModel(false);
                }
              };

              const Ring = ({ pct }) => (
                <svg className="w-4 h-4 -rotate-90" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    fill="none"
                    stroke="#22c55e"
                    strokeWidth="2.5"
                    strokeDasharray={56.5}
                    strokeDashoffset={56.5 - (56.5 * pct) / 100}
                    strokeLinecap="round"
                  />
                </svg>
              );

              return (
                <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-white/5 flex flex-wrap items-center justify-between gap-2 relative">
                  <div className="relative">
                    <button
                      type="button"
                      disabled={switchingModel}
                      onClick={() => setShowModelMenu((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 hover:bg-indigo-50 dark:bg-white/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/10 transition-colors"
                    >
                      <Sparkles className="w-3 h-3 text-indigo-500" />
                      <span>{activeMeta.label}</span>
                      <ChevronDown className="w-3 h-3 opacity-70" />
                    </button>

                    {showModelMenu && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => {
                            setShowModelMenu(false);
                            setShowUsagePanel(false);
                          }}
                        />
                        <div className="absolute bottom-9 left-0 z-40 flex flex-col sm:flex-row items-start gap-2">
                          <div className="w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/15 shadow-2xl p-2 space-y-1">
                            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Model
                            </div>
                            {modelCatalog.map((item) => {
                              const isSelected = item.id === activeModelId;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => handleSelectModel(item)}
                                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                                    isSelected
                                      ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 font-semibold'
                                      : 'hover:bg-slate-100 dark:hover:bg-white/5 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <span className="truncate">{item.label}</span>
                                  <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                    {item.locked ? item.badge : isSelected ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : item.badge}
                                  </span>
                                </button>
                              );
                            })}

                            <div className="border-t border-slate-200 dark:border-white/10 pt-1 mt-1">
                              <button
                                type="button"
                                onClick={() => setShowUsagePanel((prev) => !prev)}
                                className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
                              >
                                <span className="inline-flex items-center gap-2">
                                  <Gauge className="w-3.5 h-3.5 text-indigo-500" />
                                  <span>View Usage</span>
                                </span>
                                <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                              </button>
                            </div>

                            <div className="border-t border-slate-200 dark:border-white/10 pt-2 px-2 pb-1 flex items-center justify-between gap-2">
                              <div>
                                <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                                  {currentTier === 'gold' ? 'Gold Executive' : currentTier === 'pro' ? 'Silver Pro' : 'Starter Free'}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {hasCustomKey ? 'Unlimited · Own API Key' : `${weeklyPctLeft}% credits left`}
                                </div>
                              </div>
                              {currentTier !== 'gold' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowModelMenu(false);
                                    navigate('/settings/plans');
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
                                >
                                  Upgrade
                                </button>
                              )}
                            </div>
                          </div>

                          {showUsagePanel && !hasCustomKey && (
                            <div className="w-60 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/15 shadow-2xl p-3 space-y-3">
                              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                Live Credit Usage
                              </div>
                              <div className="space-y-2.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <div>
                                    <div className="font-medium text-slate-800 dark:text-slate-200">
                                      {isPremiumTier ? 'Weekly limit' : 'Daily limit'}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-mono">
                                      {planResetLabel}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                                    <span>{weeklyPctLeft}% left</span>
                                    <Ring pct={weeklyPctLeft} />
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <div>
                                    <div className="font-medium text-slate-800 dark:text-slate-200">3-hour limit</div>
                                    <div className="text-[10px] text-slate-500 font-mono">
                                      {burstResetLabel}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                                    <span>{dailyPctLeft}% left</span>
                                    <Ring pct={dailyPctLeft} />
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowModelMenu(true);
                      setShowUsagePanel(true);
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 hover:text-indigo-500 transition-colors"
                  >
                    <Gauge className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{weeklyPctLeft}% credits left · {activeMeta.badge}</span>
                  </button>
                </div>
              );
            })()}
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
