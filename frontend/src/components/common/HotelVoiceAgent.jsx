import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { format, isToday, isPast } from 'date-fns';
import {
  Mic,
  MicOff,
  X,
  Send,
  Volume2,
  VolumeX,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ArrowRight
} from 'lucide-react';
import { parseHotelVoiceCommand, devanagariToHinglish, toEnglishNameCase } from '../../utils/voiceCommandParser';
import { dispatchVoiceFrontendAction } from '../../utils/voiceActionDispatcher';
import { createVoiceAudioGuard } from '../../utils/voiceAudioGuard';
import { apiCache } from '../../utils/apiCache';
import { printRestaurantReceipt } from '../../utils/restaurantReceiptPrint';
import { useToast } from '../ui/Toast';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const IS_MOBILE_OR_SAFARI =
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
    /^((?!chrome|android).)*safari/i.test(navigator.userAgent));

const QUICK_PROMPTS = [
  'Aaj ka poora summary batao',
  'Kitne room khali hain?',
  'Aaj ka kharcha aur collection?',
  'Restaurant sale & laundry status',
  'Pending dues batao'
];

const TEACH_INTENTS = [
  { intent: 'CHECK_IN', label: 'Check-In' },
  { intent: 'CHECK_OUT', label: 'Check-Out' },
  { intent: 'EXTEND_STAY', label: 'Extend' },
  { intent: 'COLLECT_PAYMENT', label: 'Payment' },
  { intent: 'QUERY_SUMMARY', label: 'Full Summary' },
  { intent: 'QUERY_VACANT', label: 'Vacant Rooms' },
  { intent: 'QUERY_OCCUPIED', label: 'Occupancy' },
  { intent: 'QUERY_OVERDUE', label: 'Overdue' },
  { intent: 'QUERY_COLLECTION', label: 'Collection' },
  { intent: 'QUERY_EXPENSES', label: 'Expenses' },
  { intent: 'QUERY_DUES', label: 'Pending Dues' },
  { intent: 'QUERY_ARRIVALS', label: 'Arrivals' },
  { intent: 'QUERY_RESTAURANT', label: 'Restaurant' },
  { intent: 'QUERY_LAUNDRY', label: 'Laundry' },
  { intent: 'NAV_RESERVATIONS', label: 'Reservations' },
  { intent: 'NAV_POS', label: 'Restaurant POS' },
  { intent: 'NAV_ROOMS', label: 'Rooms' },
  { intent: 'NAV_REGISTER', label: 'Daily Register' }
];

function mergePhraseIntoLocalBrain(prevBrain, phrase, intent) {
  const cleanPhrase = String(phrase || '').trim().toLowerCase().slice(0, 140);
  const base = prevBrain || { phrases: [], tokenWeights: {}, intentCounts: {}, totalCommands: 0 };
  const phrases = [...(base.phrases || [])];
  const idx = phrases.findIndex((p) => p.phrase === cleanPhrase);
  if (idx !== -1) {
    phrases[idx] = { ...phrases[idx], intent, hits: (phrases[idx].hits || 1) + 3 };
  } else {
    phrases.push({ phrase: cleanPhrase, intent, hits: 3 });
  }
  const tokenWeights = { ...(base.tokenWeights || {}) };
  const tokens = cleanPhrase
    .replace(/\b\d+\b/g, ' ')
    .replace(/[^a-z\u0900-\u097F\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  for (const tok of tokens) {
    tokenWeights[tok] = { ...(tokenWeights[tok] || {}), [intent]: ((tokenWeights[tok]?.[intent] || 0) + 3) };
  }
  return {
    ...base,
    phrases: phrases.slice(-200),
    tokenWeights,
    totalCommands: (base.totalCommands || 0) + 1
  };
}

// Pre-warm browser TTS voices so Chrome/macOS immediately picks the clearest Indian voice on turn 1
let _cachedVoices = [];
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  const refreshVoices = () => {
    try { _cachedVoices = window.speechSynthesis.getVoices() || []; } catch (_) {}
  };
  refreshVoices();
  window.speechSynthesis.onvoiceschanged = refreshVoices;
}

function playSuccessChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [659.25, 880, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      gain.gain.setValueAtTime(0.06, now + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.17);
    });
    setTimeout(() => ctx.close().catch(() => {}), 450);
  } catch (_) {}
}

function pickBestVoice(lang) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = _cachedVoices.length > 0 ? _cachedVoices : (window.speechSynthesis.getVoices() || []);
  if (voices.length === 0) return null;
  if (lang === 'hi-IN') {
    return (
      voices.find((v) => /google.*हिन्दी|google.*hindi/i.test(v.name)) ||
      voices.find((v) => /swara|madhur|lekha|kalpana|hemant/i.test(v.name)) ||
      voices.find((v) => v.lang?.toLowerCase() === 'hi-in') ||
      voices.find((v) => v.lang?.toLowerCase().startsWith('hi')) ||
      null
    );
  }
  return (
    voices.find((v) => /google.*english.*india/i.test(v.name)) ||
    voices.find((v) => /neerja|prabhat|rishi|veena/i.test(v.name)) ||
    voices.find((v) => v.lang?.toLowerCase() === 'en-in') ||
    voices.find((v) => v.lang?.toLowerCase().startsWith('en')) ||
    null
  );
}

const WAKE_WORD_REGEX =
  /(?:hello|halo|helo|hey|hi|ok|okay|हेलो|हैलो|हे|हाय)\s*(?:n[\s.-]*x|nx|enex|anix|annex|next|एन[\s.-]*एक्स|एनएक्स|नेक्स्ट|एनेक्स)(?=\s|$|[,.।!?])|(?:nx|एनएक्स)\s*(?:suno|सुनो|start|शुरू)(?=\s|$|[,.।!?])/i;

function extractWakeWordCommand(transcript) {
  const raw = String(transcript || '').trim();
  if (!raw) return { matched: false, trailingCommand: '' };
  const match = raw.match(WAKE_WORD_REGEX);
  if (!match) return { matched: false, trailingCommand: '' };
  const afterIdx = (match.index || 0) + match[0].length;
  const trailing = raw
    .slice(afterIdx)
    .replace(/^[\s,.:;!?-]+/, '')
    .trim();
  return { matched: true, trailingCommand: trailing };
}

function playWakeChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12); // A5
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.23);
    setTimeout(() => ctx.close().catch(() => {}), 300);
  } catch (_) {}
}

/**
 * Natural Voice Output: speaks proper Devanagari Hindi for hi-IN (so TTS sounds natural & crystal clear!)
 * and crisp Indian English for en-IN.
 */
let _globalAfterSpeakHook = null;
let _globalSpeakingRef = { current: false };
let _globalBeforeSpeakHook = null;
let _globalSpeakingStateSetter = null;
let _speakSessionId = 0;

function cancelCurrentSpeech() {
  _speakSessionId += 1;
  _globalSpeakingRef.current = false;
  _globalSpeakingStateSetter?.(false);
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  } catch (_) {}
}

function speakReply(hiText, enText, lang = 'hi-IN', enabled = true, onDone = null) {
  const mySession = ++_speakSessionId;
  const runDone = () => {
    // 320ms acoustic echo cooldown so the mic NEVER picks up the tail of our own speaker output!
    setTimeout(() => {
      if (mySession !== _speakSessionId) return;
      _globalSpeakingRef.current = false;
      _globalSpeakingStateSetter?.(false);
      if (onDone) onDone();
      else if (_globalAfterSpeakHook) _globalAfterSpeakHook();
    }, 320);
  };
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    _globalSpeakingRef.current = false;
    _globalSpeakingStateSetter?.(false);
    setTimeout(runDone, 150);
    return;
  }
  try {
    // Immediately pause active mic BEFORE speaking so STT never hears agent's own voice!
    _globalSpeakingRef.current = true;
    _globalSpeakingStateSetter?.(true);
    _globalBeforeSpeakHook?.();
    window.speechSynthesis.cancel();
    const chosenText = lang === 'hi-IN' ? (hiText || enText) : (enText || hiText);
    const clean = String(chosenText || '')
      .replace(/₹/g, lang === 'hi-IN' ? ' रुपये ' : ' rupees ')
      .replace(/[*_#`✅❌🔒📊💰📅🏨🎉🧠⏳•→]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const utter = new SpeechSynthesisUtterance(clean);
    const voice = pickBestVoice(lang);
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = lang;
    }
    utter.rate = 1.02;
    utter.pitch = 1.02;

    let fired = false;
    const finish = () => {
      if (fired || mySession !== _speakSessionId) return;
      fired = true;
      try {
        if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel();
      } catch (_) {}
      runDone();
    };
    utter.onend = finish;
    utter.onerror = finish;
    // Small 40ms gap after cancel() avoids Chrome macOS speechSynthesis stall bug where onend never fires
    setTimeout(() => {
      if (mySession !== _speakSessionId) return;
      try {
        window.speechSynthesis.speak(utter);
      } catch (_) {
        finish();
      }
    }, 40);
    setTimeout(finish, Math.min(28000, Math.max(3000, clean.length * 115)));
  } catch (_) {
    if (mySession !== _speakSessionId) return;
    _globalSpeakingRef.current = false;
    setTimeout(runDone, 200);
  }
}

function HotelVoiceAgent({
  globalProperty = 'all',
  user,
  onOpenPoliceReport,
  onOpenShortcuts,
  onOpenLanguageSettings,
  onOpenChangePassword,
  onOpenCommandPalette,
  onCloseAllModals
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [isOpen, setIsOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [micError, setMicError] = useState('');
  const [textInput, setTextInput] = useState('');
  const [voiceLang, setVoiceLang] = useState('hi-IN'); // 'hi-IN' (best Hindi+Hinglish STT) | 'en-IN'
  const [voiceSpeakEnabled, setVoiceSpeakEnabled] = useState(true);
  const [autoListen, setAutoListen] = useState(true); // Hands-free auto-listen after agent asks/confirms
  const [wakeWordEnabled, setWakeWordEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('hotel_voice_wake_nx_v3');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [noiseFilterEnabled, setNoiseFilterEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('hotel_voice_focus_nx_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [hdVoiceMode, setHdVoiceMode] = useState(() => {
    try {
      const hasWebSpeech =
        typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
      if (!hasWebSpeech) return true;
      const saved = localStorage.getItem('hotel_voice_hd_nx_v2');
      return saved === 'manual';
    } catch {
      return false;
    }
  });
  const hdVoiceModeRef = useRef(hdVoiceMode);
  hdVoiceModeRef.current = hdVoiceMode;
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaChunksRef = useRef([]);
  const hdAudioCtxRef = useRef(null);
  const hdVadTimerRef = useRef(null);
  const hdCancelRef = useRef(false);
  const [voiceMeter, setVoiceMeter] = useState({ level: 0, isDominant: false });
  const [ignoredNoiseHint, setIgnoredNoiseHint] = useState('');
  const [wakeStandbyActive, setWakeStandbyActive] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [askedSlotState, setAskedSlotState] = useState('');
  const [vacantRoomChips, setVacantRoomChips] = useState([]);

  const startListeningRef = useRef(null);
  const handleCommandRef = useRef(null);
  const autoListenRef = useRef(true);
  autoListenRef.current = autoListen;
  const wakeWordEnabledRef = useRef(wakeWordEnabled);
  wakeWordEnabledRef.current = wakeWordEnabled;
  const noiseFilterEnabledRef = useRef(noiseFilterEnabled);
  noiseFilterEnabledRef.current = noiseFilterEnabled;
  const audioGuardRef = useRef(null);
  const ignoredNoiseTimerRef = useRef(null);
  const commandSeqRef = useRef(0);
  const isListeningRef = useRef(false);
  isListeningRef.current = isListening;
  const wakeRecognitionRef = useRef(null);
  const wakeRestartTimerRef = useRef(null);
  const wakeDeniedRef = useRef(false);
  const wakeFailCountRef = useRef(0);
  const manualMicPausedRef = useRef(false);
  const processingRef = useRef(false);
  processingRef.current = processing;
  const openMicRestartTimerRef = useRef(null);
  const isOpenRef = useRef(false);
  isOpenRef.current = isOpen;
  const lastInputWasVoiceRef = useRef(false);
  const micSessionActiveRef = useRef(false);
  const silentRetryCountRef = useRef(0);
  const speechSilenceTimerRef = useRef(null);
  const tabIdRef = useRef(`tab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const abortedRetryDoneRef = useRef(false);

  const maybeAutoListen = useCallback(() => {
    if (
      isOpenRef.current &&
      autoListenRef.current &&
      !manualMicPausedRef.current &&
      !_globalSpeakingRef.current
    ) {
      if (openMicRestartTimerRef.current) clearTimeout(openMicRestartTimerRef.current);
      openMicRestartTimerRef.current = setTimeout(() => {
        if (
          isOpenRef.current &&
          autoListenRef.current &&
          !manualMicPausedRef.current &&
          !_globalSpeakingRef.current &&
          !micSessionActiveRef.current &&
          !isListeningRef.current
        ) {
          startListeningRef.current?.(false, false);
        }
      }, IS_MOBILE_OR_SAFARI ? 380 : 280);
    }
  }, []);

  useEffect(() => {
    _globalSpeakingStateSetter = setIsSpeaking;
    _globalAfterSpeakHook = maybeAutoListen;
    _globalBeforeSpeakHook = () => {
      if (openMicRestartTimerRef.current) {
        clearTimeout(openMicRestartTimerRef.current);
        openMicRestartTimerRef.current = null;
      }
      if (speechSilenceTimerRef.current) {
        clearTimeout(speechSilenceTimerRef.current);
        speechSilenceTimerRef.current = null;
      }
      micSessionActiveRef.current = false;
      try {
        if (recognitionRef.current) {
          // Detach listeners BEFORE aborting so TTS pause NEVER fires onerror('aborted') or poisons manualMicPausedRef!
          recognitionRef.current.onstart = null;
          recognitionRef.current.onresult = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.abort?.();
          recognitionRef.current.stop?.();
          recognitionRef.current = null;
        }
      } catch (_) {}
      setIsListening(false);
      setInterimText('');
    };
    return () => {
      if (_globalSpeakingStateSetter === setIsSpeaking) _globalSpeakingStateSetter = null;
      if (_globalAfterSpeakHook === maybeAutoListen) _globalAfterSpeakHook = null;
      _globalBeforeSpeakHook = null;
    };
  }, [maybeAutoListen]);

  // Unified speak helper: speaks reply AND automatically keeps listening while panel is open!
  const speakAndListen = useCallback(
    (hiText, enText, keepListening = true) => {
      speakReply(
        hiText,
        enText,
        voiceLang,
        voiceSpeakEnabled,
        keepListening ? () => { maybeAutoListen(); } : null
      );
    },
    [maybeAutoListen, voiceLang, voiceSpeakEnabled]
  );

  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'agent',
      text: 'Namaste! Main NX Assistant hoon. Kisi bhi tarah normal baat karein ya command dein — Check-In, Check-Out, Guests, Staff, Reports, ya "Good morning"!'
    }
  ]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [aiProviderBadge, setAiProviderBadge] = useState('NX Assistant');

  // Pending confirmed action card (checkout / extend / payment / checkin)
  const [pendingAction, setPendingAction] = useState(null);
  const [executingAction, setExecutingAction] = useState(false);

  // Self-learning hotel brain (loaded from MongoDB, upgraded automatically with daily usage & corrections)
  const [voiceBrain, setVoiceBrain] = useState(null);
  const agentMemoryRef = useRef({ lastIntent: null, lastRoomNumber: '', lastGuestName: '', lastDraft: null });
  const [activeFlowBar, setActiveFlowBar] = useState(null); // { label, slots } for live progress strip

  const clearActiveFlow = useCallback(() => {
    agentMemoryRef.current = {
      lastIntent: null,
      lastRoomNumber: agentMemoryRef.current?.lastRoomNumber || '',
      lastGuestName: agentMemoryRef.current?.lastGuestName || '',
      lastDraft: null
    };
    setActiveFlowBar(null);
    setAskedSlotState('');
    setPendingAction(null);
  }, []);

  const logVoiceAudit = useCallback(
    (payload) => {
      axios
        .post(`${API}/api/voice-agent/audit`, {
          hostel: globalProperty && globalProperty !== 'all' ? globalProperty : undefined,
          ...payload
        })
        .catch(() => {});
    },
    [globalProperty]
  );

  const recognitionRef = useRef(null);
  const messagesEndRef = useRef(null);
  const pendingActionRef = useRef(null);
  pendingActionRef.current = pendingAction;

  const stableUserId = user?._id || user?.id || '';
  const stableUserRole = user?.role || '';

  // Load hotel's self-learned brain from localStorage (0ms) + MongoDB when drawer opens
  useEffect(() => {
    if (!isOpen || !stableUserId || stableUserRole === 'superadmin' || stableUserRole === 'sales') return;
    const cacheKey = `voice_brain_${globalProperty}`;
    const lsKey = `hotel_voice_brain_${globalProperty}`;
    let localSaved = apiCache.get(cacheKey);
    if (!localSaved) {
      try {
        const raw = localStorage.getItem(lsKey);
        if (raw) localSaved = JSON.parse(raw);
      } catch (_) {}
    }
    if (localSaved) setVoiceBrain(localSaved);

    const propQ = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
    // Silently pre-warm local Ollama in RAM when Voice OS opens so semantic queries respond fast
    axios.post(`${API}/api/voice-agent/interpret`, { warmup: true }, { timeout: 4000 }).catch(() => {});
    axios
      .get(`${API}/api/voice-agent/brain${propQ}`)
      .then((res) => {
        if (res.data?.data) {
          const serverBrain = res.data.data;
          // Merge localStorage phrases in case offline/local teaches exist
          const mergedPhrases = [...(serverBrain.phrases || [])];
          for (const lp of localSaved?.phrases || []) {
            if (!mergedPhrases.some((p) => p.phrase === lp.phrase)) {
              mergedPhrases.push(lp);
            }
          }
          const merged = {
            ...serverBrain,
            phrases: mergedPhrases.slice(-200),
            tokenWeights: { ...(localSaved?.tokenWeights || {}), ...(serverBrain.tokenWeights || {}) }
          };
          apiCache.set(cacheKey, merged);
          try { localStorage.setItem(lsKey, JSON.stringify(merged)); } catch (_) {}
          setVoiceBrain(merged);
        }
      })
      .catch(() => {});

    // Daily background auto-training from hotel's own live room types & restaurant menu items
    const todayKey = new Date().toISOString().slice(0, 10);
    const trainKey = `hotel_voice_autotrain_${globalProperty}`;
    try {
      if (localStorage.getItem(trainKey) !== todayKey) {
        localStorage.setItem(trainKey, todayKey);
        axios
          .post(`${API}/api/voice-agent/auto-train`, {
            hostel: globalProperty && globalProperty !== 'all' ? globalProperty : undefined
          })
          .catch(() => {});
      }
    } catch (_) {}
  }, [isOpen, globalProperty, stableUserId, stableUserRole]);

  const reinforceBrain = useCallback(
    (phrase, intent, isCorrection = false) => {
      if (!phrase || !intent) return;
      const body = {
        phrase,
        intent,
        isCorrection,
        hostel: globalProperty && globalProperty !== 'all' ? globalProperty : undefined
      };
      axios
        .post(`${API}/api/voice-agent/learn`, body)
        .then((res) => {
          if (res.data?.data) {
            apiCache.set(`voice_brain_${globalProperty}`, res.data.data);
            setVoiceBrain(res.data.data);
          }
        })
        .catch(() => {});
    },
    [globalProperty]
  );

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, pendingAction, interimText]);

  const pushMsg = useCallback((role, text, extra = {}) => {
    setMessages((prev) => [
      ...prev.slice(-24),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role, text, ...extra }
    ]);
  }, []);

  const loadLiveContext = useCallback(async () => {
    const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
    const ampQuery = globalProperty && globalProperty !== 'all' ? `&hostel=${globalProperty}` : '';

    const roomsKey = `rooms_${globalProperty}`;
    const staysKey = `stays_active_${globalProperty}`;
    const resvKey = `reservations_active_${globalProperty}`;

    const freshRooms = !apiCache.isStale(roomsKey, 30000) ? apiCache.get(roomsKey) : null;
    const freshStays = !apiCache.isStale(staysKey, 30000) ? apiCache.get(staysKey) : null;
    const freshResv = !apiCache.isStale(resvKey, 30000) ? apiCache.get(resvKey) : null;

    if (freshRooms && freshStays && freshResv) {
      return { rooms: freshRooms, activeStays: freshStays, reservations: freshResv };
    }

    try {
      const [roomsRes, staysRes, resvRes] = await Promise.all([
        freshRooms
          ? Promise.resolve({ data: { data: freshRooms } })
          : apiCache.fetchDedup(roomsKey, () => axios.get(`${API}/api/rooms${propQuery}`)).catch(() => ({ data: { data: apiCache.get(roomsKey) || [] } })),
        freshStays
          ? Promise.resolve({ data: { data: freshStays } })
          : apiCache.fetchDedup(staysKey, () => axios.get(`${API}/api/stays?status=Active${ampQuery}`)).catch(() => ({ data: { data: apiCache.get(staysKey) || [] } })),
        freshResv
          ? Promise.resolve({ data: { data: freshResv } })
          : apiCache.fetchDedup(resvKey, () => axios.get(`${API}/api/reservations?status=Active${ampQuery}`)).catch(() => ({ data: { data: apiCache.get(resvKey) || [] } }))
      ]);

      const rooms = roomsRes.data?.data || [];
      const activeStays = staysRes.data?.data || [];
      const reservations = resvRes.data?.data || [];
      if (!freshRooms && rooms.length > 0) apiCache.set(roomsKey, rooms);
      if (!freshStays) apiCache.set(staysKey, activeStays);
      if (!freshResv) apiCache.set(resvKey, reservations);

      return { rooms, activeStays, reservations };
    } catch {
      return {
        rooms: freshRooms || apiCache.get(roomsKey) || [],
        activeStays: freshStays || apiCache.get(staysKey) || [],
        reservations: freshResv || apiCache.get(resvKey) || []
      };
    }
  }, [globalProperty]);

  const executePendingAction = useCallback(
    async (actionToRun) => {
      const act = actionToRun || pendingActionRef.current;
      if (!act || executingAction) return;
      setExecutingAction(true);
      try {
        if (act.type === 'CHECK_IN_SUBMIT') {
          if (location.pathname !== '/checkin') {
            navigate('/checkin');
          }
          const submitRes = await new Promise((resolve) => {
            let done = false;
            const timer = setTimeout(() => {
              if (done) return;
              done = true;
              window.removeEventListener('voiceCheckInSubmitResult', onRes);
              resolve({ success: false, message: 'Check-In form did not respond in time. Please click Confirm & Check-In on the screen.' });
            }, 6000);
            const onRes = (ev) => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              window.removeEventListener('voiceCheckInSubmitResult', onRes);
              resolve(ev?.detail || { success: false, message: 'Validation failed' });
            };
            window.addEventListener('voiceCheckInSubmitResult', onRes);
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('voiceCheckInSubmit'));
            }, 120);
          });
          if (!submitRes.success) {
            const errTxt = `⚠️ Check-In submit nahi hua: ${submitRes.message || 'Required details bhariye.'}`;
            pushMsg('agent', errTxt);
            speakReply(
              `चेक इन पूरा नहीं हुआ: ${submitRes.message || 'ज़रूरी जानकारी भरें।'}`,
              `Check-in could not be submitted: ${submitRes.message || 'Please fill required details.'}`,
              voiceLang,
              voiceSpeakEnabled
            );
            return;
          }
          playSuccessChime();
          const msg = `✅ Room ${act.roomNumber} (${act.guestName}) ka Check-In submit kar diya gaya!`;
          pushMsg('agent', msg);
          speakReply(
            `रूम ${act.roomNumber}, ${act.guestName} का चेक इन पूरा हो गया है।`,
            `Check-in for Room ${act.roomNumber}, ${act.guestName} is submitted.`,
            voiceLang,
            voiceSpeakEnabled
          );
          clearActiveFlow();
          return;
        }
        if (act.type === 'CHECK_OUT') {
          await axios.post(`${API}/api/stays/${act.stay._id}/checkout`, {
            checkoutPayment: act.checkoutPayment,
            paymentMethod: act.paymentMethod,
            additionalCharges: 0
          });
          apiCache.invalidate();
          const msg = `✅ Room ${act.roomNumber} (${act.guestName}) checkout complete!${
            act.checkoutPayment > 0
              ? ` ₹${act.checkoutPayment.toLocaleString('en-IN')} (${act.paymentMethod}) received.`
              : ' Bill already settled.'
          }`;
          pushMsg('agent', msg);
          speakReply(
            `रूम ${act.roomNumber} का चेक आउट पूरा हो गया है। ${act.checkoutPayment > 0 ? `${act.checkoutPayment} रुपये ${act.paymentMethod} प्राप्त हुए।` : ''}`,
            `Room ${act.roomNumber} checkout completed.`,
            voiceLang,
            voiceSpeakEnabled
          );
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'EXTEND_STAY') {
          await axios.post(`${API}/api/stays/${act.stay._id}/extend`, {
            newCheckOutDate: act.newCheckOutDate,
            extensionPayment: act.extensionPayment || 0,
            paymentMethod: act.paymentMethod || 'Cash'
          });
          apiCache.invalidate();
          const msg = `✅ Room ${act.roomNumber} (${act.guestName}) ${act.days} din extend ho gaya! Naya checkout: ${format(new Date(act.newCheckOutDate), 'dd MMM, hh:mm a')}.`;
          pushMsg('agent', msg);
          speakReply(
            `रूम ${act.roomNumber} को ${act.days} दिन के लिए बढ़ा दिया गया है।`,
            `Room ${act.roomNumber} has been extended by ${act.days} days.`,
            voiceLang,
            voiceSpeakEnabled
          );
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'COLLECT_PAYMENT') {
          const payRes = await axios.post(`${API}/api/payments`, {
            stayId: act.stay._id,
            amount: act.amount,
            paymentMethod: act.paymentMethod,
            notes: 'Collected via Voice Assistant'
          });
          apiCache.invalidate();
          const msg = `✅ Room ${act.roomNumber} (${act.guestName}) se ₹${act.amount.toLocaleString('en-IN')} (${act.paymentMethod}) jama ho gaya!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'COLLECT_PAYMENT', action: 'POST /api/payments', recordId: payRes.data?.data?._id || act.stay._id, status: 'success', summary: msg });
          pushMsg('agent', msg);
          speakReply(
            `रूम ${act.roomNumber} में ${act.amount} रुपये ${act.paymentMethod} जमा हो गए हैं।`,
            `Received ${act.amount} rupees via ${act.paymentMethod} for Room ${act.roomNumber}.`,
            voiceLang,
            voiceSpeakEnabled
          );
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'ADD_EXPENSE') {
          let expHostelId = (globalProperty && globalProperty !== 'all') ? globalProperty : (user?.assignedHostel?._id || user?.assignedHostel);
          if (!expHostelId && user?.role === 'admin') {
            const hRes = await axios.get(`${API}/api/hostels`).catch(() => null);
            const hList = hRes?.data?.data || [];
            if (hList.length === 1) expHostelId = hList[0]._id;
            else if (hList.length > 1) {
              throw new Error('Multiple properties hain — pehle upar Property dropdown se ek hotel select karein.');
            }
          }
          const expRes = await axios.post(`${API}/api/expenses`, {
            title: act.title,
            category: act.category,
            amount: act.amount,
            paymentMethod: act.paymentMethod,
            hostel: expHostelId || undefined,
            notes: 'Recorded via NX Voice OS'
          });
          apiCache.invalidate();
          const msg = `✅ Kharcha record ho gaya: ${act.title} — ₹${act.amount.toLocaleString('en-IN')} (${act.paymentMethod})!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'ADD_EXPENSE', action: 'POST /api/expenses', recordId: expRes.data?.data?._id || '', status: 'success', summary: msg });
          pushMsg('agent', msg, { quickLink: { label: 'Daily Register Dekho →', to: '/register' } });
          speakReply(
            `${act.title} का ${act.amount} रुपये ${act.paymentMethod} खर्चा दर्ज हो गया है।`,
            `Recorded expense of ${act.amount} rupees for ${act.title}.`,
            voiceLang,
            voiceSpeakEnabled
          );
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'CREATE_RESERVATION') {
          const outDt = new Date(new Date(act.checkInDate).getTime() + Math.max(1, act.durationDays || 1) * 86400000);
          const resvRes = await axios.post(`${API}/api/reservations`, {
            guestName: act.guestName,
            guestPhone: act.mobileNumber,
            room: act.roomId,
            rooms: act.roomId ? [act.roomId] : undefined,
            checkInDate: act.checkInDate,
            checkOutDate: outDt.toISOString(),
            advancePaid: act.advanceAmount || 0,
            paymentMethod: act.paymentMethod || 'Cash',
            hostel: globalProperty && globalProperty !== 'all' ? globalProperty : undefined,
            bookingSource: 'Voice OS'
          });
          apiCache.invalidate();
          const rNum = resvRes.data?.data?.reservationNumber || '';
          const msg = `✅ Nayi Booking confirm ho gayi${rNum ? ` (#${rNum})` : ''}: ${act.guestName} • Room ${act.roomNumber} (${act.durationDays}d)!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'CREATE_RESERVATION', action: 'POST /api/reservations', recordId: resvRes.data?.data?._id || '', status: 'success', summary: msg });
          pushMsg('agent', msg, { quickLink: { label: 'Reservations Dekho →', to: '/reservations' } });
          speakReply(
            `${act.guestName} की रूम ${act.roomNumber} के लिए नई बुकिंग कन्फर्म हो गई है।`,
            `New reservation confirmed for ${act.guestName} in Room ${act.roomNumber}.`,
            voiceLang,
            voiceSpeakEnabled
          );
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'ROOM_MAINTENANCE') {
          await axios.post(`${API}/api/rooms/${act.room._id}/maintenance`, { reason: act.reason || 'Reported via Voice OS' });
          apiCache.invalidate();
          const msg = `🔧 Room ${act.roomNumber} ko Maintenance mode me daal diya gaya hai.`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'ROOM_MAINTENANCE', action: `POST /api/rooms/${act.room._id}/maintenance`, recordId: act.room._id, status: 'success', summary: msg });
          pushMsg('agent', msg);
          speakReply(`रूम ${act.roomNumber} को मेंटेनेंस में डाल दिया गया है।`, `Room ${act.roomNumber} is now under maintenance.`, voiceLang, voiceSpeakEnabled);
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'ROOM_ACTIVATE') {
          await axios.post(`${API}/api/rooms/${act.room._id}/maintenance/resolve`);
          apiCache.invalidate();
          const msg = `✅ Room ${act.roomNumber} ka maintenance complete — ab room Active hai!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'ROOM_ACTIVATE', action: `POST /api/rooms/${act.room._id}/maintenance/resolve`, recordId: act.room._id, status: 'success', summary: msg });
          pushMsg('agent', msg);
          speakReply(`रूम ${act.roomNumber} अब फिर से एक्टिव और बुकिंग के लिए तैयार है।`, `Room ${act.roomNumber} is now active and ready.`, voiceLang, voiceSpeakEnabled);
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'ROOM_HOUSEKEEPING') {
          const hkNorm = /dirty/i.test(act.housekeepingStatus)
            ? 'dirty'
            : /clean(?!ing)/i.test(act.housekeepingStatus)
              ? 'clean'
              : 'in_progress';
          await axios.patch(`${API}/api/rooms/${act.room._id}/housekeeping`, { status: hkNorm });
          apiCache.invalidate();
          const msg = `🧹 Room ${act.roomNumber} housekeeping status "${act.housekeepingStatus}" set ho gaya!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'ROOM_HOUSEKEEPING', action: `PATCH /api/rooms/${act.room._id}/housekeeping`, recordId: act.room._id, status: 'success', summary: msg });
          pushMsg('agent', msg);
          speakReply(`रूम ${act.roomNumber} का हाउसकीपिंग स्टेटस अपडेट हो गया है।`, `Room ${act.roomNumber} marked as ${act.housekeepingStatus}.`, voiceLang, voiceSpeakEnabled);
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'SHIFT_ROOM') {
          await axios.post(`${API}/api/stays/${act.stay._id}/shift`, {
            newRoomId: act.toRoom._id,
            reason: act.reason || 'Shifted via NX Voice OS',
            priceAdjustment: 0
          });
          apiCache.invalidate();
          const msg = `✅ ${act.guestName} ko Room ${act.fromRoomNumber} se Room ${act.toRoomNumber} me shift kar diya!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'SHIFT_ROOM', action: `POST /api/stays/${act.stay._id}/shift`, recordId: act.stay._id, status: 'success', summary: msg });
          pushMsg('agent', msg);
          speakReply(`रूम ${act.fromRoomNumber} से रूम ${act.toRoomNumber} में शिफ्ट हो गया है।`, `Shifted from Room ${act.fromRoomNumber} to Room ${act.toRoomNumber}.`, voiceLang, voiceSpeakEnabled);
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'POS_ORDER') {
          const useFolio = Boolean(act.stay) && act.paymentMethod === 'Room Folio';
          const taxPct = Math.max(0, Number(act.taxPercent) || 0);
          const sub = Math.max(0, Number(act.subtotal ?? act.totalAmount) || 0);
          const taxAmt = Math.round(sub * (taxPct / 100) * 100) / 100;
          const grand = Math.round(sub + taxAmt);
          const orderRes = await axios.post(`${API}/api/restaurant/orders`, {
            hostel: act.hostelId || (globalProperty && globalProperty !== 'all' ? globalProperty : undefined),
            orderType: act.stay ? 'Room Service' : act.tableNumber ? 'Dine-In' : 'Quick Counter',
            tableOrRoom: act.roomNumber || act.tableNumber || 'Counter',
            stayId: act.stay?._id || undefined,
            guestName: act.guestName || 'Walk-in Guest',
            guestPhone: act.stay?.guest?.mobileNumber || act.stay?.guest?.phone || '',
            items: act.items,
            subtotal: sub,
            discount: 0,
            taxPercent: taxPct,
            taxAmount: taxAmt,
            totalAmount: grand,
            paymentStatus: useFolio ? 'Charged to Room' : 'Paid',
            paymentMethod: useFolio ? 'Room Folio' : (act.paymentMethod || 'Cash'),
            notes: 'Billed via NX Voice OS'
          });
          apiCache.invalidate();
          const createdOrd = orderRes.data?.data;
          if (act.wantsBillPrint && createdOrd) {
            try {
              printRestaurantReceipt(createdOrd, act.hostelDoc || null, '80mm');
            } catch (_) {}
          }
          const ordNo = createdOrd?.orderNumber || '';
          const msg = `🍽️ Restaurant Bill create ho gaya${ordNo ? ` (#${ordNo})` : ''}: ${act.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')} — ₹${grand.toLocaleString('en-IN')}${act.roomNumber ? ` (Room ${act.roomNumber})` : act.tableNumber ? ` (${act.tableNumber})` : ' (Counter)'}!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'POS_ORDER', action: 'POST /api/restaurant/orders', recordId: createdOrd?._id || '', status: 'success', summary: msg });
          pushMsg('agent', msg, { quickLink: { label: 'Restaurant POS Dekho →', to: '/pos' } });
          speakReply(`रेस्टोरेंट बिल तैयार हो गया है, कुल ${grand} रुपये।`, `Restaurant bill generated for ${grand} rupees.`, voiceLang, voiceSpeakEnabled);
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'LAUNDRY_DISPATCH') {
          let launHostelId = (globalProperty && globalProperty !== 'all') ? globalProperty : (user?.assignedHostel?._id || user?.assignedHostel);
          if (!launHostelId && user?.role === 'admin') {
            const hRes = await axios.get(`${API}/api/hostels`).catch(() => null);
            const hList = hRes?.data?.data || [];
            if (hList.length === 1) launHostelId = hList[0]._id;
            else if (hList.length > 1) {
              throw new Error('Multiple properties hain — pehle upar Property dropdown se ek hotel select karein.');
            }
          }
          const launRes = await axios.post(`${API}/api/laundry`, {
            hostel: launHostelId || undefined,
            vendorName: act.vendorName || 'Hotel Dhobi',
            items: act.items.map((i) => ({ itemName: i.itemName, sentCount: i.sentCount, ratePerPiece: 0, totalCost: 0 })),
            totalAmount: 0,
            paidAmount: 0,
            notes: 'Dispatched via NX Voice OS'
          });
          apiCache.invalidate();
          const msg = `🧺 Laundry entry save ho gayi: ${act.items.map((i) => `${i.sentCount} ${i.itemName}`).join(', ')} (${act.vendorName})!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'LAUNDRY_DISPATCH', action: 'POST /api/laundry', recordId: launRes.data?.data?._id || '', status: 'success', summary: msg });
          pushMsg('agent', msg, { quickLink: { label: 'Laundry Dekho →', to: '/laundry' } });
          speakReply('लॉन्ड्री एंट्री सेव हो गई है।', 'Laundry dispatch recorded.', voiceLang, voiceSpeakEnabled);
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'RESERVATION_CANCEL') {
          await axios.put(`${API}/api/reservations/${act.reservation._id}/status`, { status: 'Cancelled' });
          apiCache.invalidate();
          const msg = `✅ Reservation #${act.reservation.reservationNumber} (${act.guestName}) cancel kar diya gaya!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'RESERVATION_ACTION', action: `PUT /api/reservations/${act.reservation._id}/status`, recordId: act.reservation._id, status: 'success', summary: msg });
          pushMsg('agent', msg);
          speakReply(`${act.guestName} की बुकिंग कैंसिल हो गई है।`, `Reservation for ${act.guestName} has been cancelled.`, voiceLang, voiceSpeakEnabled);
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'SHARE_BILL') {
          const digits = String(act.phone || '').replace(/\D/g, '');
          const waNum = digits.length === 10 ? `91${digits}` : digits;
          const text = encodeURIComponent(
            `Namaste ${act.guestName}, aapka Room ${act.roomNumber} ka Stay Bill:\nTotal: ₹${act.totalAmount.toLocaleString('en-IN')}\nPaid: ₹${act.paidAmount.toLocaleString('en-IN')}\nBalance Due: ₹${act.balance.toLocaleString('en-IN')}\nDhanyavaad!`
          );
          if (waNum) window.open(`https://wa.me/${waNum}?text=${text}`, '_blank', 'noopener,noreferrer');
          const msg = `📲 Room ${act.roomNumber} (${act.guestName}) ka bill WhatsApp par share kar diya!`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'SHARE_BILL', action: 'WHATSAPP_BILL_SHARE', recordId: act.stay._id, status: 'success', summary: msg });
          pushMsg('agent', msg);
          speakReply(`रूम ${act.roomNumber} का बिल व्हाट्सएप पर खोल दिया गया है।`, `Opened WhatsApp bill for Room ${act.roomNumber}.`, voiceLang, voiceSpeakEnabled);
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        } else if (act.type === 'SEND_REMINDER') {
          const targets = act.targets || [];
          const first = targets[0];
          if (first?.phone) {
            const digits = String(first.phone).replace(/\D/g, '');
            const waNum = digits.length === 10 ? `91${digits}` : digits;
            const text = encodeURIComponent(
              `Namaste ${first.guestName}, aapka Room ${first.roomNumber} ka ₹${first.due.toLocaleString('en-IN')} payment pending hai. Kripya jald settle kar dein. Dhanyavaad!`
            );
            window.open(`https://wa.me/${waNum}?text=${text}`, '_blank', 'noopener,noreferrer');
          }
          const msg =
            targets.length === 1
              ? `📲 ${first.guestName} (Room ${first.roomNumber}, ₹${first.due.toLocaleString('en-IN')}) ke liye WhatsApp reminder open kar diya gaya!`
              : `📲 ${targets.length} pending guests ke reminders ready hain! Pehla WhatsApp (${first?.guestName}) open ho gaya hai.`;
          logVoiceAudit({ rawCommand: act.rawCommand, intent: 'SEND_REMINDER', action: 'WHATSAPP_REMINDER', recordId: first?.stayId || 'bulk', status: 'success', summary: msg });
          pushMsg('agent', msg);
          speakReply(
            targets.length === 1
              ? `${first.guestName} के लिए व्हाट्सएप रिमाइंडर खोल दिया गया है।`
              : `${targets.length} गेस्ट के लिए रिमाइंडर तैयार हैं।`,
            `WhatsApp reminder opened for ${first?.guestName || 'guest'}.`,
            voiceLang,
            voiceSpeakEnabled
          );
          toast({ message: msg, type: 'success' });
          clearActiveFlow();
        }
      } catch (err) {
        const errMsg = err.response?.data?.message || err.message || 'Action failed';
        logVoiceAudit({ rawCommand: act?.rawCommand || '', intent: act?.type || 'ACTION', action: act?.type || 'EXECUTE', status: 'failed', errorDetails: errMsg });
        pushMsg('agent', `❌ Error: ${errMsg}`);
        speakReply('माफ़ कीजिए, यह काम पूरा नहीं हो सका।', errMsg, voiceLang, voiceSpeakEnabled);
        toast({ message: errMsg, type: 'error' });
      } finally {
        setExecutingAction(false);
      }
    },
    [clearActiveFlow, executingAction, globalProperty, location.pathname, logVoiceAudit, navigate, pushMsg, toast, voiceLang, voiceSpeakEnabled]
  );

  const handleCommand = useCallback(
    async (rawText, fromVoice = false, overrideBrain = null) => {
      const clean = String(rawText || '').trim();
      if (!clean) return;
      // Self-echo protection: ignore if STT accidentally picked up the agent's own short prompt
      if (
        fromVoice &&
        /^(?:ठीक है|जी बोलिए|मैं सुन रहा हूँ|रूम नंबर|गेस्ट का नाम|मोबाइल नंबर|किराया कितना|कन्फर्म करूँ|ठीक है मोबाइल नंबर|ठीक है रूम नंबर|ठीक है गेस्ट का नाम)[?.।! ]*$/i.test(clean)
      ) {
        return;
      }
      lastInputWasVoiceRef.current = Boolean(fromVoice);
      const myCmdSeq = ++commandSeqRef.current;
      const displayUserText = devanagariToHinglish(clean) || clean;
      pushMsg('user', displayUserText);
      setProcessing(true);

      try {
        // 0. Global hands-free MIC STOP command (only explicit mic/silence words — "band karo" closes open UI/modals!)
        if (/^(?:ruko|stop\s*listening|mic\s*band(?:\s*karo)?|voice\s*band(?:\s*karo)?|chup|quiet|रुको|माइक\s*बंद)$/i.test(clean)) {
          manualMicPausedRef.current = true;
          clearActiveFlow();
          const msg = 'Theek hai, mic pause kar diya hai. Dubara bolne ke liye Mic dabaye ya "Hello NX" bolein.';
          pushMsg('agent', msg);
          speakReply('ठीक है, माइक बंद कर दिया है।', 'Okay, microphone paused.', voiceLang, voiceSpeakEnabled);
          return;
        }

        // 0A0. NX AI SERVER-SIDE TOOL-DRIVEN AGENT ORCHESTRATOR (Runs FIRST without waiting on rooms/stays/reservations fetches!)
        const inActiveLocalWriteFlow = Boolean(
          pendingActionRef.current ||
          ['CHECK_IN', 'CHECK_OUT', 'EXTEND_STAY', 'COLLECT_PAYMENT', 'QUERY_GUEST_DISAMBIGUATE'].includes(agentMemoryRef.current?.lastIntent)
        );
        const isInformationalQuestion =
          /\?/.test(clean) ||
          /\b(?:kaise\s*(?:kare|karu|karun|banaye|nikale|dekhe|upload|chalta|use|hota)|kahan\s*(?:hai|milega|se)|how\s*(?:to|do)|what\s*is)\b/i.test(clean);
        let llmActionOverride = null;
        if (!inActiveLocalWriteFlow || isInformationalQuestion) {
          try {
            const agRes = await axios.post(
              `${API}/api/voice-agent/agent`,
              {
                transcript: clean,
                hostel: globalProperty && globalProperty !== 'all' ? globalProperty : 'all'
              },
              { timeout: 11000 }
            );
            if (myCmdSeq !== commandSeqRef.current) return;
            const ag = agRes.data?.data;
            if (ag?.providerBadge) setAiProviderBadge(ag.providerBadge);
            if (ag?.handled) {
              pushMsg('agent', ag.replyText, { card: ag.card || null });
              if (ag.frontendAction) {
                dispatchVoiceFrontendAction(ag.frontendAction, {
                  navigate,
                  location,
                  userRole: user?.role || '',
                  onCloseAllModals,
                  modalHandlers: {
                    police_report: onOpenPoliceReport,
                    shortcuts: onOpenShortcuts,
                    language: onOpenLanguageSettings,
                    change_password: onOpenChangePassword,
                    command_palette: onOpenCommandPalette
                  }
                });
              }
              speakAndListen(ag.replySpoken || ag.replyText, ag.replySpoken || ag.replyText, true);
              return;
            }
            if (ag?.actionIntent?.intent) {
              llmActionOverride = ag.actionIntent;
              if (ag.actionIntent.badge) setAiProviderBadge(ag.actionIntent.badge);
            }
          } catch (_) {
            // Gracefully fall through to deterministic local NLU if server agent is unavailable
          }
        }

        // Load rooms/stays/reservations ONLY when local NLU or multi-turn operational write flow handles this command
        const { rooms, activeStays, reservations } = await loadLiveContext();
        if (myCmdSeq !== commandSeqRef.current) return;

        // 0A1. SMART HYBRID SEMANTIC ENGINE (Fast <1ms local + Gemini/Groq LLM action extraction):
        let parsed = parseHotelVoiceCommand(clean, {
          rooms,
          activeStays,
          hasPendingAction: Boolean(pendingActionRef.current),
          learnedBrain: overrideBrain || voiceBrain,
          agentMemory: agentMemoryRef.current
        });
        if (llmActionOverride && (!parsed || parsed.intent === 'UNKNOWN' || (typeof parsed.confidence === 'number' && parsed.confidence < 0.65))) {
          parsed = {
            intent: llmActionOverride.intent,
            raw: clean,
            entities: llmActionOverride.entities || {}
          };
        }

        const wordCount = clean.split(/\s+/).filter(Boolean).length;
        const pEnt = parsed?.entities || {};
        const isComplexMissed1Line =
          parsed &&
          wordCount >= 6 &&
          ((parsed.intent === 'CHECK_IN' &&
            !pEnt.roomNumber &&
            !pEnt.guestName &&
            !pEnt.mobileNumber &&
            !pEnt.address &&
            !pEnt.idProofNumber) ||
            (parsed.intent === 'ADD_EXPENSE' && (!pEnt.amount || !pEnt.title)) ||
            (typeof parsed.confidence === 'number' && parsed.confidence < 0.72));

        if (!parsed || parsed.intent === 'UNKNOWN' || isComplexMissed1Line) {
          try {
            const recentHist = (messagesRef.current || [])
              .slice(-4)
              .map((m) => ({ role: m.role, text: String(m.text || '').slice(0, 140) }));
            const aiRes = await axios.post(
              `${API}/api/voice-agent/interpret`,
              {
                transcript: clean,
                conversationHistory: recentHist,
                activeFlow: agentMemoryRef.current,
                hasPendingAction: Boolean(pendingActionRef.current),
                roomsSummary: rooms.slice(0, 20).map((r) => ({
                  roomNumber: r.roomNumber,
                  isOccupied: Boolean(r.isOccupied),
                  price24h: r.price24h || 0
                })),
                activeStaysSummary: activeStays.slice(0, 12).map((s) => ({
                  roomNumber: s.room?.roomNumber || '',
                  guestName: s.guest?.fullName || '',
                  due: Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0))
                })),
                voiceLang
              },
              { timeout: 9000 }
            );
            if (aiRes.data?.success && aiRes.data?.data?.intent) {
              const d = aiRes.data.data;
              const prov = String(aiRes.data.provider || '');
              setAiProviderBadge(prov.startsWith('ollama:') ? `🦙 ${prov.replace(/^ollama:/i, '')}` : 'NX Assistant');
              if (d.intent === 'HUMAN_TALK') {
                parsed = {
                  intent: 'HUMAN_TALK',
                  raw: clean,
                  entities: {
                    text: d.replyText || d.replyHi || d.replyEn,
                    hi: d.replyHi || d.replyText,
                    en: d.replyEn || d.replyText
                  }
                };
              } else {
                const prevDraft = agentMemoryRef.current?.lastDraft || {};
                const isSameFlow = agentMemoryRef.current?.lastIntent === d.intent;
                const lastSlot = agentMemoryRef.current?.lastAskedSlot || '';
                const explicitChange = /\b(?:change|badlo|badal|update|nahi|actually|galat|sorry)\b|बदलो|चेंज|गलत/i.test(clean);
                const explicitNameSpoken = /(?:name|naam|नाम)\s*[:\-]?\s*[A-Za-z\u0900-\u097F]/i.test(clean);
                const aiG1 = d.entities?.guestName ? toEnglishNameCase(d.entities.guestName) : '';
                const aiG2 = d.entities?.guest2Name ? toEnglishNameCase(d.entities.guest2Name) : '';
                const safeAiGuestName =
                  lastSlot === 'guest2Name'
                    ? (prevDraft.guestName || '')
                    : isSameFlow && prevDraft.guestName && !explicitChange && !explicitNameSpoken && lastSlot !== 'guestName'
                      ? ''
                      : aiG1;
                const safeAiGuest2Name =
                  aiG2 || (lastSlot === 'guest2Name' ? aiG1 : '') || prevDraft.guest2Name || '';
                const e = {
                  ...(d.entities || {}),
                  guestName: safeAiGuestName,
                  guest2Name: safeAiGuest2Name,
                  address: d.entities?.address ? toEnglishNameCase(d.entities.address) : (pEnt.address || ''),
                  // Preserve deterministic local regex hits if LLM left them blank
                  roomNumber: d.entities?.roomNumber || pEnt.roomNumber || '',
                  mobileNumber: d.entities?.mobileNumber || pEnt.mobileNumber || '',
                  idProofNumber: d.entities?.idProofNumber || pEnt.idProofNumber || ''
                };
                const mergedEntities = isSameFlow
                  ? {
                      ...prevDraft,
                      ...Object.fromEntries(
                        Object.entries(e).filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false && v !== 0)
                      ),
                      isMorningCheckout: Boolean(e.isMorningCheckout || prevDraft.isMorningCheckout),
                      isBackdated: Boolean(e.isBackdated || prevDraft.isBackdated),
                      backdatedCheckInIso: e.backdatedCheckInIso || prevDraft.backdatedCheckInIso || '',
                      backdatedLabel: e.backdatedLabel || prevDraft.backdatedLabel || ''
                    }
                  : e;
                parsed = {
                  intent: d.intent,
                  raw: clean,
                  isFollowUp: isSameFlow,
                  isCorrection: Boolean(d.isCorrection),
                  changedFields: d.changedFields || [],
                  aiReplyText: d.replyText || '',
                  aiReplyHi: d.replyHi || '',
                  aiReplyEn: d.replyEn || '',
                  entities: mergedEntities
                };
              }
            }
          } catch (_) {}
        }

        // 0A2. Natural Human Talk, Date/Time & Instant Calculator
        if (parsed.intent === 'HUMAN_TALK') {
          const { text, hi, en } = parsed.entities || {};
          const displayMsg = text && !/[\u0900-\u097F]/.test(text) ? text : (en || 'Haan ji, boliye kaise madad karoon?');
          pushMsg('agent', displayMsg);
          const isBye = /\b(?:bye|goodbye|alvida|good\s*night)\b|बाय|शुभ\s*रात्रि/i.test(clean);
          if (isBye) manualMicPausedRef.current = true;
          speakAndListen(hi && !/[\u0900-\u097F]/.test(hi) ? hi : displayMsg, en || displayMsg, !isBye);
          return;
        }

        // 0A3. Live App Features & Capabilities Discovery ("kitne features hain is app me")
        if (parsed.intent === 'QUERY_CAPABILITIES') {
          let caps = [];
          try {
            const cRes = await axios.get(`${API}/api/voice-agent/capabilities`);
            caps = cRes.data?.data || [];
          } catch (_) {}
          const modules = [...new Set(caps.map((c) => c.module))];
          const msg =
            `✨ NX AI Voice OS me kul ${caps.length || 21} smart features hain (${modules.length || 10} modules me):\n` +
            `• Front Desk: Walk-in & Backdated Check-In, Check-Out, Stay Extend, Reservations\n` +
            `• Finance & BI: Payments, Expenses, Pending Dues, 1-Month/Custom Earning Analytics, Month Comparison\n` +
            `• Operations: Rooms, Maintenance, Housekeeping, Restaurant POS, Laundry, OTA Sync\n` +
            `• Smart Tools: Universal Search, WhatsApp Reminders, Guest Directory, Audit Logs, Date/Time & Calculator!`;
          pushMsg('agent', msg);
          speakAndListen(
            `इस ऐप में कुल ${caps.length || 21} स्मार्ट फीचर्स हैं: वॉइस चेक इन और बैकडेटेड एंट्री, चेक आउट, स्टे एक्सटेंड, रिजर्वेशन, पेमेंट और खर्चा एंट्री, मंथली कमाई रिपोर्ट, रूम मेंटेनेंस, रेस्टोरेंट पीओएस, लॉन्ड्री, व्हाट्सएप रिमाइंडर और यूनिवर्सल सर्च।`,
            `This app has ${caps.length || 21} smart voice capabilities across front desk, finance, reports, restaurant POS, laundry, room maintenance, WhatsApp reminders, and universal search.`,
            true
          );
          return;
        }

        // 0A2. Natural Human Talk, Date/Time & Instant Calculator
        if (parsed.intent === 'HUMAN_TALK') {
          const { text, hi, en } = parsed.entities || {};
          const displayMsg = text && !/[\u0900-\u097F]/.test(text) ? text : (en || 'Haan ji, boliye kaise madad karoon?');
          pushMsg('agent', displayMsg);
          const isBye = /\b(?:bye|goodbye|alvida|good\s*night)\b|बाय|शुभ\s*रात्रि/i.test(clean);
          if (isBye) manualMicPausedRef.current = true;
          speakAndListen(hi && !/[\u0900-\u097F]/.test(hi) ? hi : displayMsg, en || displayMsg, !isBye);
          return;
        }

        // 0A3. Live App Features & Capabilities Discovery ("kitne features hain is app me")
        if (parsed.intent === 'QUERY_CAPABILITIES') {
          let caps = [];
          try {
            const cRes = await axios.get(`${API}/api/voice-agent/capabilities`);
            caps = cRes.data?.data || [];
          } catch (_) {}
          const modules = [...new Set(caps.map((c) => c.module))];
          const msg =
            `✨ NX AI Voice OS me kul ${caps.length || 21} smart features hain (${modules.length || 10} modules me):\n` +
            `• Front Desk: Walk-in & Backdated Check-In, Check-Out, Stay Extend, Reservations\n` +
            `• Finance & BI: Payments, Expenses, Pending Dues, 1-Month/Custom Earning Analytics, Month Comparison\n` +
            `• Operations: Rooms, Maintenance, Housekeeping, Restaurant POS, Laundry, OTA Sync\n` +
            `• Smart Tools: Universal Search, WhatsApp Reminders, Guest Directory, Audit Logs, Date/Time & Calculator!`;
          pushMsg('agent', msg);
          speakAndListen(
            `इस ऐप में कुल ${caps.length || 21} स्मार्ट फीचर्स हैं: वॉइस चेक इन और बैकडेटेड एंट्री, चेक आउट, स्टे एक्सटेंड, रिजर्वेशन, पेमेंट और खर्चा एंट्री, मंथली कमाई रिपोर्ट, रूम मेंटेनेंस, रेस्टोरेंट पीओएस, लॉन्ड्री, व्हाट्सएप रिमाइंडर और यूनिवर्सल सर्च।`,
            `This app has ${caps.length || 21} smart voice capabilities across front desk, finance, reports, restaurant POS, laundry, room maintenance, WhatsApp reminders, and universal search.`,
            true
          );
          return;
        }

        // 0B. RESET_FLOW command
        if (parsed.intent === 'RESET_FLOW') {
          clearActiveFlow();
          const msg = '🔄 Sab clear kar diya! Naya command bolein (jaise Check-In, Check-Out, Payment, ya Extend).';
          pushMsg('agent', msg);
          speakReply('सब क्लियर कर दिया गया है। अब नया कमांड बोलें।', 'Flow reset. Ready for your next command.', voiceLang, voiceSpeakEnabled, () => { maybeAutoListen(); });
          return;
        }

        // 1. CONFIRM / CANCEL pending action by voice
        if (parsed.intent === 'CONFIRM' && pendingActionRef.current) {
          await executePendingAction(pendingActionRef.current);
          return;
        }
        if (parsed.intent === 'CANCEL' && pendingActionRef.current) {
          clearActiveFlow();
          const msg = 'Theek hai, action cancel kar diya gaya.';
          pushMsg('agent', msg);
          speakReply('ठीक है, कैंसिल कर दिया गया है।', 'Action cancelled.', voiceLang, voiceSpeakEnabled);
          return;
        }

        // 2A. OPEN GLOBAL SYSTEM MODALS (Police Report, Shortcuts, Language, Change Password, Command Palette)
        if (parsed.intent === 'OPEN_MODAL') {
          const modalKey = parsed.entities?.modal;
          const modalLabel = parsed.entities?.label || 'Modal';
          const MODAL_HANDLERS = {
            police_report: onOpenPoliceReport,
            shortcuts: onOpenShortcuts,
            language: onOpenLanguageSettings,
            change_password: onOpenChangePassword,
            command_palette: onOpenCommandPalette
          };
          const fn = MODAL_HANDLERS[modalKey];
          if (fn) {
            fn(parsed.entities || {});
            const msg = parsed.entities?.autoAction === 'download_csv'
              ? `✅ ${modalLabel} khol diya aur download shuru kar diya!`
              : `✅ ${modalLabel} khol diya hai!`;
            pushMsg('agent', msg);
            speakReply(`${modalLabel} खोल दिया गया है।`, `Opened ${modalLabel}.`, voiceLang, voiceSpeakEnabled);
          } else {
            pushMsg('agent', `⚠️ ${modalLabel} abhi is screen par available nahi hai.`);
            speakReply('यह विकल्प अभी उपलब्ध नहीं है।', `${modalLabel} is not available right now.`, voiceLang, voiceSpeakEnabled);
          }
          return;
        }

        // 2. NAVIGATION (including taught shortcuts)
        const NAV_MAP = {
          NAV_RESERVATIONS: { path: '/reservations', label: 'Reservations' },
          NAV_POS: { path: '/restaurant', label: 'Restaurant POS' },
          NAV_ROOMS: { path: '/rooms', label: 'Rooms View' },
          NAV_REGISTER: { path: '/register', label: 'Daily Register' }
        };
        if (NAV_MAP[parsed.intent]) {
          const target = NAV_MAP[parsed.intent];
          navigate(target.path);
          const msg = `${target.label} khol diya hai.`;
          pushMsg('agent', msg);
          speakReply(`${target.label} खोल दिया गया है।`, `Opened ${target.label}.`, voiceLang, voiceSpeakEnabled);
          return;
        }
        if (parsed.intent === 'NAVIGATE' && parsed.entities?.path) {
          // Strict RBAC check for admin-only pages
          if (parsed.entities.path.startsWith('/admin/') && !['admin', 'superadmin'].includes(user?.role)) {
            const msg = `🔒 ${parsed.entities.label} sirf Hotel Admin ke liye allowed hai (aapka role: ${user?.role}).`;
            logVoiceAudit({ rawCommand: clean, intent: 'NAVIGATE', action: parsed.entities.path, status: 'denied', summary: msg });
            pushMsg('agent', msg);
            speakReply('माफ़ कीजिए, यह सेक्शन सिर्फ एडमिन के लिए है।', 'Sorry, that section is restricted to Admin users.', voiceLang, voiceSpeakEnabled);
            return;
          }
          navigate(parsed.entities.path);
          const msg = `${parsed.entities.label} khol diya hai.`;
          pushMsg('agent', msg);
          speakReply(`${parsed.entities.label} खोल दिया गया है।`, `Opened ${parsed.entities.label}.`, voiceLang, voiceSpeakEnabled);
          return;
        }

        // 2B. ADD EXPENSE (Real CRUD with Confirmation)
        if (parsed.intent === 'ADD_EXPENSE') {
          const e = parsed.entities || {};
          const act = {
            type: 'ADD_EXPENSE',
            rawCommand: clean,
            title: e.title || e.category || 'Hotel Expense',
            category: e.category || 'Miscellaneous',
            amount: Number(e.amount) || 0,
            paymentMethod: e.paymentMethod || 'Cash'
          };
          setPendingAction(act);
          const msg = `🧾 Kharcha confirm karein: ${act.title} (${act.category}) — ₹${act.amount.toLocaleString('en-IN')} (${act.paymentMethod}). Confirm karne ke liye "Haan" bolein.`;
          pushMsg('agent', msg, {
            slots: [
              { label: 'Expense', val: act.title, ok: true },
              { label: 'Amount', val: `₹${act.amount} (${act.paymentMethod})`, ok: true },
              { label: 'Category', val: act.category, ok: true }
            ]
          });
          speakReply(
            `${act.title} का ${act.amount} रुपये ${act.paymentMethod} खर्चा दर्ज करना है। कन्फर्म करने के लिए हाँ बोलें।`,
            `Record ${act.amount} rupees ${act.paymentMethod} expense for ${act.title}. Say confirm to proceed.`,
            voiceLang,
            voiceSpeakEnabled,
            () => { maybeAutoListen(); }
          );
          return;
        }

        // 2C. CREATE RESERVATION (Real Advance Booking with Confirmation)
        if (parsed.intent === 'CREATE_RESERVATION') {
          const e = parsed.entities || {};
          const matchedRoom = e.roomNumber
            ? rooms.find((r) => String(r.roomNumber).toLowerCase() === String(e.roomNumber).toLowerCase())
            : null;
          const missingRes = [];
          if (!e.guestName) missingRes.push('guest ka naam');
          if (!e.mobileNumber) missingRes.push('10-digit mobile');
          if (!matchedRoom) missingRes.push('room number');
          if (missingRes.length > 0) {
            const msg = `📅 Nayi booking ke liye ${missingRes.join(', ')} aur bolein (jaise "Aman 9876543210 room 104 kal ki booking add karo").`;
            pushMsg('agent', msg, { quickLink: { label: 'Reservations Kholo →', to: '/reservations' } });
            speakReply(`नई बुकिंग के लिए कृपया ${missingRes.join(' और ')} बताएं।`, `For a new booking, please provide ${missingRes.join(' and ')}.`, voiceLang, voiceSpeakEnabled, () => { maybeAutoListen(); });
            return;
          }
          const act = {
            type: 'CREATE_RESERVATION',
            rawCommand: clean,
            guestName: e.guestName,
            mobileNumber: e.mobileNumber,
            roomId: matchedRoom._id,
            roomNumber: matchedRoom.roomNumber,
            checkInDate: e.checkInDate,
            durationDays: e.durationDays || 1,
            advanceAmount: e.advanceAmount || 0,
            paymentMethod: e.paymentMethod || 'Cash'
          };
          setPendingAction(act);
          const msg = `📅 Booking confirm karein: ${act.guestName} (${act.mobileNumber}) • Room ${act.roomNumber} • ${format(new Date(act.checkInDate), 'dd MMM')} (${act.durationDays}d)${act.advanceAmount ? ` • Adv ₹${act.advanceAmount}` : ''}. "Haan" bolein.`;
          pushMsg('agent', msg);
          speakReply(
            `${act.guestName} के लिए रूम ${act.roomNumber} की बुकिंग कन्फर्म करनी है। हाँ बोलें।`,
            `Confirm booking for ${act.guestName} in Room ${act.roomNumber}. Say confirm.`,
            voiceLang,
            voiceSpeakEnabled,
            () => { maybeAutoListen(); }
          );
          return;
        }

        // 2D. ROOM MAINTENANCE / ACTIVATE / HOUSEKEEPING
        if (parsed.intent === 'ROOM_MAINTENANCE' || parsed.intent === 'ROOM_ACTIVATE' || parsed.intent === 'ROOM_HOUSEKEEPING') {
          const e = parsed.entities || {};
          const targetRoom = rooms.find((r) => String(r.roomNumber).toLowerCase() === String(e.roomNumber || '').toLowerCase());
          if (!targetRoom) {
            const msg = `Room ${e.roomNumber || ''} nahi mila. Sahi room number bolein.`;
            pushMsg('agent', msg);
            speakReply('सही रूम नंबर बोलें।', 'Please specify a valid room number.', voiceLang, voiceSpeakEnabled);
            return;
          }
          const act = {
            type: parsed.intent,
            rawCommand: clean,
            room: targetRoom,
            roomNumber: targetRoom.roomNumber,
            reason: e.reason || '',
            housekeepingStatus: e.housekeepingStatus || 'Clean'
          };
          setPendingAction(act);
          const label =
            parsed.intent === 'ROOM_MAINTENANCE'
              ? `Room ${act.roomNumber} ko Maintenance me daalna hai`
              : parsed.intent === 'ROOM_ACTIVATE'
                ? `Room ${act.roomNumber} ko Active (Maintenance Complete) karna hai`
                : `Room ${act.roomNumber} ko "${act.housekeepingStatus}" mark karna hai`;
          pushMsg('agent', `🔧 Confirm karein: ${label}? "Haan" bolein ya Confirm dabaye.`);
          speakReply(`${label}। कन्फर्म करने के लिए हाँ बोलें।`, `${label}. Say confirm to proceed.`, voiceLang, voiceSpeakEnabled, () => { maybeAutoListen(); });
          return;
        }

        // 2F. SHIFT ROOM ("Room 104 ko 205 me shift kar do")
        if (parsed.intent === 'SHIFT_ROOM') {
          const e = parsed.entities || {};
          const fromStay = activeStays.find(
            (s) =>
              (e.fromRoomNumber && String(s.room?.roomNumber || '').toLowerCase() === String(e.fromRoomNumber).toLowerCase()) ||
              (e.guestName && (s.guest?.fullName || '').toLowerCase().includes(e.guestName.toLowerCase()))
          );
          const toRoom = e.toRoomNumber
            ? rooms.find((r) => String(r.roomNumber || '').toLowerCase() === String(e.toRoomNumber).toLowerCase())
            : null;
          if (!fromStay) {
            pushMsg('agent', `Room ${e.fromRoomNumber || ''} me koi active guest nahi mila.`);
            speakReply('किस रूम से शिफ्ट करना है?', 'Which room should I shift from?', voiceLang, voiceSpeakEnabled);
            return;
          }
          if (!toRoom || toRoom.isOccupied || toRoom.status !== 'Active') {
            const vacant = rooms.filter((r) => r.status === 'Active' && !r.isOccupied).slice(0, 5).map((r) => r.roomNumber).join(', ');
            pushMsg('agent', `Room ${e.toRoomNumber || '?'} khali nahi hai. Khali rooms: ${vacant || 'koi nahi'}.`);
            speakReply('नया खाली रूम नंबर बताएं।', 'Please specify a vacant target room.', voiceLang, voiceSpeakEnabled);
            return;
          }
          const act = {
            type: 'SHIFT_ROOM',
            rawCommand: clean,
            stay: fromStay,
            toRoom,
            fromRoomNumber: fromStay.room?.roomNumber || e.fromRoomNumber,
            toRoomNumber: toRoom.roomNumber,
            roomNumber: `${fromStay.room?.roomNumber} → ${toRoom.roomNumber}`,
            guestName: fromStay.guest?.fullName || 'Guest'
          };
          setPendingAction(act);
          pushMsg('agent', `🔄 ${act.guestName} ko Room ${act.fromRoomNumber} → Room ${act.toRoomNumber} shift karein? Confirm?`);
          speakReply(`रूम ${act.fromRoomNumber} से ${act.toRoomNumber} शिफ्ट करूँ?`, `Shift Room ${act.fromRoomNumber} to ${act.toRoomNumber}. Confirm?`, voiceLang, voiceSpeakEnabled);
          return;
        }

        // 2G. RESTAURANT POS / TABLE / CUSTOMER BILLING ORDER ("restaurant me customer ko 2 chai aur 1 paneer tikka chahiye bill bana do")
        if (parsed.intent === 'POS_ORDER') {
          const e = parsed.entities || {};
          const stay = e.roomNumber
            ? activeStays.find((s) => String(s.room?.roomNumber || '').toLowerCase() === String(e.roomNumber).toLowerCase())
            : null;
          const resolvedHostelId =
            (globalProperty && globalProperty !== 'all' ? globalProperty : null) ||
            (stay?.hostel?._id || stay?.hostel) ||
            (rooms[0]?.hostel?._id || rooms[0]?.hostel) ||
            '';
          const propQuery = resolvedHostelId ? `?hostel=${encodeURIComponent(resolvedHostelId)}` : '';
          const [menuRes, hostelsRes] = await Promise.all([
            axios.get(`${API}/api/restaurant/menu${propQuery}`).catch(() => ({ data: { data: [] } })),
            axios.get(`${API}/api/hostels`).catch(() => ({ data: { data: [] } }))
          ]);
          const menuItems = (menuRes.data?.data || [])
            .filter((m) => m.isAvailable !== false)
            .sort((a, b) => String(b.name || '').length - String(a.name || '').length);
          const allHostels = hostelsRes.data?.data || [];
          const hostelDoc = allHostels.find((h) => h._id === resolvedHostelId) || allHostels[0] || null;

          const HINDI_NUM_MAP = {
            ek: '1', ekk: '1', one: '1', do: '2', two: '2', teen: '3', three: '3',
            char: '4', four: '4', paanch: '5', panch: '5', five: '5',
            chhah: '6', che: '6', six: '6', saat: '7', seven: '7',
            aath: '8', eight: '8', nau: '9', nine: '9', das: '10', ten: '10'
          };
          const normRaw = devanagariToHinglish(String(e.rawOrderText || clean))
            .toLowerCase()
            .replace(/\b[a-z]+\b/g, (w) => HINDI_NUM_MAP[w] || w);
          let scanTxt = normRaw;
          const matchedItems = [];
          const pickMenuHit = (mi, qty) => {
            const price = Number(mi.price) || 0;
            matchedItems.push({ menuItem: mi._id, name: mi.name, price, quantity: Math.max(1, qty || 1), total: price * Math.max(1, qty || 1) });
          };

          // 1) Exact itemCode (#101) or exact menu name (longest first so "Masala Chai" beats "Chai")
          for (const mi of menuItems) {
            const code = String(mi.itemCode || '').toLowerCase().trim();
            if (code) {
              const codeRx = new RegExp(`(?:^|\\s)#?${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`, 'i');
              if (codeRx.test(scanTxt)) {
                const qtyBefore = scanTxt.match(new RegExp(`\\b(\\d{1,2})\\s*(?:plate|cup|piece|pcs|x)?\\s*#?${code}\\b`, 'i'));
                pickMenuHit(mi, Number(qtyBefore?.[1] || 1));
                scanTxt = scanTxt.replace(codeRx, ' ');
                continue;
              }
            }
            const mName = String(mi.name || '').toLowerCase().trim();
            if (!mName || mName.length < 2) continue;
            const escaped = mName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const nameRx = new RegExp(`\\b${escaped}\\b`, 'i');
            if (nameRx.test(scanTxt)) {
              const qtyBefore = scanTxt.match(new RegExp(`\\b(\\d{1,2})\\s*(?:plate|cup|piece|pcs|glass|bowl|x)?\\s*${escaped}\\b`, 'i'));
              const qtyAfter = scanTxt.match(new RegExp(`\\b${escaped}\\s*(?:x|\\*)?\\s*(\\d{1,2})\\b`, 'i'));
              pickMenuHit(mi, Number(qtyBefore?.[1] || qtyAfter?.[1] || 1));
              scanTxt = scanTxt.replace(nameRx, ' ');
            }
          }

          // 2) Fuzzy word match fallback if exact phrase didn't hit (e.g. user says "chai" when menu says "Masala Chai")
          if (matchedItems.length === 0) {
            for (const mi of menuItems) {
              const words = String(mi.name || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
              const matchedWord = words.find((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(scanTxt));
              if (matchedWord) {
                const escW = matchedWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const qtyBefore = scanTxt.match(new RegExp(`\\b(\\d{1,2})\\s*(?:plate|cup|piece|pcs|glass|bowl|x)?\\s*${escW}\\b`, 'i'));
                const qtyAfter = scanTxt.match(new RegExp(`\\b${escW}\\s*(?:x|\\*)?\\s*(\\d{1,2})\\b`, 'i'));
                pickMenuHit(mi, Number(qtyBefore?.[1] || qtyAfter?.[1] || 1));
                scanTxt = scanTxt.replace(new RegExp(`\\b${escW}\\b`, 'i'), ' ');
              }
            }
          }

          if (matchedItems.length === 0) {
            pushMsg('agent', '🍽️ Ye item aapke Restaurant Menu me nahi mila. Menu me item add karke try karein ya POS khol lein.', {
              quickLink: { label: 'Restaurant POS Kholo →', to: '/pos' }
            });
            speakReply('यह आइटम आपके रेस्टोरेंट मेन्यू में नहीं मिला।', 'Could not find that item in your restaurant menu.', voiceLang, voiceSpeakEnabled);
            return;
          }

          const subtotal = matchedItems.reduce((s, x) => s + x.total, 0);
          const taxPercent = Number(hostelDoc?.restaurantGstRate) || 0;
          const taxAmount = Math.round(subtotal * (taxPercent / 100) * 100) / 100;
          const totalAmount = Math.round(subtotal + taxAmount);
          const act = {
            type: 'POS_ORDER',
            rawCommand: clean,
            hostelId: hostelDoc?._id || resolvedHostelId,
            hostelDoc,
            stay,
            roomNumber: stay?.room?.roomNumber || e.roomNumber || '',
            tableNumber: e.tableNumber || '',
            guestName: stay?.guest?.fullName || e.guestName || 'Walk-in Guest',
            items: matchedItems,
            subtotal,
            taxPercent,
            taxAmount,
            totalAmount,
            wantsBillPrint: e.wantsBillPrint !== false,
            paymentMethod: stay && /folio|room/i.test(clean) ? 'Room Folio' : (e.paymentMethod || 'Cash')
          };
          setPendingAction(act);
          const itemStr = matchedItems.map((i) => `${i.quantity}x ${i.name}`).join(', ');
          const targetTag = act.roomNumber ? `Room ${act.roomNumber}` : act.tableNumber ? act.tableNumber : 'Customer Counter';
          pushMsg('agent', `🍽️ Bill Confirm (${targetTag}): ${itemStr} = ₹${totalAmount.toLocaleString('en-IN')}${taxPercent > 0 ? ` (incl. ${taxPercent}% GST)` : ''} • Mode: ${act.paymentMethod}. "Haan" bolein!`);
          speakReply(`${itemStr}, कुल ${totalAmount} रुपये। बिल बना दूँ?`, `Bill for ${itemStr}, total ${totalAmount} rupees. Confirm?`, voiceLang, voiceSpeakEnabled, () => { maybeAutoListen(); });
          return;
        }

        // 2H. LAUNDRY DISPATCH ("Dhobi ko 10 chadar aur 15 tauliya bheje hain")
        if (parsed.intent === 'LAUNDRY_DISPATCH') {
          const e = parsed.entities || {};
          const items = e.items || [];
          if (items.length === 0) {
            pushMsg('agent', '🧺 Laundry me kitne aur kaunse kapde bheje hain bolein (jaise "10 chadar aur 15 tauliya dhobi ko bheje").');
            speakReply('कितने और कौन से कपड़े भेजे हैं?', 'How many items were sent to laundry?', voiceLang, voiceSpeakEnabled);
            return;
          }
          const act = {
            type: 'LAUNDRY_DISPATCH',
            rawCommand: clean,
            vendorName: e.vendorName || 'Hotel Dhobi',
            items
          };
          setPendingAction(act);
          const summary = items.map((i) => `${i.sentCount} ${i.itemName}`).join(', ');
          pushMsg('agent', `🧺 Laundry entry: ${summary} (${act.vendorName}). Confirm?`);
          speakReply(`लॉन्ड्री एंट्री कन्फर्म करूँ?`, `Confirm laundry dispatch of ${summary}?`, voiceLang, voiceSpeakEnabled);
          return;
        }

        // 2I. RESERVATION CANCEL OR CONVERT TO CHECK-IN
        if (parsed.intent === 'RESERVATION_ACTION') {
          const e = parsed.entities || {};
          const hitRes = reservations.find(
            (rv) =>
              ['Confirmed', 'Tentative'].includes(rv.status) &&
              ((e.guestName && (rv.guestName || '').toLowerCase().includes(e.guestName.toLowerCase())) ||
                (e.roomNumber && String(rv.room?.roomNumber || '').toLowerCase() === String(e.roomNumber).toLowerCase()))
          );
          if (!hitRes) {
            pushMsg('agent', '📅 Koi matching active reservation nahi mili.', { quickLink: { label: 'Reservations Kholo →', to: '/reservations' } });
            speakReply('कोई मैचिंग बुकिंग नहीं मिली।', 'No matching active reservation found.', voiceLang, voiceSpeakEnabled);
            return;
          }
          if (e.subAction === 'checkin') {
            navigate(`/checkin?reservationId=${hitRes._id}`);
            const msg = `✅ ${hitRes.guestName} (#${hitRes.reservationNumber}) ki reservation Check-In me load kar di hai!`;
            pushMsg('agent', msg);
            speakReply(`${hitRes.guestName} की बुकिंग चेक इन में लोड हो गई है।`, `Loaded ${hitRes.guestName}'s reservation into Check-In.`, voiceLang, voiceSpeakEnabled);
            return;
          }
          const act = {
            type: 'RESERVATION_CANCEL',
            rawCommand: clean,
            reservation: hitRes,
            roomNumber: hitRes.room?.roomNumber || '',
            guestName: hitRes.guestName || 'Guest'
          };
          setPendingAction(act);
          pushMsg('agent', `⚠️ Booking #${hitRes.reservationNumber} (${hitRes.guestName}) cancel karein? Confirm?`);
          speakReply(`${hitRes.guestName} की बुकिंग कैंसिल करूँ?`, `Cancel reservation for ${hitRes.guestName}? Confirm?`, voiceLang, voiceSpeakEnabled);
          return;
        }

        // 2J. SHARE BILL / INVOICE ON WHATSAPP
        if (parsed.intent === 'SHARE_BILL') {
          const e = parsed.entities || {};
          const stay = activeStays.find(
            (s) =>
              (e.roomNumber && String(s.room?.roomNumber || '').toLowerCase() === String(e.roomNumber).toLowerCase()) ||
              (e.guestName && (s.guest?.fullName || '').toLowerCase().includes(e.guestName.toLowerCase()))
          );
          if (!stay) {
            pushMsg('agent', '📲 Kis room ya guest ka bill WhatsApp karna hai? Room number bolein.');
            speakReply('किस रूम का बिल भेजना है?', 'Which room bill should I share?', voiceLang, voiceSpeakEnabled);
            return;
          }
          const totalAmount = Number(stay.totalAmount) || 0;
          const paidAmount = Number(stay.paidAmount) || 0;
          const balance = Math.max(0, totalAmount - paidAmount);
          const act = {
            type: 'SHARE_BILL',
            rawCommand: clean,
            stay,
            roomNumber: stay.room?.roomNumber || e.roomNumber,
            guestName: stay.guest?.fullName || 'Guest',
            phone: stay.guest?.mobileNumber || stay.guest?.phone || '',
            totalAmount,
            paidAmount,
            balance
          };
          setPendingAction(act);
          pushMsg('agent', `📲 Room ${act.roomNumber} (${act.guestName}) ka bill (Total ₹${totalAmount}, Due ₹${balance}) WhatsApp karein? Confirm?`);
          speakReply(`रूम ${act.roomNumber} का बिल व्हाट्सएप करूँ?`, `Share Room ${act.roomNumber} bill on WhatsApp? Confirm?`, voiceLang, voiceSpeakEnabled);
          return;
        }

        // 2E. SEND WHATSAPP PAYMENT REMINDER (Single / Contextual "Usko" / Bulk)
        if (parsed.intent === 'SEND_REMINDER') {
          const e = parsed.entities || {};
          const dueList = activeStays
            .map((s) => ({
              stayId: s._id,
              roomNumber: s.room?.roomNumber || '—',
              guestName: s.guest?.fullName || 'Guest',
              phone: s.guest?.mobileNumber || s.guest?.phone || '',
              due: Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0))
            }))
            .filter((x) => x.due > 0);

          let targets = [];
          if (e.isBulk) {
            targets = dueList;
          } else {
            const hit = dueList.find(
              (x) =>
                (e.roomNumber && String(x.roomNumber).toLowerCase() === String(e.roomNumber).toLowerCase()) ||
                (e.guestName && x.guestName.toLowerCase().includes(e.guestName.toLowerCase()))
            );
            if (hit) targets = [hit];
          }

          if (targets.length === 0) {
            const msg = e.isBulk
              ? '🎉 Kisi bhi guest ka payment pending nahi hai — reminder ki zaroorat nahi!'
              : `${e.guestName || e.roomNumber || 'Is guest'} ka koi pending balance nahi mila.`;
            pushMsg('agent', msg);
            speakReply('कोई पेंडिंग बकाया नहीं मिला।', 'No pending balance found for reminder.', voiceLang, voiceSpeakEnabled);
            return;
          }
          const act = {
            type: 'SEND_REMINDER',
            rawCommand: clean,
            isBulk: Boolean(e.isBulk),
            targets,
            roomNumber: targets[0].roomNumber,
            guestName: targets.length === 1 ? targets[0].guestName : `${targets.length} Pending Guests`
          };
          setPendingAction(act);
          const msg =
            targets.length === 1
              ? `📲 Kya main ${targets[0].guestName} (Room ${targets[0].roomNumber}) ko ₹${targets[0].due.toLocaleString('en-IN')} ka WhatsApp reminder bhej doon? "Haan" bolein.`
              : `📲 ${targets.length} guests ka payment pending hai. Kya main WhatsApp reminder shuru kar doon? "Haan" bolein.`;
          pushMsg('agent', msg);
          speakReply(
            targets.length === 1
              ? `क्या मैं ${targets[0].guestName} को ${targets[0].due} रुपये का व्हाट्सएप रिमाइंडर भेज दूँ?`
              : `${targets.length} गेस्ट का पेमेंट बाकी है। क्या रिमाइंडर भेजना शुरू करूँ?`,
            `Should I send a WhatsApp payment reminder? Say confirm.`,
            voiceLang,
            voiceSpeakEnabled,
            () => { maybeAutoListen(); }
          );
          return;
        }

        // 3. CHECK-IN AUTOMATION
        if (parsed.intent === 'CHECK_IN') {
          const e = parsed.entities || {};
          const vacantRooms = rooms.filter((r) => r.status === 'Active' && !r.isOccupied);
          let matchedRoom = null;

          if (e.roomNumber) {
            const anyRoom = rooms.find(
              (r) => String(r.roomNumber).toLowerCase() === String(e.roomNumber).toLowerCase()
            );
            if (!anyRoom) {
              const msg = `Room ${e.roomNumber} nahi mila. Vacant rooms: ${vacantRooms.slice(0, 6).map((r) => r.roomNumber).join(', ') || 'None'}.`;
              pushMsg('agent', msg);
              speakReply(`रूम ${e.roomNumber} नहीं मिला।`, `Room ${e.roomNumber} not found.`, voiceLang, voiceSpeakEnabled);
              return;
            }
            if (anyRoom.isOccupied) {
              const msg = `Room ${anyRoom.roomNumber} abhi occupied hai. Khali rooms: ${vacantRooms.slice(0, 6).map((r) => r.roomNumber).join(', ') || 'koi nahi'}.`;
              pushMsg('agent', msg);
              speakReply(
                `रूम ${anyRoom.roomNumber} अभी भरा हुआ है। खाली रूम हैं ${vacantRooms.slice(0, 4).map((r) => r.roomNumber).join(', ') || 'कोई नहीं'}।`,
                `Room ${anyRoom.roomNumber} is occupied.`,
                voiceLang,
                voiceSpeakEnabled
              );
              return;
            }
            // Check reservation lock for today
            const now = new Date();
            const outCheck = new Date(now.getTime() + Math.max(1, e.durationDays || 1) * 86400000);
            const resHit = reservations.find((rv) => {
              if (!['Confirmed', 'Tentative'].includes(rv.status)) return false;
              const ids = Array.isArray(rv.rooms) && rv.rooms.length > 0
                ? rv.rooms.map((x) => x?._id || x)
                : rv.room ? [rv.room?._id || rv.room] : [];
              return ids.includes(anyRoom._id) && new Date(rv.checkInDate) < outCheck && new Date(rv.checkOutDate) > now;
            });
            if (resHit) {
              const msg = `🔒 Room ${anyRoom.roomNumber} ${resHit.guestName} (#${resHit.reservationNumber}) ke liye reserved hai! Kya main unki reservation load kar doon?`;
              pushMsg('agent', msg, {
                quickLink: { label: `Load #${resHit.reservationNumber} →`, to: `/checkin?reservationId=${resHit._id}` }
              });
              speakReply(
                `रूम ${anyRoom.roomNumber}, ${resHit.guestName} के लिए पहले से रिजर्व है।`,
                `Room ${anyRoom.roomNumber} is reserved for ${resHit.guestName}.`,
                voiceLang,
                voiceSpeakEnabled
              );
              return;
            }
            matchedRoom = anyRoom;
          }

          // Auto-resolve returning guest name from hotel guest directory when 10-digit mobile is spoken!
          let resolvedGuestName = e.guestName ? toEnglishNameCase(e.guestName) : '';
          if (!resolvedGuestName && e.mobileNumber && e.mobileNumber.length === 10 && agentMemoryRef.current?.lastAskedSlot !== 'guest2Name') {
            try {
              const ampProp = globalProperty && globalProperty !== 'all' ? `&hostel=${encodeURIComponent(globalProperty)}` : '';
              const gRes = await axios.get(`${API}/api/guests?mobile=${e.mobileNumber}${ampProp}`);
              const hitGuest = gRes.data?.data?.[0];
              if (hitGuest?.fullName) {
                resolvedGuestName = toEnglishNameCase(hitGuest.fullName);
              }
            } catch (_) {}
          }

          const resolvedGuest2Name = e.guest2Name
            ? toEnglishNameCase(e.guest2Name)
            : (agentMemoryRef.current?.lastIntent === 'CHECK_IN' && agentMemoryRef.current?.lastDraft?.guest2Name
                ? toEnglishNameCase(agentMemoryRef.current.lastDraft.guest2Name)
                : '');
          const resolvedAddress = e.address ? toEnglishNameCase(e.address) : '';

          const autoRate = matchedRoom?.price24h ? matchedRoom.price24h * Math.max(1, e.durationDays || 1) : null;
          const resolvedTotal = e.explicitTariff && e.totalAmount
            ? e.totalAmount
            : (e.totalAmount || autoRate);

          const draft = {
            roomId: matchedRoom?._id || '',
            roomNumber: matchedRoom?.roomNumber || '',
            guestName: resolvedGuestName,
            guest2Name: resolvedGuest2Name,
            mobileNumber: e.mobileNumber || '',
            address: resolvedAddress,
            idProofType: e.idProofType || 'Aadhaar',
            idProofNumber: e.idProofNumber || '',
            gender: e.gender || '',
            occupants: e.occupants || null,
            occupantsConfirmed: Boolean(e.occupantsConfirmed || e.occupants),
            durationDays: e.durationDays ?? (e.durationHours ? 0 : 1),
            durationHours: e.durationHours || 0,
            isMorningCheckout: Boolean(e.isMorningCheckout),
            isBackdated: Boolean(e.isBackdated),
            backdatedCheckInIso: e.backdatedCheckInIso || '',
            backdatedLabel: e.backdatedLabel || '',
            totalAmount: resolvedTotal,
            explicitTariff: Boolean(e.explicitTariff),
            paidAmount: e.isFullPaid
              ? resolvedTotal
              : e.isHalfPaid && resolvedTotal
                ? Math.round(resolvedTotal / 2)
                : (e.paidAmount ?? null),
            paymentConfirmed: Boolean(
              e.paymentConfirmed ||
              e.isFullPaid ||
              e.isHalfPaid ||
              (e.paidAmount !== null && e.paidAmount !== undefined) ||
              e.paymentMethod
            ),
            isFullPaid: Boolean(e.isFullPaid),
            isHalfPaid: Boolean(e.isHalfPaid),
            paymentMethod: e.paymentMethod || (e.paidAmount || e.isFullPaid ? 'Cash' : '')
          };

          sessionStorage.setItem('voice_checkin_draft', JSON.stringify(draft));
          if (location.pathname !== '/checkin') {
            navigate('/checkin');
          }
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('voiceCheckInFill', { detail: draft }));
          }, 80);

          const filledSlots = [
            ...(draft.isBackdated
              ? [{
                  label: 'Backdated',
                  val: draft.backdatedCheckInIso
                    ? `${draft.backdatedLabel || 'Past'} (${format(new Date(draft.backdatedCheckInIso), 'dd MMM, hh:mm a')})`
                    : (draft.backdatedLabel || 'ON'),
                  ok: true
                }]
              : []),
            draft.occupantsConfirmed
              ? { label: 'Guests', val: `${draft.occupants} log`, ok: true }
              : { label: 'Guests', val: 'Kitne?', ok: false },
            draft.roomNumber ? { label: 'Room', val: draft.roomNumber, ok: true } : { label: 'Room', val: 'Bolein?', ok: false },
            { label: 'Duration', val: draft.isMorningCheckout ? `${draft.durationDays || 1}d (10 AM)` : draft.durationHours ? `${draft.durationHours}h` : `${draft.durationDays || 1}d`, ok: true },
            draft.totalAmount ? { label: 'Tariff', val: `₹${draft.totalAmount}`, ok: true } : { label: 'Tariff', val: 'Bolein?', ok: false },
            draft.paymentConfirmed
              ? {
                  label: 'Payment',
                  val: draft.isFullPaid
                    ? `Full ₹${draft.paidAmount || draft.totalAmount || 0} (${draft.paymentMethod || 'Cash'})`
                    : draft.paidAmount > 0
                      ? `Adv ₹${draft.paidAmount} (${draft.paymentMethod || 'Cash'})`
                      : '₹0 (Baad me)',
                  ok: true
                }
              : { label: 'Payment', val: 'Kitna?', ok: false },
            draft.guestName ? { label: 'Guest', val: draft.guestName, ok: true } : { label: 'Guest Name', val: 'Step 2', ok: false },
            draft.mobileNumber ? { label: 'Mobile', val: draft.mobileNumber, ok: true } : { label: 'Mobile', val: 'Step 2', ok: false },
            ...(Number(draft.occupants) >= 2
              ? [draft.guest2Name ? { label: 'Guest 2', val: draft.guest2Name, ok: true } : { label: 'Guest 2', val: 'Naam?', ok: false }]
              : []),
            ...(draft.idProofNumber ? [{ label: draft.idProofType || 'ID', val: draft.idProofNumber, ok: true }] : []),
            ...(draft.address ? [{ label: 'Address', val: draft.address, ok: true }] : []),
            ...(draft.gender ? [{ label: 'Gender', val: draft.gender, ok: true }] : [])
          ];

          // Exact Check-In Step 1 (Guests -> Room -> Payment -> Rate) -> Step 2 (Guest Name -> Mobile) order!
          const missing = [];
          if (!draft.occupantsConfirmed && !draft.occupants) missing.push({ key: 'occupants', label: 'kitne guests' });
          if (!draft.roomNumber) missing.push({ key: 'room', label: 'room number' });
          if (!draft.totalAmount && draft.roomNumber) missing.push({ key: 'rate', label: 'room rate' });
          if (!draft.paymentConfirmed && draft.paidAmount === null && !draft.isFullPaid && !draft.isHalfPaid) {
            missing.push({ key: 'payment', label: 'payment' });
          }
          if (!draft.guestName) missing.push({ key: 'guestName', label: 'guest ka naam' });
          if (!draft.mobileNumber || draft.mobileNumber.length !== 10) missing.push({ key: 'mobileNumber', label: 'mobile number' });
          if (Number(draft.occupants) >= 2 && !draft.guest2Name) missing.push({ key: 'guest2Name', label: '2nd guest ka naam' });

          const nextMissing = missing[0] || null;
          setAskedSlotState(nextMissing ? nextMissing.key : '');
          setVacantRoomChips(vacantRooms.slice(0, 5).map((r) => String(r.roomNumber)));
          agentMemoryRef.current = {
            lastIntent: 'CHECK_IN',
            lastRoomNumber: draft.roomNumber || '',
            lastAskedSlot: nextMissing ? nextMissing.key : '',
            lastDraft: draft
          };
          setActiveFlowBar({ label: 'Check-In Draft', slots: filledSlots });
          if (!parsed.isFollowUp) reinforceBrain(clean, 'CHECK_IN', false);

          const captured = (parsed.changedFields || []).slice(0, 4).join(', ');

          if (missing.length === 0) {
            const checkInAct = {
              type: 'CHECK_IN_SUBMIT',
              draft,
              roomNumber: draft.roomNumber,
              guestName: draft.guest2Name ? `${draft.guestName} & ${draft.guest2Name}` : draft.guestName,
              mobileNumber: draft.mobileNumber,
              totalAmount: Number(draft.totalAmount) || 0,
              paidAmount: Number(draft.paidAmount) || 0,
              paymentMethod: draft.paymentMethod || 'Cash'
            };
            setPendingAction(checkInAct);
            const namesSummary = draft.guest2Name ? `${draft.guestName} & ${draft.guest2Name}` : draft.guestName;
            const msg = parsed.isCorrection
              ? `✏️ Update ho gaya: Room ${draft.roomNumber}, ${namesSummary}, ₹${draft.totalAmount}. Confirm?`
              : `✅ Ready: Room ${draft.roomNumber}, ${namesSummary}, ₹${draft.totalAmount}${draft.paidAmount ? ` (Paid ₹${draft.paidAmount})` : ''}. Confirm karein?`;
            pushMsg('agent', msg, { slots: filledSlots });
            speakReply(
              parsed.isCorrection
                ? `अपडेट हो गया। कन्फर्म करूँ?`
                : `रूम ${draft.roomNumber}, ${draft.guestName}, ${draft.totalAmount} रुपये। कन्फर्म करूँ?`,
              parsed.isCorrection
                ? 'Updated. Confirm?'
                : `Room ${draft.roomNumber}, ${draft.guestName}, ${draft.totalAmount} rupees. Confirm?`,
              voiceLang,
              voiceSpeakEnabled,
              () => { maybeAutoListen(); }
            );
          } else {
            setPendingAction(null);
            const step1JustFinished =
              draft.occupantsConfirmed &&
              draft.roomNumber &&
              draft.totalAmount &&
              draft.paymentConfirmed &&
              nextMissing.key === 'guestName';

            const promptMap = {
              occupants: { text: 'Kitne guests hain?', hi: 'कितने गेस्ट हैं?', en: 'How many guests?' },
              room: { text: 'Kaun sa room number?', hi: 'कौन सा रूम नंबर?', en: 'Which room number?' },
              rate: { text: 'Room rate kitna hai?', hi: 'किराया कितना?', en: 'Room rate?' },
              payment: {
                text: 'Payment kitna hua ya full paid?',
                hi: 'पेमेंट कितना हुआ या फुल पेड?',
                en: 'How much payment or full paid?'
              },
              guestName: {
                text: step1JustFinished ? 'Step 1 done! Ab Guest ka naam?' : 'Guest ka naam?',
                hi: step1JustFinished ? 'अब गेस्ट का नाम?' : 'गेस्ट का नाम?',
                en: step1JustFinished ? 'Step 1 done. Guest name?' : 'Guest name?'
              },
              mobileNumber: {
                text: parsed.entities?.incompleteMobile
                  ? `Ye ${parsed.entities.incompleteMobile.length} digit ka number aaya (${parsed.entities.incompleteMobile}), please 10 digit ka poora mobile number bolein!`
                  : 'Mobile number?',
                hi: parsed.entities?.incompleteMobile
                  ? `यह ${parsed.entities.incompleteMobile.length} अंक का नंबर है, कृपया 10 अंक का पूरा मोबाइल नंबर बोलें।`
                  : 'मोबाइल नंबर?',
                en: parsed.entities?.incompleteMobile ? 'Please speak full 10-digit mobile number.' : 'Mobile number?'
              },
              guest2Name: {
                text: '2nd guest ka naam kya hai?',
                hi: 'दूसरे गेस्ट का नाम क्या है?',
                en: 'What is the second guest name?'
              }
            };
            const ask = promptMap[nextMissing.key] || { text: `${nextMissing.label}?`, hi: `${nextMissing.label}?`, en: `${nextMissing.label}?` };
            const useAiReply = Boolean(
              parsed.aiReplyText &&
              parsed.aiReplyText.length >= 2 &&
              parsed.aiReplyText.length <= 160 &&
              !/[\u0900-\u097F]/.test(parsed.aiReplyText)
            );
            const msg = useAiReply
              ? parsed.aiReplyText
              : captured
                ? `✓ ${captured} — ${ask.text}`
                : ask.text;
            pushMsg('agent', msg, { slots: filledSlots });
            speakReply(
              useAiReply ? parsed.aiReplyHi : (captured && !step1JustFinished ? `ठीक है, ${ask.hi}` : ask.hi),
              useAiReply && parsed.aiReplyEn ? parsed.aiReplyEn : (captured && !step1JustFinished ? `Got it. ${ask.en}` : ask.en),
              voiceLang,
              voiceSpeakEnabled,
              () => { maybeAutoListen(); }
            );
          }
          return;
        }

        // Helper: find active stay by roomNumber or guestName
        const findActiveStay = (rNum, gName) => {
          if (rNum) {
            const byRoom = activeStays.find(
              (s) => String(s.room?.roomNumber || '').toLowerCase() === String(rNum).toLowerCase()
            );
            if (byRoom) return byRoom;
          }
          if (gName) {
            const lowerG = gName.toLowerCase();
            return activeStays.find((s) => (s.guest?.fullName || '').toLowerCase().includes(lowerG));
          }
          return null;
        };

        // 4. CHECK-OUT (Generalized out-of-order slot filling + live confirmation card)
        if (parsed.intent === 'CHECK_OUT') {
          const e = parsed.entities || {};
          const stay = findActiveStay(e.roomNumber, e.guestName);
          const coDraft = {
            roomNumber: stay?.room?.roomNumber || e.roomNumber || '',
            guestName: stay?.guest?.fullName || e.guestName || '',
            paymentMethod: e.paymentMethod || 'Cash',
            paidAmount: e.paidAmount ?? null,
            isFullPaid: Boolean(e.isFullPaid)
          };
          if (!stay) {
            const slots = [
              { label: 'Action', val: 'Check-Out', ok: true },
              { label: 'Room / Guest', val: 'Bolein?', ok: false },
              ...(e.paymentMethod ? [{ label: 'Mode', val: e.paymentMethod, ok: true }] : [])
            ];
            agentMemoryRef.current = { lastIntent: 'CHECK_OUT', lastRoomNumber: '', lastDraft: coDraft };
            setActiveFlowBar({ label: 'Check-Out Draft', slots });
            setPendingAction(null);
            const ack = e.paymentMethod ? `✓ ${e.paymentMethod} note kar liya! ` : '';
            const msg = e.roomNumber
              ? `Room ${e.roomNumber} me abhi koi active guest nahi mila. Koi aur room number ya guest ka naam bolein.`
              : `${ack}Kis room number ya guest ka checkout karna hai?`;
            pushMsg('agent', msg, { slots });
            speakReply(
              e.roomNumber ? `रूम ${e.roomNumber} में अभी कोई गेस्ट नहीं है। सही रूम नंबर बोलें।` : 'किस रूम नंबर या गेस्ट का चेक आउट करना है?',
              e.roomNumber ? `No active guest found in Room ${e.roomNumber}. Please say the room number.` : 'Which room or guest should I check out?',
              voiceLang,
              voiceSpeakEnabled,
              () => { maybeAutoListen(); }
            );
            return;
          }
          const balance = Math.max(0, (Number(stay.totalAmount) || 0) - (Number(stay.paidAmount) || 0));
          const payAmt = e.paidAmount !== null && e.paidAmount !== undefined ? Math.min(balance, e.paidAmount) : balance;
          const act = {
            type: 'CHECK_OUT',
            stay,
            roomNumber: stay.room?.roomNumber || e.roomNumber,
            guestName: stay.guest?.fullName || 'Guest',
            totalAmount: Number(stay.totalAmount) || 0,
            paidAmount: Number(stay.paidAmount) || 0,
            balance,
            checkoutPayment: payAmt,
            paymentMethod: e.paymentMethod || 'Cash'
          };
          const slots = [
            { label: 'Action', val: 'Check-Out', ok: true },
            { label: 'Room', val: act.roomNumber, ok: true },
            { label: 'Guest', val: act.guestName, ok: true },
            { label: 'Balance', val: `₹${balance} (${act.paymentMethod})`, ok: true }
          ];
          setPendingAction(act);
          agentMemoryRef.current = { lastIntent: 'CHECK_OUT', lastRoomNumber: act.roomNumber, lastDraft: { ...coDraft, roomNumber: act.roomNumber, guestName: act.guestName } };
          setActiveFlowBar({ label: 'Check-Out Ready', slots });
          if (!parsed.isFollowUp) reinforceBrain(clean, 'CHECK_OUT', false);
          const prefix = parsed.isCorrection ? '✏️ Update kar diya! ' : '';
          const msg = `${prefix}Room ${act.roomNumber} (${act.guestName}) ka checkout ready hai. Balance ₹${balance.toLocaleString('en-IN')} (${act.paymentMethod}). Confirm karne ke liye "Haan" bolein (ya mode/amount change bolein).`;
          pushMsg('agent', msg, { slots });
          speakReply(
            `${parsed.isCorrection ? 'अपडेट हो गया।' : ''} रूम ${act.roomNumber}, ${act.guestName}, बकाया ${balance} रुपये ${act.paymentMethod}। चेक आउट कन्फर्म करने के लिए हाँ बोलें।`,
            `Room ${act.roomNumber}, ${act.guestName}, balance ${balance} rupees via ${act.paymentMethod}. Say confirm to check out.`,
            voiceLang,
            voiceSpeakEnabled,
            () => { maybeAutoListen(); }
          );
          return;
        }

        // 5. EXTEND STAY (Generalized out-of-order slot filling!)
        if (parsed.intent === 'EXTEND_STAY') {
          const e = parsed.entities || {};
          const stay = findActiveStay(e.roomNumber, e.guestName);
          const extDraft = {
            roomNumber: stay?.room?.roomNumber || e.roomNumber || '',
            guestName: stay?.guest?.fullName || e.guestName || '',
            durationDays: e.durationDays ?? null,
            extensionPayment: e.extensionPayment || 0,
            paymentMethod: e.paymentMethod || 'Cash'
          };
          const missingExt = [];
          if (!stay) missingExt.push('room number ya guest ka naam');
          if (!extDraft.durationDays) missingExt.push('kitne din badhana hai');

          if (missingExt.length > 0) {
            const slots = [
              { label: 'Action', val: 'Extend Stay', ok: true },
              stay ? { label: 'Room', val: `${stay.room?.roomNumber} (${stay.guest?.fullName})`, ok: true } : { label: 'Room / Guest', val: 'Bolein?', ok: false },
              extDraft.durationDays ? { label: 'Days', val: `+${extDraft.durationDays}d`, ok: true } : { label: 'Kitne Din', val: 'Bolein?', ok: false },
              ...(extDraft.extensionPayment > 0 ? [{ label: 'Payment', val: `₹${extDraft.extensionPayment} (${extDraft.paymentMethod})`, ok: true }] : [])
            ];
            agentMemoryRef.current = { lastIntent: 'EXTEND_STAY', lastRoomNumber: extDraft.roomNumber, lastDraft: extDraft };
            setActiveFlowBar({ label: 'Extend Stay Draft', slots });
            setPendingAction(null);
            const captured = (parsed.changedFields || []).slice(0, 3).join(', ');
            const ack = captured ? `✓ ${captured} note kar liya! ` : '';
            const msg = `${ack}Ab bas ${missingExt.join(' aur ')} batao:`;
            pushMsg('agent', msg, { slots });
            speakReply(
              `${!stay && !extDraft.durationDays ? 'किस रूम को कितने दिन बढ़ाना है?' : !stay ? 'किस रूम नंबर को बढ़ाना है?' : 'कितने दिन बढ़ाना है?'}`,
              `Please tell me ${missingExt.join(' and ')}.`,
              voiceLang,
              voiceSpeakEnabled,
              () => { maybeAutoListen(); }
            );
            return;
          }

          const days = Math.max(1, extDraft.durationDays || 1);
          const curOut = new Date(stay.expectedCheckOutDate);
          const newOut = new Date(curOut.getTime() + days * 86400000);
          const act = {
            type: 'EXTEND_STAY',
            stay,
            roomNumber: stay.room?.roomNumber || e.roomNumber,
            guestName: stay.guest?.fullName || 'Guest',
            days,
            newCheckOutDate: newOut.toISOString(),
            extensionPayment: extDraft.extensionPayment || 0,
            paymentMethod: extDraft.paymentMethod || 'Cash'
          };
          const slots = [
            { label: 'Action', val: 'Extend Stay', ok: true },
            { label: 'Room', val: act.roomNumber, ok: true },
            { label: 'Guest', val: act.guestName, ok: true },
            { label: 'Extend', val: `+${days} din`, ok: true }
          ];
          setPendingAction(act);
          agentMemoryRef.current = { lastIntent: 'EXTEND_STAY', lastRoomNumber: act.roomNumber, lastDraft: { ...extDraft, roomNumber: act.roomNumber, guestName: act.guestName, durationDays: days } };
          setActiveFlowBar({ label: 'Extend Ready', slots });
          if (!parsed.isFollowUp) reinforceBrain(clean, 'EXTEND_STAY', false);
          const prefix = parsed.isCorrection ? '✏️ Update kar diya! ' : '';
          const msg = `${prefix}Room ${act.roomNumber} (${act.guestName}) ko ${days} din extend karein? Naya checkout: ${format(newOut, 'dd MMM, hh:mm a')}. "Haan" bolein ya Confirm dabaye.`;
          pushMsg('agent', msg, { slots });
          speakReply(
            `रूम ${act.roomNumber} को ${days} दिन बढ़ाना है। कन्फर्म करने के लिए हाँ बोलें।`,
            `Extend Room ${act.roomNumber} by ${days} days. Say confirm to proceed.`,
            voiceLang,
            voiceSpeakEnabled,
            () => { maybeAutoListen(); }
          );
          return;
        }

        // 6. COLLECT PAYMENT (Generalized out-of-order slot filling!)
        if (parsed.intent === 'COLLECT_PAYMENT') {
          const e = parsed.entities || {};
          const stay = findActiveStay(e.roomNumber, e.guestName);
          const payDraft = {
            roomNumber: stay?.room?.roomNumber || e.roomNumber || '',
            guestName: stay?.guest?.fullName || e.guestName || '',
            amount: Number(e.amount) || null,
            paymentMethod: e.paymentMethod || 'Cash'
          };
          const missingPay = [];
          if (!stay) missingPay.push('room number ya guest ka naam');
          if (!payDraft.amount || payDraft.amount <= 0) missingPay.push('kitna paisa jama karna hai');

          if (missingPay.length > 0) {
            const slots = [
              { label: 'Action', val: 'Payment', ok: true },
              stay ? { label: 'Room', val: `${stay.room?.roomNumber} (${stay.guest?.fullName})`, ok: true } : { label: 'Room / Guest', val: 'Bolein?', ok: false },
              payDraft.amount ? { label: 'Amount', val: `₹${payDraft.amount} (${payDraft.paymentMethod})`, ok: true } : { label: 'Amount', val: 'Bolein?', ok: false }
            ];
            agentMemoryRef.current = { lastIntent: 'COLLECT_PAYMENT', lastRoomNumber: payDraft.roomNumber, lastDraft: payDraft };
            setActiveFlowBar({ label: 'Payment Draft', slots });
            setPendingAction(null);
            const captured = (parsed.changedFields || []).slice(0, 3).join(', ');
            const ack = captured ? `✓ ${captured} note kar liya! ` : '';
            const msg = `${ack}Ab bas ${missingPay.join(' aur ')} batao:`;
            pushMsg('agent', msg, { slots });
            speakReply(
              `${!stay && !payDraft.amount ? 'किस रूम में कितना पैसा जमा करना है?' : !stay ? 'किस रूम नंबर के लिए पेमेंट जमा करनी है?' : 'कितना पैसा जमा करना है?'}`,
              `Please tell me ${missingPay.join(' and ')}.`,
              voiceLang,
              voiceSpeakEnabled,
              () => { maybeAutoListen(); }
            );
            return;
          }

          const balance = Math.max(0, (Number(stay.totalAmount) || 0) - (Number(stay.paidAmount) || 0));
          const amt = Math.min(balance, Number(payDraft.amount) || 0);
          if (amt <= 0) {
            clearActiveFlow();
            const msg = `Room ${stay.room?.roomNumber} ka koi balance baki nahi hai (already paid).`;
            pushMsg('agent', msg);
            speakReply(`रूम ${stay.room?.roomNumber} का कोई बकाया नहीं है।`, `Room ${stay.room?.roomNumber} has no pending balance.`, voiceLang, voiceSpeakEnabled);
            return;
          }
          const act = {
            type: 'COLLECT_PAYMENT',
            stay,
            roomNumber: stay.room?.roomNumber || e.roomNumber,
            guestName: stay.guest?.fullName || 'Guest',
            amount: amt,
            balance,
            paymentMethod: payDraft.paymentMethod || 'Cash'
          };
          const slots = [
            { label: 'Action', val: 'Payment', ok: true },
            { label: 'Room', val: act.roomNumber, ok: true },
            { label: 'Guest', val: act.guestName, ok: true },
            { label: 'Amount', val: `₹${amt} (${act.paymentMethod})`, ok: true }
          ];
          setPendingAction(act);
          agentMemoryRef.current = { lastIntent: 'COLLECT_PAYMENT', lastRoomNumber: act.roomNumber, lastDraft: { ...payDraft, roomNumber: act.roomNumber, guestName: act.guestName, amount: amt } };
          setActiveFlowBar({ label: 'Payment Ready', slots });
          if (!parsed.isFollowUp) reinforceBrain(clean, 'COLLECT_PAYMENT', false);
          const prefix = parsed.isCorrection ? '✏️ Update kar diya! ' : '';
          const msg = `${prefix}Room ${act.roomNumber} (${act.guestName}) me ₹${amt.toLocaleString('en-IN')} (${act.paymentMethod}) jama karein? Confirm karne ke liye "Haan" bolein.`;
          pushMsg('agent', msg, { slots });
          speakReply(
            `रूम ${act.roomNumber} में ${amt} रुपये ${act.paymentMethod} जमा करने हैं। कन्फर्म करने के लिए हाँ बोलें।`,
            `Collect ${amt} rupees via ${act.paymentMethod} for Room ${act.roomNumber}. Say confirm to proceed.`,
            voiceLang,
            voiceSpeakEnabled,
            () => { maybeAutoListen(); }
          );
          return;
        }

        // 7. LIVE QUERIES ACROSS ALL SOFTWARE TABS
        const fetchSnapshot = async () => {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const snapRes = await axios.get(`${API}/api/voice-agent/snapshot${propQuery}`);
          return snapRes.data?.data || {};
        };

        if (parsed.intent === 'KNOWLEDGE_QA') {
          const { hi, en } = parsed.entities || {};
          const msg = voiceLang === 'hi-IN' ? hi : en;
          pushMsg('agent', `💡 ${msg}`);
          speakReply(hi, en, voiceLang, voiceSpeakEnabled);
          return;
        }

        if (parsed.intent === 'QUERY_COMPARE') {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const cRes = await axios.get(`${API}/api/voice-agent/compare${propQuery}`);
          const d = cRes.data?.data || {};
          const tm = d.thisMonth || {};
          const lm = d.lastMonth || {};
          const gr = d.growthPct || {};
          const arrow = (v) => (v >= 0 ? `+${v}% 📈` : `${v}% 📉`);
          const msg =
            `📊 This Month vs Last Month Comparison:\n` +
            `• Collection: ₹${(tm.collected || 0).toLocaleString('en-IN')} vs ₹${(lm.collected || 0).toLocaleString('en-IN')} (${arrow(gr.collected || 0)})\n` +
            `• Net Profit: ₹${(tm.netProfit || 0).toLocaleString('en-IN')} vs ₹${(lm.netProfit || 0).toLocaleString('en-IN')} (${arrow(gr.netProfit || 0)})\n` +
            `• Check-Ins: ${tm.checkIns || 0} vs ${lm.checkIns || 0} (${arrow(gr.checkIns || 0)})`;
          pushMsg('agent', msg, { quickLink: { label: 'Reports Dekho →', to: '/admin/reports' } });
          speakReply(
            `इस महीने की कमाई ${tm.collected || 0} रुपये है, जबकि पिछले महीने ${lm.collected || 0} रुपये थी। नेट प्रॉफिट ${tm.netProfit || 0} रुपये है।`,
            `This month's collection is ${tm.collected || 0} rupees compared to ${lm.collected || 0} rupees last month.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_AUDIT_LOGS') {
          if (!['admin', 'superadmin'].includes(user?.role)) {
            const msg = '🔒 Audit logs sirf Hotel Admin dekh sakte hain.';
            logVoiceAudit({ rawCommand: clean, intent: 'QUERY_AUDIT_LOGS', action: 'GET /audit-logs', status: 'denied', summary: msg });
            pushMsg('agent', msg);
            speakReply('ऑडिट लॉग सिर्फ एडमिन के लिए उपलब्ध हैं।', 'Audit logs are restricted to Admin users.', voiceLang, voiceSpeakEnabled);
            return;
          }
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const aRes = await axios.get(`${API}/api/voice-agent/audit-logs${propQuery}`);
          const logs = aRes.data?.data || [];
          if (logs.length === 0) {
            pushMsg('agent', '📋 Abhi tak koi AI audit log record nahi hua hai.');
            speakReply('अभी तक कोई ऑडिट लॉग नहीं है।', 'No audit logs recorded yet.', voiceLang, voiceSpeakEnabled);
          } else {
            const lines = logs.slice(0, 6).map((l) => `• [${l.status.toUpperCase()}] ${l.userName}: ${l.intent} — ${l.summary || l.rawCommand}`).join('\n');
            pushMsg('agent', `📋 Recent AI Voice Audit Logs (${logs.length}):\n${lines}`);
            speakReply(`पिछले ${Math.min(6, logs.length)} एक्शन का ऑडिट लॉग स्क्रीन पर दिखा दिया है।`, `Showing the latest ${Math.min(6, logs.length)} voice audit logs.`, voiceLang, voiceSpeakEnabled);
          }
          return;
        }

        if (parsed.intent === 'UNIVERSAL_SEARCH') {
          const q = parsed.entities?.query || '';
          if (!q || q.length < 2) {
            pushMsg('agent', '🔍 Kya search karna hai? Naam, mobile number, room number ya keyword bolein.');
            speakReply('क्या सर्च करना है? नाम, मोबाइल या रूम नंबर बोलें।', 'What would you like to search for?', voiceLang, voiceSpeakEnabled, () => { maybeAutoListen(); });
            return;
          }
          const propAmp = globalProperty && globalProperty !== 'all' ? `&hostel=${encodeURIComponent(globalProperty)}` : '';
          const sRes = await axios.get(`${API}/api/voice-agent/search?q=${encodeURIComponent(q)}${propAmp}`);
          const d = sRes.data?.data || {};
          const totalHits = sRes.data?.totalHits || 0;
          if (totalHits === 0) {
            pushMsg('agent', `🔍 "${q}" ke liye poore software me koi record nahi mila.`);
            speakReply(`${q} के लिए कोई रिकॉर्ड नहीं मिला।`, `No records found matching ${q}.`, voiceLang, voiceSpeakEnabled);
            return;
          }
          const parts = [];
          if (d.guests?.length) {
            parts.push(`👤 Guests: ${d.guests.map((g) => `${g.fullName} (${g.phone || '—'})`).join(', ')}`);
            agentMemoryRef.current = { ...agentMemoryRef.current, lastGuestName: d.guests[0].fullName };
          }
          if (d.rooms?.length) {
            parts.push(`🏨 Rooms: ${d.rooms.map((r) => `Rm ${r.roomNumber} (${r.isOccupied ? 'Occupied' : 'Vacant'})`).join(', ')}`);
            agentMemoryRef.current = { ...agentMemoryRef.current, lastRoomNumber: d.rooms[0].roomNumber };
          }
          if (d.reservations?.length) parts.push(`📅 Bookings: ${d.reservations.map((rv) => `#${rv.reservationNumber} ${rv.guestName}`).join(', ')}`);
          if (d.expenses?.length) parts.push(`🧾 Expenses: ${d.expenses.map((ex) => `${ex.title} ₹${ex.amount}`).join(', ')}`);
          if (d.laundry?.length) parts.push(`🧺 Laundry: ${d.laundry.map((l) => `${l.vendorName} (${l.status})`).join(', ')}`);
          if (d.posOrders?.length) parts.push(`🍽️ POS: ${d.posOrders.map((o) => `${o.guestName} ₹${o.totalAmount}`).join(', ')}`);
          if (d.staff?.length) parts.push(`👔 Staff: ${d.staff.map((st) => st.name).join(', ')}`);
          pushMsg('agent', `🔍 "${q}" ke ${totalHits} results mile:\n${parts.join('\n')}`);
          speakReply(`${q} के लिए कुल ${totalHits} रिकॉर्ड मिले हैं।`, `Found ${totalHits} matching records for ${q}.`, voiceLang, voiceSpeakEnabled);
          return;
        }

        if (parsed.intent === 'QUERY_ANALYTICS') {
          const { range = 'last_30_days', days = 0, months = 0, focus = 'earning' } = parsed.entities || {};
          const params = new URLSearchParams({ range });
          if (days) params.set('days', String(days));
          if (months) params.set('months', String(months));
          if (globalProperty && globalProperty !== 'all') params.set('hostel', globalProperty);
          const aRes = await axios.get(`${API}/api/voice-agent/analytics?${params.toString()}`);
          const d = aRes.data?.data || {};
          const periodEn = d.labelEn || 'Selected Period';
          const periodHi = d.labelHi || 'इस अवधि';
          let msg = '';
          let hiSpoken = '';
          let enSpoken = '';
          if (focus === 'expenses') {
            msg = `🧾 ${periodEn} ka Kharcha: ₹${(d.totalExpenses || 0).toLocaleString('en-IN')} (${d.expenseCount || 0} entries) • Total Collection: ₹${(d.totalCollected || 0).toLocaleString('en-IN')} • Net Profit: ₹${(d.netProfit || 0).toLocaleString('en-IN')}.`;
            hiSpoken = `${periodHi} में कुल खर्चा ${d.totalExpenses || 0} रुपये हुआ है। कुल कमाई ${d.totalCollected || 0} रुपये और नेट प्रॉफिट ${d.netProfit || 0} रुपये है।`;
            enSpoken = `${periodEn} expenses are ${d.totalExpenses || 0} rupees. Total collection is ${d.totalCollected || 0} and net profit is ${d.netProfit || 0} rupees.`;
          } else if (focus === 'restaurant') {
            msg = `🍽️ ${periodEn} Restaurant Sales: ₹${(d.foodSales || 0).toLocaleString('en-IN')} (${d.foodOrdersCount || 0} orders) • Overall Hotel Collection: ₹${(d.totalCollected || 0).toLocaleString('en-IN')}.`;
            hiSpoken = `${periodHi} में रेस्टोरेंट से ${d.foodSales || 0} रुपये की सेल हुई है, कुल ${d.foodOrdersCount || 0} ऑर्डर आए।`;
            enSpoken = `${periodEn} restaurant sales are ${d.foodSales || 0} rupees from ${d.foodOrdersCount || 0} orders.`;
          } else {
            msg =
              `📊 ${periodEn} Earning Report:\n` +
              `• Total Collection: ₹${(d.totalCollected || 0).toLocaleString('en-IN')} (Cash ₹${(d.cashCollected || 0).toLocaleString('en-IN')}, UPI ₹${(d.upiCollected || 0).toLocaleString('en-IN')}, Card ₹${(d.cardCollected || 0).toLocaleString('en-IN')})\n` +
              `• Expenses: ₹${(d.totalExpenses || 0).toLocaleString('en-IN')} • Net Earning (Profit): ₹${(d.netProfit || 0).toLocaleString('en-IN')}\n` +
              `• Check-Ins: ${d.checkInsCount || 0} • Restaurant POS: ₹${(d.foodSales || 0).toLocaleString('en-IN')}`;
            hiSpoken = `${periodHi} में आपकी कुल कमाई ${d.totalCollected || 0} रुपये हुई है। खर्चा ${d.totalExpenses || 0} रुपये घटाकर नेट प्रॉफिट ${d.netProfit || 0} रुपये है। कुल ${d.checkInsCount || 0} चेक इन हुए।`;
            enSpoken = `In ${periodEn}, your total collection is ${d.totalCollected || 0} rupees, expenses ${d.totalExpenses || 0} rupees, and net profit is ${d.netProfit || 0} rupees across ${d.checkInsCount || 0} check-ins.`;
          }
          pushMsg('agent', msg, { quickLink: { label: 'Reports Dekho →', to: '/admin/reports' } });
          speakReply(hiSpoken, enSpoken, voiceLang, voiceSpeakEnabled);
          return;
        }

        if (parsed.intent === 'QUERY_SUMMARY') {
          const snap = await fetchSnapshot();
          const rm = snap.rooms || {};
          const col = snap.collection || {};
          const exp = snap.expenses || {};
          const du = snap.dues || {};
          const rest = snap.restaurant || {};
          const laun = snap.laundry || {};
          const dep = snap.departures || {};
          const msg =
            `🏨 Aaj ka Full Hotel Overview:\n` +
            `• Occupancy: ${rm.occupancyPct || 0}% (${rm.occupiedRooms || 0}/${rm.totalRooms || 0} rooms, ${rm.vacantRooms || 0} khali, ADR ₹${rm.adr || 0})\n` +
            `• Collection: ₹${(col.todayTotalCollected || 0).toLocaleString('en-IN')} (Cash ₹${col.todayCash || 0}, UPI ₹${col.todayUpi || 0}, Drawer ₹${col.netCashInDrawer || 0})\n` +
            `• Expenses: ₹${(exp.todayExpensesTotal || 0).toLocaleString('en-IN')} • Pending Dues: ₹${(du.totalPendingDues || 0).toLocaleString('en-IN')}\n` +
            `• Restaurant POS: ${rest.todayOrdersCount || 0} orders (₹${(rest.todayFoodSales || 0).toLocaleString('en-IN')}) • Laundry: ${laun.totalPiecesAtLaundry || 0} pcs • Overdue: ${dep.overdueCount || 0}`;
          pushMsg('agent', msg, { quickLink: { label: 'Dashboard Dekho →', to: '/dashboard' } });
          speakReply(
            `आज की होटल रिपोर्ट: ${rm.occupancyPct || 0} प्रतिशत ऑक्यूपेंसी, ${rm.vacantRooms || 0} रूम खाली हैं। आज का कलेक्शन ${col.todayTotalCollected || 0} रुपये, खर्चा ${exp.todayExpensesTotal || 0} रुपये, बकाया ${du.totalPendingDues || 0} रुपये, और रेस्टोरेंट सेल ${rest.todayFoodSales || 0} रुपये हुई है।`,
            `Today's hotel summary: ${rm.occupancyPct || 0}% occupancy with ${rm.vacantRooms || 0} rooms vacant. Collection ${col.todayTotalCollected || 0} rupees, expenses ${exp.todayExpensesTotal || 0}, pending dues ${du.totalPendingDues || 0}, and restaurant sales ${rest.todayFoodSales || 0} rupees.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_OCCUPIED') {
          const snap = await fetchSnapshot();
          const rm = snap.rooms || {};
          const msg = `🏨 Occupancy: ${rm.occupancyPct || 0}% — ${rm.occupiedRooms || 0} rooms occupied, ${rm.vacantRooms || 0} vacant (Total ${rm.totalRooms || 0}) • ADR: ₹${(rm.adr || 0).toLocaleString('en-IN')}.`;
          pushMsg('agent', msg, { quickLink: { label: 'Active Stays Dekho →', to: '/checkouts' } });
          speakReply(
            `अभी ${rm.occupiedRooms || 0} रूम भरे हुए हैं और ${rm.vacantRooms || 0} रूम खाली हैं। कुल ऑक्यूपेंसी ${rm.occupancyPct || 0} प्रतिशत है।`,
            `${rm.occupiedRooms || 0} rooms are occupied and ${rm.vacantRooms || 0} are vacant. Occupancy is ${rm.occupancyPct || 0} percent.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_OVERDUE') {
          const snap = await fetchSnapshot();
          const dep = snap.departures || {};
          const overList = (dep.overdueRooms || []).map((x) => `Rm ${x.room} (${x.guest})`).join(', ');
          const todayList = (dep.todayDepartureRooms || []).map((x) => `Rm ${x.room} (${x.guest})`).join(', ');
          const msg =
            `⏰ Overdue Checkouts: ${dep.overdueCount || 0}${overList ? ` (${overList})` : ''}\n` +
            `📅 Aaj ke Departures: ${dep.todayDeparturesCount || 0}${todayList ? ` (${todayList})` : ''}`;
          pushMsg('agent', msg, { quickLink: { label: 'Checkouts Kholo →', to: '/checkouts' } });
          speakReply(
            `अभी ${dep.overdueCount || 0} रूम का चेकआउट ओवरड्यू है, और आज कुल ${dep.todayDeparturesCount || 0} रूम के चेकआउट होने हैं।`,
            `${dep.overdueCount || 0} checkouts are overdue, and ${dep.todayDeparturesCount || 0} departures are scheduled today.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_EXPENSES') {
          const snap = await fetchSnapshot();
          const exp = snap.expenses || {};
          const topStr = (exp.topExpenses || []).map((e) => `${e.title}: ₹${e.amount}`).join(', ');
          const msg = `🧾 Aaj ka Kharcha: ₹${(exp.todayExpensesTotal || 0).toLocaleString('en-IN')} (${exp.count || 0} entries, Cash ₹${(exp.todayCashExpenses || 0).toLocaleString('en-IN')})${topStr ? ` • ${topStr}` : ''}.`;
          pushMsg('agent', msg, { quickLink: { label: 'Daily Register Kholo →', to: '/register' } });
          speakReply(
            `आज का कुल खर्चा ${exp.todayExpensesTotal || 0} रुपये है, जिसमें कैश खर्चा ${exp.todayCashExpenses || 0} रुपये हुआ है।`,
            `Today's total expenses are ${exp.todayExpensesTotal || 0} rupees across ${exp.count || 0} entries.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_RESTAURANT') {
          const snap = await fetchSnapshot();
          const rest = snap.restaurant || {};
          const msg = `🍽️ Aaj ki Restaurant POS Sale: ₹${(rest.todayFoodSales || 0).toLocaleString('en-IN')} • Total Orders: ${rest.todayOrdersCount || 0} • Pending Bills: ${rest.pendingFoodOrders || 0}.`;
          pushMsg('agent', msg, { quickLink: { label: 'Restaurant POS Kholo →', to: '/restaurant' } });
          speakReply(
            `आज रेस्टोरेंट में कुल ${rest.todayOrdersCount || 0} ऑर्डर आए हैं और ${rest.todayFoodSales || 0} रुपये की सेल हुई है।`,
            `Today's restaurant sales are ${rest.todayFoodSales || 0} rupees from ${rest.todayOrdersCount || 0} orders.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_LAUNDRY') {
          const snap = await fetchSnapshot();
          const laun = snap.laundry || {};
          const msg =
            laun.pendingOrdersCount > 0
              ? `🧺 Laundry Pending: ${laun.pendingOrdersCount} batch(es), total ${laun.totalPiecesAtLaundry || 0} kapde dhobi ke paas hain${laun.vendors?.length ? ` (${laun.vendors.join(', ')})` : ''}.`
              : '🧺 Abhi laundry me koi pending kapde nahi hain!';
          pushMsg('agent', msg, { quickLink: { label: 'Laundry Page Kholo →', to: '/laundry' } });
          speakReply(
            laun.pendingOrdersCount > 0
              ? `लॉन्ड्री में अभी ${laun.totalPiecesAtLaundry || 0} कपड़े पेंडिंग हैं।`
              : 'अभी लॉन्ड्री में कोई कपड़ा पेंडिंग नहीं है।',
            laun.pendingOrdersCount > 0
              ? `${laun.totalPiecesAtLaundry || 0} pieces are currently pending at laundry.`
              : 'No laundry orders are pending right now.',
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_OTA') {
          const snap = await fetchSnapshot();
          const ota = snap.ota || {};
          const msg = ota.enabled
            ? `🌐 OTA Sync Active hai! Connected channels: ${ota.activeChannels?.join(', ') || 'None yet'}.`
            : '🌐 OTA Sync abhi OFF hai. Aap OTA Sync tab se MakeMyTrip, Goibibo ya Booking.com jod sakte hain.';
          pushMsg('agent', msg, { quickLink: { label: 'OTA Sync Kholo →', to: '/ota-sync' } });
          speakReply(
            ota.enabled ? `ओटीए सिंक चालू है।` : 'ओटीए सिंक अभी बंद है।',
            ota.enabled ? `OTA sync is active.` : 'OTA sync is currently disabled.',
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'STAFF_MARK_ATTENDANCE') {
          const { staffName: sName, status: attSt } = parsed.entities || {};
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const empRes = await axios.get(`${API}/api/staff-payroll/employees${propQuery}`);
          const emps = empRes.data?.data || [];
          const hit = emps.find((e) => (e.name || '').toLowerCase().includes((sName || '').toLowerCase()));
          if (!hit) {
            pushMsg('agent', `"${sName}" naam ka koi active employee nahi mila. Admin → Staff me check karein.`);
            speakReply(`${sName} naam ka employee nahi mila.`, `Employee ${sName} not found.`, voiceLang, voiceSpeakEnabled);
            return;
          }
          const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
          const mRes = await axios.post(`${API}/api/staff-payroll/attendance`, { employeeId: hit._id, date: todayStr, status: attSt });
          const net = mRes.data?.payroll?.netSalary ?? hit.baseSalary ?? 0;
          const labelMap = { P: 'Present', HD: 'Half Day', L: 'Leave / Absent', WO: 'Week Off' };
          const msg = `✅ ${hit.name} ko aaj (${todayStr}) ${labelMap[attSt] || attSt} mark kar diya gaya! Updated Net Salary: ₹${net.toLocaleString('en-IN')}.`;
          pushMsg('agent', msg, { quickLink: { label: 'Staff Payroll →', to: '/admin/staff' } });
          speakReply(
            `${hit.name} ko aaj ${labelMap[attSt] || attSt} mark kar diya hai. Net salary ${net} rupaye hai.`,
            `Marked ${hit.name} as ${labelMap[attSt] || attSt} today.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_STAFF_SALARY') {
          const { staffName: sName } = parsed.entities || {};
          const curMonth = new Date().toISOString().slice(0, 7);
          const propQuery = globalProperty && globalProperty !== 'all' ? `&hostel=${globalProperty}` : '';
          const pRes = await axios.get(`${API}/api/staff-payroll/monthly?month=${curMonth}${propQuery}`);
          const rows = pRes.data?.data || [];
          const summary = pRes.data?.summary || {};
          if (sName) {
            const hit = rows.find((r) => (r.employee?.name || '').toLowerCase().includes(sName.toLowerCase()));
            if (hit) {
              const msg = `💰 ${hit.employee.name} (${curMonth}): Pro-Rata ₹${(hit.proRataBase ?? hit.baseSalary ?? 0).toLocaleString('en-IN')} • Net Salary ₹${(hit.netSalary || 0).toLocaleString('en-IN')} • Paid ₹${(hit.paidAmount || 0).toLocaleString('en-IN')} • Due ₹${(hit.balance || 0).toLocaleString('en-IN')} (${hit.status}).`;
              pushMsg('agent', msg, { quickLink: { label: 'Staff Payroll →', to: '/admin/staff' } });
              speakReply(
                `${hit.employee.name} ki is mahine ki net salary ${hit.netSalary || 0} rupaye hai, aur balance ${hit.balance || 0} rupaye baaki hai.`,
                `${hit.employee.name}'s net salary this month is ${hit.netSalary || 0} rupees.`,
                voiceLang,
                voiceSpeakEnabled
              );
              return;
            }
          }
          const msg = `💼 Total Staff Payroll (${curMonth}): Net Payable ₹${(summary.totalNet || 0).toLocaleString('en-IN')} • Paid ₹${(summary.totalPaid || 0).toLocaleString('en-IN')} • Pending ₹${(summary.totalPending || 0).toLocaleString('en-IN')}.`;
          pushMsg('agent', msg, { quickLink: { label: 'Staff Payroll →', to: '/admin/staff' } });
          speakReply(
            `Is mahine ka total staff payroll ${summary.totalNet || 0} rupaye hai, jisme ${summary.totalPending || 0} rupaye baaki hai.`,
            `Total staff payroll this month is ${summary.totalNet || 0} rupees.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_STAFF_LIST') {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const snapRes = await axios.get(`${API}/api/voice-agent/snapshot${propQuery}`);
          const list = snapRes.data?.data?.staff?.list || [];
          if (list.length === 0) {
            pushMsg('agent', 'Abhi koi active receptionist ya staff member add nahi hai.', { quickLink: { label: 'Manage Staff →', to: '/admin/staff' } });
            speakReply('Abhi koi active receptionist add nahi hai.', 'No active receptionist or staff found.', voiceLang, voiceSpeakEnabled);
          } else {
            const names = list.map((u) => `${u.name} (${u.role})`).join(', ');
            const msg = `👥 Active Staff (${list.length}): ${names}`;
            pushMsg('agent', msg, { quickLink: { label: 'Manage Staff →', to: '/admin/staff' } });
            speakReply(
              `Aapke hotel me ${list.length} active staff hain: ${list.map((u) => u.name).join(', ')}.`,
              `You have ${list.length} active staff members: ${list.map((u) => u.name).join(', ')}.`,
              voiceLang,
              voiceSpeakEnabled
            );
          }
          return;
        }

        if (parsed.intent === 'QUERY_YESTERDAY_COLLECTION') {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const snapRes = await axios.get(`${API}/api/voice-agent/snapshot${propQuery}`);
          const col = snapRes.data?.data?.collection || {};
          const exp = snapRes.data?.data?.expenses || {};
          const total = Number(col.yesterdayTotalCollected || 0);
          const cash = Number(col.yesterdayCash || 0);
          const upi = Number(col.yesterdayUpi || 0);
          const yExp = Number(exp.yesterdayExpensesTotal || 0);
          const msg = `📊 Kal ka Collection: Total ₹${total.toLocaleString('en-IN')} • Cash ₹${cash.toLocaleString('en-IN')} • UPI ₹${upi.toLocaleString('en-IN')} • Expenses ₹${yExp.toLocaleString('en-IN')}.`;
          pushMsg('agent', msg);
          speakReply(
            `Kal ka total collection ${total} rupaye tha. Cash ${cash}, UPI ${upi}, aur kharcha ${yExp} rupaye tha.`,
            `Yesterday's total collection was ${total} rupees. Cash ${cash}, UPI ${upi}, and expenses ${yExp} rupees.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_STAFF_EARNINGS') {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const snapRes = await axios.get(`${API}/api/voice-agent/snapshot${propQuery}`);
          const breakdown = snapRes.data?.data?.staff?.breakdown || [];
          const qStaff = (parsed.entities?.staffName || '').trim().toLowerCase();
          const hit = qStaff ? breakdown.find((s) => s.name.toLowerCase().includes(qStaff)) : null;
          if (hit) {
            const msg = `👤 ${hit.name} ne aaj ₹${hit.total.toLocaleString('en-IN')} collect kiya (Cash ₹${hit.cash.toLocaleString('en-IN')}, UPI ₹${hit.upi.toLocaleString('en-IN')}, ${hit.count} entries).`;
            pushMsg('agent', msg);
            speakReply(`${hit.name} ne aaj total ${hit.total} rupaye collect kiye hain.`, `${hit.name} collected ${hit.total} rupees today.`, voiceLang, voiceSpeakEnabled);
          } else if (breakdown.length > 0) {
            const lines = breakdown
              .slice(0, 5)
              .map((s) => `${s.name}: Total ₹${s.total.toLocaleString('en-IN')} (Cash ₹${s.cash.toLocaleString('en-IN')}, UPI ₹${s.upi.toLocaleString('en-IN')})`)
              .join('\n• ');
            const msg = `👥 Aaj ka Staff-wise Collection & Cash:\n• ${lines}`;
            pushMsg('agent', msg);
            speakReply(
              `${breakdown[0].name} ke paas Cash ${breakdown[0].cash} rupaye aur total collection ${breakdown[0].total} rupaye hai.`,
              `${breakdown[0].name} collected ${breakdown[0].total} rupees today including ${breakdown[0].cash} in cash.`,
              voiceLang,
              voiceSpeakEnabled
            );
          } else {
            pushMsg('agent', 'Aaj abhi tak kisi receptionist ki payment entry record nahi hui hai.');
            speakReply('Aaj abhi tak koi payment entry nahi hui hai.', 'No staff payments recorded today yet.', voiceLang, voiceSpeakEnabled);
          }
          return;
        }

        if (parsed.intent === 'QUERY_GUEST_COUNT') {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const snapRes = await axios.get(`${API}/api/voice-agent/snapshot${propQuery}`);
          const g = snapRes.data?.data?.guests || {};
          const msg = `👥 Guests Arrival: Aaj ${g.todayGuestsCount || 0} guests (${g.todayStaysCount || 0} check-ins) aaye • Kal ${g.yesterdayGuestsCount || 0} guests (${g.yesterdayStaysCount || 0} check-ins) aaye the.`;
          pushMsg('agent', msg);
          speakReply(
            `Aaj total ${g.todayGuestsCount || 0} guests aaye hain aur kal ${g.yesterdayGuestsCount || 0} guests aaye the.`,
            `Today ${g.todayGuestsCount || 0} guests arrived, and yesterday ${g.yesterdayGuestsCount || 0} guests arrived.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_REVENUE') {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const snapRes = await axios.get(`${API}/api/voice-agent/snapshot${propQuery}`);
          const rev = snapRes.data?.data?.revenue || {};
          const col = snapRes.data?.data?.collection || {};
          const msg = `💰 Revenue Report: Aaj ₹${(col.todayTotalCollected || 0).toLocaleString('en-IN')} • Is Mahine ₹${(rev.monthRevenue || 0).toLocaleString('en-IN')} • Total All-Time Revenue ₹${(rev.allTimeRevenue || 0).toLocaleString('en-IN')}.`;
          pushMsg('agent', msg);
          speakReply(
            `Aaj ki kamai ${col.todayTotalCollected || 0} rupaye, is mahine ki ${rev.monthRevenue || 0} rupaye, aur total revenue ${rev.allTimeRevenue || 0} rupaye hai.`,
            `Today's revenue is ${col.todayTotalCollected || 0}, this month ${rev.monthRevenue || 0}, and total revenue is ${rev.allTimeRevenue || 0} rupees.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'SELECT_GUEST_MATCH') {
          const cands = agentMemoryRef.current?.guestCandidates || [];
          const { index: pickIdx, mobileNumber: pMob, guestName: pName } = parsed.entities || {};
          let chosen = null;
          if (pickIdx !== null && pickIdx !== undefined && cands[pickIdx]) {
            chosen = cands[pickIdx];
          } else if (pMob) {
            chosen = cands.find((c) => String(c.phone || '').includes(pMob));
          } else if (pName) {
            const low = pName.toLowerCase();
            chosen = cands.find((c) => (c.fullName || '').toLowerCase().includes(low));
          }
          if (!chosen && cands.length > 0) chosen = cands[0];
          if (!chosen) {
            pushMsg('agent', 'Koi matching guest nahi mila. Dubara guest ka naam bolein.');
            speakReply('Koi matching guest nahi mila, dubara naam bolein.', 'No matching guest found.', voiceLang, voiceSpeakEnabled);
            return;
          }
          agentMemoryRef.current = { ...agentMemoryRef.current, lastIntent: 'QUERY_GUEST', guestCandidates: [] };
          navigate(`/guests/${chosen._id}`);
          const activeMatch = activeStays.find(
            (s) =>
              String(s.guest?._id || '') === String(chosen._id) ||
              (chosen.fullName && (s.guest?.fullName || '').toLowerCase().includes(chosen.fullName.toLowerCase()))
          );
          const dueAmt = activeMatch ? Math.max(0, (Number(activeMatch.totalAmount) || 0) - (Number(activeMatch.paidAmount) || 0)) : 0;
          const stayLine = activeMatch
            ? ` • Currently in Room ${activeMatch.room?.roomNumber || '—'} (Bill ₹${activeMatch.totalAmount || 0}, Paid ₹${activeMatch.paidAmount || 0}, Pending ₹${dueAmt})`
            : '';
          const msg = `👤 ${chosen.fullName} ki poori history open kar di hai! Mobile: ${chosen.phone || '—'} • Total Visits: ${chosen.totalVisits || 1}${chosen.city ? ` • City: ${chosen.city}` : ''}${stayLine}.`;
          pushMsg('agent', msg, { quickLink: { label: `${chosen.fullName} Profile →`, to: `/guests/${chosen._id}` } });
          speakReply(
            `${chosen.fullName} ki poori history aur details open kar di hain. Mobile ${chosen.phone || ''}, total visits ${chosen.totalVisits || 1}.`,
            `Opened full history and details for ${chosen.fullName}.`,
            voiceLang,
            voiceSpeakEnabled,
            () => { maybeAutoListen(); }
          );
          return;
        }

        if (parsed.intent === 'QUERY_GUEST') {
          const { guestName: qName, mobileNumber: qMob, openHistoryUi } = parsed.entities || {};
          const rawSearchVal = qMob || qName || '';
          const searchVal = devanagariToHinglish(rawSearchVal) || rawSearchVal;
          if (!searchVal) {
            const msg = 'Kis guest ka record dhundna hai? Guest ka naam ya 10-digit mobile number bolein.';
            pushMsg('agent', msg, { quickLink: { label: 'Guest Directory Kholo →', to: '/guests' } });
            speakReply('Kis guest ka record dekhna hai? Naam ya mobile number bolein.', 'Which guest should I look up?', voiceLang, voiceSpeakEnabled);
            return;
          }
          const propAmp = globalProperty && globalProperty !== 'all' ? `&hostel=${encodeURIComponent(globalProperty)}` : '';
          const gParam = qMob ? `mobile=${encodeURIComponent(qMob)}` : `search=${encodeURIComponent(searchVal)}`;
          const gRes = await axios.get(`${API}/api/guests?${gParam}${propAmp}`).catch(() => ({ data: { data: [] } }));
          const list = gRes.data?.data || [];
          if (list.length === 0) {
            if (openHistoryUi) navigate(`/guests?search=${encodeURIComponent(searchVal)}`);
            const msg = `"${searchVal}" naam ya number ka koi guest record nahi mila.`;
            pushMsg('agent', msg, { quickLink: { label: 'Guest Directory Kholo →', to: '/guests' } });
            speakReply(`${searchVal} naam ka koi guest record nahi mila.`, `No guest found matching ${searchVal}.`, voiceLang, voiceSpeakEnabled);
          } else if (list.length > 1) {
            const topList = list.slice(0, 6);
            navigate(`/guests?search=${encodeURIComponent(searchVal)}`);
            agentMemoryRef.current = {
              ...agentMemoryRef.current,
              lastIntent: 'QUERY_GUEST_DISAMBIGUATE',
              guestCandidates: topList
            };
            const lines = topList
              .map((item, idx) => `${idx + 1}) ${item.fullName} (${item.phone || 'No phone'}, ${item.totalVisits || 1} visits${item.city ? `, ${item.city}` : ''})`)
              .join('\n');
            const msg = `👥 "${searchVal}" naam ke ${list.length} guests mile hain (History UI open kar diya):\n${lines}\nKaun sa ${searchVal} dekhna hai? Number (1, 2...), naam ya mobile bolein!`;
            pushMsg('agent', msg);
            speakReply(
              `${searchVal} naam ke ${list.length} guests mile hain, aur history screen khol di hai. Kaun sa ${searchVal} dekhna hai — number ya poora naam bolein?`,
              `Found ${list.length} guests matching ${searchVal} and opened history. Which one would you like to view?`,
              voiceLang,
              voiceSpeakEnabled,
              () => { maybeAutoListen(); }
            );
          } else {
            const g = list[0];
            navigate(`/guests/${g._id}`);
            const activeMatch = activeStays.find(
              (s) =>
                String(s.guest?._id || '') === String(g._id) ||
                (g.fullName && (s.guest?.fullName || '').toLowerCase().includes(g.fullName.toLowerCase()))
            );
            const dueAmt = activeMatch ? Math.max(0, (Number(activeMatch.totalAmount) || 0) - (Number(activeMatch.paidAmount) || 0)) : 0;
            const stayLine = activeMatch
              ? ` • Currently in Room ${activeMatch.room?.roomNumber || '—'} (Bill ₹${activeMatch.totalAmount || 0}, Paid ₹${activeMatch.paidAmount || 0}, Pending ₹${dueAmt})`
              : '';
            const msg = `👤 Guest mila: ${g.fullName} • Mobile: ${g.phone || '—'} • Total Visits: ${g.totalVisits || 1}${g.city ? ` • City: ${g.city}` : ''}${stayLine}.`;
            pushMsg('agent', msg, { quickLink: { label: `${g.fullName} Profile →`, to: `/guests/${g._id}` } });
            speakReply(
              activeMatch
                ? `${g.fullName} abhi Room ${activeMatch.room?.roomNumber || ''} me ruke hain, mobile ${g.phone || ''}, aur pending balance ${dueAmt} rupaye hai.`
                : `Guest ${g.fullName} mil gaye hain, mobile number ${g.phone || ''}, total visits ${g.totalVisits || 1}.`,
              `Found guest ${g.fullName}, phone ${g.phone || ''}${activeMatch ? `, currently in Room ${activeMatch.room?.roomNumber || ''} with ${dueAmt} rupees due` : ''}.`,
              voiceLang,
              voiceSpeakEnabled
            );
          }
          return;
        }

        if (parsed.intent === 'QUERY_VACANT') {
          const vacant = rooms.filter((r) => r.status === 'Active' && !r.isOccupied);
          if (vacant.length === 0) {
            const msg = 'Abhi koi bhi room khali nahi hai — hotel 100% full hai!';
            pushMsg('agent', msg);
            speakReply('अभी कोई भी रूम खाली नहीं है, होटल पूरा भरा हुआ है।', 'No rooms are vacant right now.', voiceLang, voiceSpeakEnabled);
          } else {
            const listStr = vacant.slice(0, 10).map((r) => `${r.roomNumber} (₹${r.price24h || 0})`).join(', ');
            const msg = `Abhi ${vacant.length} rooms khali hain: ${listStr}${vacant.length > 10 ? '...' : ''}`;
            pushMsg('agent', msg, { quickLink: { label: 'Check-In Kholo →', to: '/checkin' } });
            speakReply(
              `अभी ${vacant.length} रूम खाली हैं। रूम नंबर ${vacant.slice(0, 5).map((r) => r.roomNumber).join(', ')}।`,
              `${vacant.length} rooms are vacant: ${vacant.slice(0, 5).map((r) => r.roomNumber).join(', ')}.`,
              voiceLang,
              voiceSpeakEnabled
            );
          }
          return;
        }

        if (parsed.intent === 'QUERY_COLLECTION') {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          const statsRes = await axios.get(`${API}/api/reports/dashboard${propQuery}`);
          const st = statsRes.data?.data || {};
          const cash = Number(st.todayCashCollected || 0);
          const upi = Number(st.todayUpiCollected || 0);
          const drawer = Number(st.todayNetCashInDrawer || 0);
          const total = Number(st.todayTotalCollected || 0);
          const msg = `📊 Aaj ka Collection: Total ₹${total.toLocaleString('en-IN')} • Cash ₹${cash.toLocaleString('en-IN')} • UPI ₹${upi.toLocaleString('en-IN')} • Net Drawer Cash ₹${drawer.toLocaleString('en-IN')}.`;
          pushMsg('agent', msg);
          speakReply(
            `आज का कुल कलेक्शन ${total} रुपये है। कैश ${cash} रुपये, यूपीआई ${upi} रुपये, और ड्रॉअर में नेट कैश ${drawer} रुपये है।`,
            `Today's total collection is ${total} rupees. Cash ${cash}, UPI ${upi}, and net drawer cash ${drawer} rupees.`,
            voiceLang,
            voiceSpeakEnabled
          );
          return;
        }

        if (parsed.intent === 'QUERY_DUES') {
          const { guestName: qGuest, roomNumber: qRoom } = parsed.entities || {};
          const withDues = activeStays
            .map((s) => ({
              room: s.room?.roomNumber || '—',
              name: s.guest?.fullName || 'Guest',
              due: Math.max(0, (Number(s.totalAmount) || 0) - (Number(s.paidAmount) || 0))
            }))
            .filter((x) => x.due > 0);

          // Targeted guest/room dues query ("Rahul ka kitna paisa baaki hai?") -> saves contextual memory for "Usko reminder bhej do"!
          if (qGuest || qRoom) {
            const hit = withDues.find(
              (x) =>
                (qRoom && String(x.room).toLowerCase() === String(qRoom).toLowerCase()) ||
                (qGuest && x.name.toLowerCase().includes(qGuest.toLowerCase()))
            );
            if (hit) {
              agentMemoryRef.current = { ...agentMemoryRef.current, lastGuestName: hit.name, lastRoomNumber: hit.room };
              const msg = `💰 ${hit.name} (Room ${hit.room}) ka ₹${hit.due.toLocaleString('en-IN')} pending hai. (Aap bol sakte hain: "Usko reminder bhej do" ya "Uske paise jama karo")`;
              pushMsg('agent', msg);
              speakReply(
                `${hit.name}, रूम ${hit.room} का ${hit.due} रुपये बाकी है।`,
                `${hit.name} in Room ${hit.room} has a pending balance of ${hit.due} rupees.`,
                voiceLang,
                voiceSpeakEnabled,
                () => { maybeAutoListen(); }
              );
            } else {
              const label = qGuest || `Room ${qRoom}`;
              pushMsg('agent', `🎉 ${label} ka koi payment baki nahi hai!`);
              speakReply(`${label} का कोई बकाया नहीं है।`, `${label} has no pending dues.`, voiceLang, voiceSpeakEnabled);
            }
            return;
          }

          const totalDue = withDues.reduce((sum, x) => sum + x.due, 0);
          if (withDues.length === 0) {
            const msg = '🎉 Kisi bhi in-house guest ka payment baki nahi hai!';
            pushMsg('agent', msg);
            speakReply('किसी भी गेस्ट का कोई बकाया नहीं है।', 'No pending dues for any guest.', voiceLang, voiceSpeakEnabled);
          } else {
            const top = withDues.slice(0, 6).map((x) => `Rm ${x.room} (${x.name}): ₹${x.due.toLocaleString('en-IN')}`).join(' • ');
            const msg = `💰 ${withDues.length} rooms ka total ₹${totalDue.toLocaleString('en-IN')} baki hai: ${top}`;
            pushMsg('agent', msg, { quickLink: { label: 'Stays Dekho →', to: '/checkouts' } });
            speakReply(
              `${withDues.length} रूम का कुल ${totalDue} रुपये बकाया है।`,
              `${withDues.length} rooms have total pending dues of ${totalDue} rupees.`,
              voiceLang,
              voiceSpeakEnabled
            );
          }
          return;
        }

        if (parsed.intent === 'QUERY_ARRIVALS') {
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          const tomorrowEnd = new Date(todayStart.getTime() + 36 * 3600000);
          const arrivals = reservations.filter((rv) => {
            if (!['Confirmed', 'Tentative'].includes(rv.status)) return false;
            return new Date(rv.checkInDate) <= tomorrowEnd && new Date(rv.checkOutDate) > new Date();
          });
          if (arrivals.length === 0) {
            const msg = 'Aaj ya kal ke liye koi pending reservation arrival nahi hai.';
            pushMsg('agent', msg);
            speakReply('आज कोई पेंडिंग बुकिंग नहीं है।', 'No pending reservation arrivals today.', voiceLang, voiceSpeakEnabled);
          } else {
            const summary = arrivals.slice(0, 5).map((rv) => `Rm ${rv.room?.roomNumber || '—'} (${rv.guestName})`).join(', ');
            const msg = `📅 ${arrivals.length} Expected Arrivals: ${summary}`;
            pushMsg('agent', msg, { quickLink: { label: 'Reservations Kholo →', to: '/reservations' } });
            speakReply(
              `आज ${arrivals.length} बुकिंग आने वाली हैं।`,
              `There are ${arrivals.length} expected arrivals today.`,
              voiceLang,
              voiceSpeakEnabled
            );
          }
          return;
        }

        if (parsed.intent === 'QUERY_ROOM') {
          const rNum = parsed.entities?.roomNumber;
          const stay = findActiveStay(rNum, '');
          if (stay) {
            const due = Math.max(0, (Number(stay.totalAmount) || 0) - (Number(stay.paidAmount) || 0));
            const outLabel = format(new Date(stay.expectedCheckOutDate), 'dd MMM, hh:mm a');
            const overdueTag = isPast(new Date(stay.expectedCheckOutDate)) ? ' (Overdue!)' : isToday(new Date(stay.expectedCheckOutDate)) ? ' (Due Today)' : '';
            const msg = `🏨 Room ${rNum}: ${stay.guest?.fullName || 'Guest'} • Out: ${outLabel}${overdueTag} • Balance: ₹${due.toLocaleString('en-IN')}.`;
            pushMsg('agent', msg);
            speakReply(
              `रूम ${rNum} में ${stay.guest?.fullName || 'गेस्ट'} रुके हैं। बकाया ${due} रुपये है।`,
              `Room ${rNum} is occupied by ${stay.guest?.fullName || 'guest'}. Balance due is ${due} rupees.`,
              voiceLang,
              voiceSpeakEnabled
            );
          } else {
            const msg = `Room ${rNum} abhi vacant (khali) hai.`;
            pushMsg('agent', msg, { quickLink: { label: `Room ${rNum} Check-In →`, to: `/checkin?roomNumber=${rNum}` } });
            speakReply(`रूम ${rNum} अभी खाली है।`, `Room ${rNum} is currently vacant.`, voiceLang, voiceSpeakEnabled);
          }
          return;
        }

        // 8. SMART HOTEL-DOMAIN CATCH-ALL + UNIVERSAL SEARCH (NEVER say "yeh kya hai" for hotel topics!)
        const isHotelDomainQuery =
          /\b(?:hotel|hostel|room|rooms|kamra|guest|guests|bill|invoice|rate|tariff|kiraya|gst|tax|booking|reservation|staff|receptionist|cash|upi|card|payment|food|menu|kitchen|restaurant|laundry|ota|report|profit|loss|discount|broker|commission|print|grc|id|aadhaar|police|housekeeping|safai|cleaning|maintenance|dues|checkout|checkin|stay|revenue|collection|expense|kharcha)\b/i.test(clean) ||
          /(?:होटल|रूम|कमरा|गेस्ट|बिल|किराया|जीएसटी|बुकिंग|स्टाफ|कैश|पेमेंट|खाना|लॉन्ड्री|रिपोर्ट|मुनाफा|ब्रोकर|आधार|पुलिस|सफाई|मेंटेनेंस|बकाया|चेकआउट|चेकइन|कलेक्शन|खर्चा)/.test(clean);

        try {
          const propAmp = globalProperty && globalProperty !== 'all' ? `&hostel=${encodeURIComponent(globalProperty)}` : '';
          const sRes = await axios.get(`${API}/api/voice-agent/search?q=${encodeURIComponent(clean)}${propAmp}`);
          const d = sRes.data?.data || {};
          const hits = [];
          if ((d.guests || []).length > 0) hits.push(`Guests: ${d.guests.slice(0, 3).map((g) => `${g.fullName} (${g.phone || '—'})`).join(', ')}`);
          if ((d.stays || []).length > 0) hits.push(`Stays: ${d.stays.slice(0, 3).map((s) => `Room ${s.room?.roomNumber || '—'} • ${s.guest?.fullName || ''}`).join(', ')}`);
          if ((d.rooms || []).length > 0) hits.push(`Rooms: ${d.rooms.slice(0, 3).map((r) => `Room ${r.roomNumber} (${r.isOccupied ? 'Occupied' : 'Vacant'}, ₹${r.price24h || 0})`).join(', ')}`);
          if ((d.reservations || []).length > 0) hits.push(`Bookings: ${d.reservations.slice(0, 3).map((rv) => `${rv.guestName} (#${rv.reservationNumber})`).join(', ')}`);
          if ((d.expenses || []).length > 0) hits.push(`Expenses: ${d.expenses.slice(0, 3).map((ex) => `${ex.title} ₹${ex.amount}`).join(', ')}`);

          if (hits.length > 0) {
            if ((d.guests || []).length > 1) {
              const topList = d.guests.slice(0, 6);
              navigate(`/guests?search=${encodeURIComponent(clean)}`);
              agentMemoryRef.current = {
                ...agentMemoryRef.current,
                lastIntent: 'QUERY_GUEST_DISAMBIGUATE',
                guestCandidates: topList
              };
              const gLines = topList.map((g, idx) => `${idx + 1}) ${g.fullName} (${g.phone || 'No phone'})`).join('\n');
              pushMsg('agent', `👥 "${clean}" naam ke ${d.guests.length} guests mile hain:\n${gLines}\nKaun sa dekhna hai? Number (1st, 2nd...) ya naam bolein!`);
              speakReply(`${d.guests.length} guests mile hain. Kaun sa dekhna hai, number ya naam bolein?`, `Found ${d.guests.length} guests. Which one should I open?`, voiceLang, voiceSpeakEnabled, () => { maybeAutoListen(); });
              return;
            }
            const msg = `🔎 "${clean}" ke liye hotel me yeh live records mile:\n• ${hits.join('\n• ')}`;
            pushMsg('agent', msg);
            speakReply(`Hotel record me ${hits.length} matches mile hain, screen par dekh sakte hain.`, `Found matching hotel records on screen.`, voiceLang, voiceSpeakEnabled);
            return;
          }
        } catch (_) {}

        if (isHotelDomainQuery) {
          const propQuery = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
          try {
            const snapRes = await axios.get(`${API}/api/voice-agent/snapshot${propQuery}`);
            const sn = snapRes.data?.data || {};
            const msg =
              `🏨 Hotel Live Status: Vacant Rooms ${sn.rooms?.vacantRooms ?? '—'}/${sn.rooms?.totalRooms ?? '—'} • ` +
              `Aaj Collection ₹${(sn.collection?.todayTotalCollected || 0).toLocaleString('en-IN')} • ` +
              `Pending Dues ₹${(sn.dues?.totalPendingDues || 0).toLocaleString('en-IN')}.\n` +
              `Aap seedhe bol sakte hain: "Check-In karo", "Room 104 checkout", "Aaj ka cash batao", ya "Harsh ki detail batao".`;
            pushMsg('agent', msg, { quickLink: { label: 'Reports & Dashboard →', to: '/admin/reports' } });
            speakReply(
              `होटल में अभी ${sn.rooms?.vacantRooms ?? 0} रूम खाली हैं और आज का कलेक्शन ${sn.collection?.todayTotalCollected || 0} रुपये है।`,
              `Hotel has ${sn.rooms?.vacantRooms ?? 0} vacant rooms and today's collection is ${sn.collection?.todayTotalCollected || 0} rupees.`,
              voiceLang,
              voiceSpeakEnabled
            );
            return;
          } catch (_) {}
        }

        const helpMsg =
          'Mujhe yeh phrase exact samajh nahi aaya — niche 1 tap me sikha dein ki iska matlab kya hai, main hamesha ke liye yaad rakh lunga!';
        pushMsg('agent', helpMsg, { teachPhrase: clean });
        speakReply(
          'यह नया कमांड है, नीचे दिए गए बटन से मुझे सिखा दें।',
          'I did not recognize that phrase yet. Tap an option below to teach me.',
          voiceLang,
          voiceSpeakEnabled
        );
      } catch (err) {
        pushMsg('agent', `⚠️ Error: ${err.message}`);
      } finally {
        setProcessing(false);
        // Safety net: if Auto ON is active and no TTS is playing, guarantee mic re-opens after command completes
        setTimeout(() => {
          if (
            isOpenRef.current &&
            autoListenRef.current &&
            !manualMicPausedRef.current &&
            !_globalSpeakingRef.current &&
            !micSessionActiveRef.current &&
            !isListeningRef.current
          ) {
            maybeAutoListen();
          }
        }, 550);
      }
    },
    [clearActiveFlow, executePendingAction, globalProperty, loadLiveContext, location.pathname, navigate, pushMsg, reinforceBrain, voiceBrain, voiceLang, voiceSpeakEnabled]
  );

  handleCommandRef.current = handleCommand;

  const handleTeachIntent = async (phrase, intent, label) => {
    // 1. Instantly learn locally (0ms, works even if backend is offline/redeploying)
    const nextBrain = mergePhraseIntoLocalBrain(voiceBrain, phrase, intent);
    const cacheKey = `voice_brain_${globalProperty}`;
    const lsKey = `hotel_voice_brain_${globalProperty}`;
    apiCache.set(cacheKey, nextBrain);
    try { localStorage.setItem(lsKey, JSON.stringify(nextBrain)); } catch (_) {}
    setVoiceBrain(nextBrain);

    toast({ message: `🧠 Agent ne "${phrase}" → ${label} seekh liya!`, type: 'success' });
    pushMsg('agent', `🧠 Seekh liya! Ab "${phrase}" → ${label} chala raha hoon...`);

    // 2. Sync to MongoDB in background (non-blocking)
    const backendIntent = intent.startsWith('NAV_') ? 'NAVIGATE' : intent;
    axios
      .post(`${API}/api/voice-agent/learn`, {
        phrase,
        intent: backendIntent,
        isCorrection: true,
        hostel: globalProperty && globalProperty !== 'all' ? globalProperty : undefined
      })
      .catch(() => {});

    // 3. Execute immediately using the newly learned brain!
    await handleCommand(phrase, false, nextBrain);
  };

  const stopWakeListener = useCallback(() => {
    if (wakeRestartTimerRef.current) {
      clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = null;
    }
    try {
      if (wakeRecognitionRef.current) {
        wakeRecognitionRef.current.onend = null;
        wakeRecognitionRef.current.onerror = null;
        wakeRecognitionRef.current.onresult = null;
        wakeRecognitionRef.current.abort?.();
        wakeRecognitionRef.current.stop?.();
        wakeRecognitionRef.current = null;
      }
    } catch (_) {}
    setWakeStandbyActive((prev) => (prev ? false : prev));
  }, []);

  const stopListening = useCallback((isManual = true) => {
    if (isManual) manualMicPausedRef.current = true;
    if (openMicRestartTimerRef.current) {
      clearTimeout(openMicRestartTimerRef.current);
      openMicRestartTimerRef.current = null;
    }
    if (speechSilenceTimerRef.current) {
      clearTimeout(speechSilenceTimerRef.current);
      speechSilenceTimerRef.current = null;
    }
    micSessionActiveRef.current = false;
    try {
      if (recognitionRef.current) {
        recognitionRef.current.onstart = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort?.();
        recognitionRef.current.stop?.();
        recognitionRef.current = null;
      }
    } catch (_) {}
    if (hdVadTimerRef.current) {
      clearInterval(hdVadTimerRef.current);
      hdVadTimerRef.current = null;
    }
    if (mediaRecorderRef.current) {
      try {
        hdCancelRef.current = isManual === false;
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch (_) {}
      mediaRecorderRef.current = null;
    }
    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    } catch (_) {}
    try {
      hdAudioCtxRef.current?.close?.();
      hdAudioCtxRef.current = null;
    } catch (_) {}
    setIsListening(false);
    setInterimText('');
  }, []);

  const startHdListening = useCallback(async () => {
    if (micSessionActiveRef.current || mediaRecorderRef.current) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const msg = 'Mic recording is browser me supported nahi hai — niche type karke command dein.';
      setMicError(msg);
      toast({ message: msg, type: 'info' });
      return;
    }
    stopWakeListener();
    setIsOpen(true);
    setMicError('');
    if (window.speechSynthesis?.speaking || _globalSpeakingRef.current) {
      cancelCurrentSpeech();
    }

    hdCancelRef.current = false;
    micSessionActiveRef.current = true;
    manualMicPausedRef.current = false;

    // Create/unlock AudioContext synchronously inside user click gesture BEFORE async getUserMedia (critical for iOS Safari!)
    let preUnlockedCtx = null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        preUnlockedCtx = new AudioCtx();
        if (preUnlockedCtx.state === 'suspended') {
          preUnlockedCtx.resume().catch(() => {});
        }
      }
    } catch (_) {}

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1
        }
      });
      mediaStreamRef.current = stream;

      const mimeCandidates = IS_MOBILE_OR_SAFARI
        ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/aac']
        : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      mediaChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) mediaChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        if (hdVadTimerRef.current) {
          clearInterval(hdVadTimerRef.current);
          hdVadTimerRef.current = null;
        }
        try {
          stream.getTracks().forEach((t) => t.stop());
        } catch (_) {}
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;
        try {
          hdAudioCtxRef.current?.close?.();
        } catch (_) {}
        hdAudioCtxRef.current = null;
        micSessionActiveRef.current = false;
        setIsListening(false);

        const wasCancelled = hdCancelRef.current;
        const chunks = mediaChunksRef.current;
        mediaChunksRef.current = [];
        if (wasCancelled || chunks.length === 0) {
          setInterimText('');
          return;
        }

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 500) {
          setInterimText('');
          return;
        }

        setInterimText('⚡ Hinglish Voice samajh raha hoon...');
        setProcessing(true);
        try {
          const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          const sttRes = await axios.post(
            `${API}/api/voice-agent/transcribe`,
            {
              audioBase64: base64,
              mimeType: recorder.mimeType || 'audio/webm',
              language: voiceLang
            },
            { timeout: 14000 }
          );
          setInterimText('');
          if (sttRes.data?.success && sttRes.data?.text) {
            setAiProviderBadge('✨ HD Audio');
            await handleCommandRef.current?.(sttRes.data.text, true);
          } else if (sttRes.data?.fallbackToBrowser && speechSupported) {
            // Server has no Whisper/Gemini transcriber — return automatically to Browser Live Mic so mobile never dead-ends!
            setHdVoiceMode(false);
            try { localStorage.removeItem('hotel_voice_hd_nx_v2'); } catch (_) {}
            setMicError('Browser Live Mic mode wapas ON kiya — green Mic dabakar bolein!');
          } else if (sttRes.data?.emptySpeech) {
            setMicError('Kuch clearly sunai nahi diya — mic ke paas bolkar dubara try karein.');
          } else {
            setMicError('Audio transcribe nahi ho paya — Live Mic try karein ya niche type karein.');
          }
        } catch (_) {
          setInterimText('');
          setMicError('Network issue ke kaaran audio send nahi ho paya.');
        } finally {
          setProcessing(false);
        }
      };

      // Live RMS meter using getByteTimeDomainData (works reliably on both iOS Safari & Android Chrome!)
      if (preUnlockedCtx) {
        try {
          hdAudioCtxRef.current = preUnlockedCtx;
          if (preUnlockedCtx.state === 'suspended') await preUnlockedCtx.resume().catch(() => {});
          const src = preUnlockedCtx.createMediaStreamSource(stream);
          const analyser = preUnlockedCtx.createAnalyser();
          analyser.fftSize = 1024;
          src.connect(analyser);
          const u8Buf = new Uint8Array(analyser.fftSize);
          const startedAt = Date.now();
          let hasSpoken = false;
          let lastSpeechAt = startedAt;
          let ambientRms = 0.015;

          hdVadTimerRef.current = setInterval(() => {
            if (mediaRecorderRef.current !== recorder || recorder.state !== 'recording') return;
            analyser.getByteTimeDomainData(u8Buf);
            let sumSq = 0;
            for (let i = 0; i < u8Buf.length; i++) {
              const norm = (u8Buf[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / u8Buf.length);
            const now = Date.now();
            if (rms < ambientRms * 1.5 && !hasSpoken) {
              ambientRms = Math.min(0.08, Math.max(0.01, ambientRms * 0.9 + rms * 0.1));
            }
            const speechThresh = Math.max(0.022, ambientRms * 2.1);
            const isDom = rms >= speechThresh;
            if (isDom) {
              hasSpoken = true;
              lastSpeechAt = now;
            }
            setVoiceMeter({
              level: Math.min(100, Math.round((rms / Math.max(0.08, speechThresh * 2.5)) * 100)),
              isDominant: isDom
            });
            // Auto-stop 1.35s after user stops speaking, OR after 15s max clip
            if ((hasSpoken && now - lastSpeechAt >= 1350) || now - startedAt >= 15000) {
              if (recorder.state === 'recording') recorder.stop();
            }
          }, 80);
        } catch (_) {}
      }

      if (IS_MOBILE_OR_SAFARI) {
        recorder.start();
      } else {
        recorder.start(250);
      }
      setIsListening(true);
      setInterimText('🎙️ HD Voice ON — Boliye (chup hone ya red Mic dabane par send hoga)');
    } catch (err) {
      try { preUnlockedCtx?.close?.(); } catch (_) {}
      micSessionActiveRef.current = false;
      mediaRecorderRef.current = null;
      setIsListening(false);
      setInterimText('');
      const msg =
        err?.name === 'NotAllowedError'
          ? 'Mic permission blocked — browser lock icon se Microphone Allow karein.'
          : `Mic capture error: ${err?.message || 'Mic check karein'}`;
      setMicError(msg);
      toast({ message: msg, type: 'error' });
    }
  }, [speechSupported, stopWakeListener, toast, voiceLang]);

  const startListening = useCallback((isFallbackRetry = false, fromUserGesture = true) => {
    setMicError('');
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setIsOpen(true);
      const msg = 'Voice mic sirf HTTPS ya localhost par chalta hai — niche type karke command dein.';
      setMicError(msg);
      toast({ message: msg, type: 'warning' });
      return;
    }
    if (hdVoiceModeRef.current || !speechSupported) {
      startHdListening();
      return;
    }
    if (micSessionActiveRef.current || recognitionRef.current) {
      return;
    }
    if (!isFallbackRetry) {
      abortedRetryDoneRef.current = false;
    }
    manualMicPausedRef.current = false;
    if (openMicRestartTimerRef.current) {
      clearTimeout(openMicRestartTimerRef.current);
      openMicRestartTimerRef.current = null;
    }
    if (speechSilenceTimerRef.current) {
      clearTimeout(speechSilenceTimerRef.current);
      speechSilenceTimerRef.current = null;
    }
    // Pause background "Hello NX" wake listener cleanly so Chrome never fires aborted
    const hadWakeRunning = Boolean(wakeRecognitionRef.current);
    stopWakeListener();
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('nx_voice_mic_lock');
        ch.postMessage({ type: 'CLAIM_MIC', tabId: tabIdRef.current });
        ch.close();
      }
      localStorage.setItem('nx_voice_mic_claim', `${tabIdRef.current}:${Date.now()}`);
    } catch (_) {}

    setIsOpen(true);
    if (window.speechSynthesis?.speaking || _globalSpeakingRef.current) {
      cancelCurrentSpeech();
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRecognition();
    const isMobileOrSafari =
      typeof navigator !== 'undefined' &&
      (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
        (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)));
    const useContinuous = !isMobileOrSafari;
    rec.lang = voiceLang;
    rec.continuous = useContinuous;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let finalTranscript = '';
    let latestInterim = '';
    let maxConfidence = 0;
    let submitted = false;
    const startedAt = Date.now();
    micSessionActiveRef.current = true;

    const finalizeAndExecute = () => {
      if (submitted) return;
      submitted = true;
      if (speechSilenceTimerRef.current) {
        clearTimeout(speechSilenceTimerRef.current);
        speechSilenceTimerRef.current = null;
      }
      const spoken = `${finalTranscript} ${latestInterim}`.replace(/\s+/g, ' ').trim();
      // Detach & stop recognition immediately so Chrome NEVER hangs waiting for onend!
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort?.();
        rec.stop?.();
      } catch (_) {}
      micSessionActiveRef.current = false;
      recognitionRef.current = null;
      setIsListening(false);
      setInterimText('');

      if (!spoken) return;

      const wordCount = spoken.split(/\s+/).filter(Boolean).length;
      const isShortEssential =
        wordCount === 1 &&
        (/^(?:haan|ha|han|yes|ok|okay|confirm|cash|upi|card|khata|cancel|nahi|no|band|close|back|wapas|ruko)$/i.test(spoken) ||
          /\d/.test(spoken) ||
          Boolean(pendingActionRef.current) ||
          Boolean(agentMemoryRef.current?.lastAskedSlot));
      const passesFocus =
        !noiseFilterEnabledRef.current ||
        !audioGuardRef.current?.isActive() ||
        wordCount >= 2 ||
        isShortEssential ||
        spoken.length >= 3 ||
        audioGuardRef.current.isDominantVoiceVerified(maxConfidence, spoken.length);

      if (!passesFocus) {
        // Single-word faint distant noise — ignore silently & keep listening
        audioGuardRef.current?.resetUtterance();
        setIgnoredNoiseHint('🔇 Background noise ignored');
        if (ignoredNoiseTimerRef.current) clearTimeout(ignoredNoiseTimerRef.current);
        ignoredNoiseTimerRef.current = setTimeout(() => setIgnoredNoiseHint(''), 1500);
        if (
          isOpenRef.current &&
          autoListenRef.current &&
          !manualMicPausedRef.current &&
          !processingRef.current &&
          !_globalSpeakingRef.current
        ) {
          openMicRestartTimerRef.current = setTimeout(() => {
            if (
              isOpenRef.current &&
              autoListenRef.current &&
              !manualMicPausedRef.current &&
              !processingRef.current &&
              !_globalSpeakingRef.current &&
              !micSessionActiveRef.current &&
              !isListeningRef.current
            ) {
              startListeningRef.current?.(false);
            }
          }, 200);
        }
        return;
      }

      silentRetryCountRef.current = 0;
      audioGuardRef.current?.resetUtterance();
      handleCommandRef.current?.(spoken, true);
    };

    const scheduleAutoSubmit = (delayMs, vadExtCount = 0) => {
      if (speechSilenceTimerRef.current) clearTimeout(speechSilenceTimerRef.current);
      speechSilenceTimerRef.current = setTimeout(() => {
        // Never chop off a speaker while their microphone vocal band is still active!
        if (
          audioGuardRef.current?.isActive() &&
          audioGuardRef.current.isUserCurrentlySpeaking() &&
          vadExtCount < 4
        ) {
          scheduleAutoSubmit(650, vadExtCount + 1);
          return;
        }
        finalizeAndExecute();
      }, delayMs);
    };

    rec.onstart = () => {
      audioGuardRef.current?.resetUtterance();
      setMicError('');
      setIsListening(true);
      setInterimText('Listening... Boliye');
    };
    rec.onresult = (event) => {
      if (submitted) return;
      silentRetryCountRef.current = 0;
      abortedRetryDoneRef.current = false;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        const conf = Number(event.results[i][0].confidence || 0);
        if (conf > maxConfidence) maxConfidence = conf;
        if (event.results[i].isFinal) {
          finalTranscript += piece + ' ';
        } else {
          interim += piece;
        }
      }
      latestInterim = interim;
      const combined = `${finalTranscript} ${interim}`.replace(/\s+/g, ' ').trim();
      setInterimText(devanagariToHinglish(combined));

      // Smart end-of-speech detection:
      // - Every time user keeps speaking, timer resets cleanly (never cuts mid-sentence!)
      // - 1.25s after a completed phrase (or 1.85s after interim), executes IMMEDIATELY!
      if (useContinuous && combined) {
        scheduleAutoSubmit(interim.trim() ? 1850 : 1250);
      }
    };
    rec.onerror = (event) => {
      if (speechSilenceTimerRef.current) {
        clearTimeout(speechSilenceTimerRef.current);
        speechSilenceTimerRef.current = null;
      }
      micSessionActiveRef.current = false;
      recognitionRef.current = null;
      setIsListening(false);
      setInterimText('');
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        if (!fromUserGesture && IS_MOBILE_OR_SAFARI) {
          setMicError('Bolne ke liye niche green Mic button tap karein.');
          return;
        }
        manualMicPausedRef.current = true;
        const msg = 'Mic permission blocked — browser address bar ke lock/mic icon se Allow karein.';
        setMicError(msg);
        toast({ message: msg, type: 'error' });
      } else if (event.error === 'language-not-supported') {
        setVoiceLang('hi-IN');
        setMicError('Voice language hi-IN par switch ho gayi, dubara Mic dabayein.');
      } else if (event.error === 'audio-capture') {
        manualMicPausedRef.current = true;
        const msg = 'Mic detect nahi hua — system mic/headset check karein.';
        setMicError(msg);
        toast({ message: msg, type: 'error' });
      } else if (event.error === 'network') {
        // Temporary session-only fallback to HD mic when browser speech service fails (NEVER lock localStorage permanently!)
        if (typeof MediaRecorder !== 'undefined') {
          setHdVoiceMode(true);
          setMicError('HD Mic temporarily active kiya gaya — dubara Mic dabakar bolein.');
        } else {
          setMicError('Voice server network issue — niche type karein ya dubara Mic dabayein.');
        }
      } else if (event.error === 'aborted') {
        if (!abortedRetryDoneRef.current && fromUserGesture && Date.now() - startedAt < 2000) {
          abortedRetryDoneRef.current = true;
          openMicRestartTimerRef.current = setTimeout(() => {
            if (isOpenRef.current && !manualMicPausedRef.current) {
              startListeningRef.current?.(true, false);
            }
          }, 350);
          return;
        }
        setMicError('Bolne ke liye green Mic button tap karein.');
      } else if (event.error === 'no-speech') {
        silentRetryCountRef.current += 1;
        const maxSilent = IS_MOBILE_OR_SAFARI ? 1 : 6;
        if (!autoListenRef.current || silentRetryCountRef.current >= maxSilent) {
          setMicError('Koi aawaz nahi aayi — dubara bolne ke liye green Mic tap karein.');
        }
      }
    };
    rec.onend = () => {
      if (submitted) return;
      if (speechSilenceTimerRef.current) {
        clearTimeout(speechSilenceTimerRef.current);
        speechSilenceTimerRef.current = null;
      }
      const spoken = `${finalTranscript} ${latestInterim}`.replace(/\s+/g, ' ').trim();
      if (spoken) {
        finalizeAndExecute();
        return;
      }
      micSessionActiveRef.current = false;
      recognitionRef.current = null;
      setIsListening(false);
      setInterimText('');
      const maxSilent = IS_MOBILE_OR_SAFARI ? 1 : 6;
      if (
        isOpenRef.current &&
        autoListenRef.current &&
        !manualMicPausedRef.current &&
        !processingRef.current &&
        !_globalSpeakingRef.current &&
        !(typeof window !== 'undefined' && window.speechSynthesis?.speaking) &&
        silentRetryCountRef.current < maxSilent
      ) {
        // Gently keep hands-free listening active while panel is open & Auto ON
        openMicRestartTimerRef.current = setTimeout(() => {
          if (
            isOpenRef.current &&
            autoListenRef.current &&
            !manualMicPausedRef.current &&
            !processingRef.current &&
            !_globalSpeakingRef.current &&
            !micSessionActiveRef.current &&
            !isListeningRef.current
          ) {
            startListeningRef.current?.(false, false);
          }
        }, 450);
      }
    };

    recognitionRef.current = rec;
    const startDelay = hadWakeRunning ? 140 : 0;
    const runStart = () => {
      if (recognitionRef.current !== rec || submitted) return;
      try {
        rec.start();
      } catch (err) {
        micSessionActiveRef.current = false;
        recognitionRef.current = null;
        setIsListening(false);
        setMicError(
          !fromUserGesture && IS_MOBILE_OR_SAFARI
            ? 'Bolne ke liye green Mic button tap karein.'
            : `Mic start error: ${err?.message || 'dubara Mic button dabayein'}`
        );
      }
    };
    if (startDelay > 0) {
      setTimeout(runStart, startDelay);
    } else {
      runStart();
    }
  }, [speechSupported, startHdListening, stopWakeListener, toast, voiceLang]);

  // Cross-tab mic coordination: if another tab claims the mic, release our mic/wake listener cleanly
  useEffect(() => {
    const releaseIfOtherTab = (senderId) => {
      if (!senderId || senderId === tabIdRef.current) return;
      stopWakeListener();
      if (micSessionActiveRef.current || recognitionRef.current) {
        stopListening(true);
      }
    };
    let ch = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel('nx_voice_mic_lock');
        ch.onmessage = (ev) => {
          if (ev?.data?.type === 'CLAIM_MIC') releaseIfOtherTab(ev.data.tabId);
        };
      }
    } catch (_) {}
    const onStorage = (ev) => {
      if (ev.key === 'nx_voice_mic_claim' && ev.newValue) {
        const sender = ev.newValue.split(':')[0];
        releaseIfOtherTab(sender);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      try { ch?.close(); } catch (_) {}
    };
  }, [stopListening, stopWakeListener]);

  // Stop mic cleanly whenever Voice Panel closes (start happens directly inside user click gesture!)
  useEffect(() => {
    if (!isOpen) {
      silentRetryCountRef.current = 0;
      setMicError('');
      setIgnoredNoiseHint('');
      stopListening(false);
    }
  }, [isOpen, stopListening]);

  // Persist Dominant-Voice Focus Mode preference
  useEffect(() => {
    try {
      localStorage.setItem('hotel_voice_focus_nx_v1', String(noiseFilterEnabled));
    } catch (_) {}
  }, [noiseFilterEnabled]);

  // Persist HD Voice Mode preference
  useEffect(() => {
    try {
      localStorage.setItem('hotel_voice_hd_nx_v1', String(hdVoiceMode));
    } catch (_) {}
  }, [hdVoiceMode]);

  // Real-time Web Audio Acoustic Guard while Voice Panel is open (skipped in HD MediaRecorder mode AND on Mobile/Safari so OS mic has zero contention!)
  useEffect(() => {
    if (!isOpen || !speechSupported || hdVoiceMode || IS_MOBILE_OR_SAFARI) {
      audioGuardRef.current?.stop();
      audioGuardRef.current = null;
      setVoiceMeter({ level: 0, isDominant: false });
      return undefined;
    }

    const guard = createVoiceAudioGuard({
      isAiSpeaking: () => _globalSpeakingRef.current,
      onMeter: (m) => setVoiceMeter(m)
    });
    audioGuardRef.current = guard;
    guard.start();

    return () => {
      guard.stop();
      if (audioGuardRef.current === guard) audioGuardRef.current = null;
      if (ignoredNoiseTimerRef.current) clearTimeout(ignoredNoiseTimerRef.current);
      setVoiceMeter({ level: 0, isDominant: false });
    };
  }, [isOpen, speechSupported, hdVoiceMode]);

  startListeningRef.current = startListening;

  // Always-on "Hello NX" Wake-Word Standby Listener (completely paused while Voice Panel is open, tab hidden, or mobile/Safari!)
  const startWakeListener = useCallback(() => {
    const isMobileOrSafari =
      typeof navigator !== 'undefined' &&
      (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
        /^((?!chrome|android).)*safari/i.test(navigator.userAgent));
    if (
      !speechSupported ||
      isMobileOrSafari ||
      (typeof document !== 'undefined' && document.hidden) ||
      !wakeWordEnabledRef.current ||
      isOpenRef.current ||
      isListeningRef.current ||
      micSessionActiveRef.current ||
      wakeDeniedRef.current ||
      wakeFailCountRef.current >= 3 ||
      !user ||
      user.role === 'superadmin' ||
      user.role === 'sales'
    ) {
      return;
    }
    if (wakeRecognitionRef.current) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRecognition();
    rec.lang = voiceLang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let triggered = false;
    let receivedSpeech = false;

    rec.onstart = () => {
      setWakeStandbyActive((prev) => (prev ? prev : true));
    };

    rec.onresult = (event) => {
      receivedSpeech = true;
      wakeFailCountRef.current = 0;
      if (triggered || isListeningRef.current || isOpenRef.current) return;
      let latest = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        latest += event.results[i][0].transcript + ' ';
      }
      const { matched, trailingCommand } = extractWakeWordCommand(latest);
      if (matched) {
        triggered = true;
        stopWakeListener();
        playWakeChime();
        setIsOpen(true);
        lastInputWasVoiceRef.current = true;

        if (trailingCommand && trailingCommand.length >= 3) {
          // User said "Hello NX room 104 checkout cash" in one breath — run immediately!
          handleCommandRef.current?.(trailingCommand, true);
        } else {
          pushMsg('agent', '🎙️ Ji boliye! Main sun raha hoon (Check-In, Check-Out, Dues, Rooms)...');
          speakReply(
            'जी बोलिए, मैं सुन रहा हूँ।',
            'Yes, I am listening.',
            voiceLang,
            voiceSpeakEnabled,
            () => {
              if (isOpenRef.current) startListeningRef.current?.();
            }
          );
        }
      }
    };

    rec.onerror = (event) => {
      setWakeStandbyActive((prev) => (prev ? false : prev));
      wakeRecognitionRef.current = null;
      if (
        event.error === 'not-allowed' ||
        event.error === 'service-not-allowed' ||
        event.error === 'audio-capture' ||
        event.error === 'network'
      ) {
        wakeDeniedRef.current = true;
        return;
      }
      wakeFailCountRef.current += 1;
      // Exponential backoff and stop spinning after 3 consecutive empty/aborted failures (re-arms gently on next click)
      if (
        wakeWordEnabledRef.current &&
        !isOpenRef.current &&
        !isListeningRef.current &&
        !triggered &&
        wakeFailCountRef.current < 3 &&
        !(typeof document !== 'undefined' && document.hidden)
      ) {
        const delay = 2000 * wakeFailCountRef.current;
        wakeRestartTimerRef.current = setTimeout(() => startWakeListener(), delay);
      }
    };

    rec.onend = () => {
      setWakeStandbyActive((prev) => (prev ? false : prev));
      wakeRecognitionRef.current = null;
      if (!receivedSpeech) wakeFailCountRef.current += 1;
      if (
        wakeWordEnabledRef.current &&
        !isOpenRef.current &&
        !isListeningRef.current &&
        !triggered &&
        !wakeDeniedRef.current &&
        wakeFailCountRef.current < 3 &&
        !(typeof document !== 'undefined' && document.hidden)
      ) {
        const delay = receivedSpeech ? 1500 : 2500 * Math.max(1, wakeFailCountRef.current);
        wakeRestartTimerRef.current = setTimeout(() => startWakeListener(), delay);
      }
    };

    wakeRecognitionRef.current = rec;
    try {
      rec.start();
    } catch (_) {
      wakeRecognitionRef.current = null;
      setWakeStandbyActive(false);
    }
  }, [pushMsg, speechSupported, stopWakeListener, user, voiceLang, voiceSpeakEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('hotel_voice_wake_nx_v3', String(wakeWordEnabled));
    } catch (_) {}

    if (!wakeWordEnabled || isListening || isOpen) {
      stopWakeListener();
      return;
    }

    // Start standby right away, and also arm cleanly on user click/visibility return
    const timer = setTimeout(() => startWakeListener(), 900);
    const armOnGesture = () => {
      wakeFailCountRef.current = 0;
      if (wakeWordEnabledRef.current && !isOpenRef.current && !isListeningRef.current && !wakeRecognitionRef.current && !wakeDeniedRef.current) {
        startWakeListener();
      }
    };
    const onVisibility = () => {
      if (document.hidden) stopWakeListener();
      else armOnGesture();
    };
    window.addEventListener('pointerdown', armOnGesture, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', armOnGesture);
      document.removeEventListener('visibilitychange', onVisibility);
      stopWakeListener();
    };
  }, [wakeWordEnabled, isListening, isOpen, voiceLang, startWakeListener, stopWakeListener]);

  // Keyboard shortcut: Alt + V to toggle Voice Assistant listening; Spacebar interrupts AI Speaking instantly
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey && (e.key === 'v' || e.key === 'V')) {
        e.preventDefault();
        if (isListening) stopListening();
        else startListening();
        return;
      }
      if (
        e.code === 'Space' &&
        isOpenRef.current &&
        _globalSpeakingRef.current &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')
      ) {
        e.preventDefault();
        cancelCurrentSpeech();
        startListening();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isListening, startListening, stopListening]);

  if (!user || user.role === 'superadmin' || user.role === 'sales') return null;

  return (
    <>
      {/* Floating Voice Agent Trigger Pill */}
      <button
        type="button"
        onClick={() => {
          if (isOpen) {
            if (isListening) stopListening(true);
            else startListening();
          } else {
            manualMicPausedRef.current = false;
            setIsOpen(true);
            if (autoListen) {
              startListening();
            }
          }
        }}
        className={`fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-40 flex items-center gap-2 px-3.5 py-2.5 rounded-full shadow-2xl border transition-all active:scale-95 cursor-pointer ${
          isListening
            ? 'bg-rose-600 text-white border-rose-400 animate-pulse ring-4 ring-rose-500/30'
            : 'bg-gray-950 hover:bg-black text-white border-gray-700'
        }`}
        title={wakeStandbyActive ? 'Say "Hello NX" or press Alt + V' : 'Smart Hotel Voice Assistant (Alt + V)'}
      >
        <div className={`relative w-6 h-6 rounded-full flex items-center justify-center ${isListening ? 'bg-white text-rose-600' : 'bg-emerald-500 text-gray-950'}`}>
          {isListening ? <MicOff size={13} /> : <Mic size={13} />}
          {!isListening && wakeStandbyActive && (
            <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-gray-950 animate-ping" />
          )}
        </div>
        <span className="text-xs font-black tracking-wide hidden sm:inline">
          {isListening ? 'Listening...' : wakeStandbyActive ? 'Say "Hello NX"' : 'Voice Agent'}
        </span>
      </button>

      {/* Voice Agent Drawer Modal */}
      {isOpen &&
        createPortal(
          <div data-nx-voice-agent="true" className="fixed inset-x-0 bottom-0 sm:inset-auto sm:bottom-20 sm:right-6 z-[9990] sm:w-[410px] max-w-full p-2 sm:p-0 animate-in slide-in-from-bottom-4 duration-200">
            <div className="bg-white border border-gray-200 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
              {/* Header */}
              <div className="bg-gray-950 text-white px-4 py-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${isListening ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500 text-gray-950'}`}>
                    <Sparkles size={16} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-black uppercase tracking-wider truncate flex items-center gap-1.5">
                      <span>NX AI Voice OS</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-black normal-case">
                        {aiProviderBadge}
                      </span>
                    </h3>
                    <p className="text-[10px] text-gray-400 font-semibold truncate">
                      Check-In • Check-Out • Dues • Rooms (Alt+V)
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (!speechSupported) {
                        toast({ message: 'Is browser me HD Mic (Gemini Audio) default ON hai!', type: 'info' });
                        return;
                      }
                      stopListening(true);
                      setHdVoiceMode((prev) => {
                        const next = !prev;
                        try {
                          if (next) localStorage.setItem('hotel_voice_hd_nx_v2', 'manual');
                          else localStorage.removeItem('hotel_voice_hd_nx_v2');
                        } catch (_) {}
                        toast({
                          message: next
                            ? '🎧 HD Mic ON — Record karke Hinglish audio bhejein.'
                            : '⚡ Live Mic ON — Instant real-time voice active.',
                          type: 'info'
                        });
                        return next;
                      });
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                      hdVoiceMode ? 'bg-amber-400 text-gray-950' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
                    }`}
                    title="Switch between Live Browser Mic & HD Gemini Audio Capture (best for Hindi/Hinglish & noise)"
                  >
                    {hdVoiceMode ? 'HD Mic' : 'Live Mic'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      wakeDeniedRef.current = false;
                      setWakeWordEnabled((w) => {
                        const next = !w;
                        toast({
                          message: next
                            ? '🎙️ "Hello NX" Wake-Word ON! Ab kabhi bhi "Hello NX" bolkar agent start karein.'
                            : '"Hello NX" Wake-Word OFF kar diya gaya.',
                          type: 'info'
                        });
                        return next;
                      });
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                      wakeWordEnabled ? 'bg-cyan-400 text-gray-950' : 'bg-gray-800 text-gray-400'
                    }`}
                    title='Always-on "Hello NX" wake-word activation'
                  >
                    {wakeWordEnabled ? 'Hello NX' : 'NX OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNoiseFilterEnabled((v) => {
                        const next = !v;
                        toast({
                          message: next
                            ? '🎯 Voice Focus ON — Surrounding noise filter & sirf close/dominant voice active!'
                            : 'Voice Focus OFF — Sabhi sound capture honge.',
                          type: 'info'
                        });
                        return next;
                      });
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                      noiseFilterEnabled ? 'bg-violet-400 text-gray-950' : 'bg-gray-800 text-gray-400'
                    }`}
                    title="Dominant Voice Focus — Ignores surrounding background noise & focuses on closest speaker"
                  >
                    {noiseFilterEnabled ? 'Focus ON' : 'Focus OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoListen((a) => !a)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                      autoListen ? 'bg-emerald-500 text-gray-950' : 'bg-gray-800 text-gray-400'
                    }`}
                    title="Hands-Free Auto-Listen (Agent listens automatically after replying)"
                  >
                    {autoListen ? 'Auto ON' : 'Auto OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowGuide((g) => !g)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                      showGuide ? 'bg-indigo-500 text-white' : 'bg-gray-800 hover:bg-gray-700 text-gray-200'
                    }`}
                    title="Voice Command Guide"
                  >
                    ? Guide
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceLang((l) => (l === 'hi-IN' ? 'en-IN' : 'hi-IN'))}
                    className="px-2 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-[10px] font-black text-emerald-300 cursor-pointer"
                    title="Switch Voice Language"
                  >
                    {voiceLang === 'hi-IN' ? 'हिंदी' : 'EN'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVoiceSpeakEnabled((v) => !v);
                      window.speechSynthesis?.cancel();
                    }}
                    className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 cursor-pointer"
                    title={voiceSpeakEnabled ? 'Mute voice replies' : 'Enable voice replies'}
                  >
                    {voiceSpeakEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopListening();
                      setIsOpen(false);
                    }}
                    className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {/* Built-In Voice Command Word-Mapping Guide */}
              {showGuide && (
                <div className="px-3.5 py-2.5 bg-indigo-50 border-b border-indigo-200 text-[10.5px] text-indigo-950 space-y-1">
                  <div className="font-black uppercase tracking-wider text-indigo-800">Kisi Bhi Order Me Bolein → Auto-Fill Hoga:</div>
                  <div>• <b>"Rahul 9876543210, 500 UPI, Room 104, 2 din"</b> → Aage-piche bolne par bhi sahi field me bharega!</div>
                  <div>• <b>"Nahi room 105 kar do" / "Rate 2000 kar do"</b> → Live edit bina cancel kiye!</div>
                  <div>• <b>"Checkout UPI se" → "104"</b> ya <b>"500 jama karo" → "Rahul"</b> → Step-by-step smart flow!</div>
                  <div>• <b>"Haan"</b> → Submit • <b>"Naya shuru karo"</b> → Reset • <b>"Ruko"</b> → Stop Mic</div>
                </div>
              )}

              {/* Live Active Flow Progress Strip */}
              {activeFlowBar && (
                <div className="px-3 py-2 bg-emerald-50/90 border-b border-emerald-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 flex-wrap min-w-0">
                    <span className="text-[9.5px] font-black uppercase tracking-wider text-emerald-900 mr-1">
                      {activeFlowBar.label}:
                    </span>
                    {activeFlowBar.slots.map((sl, idx) => (
                      <span
                        key={idx}
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-black border ${
                          sl.ok
                            ? 'bg-white text-emerald-900 border-emerald-300'
                            : 'bg-amber-100 text-amber-900 border-amber-300'
                        }`}
                      >
                        {sl.ok ? '✓' : '⏳'} {sl.label}: {sl.val}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={clearActiveFlow}
                    className="px-2 py-0.5 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-[9.5px] font-black shrink-0 cursor-pointer"
                    title="Reset current draft"
                  >
                    Reset
                  </button>
                </div>
              )}

              {/* Conversation Transcript */}
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-gray-50/80 min-h-[220px] max-h-[340px]">
                {messages.map((m) => (
                  <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[88%] px-3 py-2 rounded-2xl text-xs font-semibold leading-relaxed shadow-2xs ${
                        m.role === 'user'
                          ? 'bg-gray-950 text-white rounded-br-sm'
                          : 'bg-white text-gray-800 border border-gray-200 rounded-bl-sm'
                      }`}
                    >
                      {m.text}
                    </div>
                    {m.card && Array.isArray(m.card.rows) && m.card.rows.length > 0 && (
                      <div className="mt-1.5 w-[94%] bg-white border border-gray-200 rounded-2xl p-2.5 shadow-xs space-y-1">
                        {m.card.title && (
                          <div className="text-[10px] font-black uppercase tracking-wider text-gray-500 border-b border-gray-100 pb-1">
                            {m.card.title}
                          </div>
                        )}
                        {m.card.rows.map((row, rIdx) => (
                          <div key={rIdx} className="flex items-center justify-between gap-2 text-[11px] py-0.5 border-b border-gray-50 last:border-0">
                            <span className="font-semibold text-gray-700 truncate">{row.label}</span>
                            <span className="font-mono font-black text-gray-950 shrink-0">{row.value}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {m.slots && m.slots.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1 max-w-[95%]">
                        {m.slots.map((sl, sIdx) => (
                          <span
                            key={sIdx}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                              sl.ok
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-300 animate-pulse'
                            }`}
                          >
                            {sl.ok ? '✓' : '⏳'} {sl.label}: {sl.val}
                          </span>
                        ))}
                      </div>
                    )}
                    {m.quickLink && (
                      <button
                        type="button"
                        onClick={() => {
                          navigate(m.quickLink.to);
                          setIsOpen(false);
                        }}
                        className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black cursor-pointer"
                      >
                        <span>{m.quickLink.label}</span>
                        <ArrowRight size={11} />
                      </button>
                    )}
                    {m.teachPhrase && (
                      <div className="mt-1.5 flex flex-wrap gap-1 max-w-[92%]">
                        {TEACH_INTENTS.map((ti) => (
                          <button
                            key={ti.intent}
                            type="button"
                            onClick={() => handleTeachIntent(m.teachPhrase, ti.intent, ti.label)}
                            className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-900 border border-emerald-200 text-[10px] font-black transition-colors cursor-pointer"
                          >
                            + {ti.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {/* Interactive Confirmation Action Card */}
                {pendingAction && (
                  <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3 space-y-2.5 shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-900 flex items-center gap-1">
                        <AlertTriangle size={12} />
                        {pendingAction.type === 'CHECK_IN_SUBMIT'
                          ? 'Confirm Final Check-In'
                          : pendingAction.type === 'CHECK_OUT'
                          ? 'Confirm Check-Out'
                          : pendingAction.type === 'EXTEND_STAY'
                            ? 'Confirm Stay Extension'
                            : pendingAction.type === 'ADD_EXPENSE'
                              ? 'Confirm Expense Entry'
                              : pendingAction.type === 'CREATE_RESERVATION'
                                ? 'Confirm New Booking'
                                : pendingAction.type === 'SEND_REMINDER'
                                  ? 'Confirm WhatsApp Reminder'
                                  : pendingAction.type === 'ROOM_MAINTENANCE'
                                    ? 'Confirm Maintenance'
                                    : pendingAction.type === 'ROOM_ACTIVATE'
                                      ? 'Confirm Activate Room'
                                      : pendingAction.type === 'ROOM_HOUSEKEEPING'
                                        ? 'Confirm Housekeeping'
                                        : pendingAction.type === 'SHIFT_ROOM'
                                          ? 'Confirm Room Shift'
                                          : pendingAction.type === 'POS_ORDER'
                                            ? 'Confirm Restaurant Order'
                                            : pendingAction.type === 'LAUNDRY_DISPATCH'
                                              ? 'Confirm Laundry Dispatch'
                                              : pendingAction.type === 'RESERVATION_CANCEL'
                                                ? 'Confirm Cancel Booking'
                                                : pendingAction.type === 'SHARE_BILL'
                                                  ? 'Confirm WhatsApp Bill'
                                                  : 'Confirm Payment'}
                      </span>
                      {pendingAction.roomNumber && (
                        <span className="text-[11px] font-black text-gray-900 bg-white px-2 py-0.5 rounded-lg border border-amber-200">
                          Room {pendingAction.roomNumber}
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-bold text-gray-800 space-y-1">
                      {pendingAction.guestName && (
                        <div>Guest: <span className="font-black">{pendingAction.guestName}</span>{pendingAction.mobileNumber ? ` (${pendingAction.mobileNumber})` : ''}</div>
                      )}
                      {pendingAction.type === 'CHECK_IN_SUBMIT' && (
                        <div className="flex items-center justify-between">
                          <span>Tariff: ₹{pendingAction.totalAmount.toLocaleString('en-IN')}</span>
                          <span className="font-black text-emerald-700">
                            Adv: ₹{pendingAction.paidAmount.toLocaleString('en-IN')} ({pendingAction.paymentMethod})
                          </span>
                        </div>
                      )}
                      {pendingAction.type === 'CHECK_OUT' && (
                        <div className="flex items-center justify-between">
                          <span>Checkout Payment:</span>
                          <span className="font-black text-emerald-700">
                            ₹{pendingAction.checkoutPayment.toLocaleString('en-IN')} ({pendingAction.paymentMethod})
                          </span>
                        </div>
                      )}
                      {pendingAction.type === 'EXTEND_STAY' && (
                        <div>
                          +{pendingAction.days} Day(s) → {format(new Date(pendingAction.newCheckOutDate), 'dd MMM, hh:mm a')}
                        </div>
                      )}
                      {pendingAction.type === 'COLLECT_PAYMENT' && (
                        <div>
                          Collect ₹{pendingAction.amount.toLocaleString('en-IN')} via {pendingAction.paymentMethod}
                        </div>
                      )}
                      {pendingAction.type === 'ADD_EXPENSE' && (
                        <div className="space-y-0.5">
                          <div>{pendingAction.title} <span className="text-gray-500">({pendingAction.category})</span></div>
                          <div className="font-black text-rose-700">
                            ₹{Number(pendingAction.amount || 0).toLocaleString('en-IN')} ({pendingAction.paymentMethod})
                          </div>
                        </div>
                      )}
                      {pendingAction.type === 'CREATE_RESERVATION' && (
                        <div>
                          {format(new Date(pendingAction.checkInDate), 'dd MMM')} • {pendingAction.durationDays}d
                          {pendingAction.advanceAmount > 0 ? ` • Adv ₹${pendingAction.advanceAmount} (${pendingAction.paymentMethod})` : ''}
                        </div>
                      )}
                      {pendingAction.type === 'SEND_REMINDER' && (
                        <div className="text-emerald-800">
                          {pendingAction.targets?.length === 1
                            ? `WhatsApp reminder for ₹${pendingAction.targets[0].due.toLocaleString('en-IN')} pending`
                            : `Bulk WhatsApp reminders for ${pendingAction.targets?.length || 0} guests`}
                        </div>
                      )}
                      {pendingAction.type === 'ROOM_MAINTENANCE' && (
                        <div className="text-amber-900">Put Room {pendingAction.roomNumber} under Maintenance</div>
                      )}
                      {pendingAction.type === 'ROOM_ACTIVATE' && (
                        <div className="text-emerald-800">Resolve Maintenance & set Room {pendingAction.roomNumber} Active</div>
                      )}
                      {pendingAction.type === 'ROOM_HOUSEKEEPING' && (
                        <div className="text-indigo-900">Set Housekeeping Status → {pendingAction.housekeepingStatus}</div>
                      )}
                      {pendingAction.type === 'SHIFT_ROOM' && (
                        <div className="text-indigo-900">Transfer Room {pendingAction.fromRoomNumber} → Room {pendingAction.toRoomNumber}</div>
                      )}
                      {pendingAction.type === 'POS_ORDER' && (
                        <div className="space-y-0.5">
                          <div>{(pendingAction.items || []).map((i) => `${i.quantity}x ${i.name}`).join(', ')}</div>
                          <div className="font-black text-emerald-700">Total: ₹{Number(pendingAction.totalAmount || 0).toLocaleString('en-IN')}</div>
                        </div>
                      )}
                      {pendingAction.type === 'LAUNDRY_DISPATCH' && (
                        <div>{(pendingAction.items || []).map((i) => `${i.sentCount} ${i.itemName}`).join(', ')} ({pendingAction.vendorName})</div>
                      )}
                      {pendingAction.type === 'RESERVATION_CANCEL' && (
                        <div className="text-rose-700">Cancel Booking #{pendingAction.reservation?.reservationNumber}</div>
                      )}
                      {pendingAction.type === 'SHARE_BILL' && (
                        <div className="text-emerald-800">
                          Total ₹{pendingAction.totalAmount} • Paid ₹{pendingAction.paidAmount} • Due ₹{pendingAction.balance}
                        </div>
                      )}
                    </div>

                    {/* Payment Method Quick Toggle on Card */}
                    {(pendingAction.type === 'CHECK_OUT' || pendingAction.type === 'COLLECT_PAYMENT' || pendingAction.type === 'ADD_EXPENSE' || pendingAction.type === 'POS_ORDER') && (
                      <div className="flex items-center gap-1">
                        {[...(pendingAction.type === 'POS_ORDER' && pendingAction.stay ? ['Cash', 'UPI', 'Card', 'Room Folio'] : ['Cash', 'UPI', 'Card'])].map((pm) => (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => setPendingAction((prev) => ({ ...prev, paymentMethod: pm }))}
                            className={`flex-1 py-1 rounded-lg text-[10px] font-black border cursor-pointer ${
                              pendingAction.paymentMethod === pm
                                ? 'bg-gray-950 text-white border-gray-950'
                                : 'bg-white text-gray-700 border-gray-200'
                            }`}
                          >
                            {pm}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setPendingAction(null)}
                        disabled={executingAction}
                        className="px-3 py-1.5 rounded-xl bg-white border border-gray-300 text-gray-700 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => executePendingAction(pendingAction)}
                        disabled={executingAction}
                        className="flex-1 py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {executingAction ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                        <span>Confirm Now</span>
                      </button>
                    </div>
                  </div>
                )}

                {interimText && (
                  <div className="px-3 py-2 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                    <span className="flex items-end gap-0.5 h-3.5 shrink-0">
                      <span className="w-0.5 h-2 bg-rose-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-0.5 h-3.5 bg-rose-600 rounded-full animate-bounce" style={{ animationDelay: '120ms' }} />
                      <span className="w-0.5 h-2.5 bg-rose-500 rounded-full animate-bounce" style={{ animationDelay: '240ms' }} />
                      <span className="w-0.5 h-3 bg-rose-600 rounded-full animate-bounce" style={{ animationDelay: '80ms' }} />
                    </span>
                    <span className="truncate">{interimText}</span>
                  </div>
                )}

                {isSpeaking && (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10.5px] font-black">
                    <span className="flex items-center gap-1.5">
                      <Volume2 size={12} className="animate-pulse text-emerald-600" />
                      <span>AI Speaking... (Space ya Stop dabakar bole)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        cancelCurrentSpeech();
                        startListening();
                      }}
                      className="px-2 py-0.5 rounded bg-white border border-emerald-300 text-[9.5px] font-black cursor-pointer shrink-0"
                    >
                      Stop & Speak
                    </button>
                  </div>
                )}

                {ignoredNoiseHint && (
                  <div className="px-3 py-1 rounded-xl bg-gray-100 border border-gray-200 text-gray-600 text-[10px] font-bold flex items-center justify-between">
                    <span>{ignoredNoiseHint}</span>
                  </div>
                )}

                {processing && (
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-500 px-2">
                    <Loader2 size={13} className="animate-spin" />
                    <span>Processing command...</span>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Contextual Smart Quick-Reply Chips (1-tap speed OR voice!) */}
              <div className="px-3 py-2 bg-white border-t border-gray-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {pendingAction ? (
                  <>
                    <button
                      type="button"
                      onClick={() => executePendingAction(pendingAction)}
                      className="px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-black whitespace-nowrap cursor-pointer"
                    >
                      ✓ Haan, Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => clearActiveFlow()}
                      className="px-3 py-1 rounded-full bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10.5px] font-black whitespace-nowrap cursor-pointer"
                    >
                      ✕ Cancel
                    </button>
                  </>
                ) : askedSlotState === 'occupants' ? (
                  ['1 Guest', '2 Guests', '3 Guests', '4 Guests'].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleCommand(opt)}
                      className="px-3 py-1 rounded-full bg-indigo-50 hover:bg-indigo-600 hover:text-white text-indigo-900 border border-indigo-200 text-[10.5px] font-black whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {opt}
                    </button>
                  ))
                ) : askedSlotState === 'room' && vacantRoomChips.length > 0 ? (
                  vacantRoomChips.map((rn) => (
                    <button
                      key={rn}
                      type="button"
                      onClick={() => handleCommand(`Room ${rn}`)}
                      className="px-3 py-1 rounded-full bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-900 border border-emerald-200 text-[10.5px] font-black whitespace-nowrap transition-colors cursor-pointer"
                    >
                      Room {rn}
                    </button>
                  ))
                ) : askedSlotState === 'payment' ? (
                  ['Full Paid Cash', 'Full Paid UPI', '500 UPI', 'Baad me (0 advance)'].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleCommand(opt)}
                      className="px-3 py-1 rounded-full bg-amber-50 hover:bg-amber-600 hover:text-white text-amber-900 border border-amber-200 text-[10.5px] font-black whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {opt}
                    </button>
                  ))
                ) : (
                  QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleCommand(q)}
                      className="px-2.5 py-1 rounded-full bg-gray-100 hover:bg-gray-950 hover:text-white text-[10px] font-bold text-gray-700 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {q}
                    </button>
                  ))
                )}
              </div>

              {/* Live Dominant-Voice Focus Meter (shows close voice lock vs room noise) */}
              {(isListening || isSpeaking) && noiseFilterEnabled && (
                <div className="px-3 py-1 bg-gray-50 border-t border-gray-100 flex items-center gap-2">
                  <span className="text-[9.5px] font-black uppercase tracking-wider text-gray-500 shrink-0">
                    {voiceMeter.isDominant ? '🎯 Voice Locked' : isSpeaking ? '🔊 AI Speaking' : '🔇 Noise Filter'}
                  </span>
                  <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-75 ${
                        voiceMeter.isDominant ? 'bg-emerald-500' : 'bg-gray-400'
                      }`}
                      style={{ width: `${Math.max(4, voiceMeter.level)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Mic Diagnostics / Error Banner (only when browser reports a mic issue) */}
              {micError && !isListening && (
                <div className="px-3 py-1.5 bg-amber-50 border-t border-amber-200 text-[10.5px] font-bold text-amber-900 flex items-center justify-between gap-2">
                  <span>⚠️ {micError}</span>
                  <button
                    type="button"
                    onClick={() => setMicError('')}
                    className="text-amber-700 hover:text-amber-950 shrink-0 cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              {/* Input + Big Mic Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (textInput.trim()) {
                    const cmd = textInput.trim();
                    setTextInput('');
                    handleCommand(cmd);
                  }
                }}
                className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white border-t border-gray-200 flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => (isListening ? stopListening(true) : startListening(false, true))}
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95 ${
                    isListening
                      ? 'bg-rose-600 text-white shadow-lg animate-pulse'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-gray-950 shadow-sm'
                  }`}
                  title={isListening ? 'Stop listening' : 'Tap to speak'}
                >
                  {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Bolein ya type karein (e.g. 104 checkout cash)..."
                  className="flex-1 px-3 py-2 bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 outline-none focus:bg-white focus:border-black"
                />
                <button
                  type="submit"
                  disabled={!textInput.trim() || processing}
                  className="w-10 h-10 rounded-xl bg-gray-950 hover:bg-black text-white flex items-center justify-center shrink-0 disabled:opacity-30 cursor-pointer"
                >
                  <Send size={15} />
                </button>
              </form>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export default React.memo(
  HotelVoiceAgent,
  (prev, next) =>
    prev.globalProperty === next.globalProperty &&
    (prev.user?._id || prev.user?.id) === (next.user?._id || next.user?.id) &&
    prev.user?.role === next.user?.role
);
