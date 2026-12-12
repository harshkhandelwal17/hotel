/**
 * Human-Like Free/Configured LLM Planner for NX AI Hotel Operations Agent
 *
 * Auto-detects configured provider from backend/.env:
 *   1. GROQ_API_KEY       -> Groq Free Tier (llama-3.3-70b-versatile, ~250ms)
 *   2. GEMINI_API_KEY     -> Google Gemini (gemini-2.5-flash / gemini-2.0-flash)
 *   3. OPENROUTER_API_KEY -> OpenRouter Free (meta-llama/llama-3.3-70b-instruct:free)
 *   4. AI_ENGINE_URL      -> Self-hosted OpenAI-compatible (vLLM / llama.cpp / Ollama)
 *
 * Capabilities:
 * - Full multi-turn conversation memory (user + assistant turns)
 * - Natural, warm Indian Hotel Manager persona in Hinglish (Roman Hindi + English)
 * - Dynamic structured tool calling against the role-authorized backend tool registry
 * - Natural messy-sentence write-action extraction (CHECK_IN, CHECK_OUT, EXTEND_STAY, COLLECT_PAYMENT, ADD_EXPENSE)
 * - Strictly grounded summaries: NEVER invents numbers, guest names, or balances.
 */

const { getToolCatalogForRole } = require('./toolRegistry');

function detectFreeProvider() {
  if (process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()) {
    return {
      provider: 'groq',
      badge: '⚡ Groq AI',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: process.env.GROQ_API_KEY.trim(),
      models: [process.env.GROQ_MODEL, 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'].filter(Boolean)
    };
  }
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return {
      provider: 'gemini',
      badge: '✨ Gemini 3.5',
      apiKey: process.env.GEMINI_API_KEY.trim().replace(/^["']|["']$/g, ''),
      models: [
        process.env.GEMINI_MODEL,
        'gemini-3.5-flash-lite',
        'gemini-flash-lite-latest',
        'gemini-3.5-flash',
        'gemini-flash-latest'
      ].filter(Boolean)
    };
  }
  if (process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim()) {
    return {
      provider: 'openrouter',
      badge: '✨ NX Cloud AI',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: process.env.OPENROUTER_API_KEY.trim(),
      models: [process.env.OPENROUTER_MODEL, 'meta-llama/llama-3.3-70b-instruct:free'].filter(Boolean)
    };
  }
  if (process.env.AI_ENGINE_URL && process.env.AI_ENGINE_URL.trim()) {
    const base = process.env.AI_ENGINE_URL.replace(/\/+$/, '');
    return {
      provider: 'selfhosted',
      badge: 'NX Local AI',
      url: `${base}/v1/chat/completions`,
      apiKey: (process.env.AI_ENGINE_TOKEN || '').trim(),
      models: [process.env.AI_MODEL || 'qwen2.5:7b']
    };
  }
  return null;
}

function parseJsonLoose(raw) {
  const cleaned = String(raw || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  const slice = s >= 0 && e > s ? cleaned.slice(s, e + 1) : cleaned;
  return JSON.parse(slice);
}

function buildSystemPrompt(role, toolCatalog) {
  const nowIst = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });

  const compactTools = toolCatalog
    .map((t) => `- ${t.name}(${JSON.stringify(t.schema)}): ${t.description}`)
    .join('\n');

  return [
    `You are NX AI, a super-smart, warm, human-like Hotel Operations Manager built into NX Hotel (by NexisparkX). Current IST time: ${nowIst}.`,
    `Authenticated user role: ${role}.`,
    'PERSONALITY & LANGUAGE:',
    '- Talk like a real, helpful, sharp Indian hotel manager — natural, warm, polite, confident Hinglish (Roman Hindi + English, NEVER Devanagari script).',
    '- Give genuinely helpful, complete, human-like answers (include exact numbers, mobile numbers, room numbers, dues, or next helpful suggestion when relevant).',
    '- Keep replySpoken crisp and natural (1-2 clear sentences) so voice sounds smooth and human.',
    '- When the user says "band karo / close karo / bahar jao / back jao / wapas jao", call close_or_back(mode:"close" or "back").',
    '- NEVER say "I did not understand" or "please repeat" unless truly impossible; instead reason from context or ask 1 short focused question.',
    '- NEVER invent hotel numbers, revenue, guest names, occupancy, or salaries — ALWAYS call a tool for live hotel data!',
    '',
    'AVAILABLE SECURE BACKEND TOOLS (for live DB data & UI navigation):',
    compactTools,
    '',
    'SUPPORTED OPERATIONAL WRITE ACTIONS (for front-desk mutations that require user confirmation):',
    '- CHECK_IN: { roomNumber, guestName, mobileNumber, occupants, durationDays, totalAmount, paidAmount, paymentMethod, isFullPaid }',
    '- CHECK_OUT: { roomNumber, guestName, paymentMethod }',
    '- EXTEND_STAY: { roomNumber, guestName, durationDays, extensionPayment, paymentMethod }',
    '- COLLECT_PAYMENT: { roomNumber, guestName, amount, paymentMethod }',
    '- ADD_EXPENSE: { title, amount, paymentMethod, category }',
    '',
    'STRICT JSON OUTPUT ONLY (choose exactly ONE mode):',
    '1) Live DB query or UI navigation: {"mode":"tool_calls","tools":[{"name":"tool_name","args":{}}]}',
    '2) Front-desk write command: {"mode":"action","intent":"CHECK_IN|CHECK_OUT|EXTEND_STAY|COLLECT_PAYMENT|ADD_EXPENSE","entities":{...}}',
    '3) Natural human chat / hospitality advice / software help / explanation: {"mode":"reply","replyText":"natural Hinglish response","replySpoken":"short 1-sentence spoken Hinglish"}'
  ].join('\n');
}

async function callProviderJson(cfg, systemPrompt, messages) {
  let lastErr = null;
  for (const model of cfg.models) {
    try {
      if (cfg.provider === 'gemini') {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        const contents = messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }]
        }));
        const genConfig = {
          temperature: 0.2,
          maxOutputTokens: 480,
          responseMimeType: 'application/json'
        };
        if (/gemini-3/i.test(model)) {
          genConfig.thinkingConfig = { thinkingLevel: 'minimal' };
        }
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: genConfig
          }),
          signal: AbortSignal.timeout(9500)
        });
        if (!res.ok) throw new Error(`Gemini ${model} HTTP ${res.status}`);
        const data = await res.json();
        const parts = data.candidates?.[0]?.content?.parts || [];
        const text = (parts.find((p) => !p.thought && p.text) || parts[0])?.text || '';
        return { parsed: parseJsonLoose(text), model };
      }

      const headers = {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
        ...(cfg.provider === 'openrouter' ? { 'HTTP-Referer': 'https://nxhotel.nexisparkx.com', 'X-Title': 'NX Hotel AI' } : {})
      };
      const res = await fetch(cfg.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          temperature: 0.25,
          max_tokens: 420,
          response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: systemPrompt }, ...messages]
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) throw new Error(`${cfg.provider} ${model} HTTP ${res.status}`);
      const data = await res.json();
      const content = data.choices?.[0]?.message?.content || '';
      return { parsed: parseJsonLoose(content), model };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All LLM models failed');
}

function buildConversationMessages(transcript, session) {
  const msgs = [];
  const recentTurns = (session?.turns || []).slice(-6);
  for (const t of recentTurns) {
    if (t?.text) {
      msgs.push({ role: t.role === 'assistant' ? 'assistant' : 'user', content: String(t.text).slice(0, 260) });
    }
  }
  const ctxBits = [];
  if (session?.lastRoom?.roomNumber) ctxBits.push(`Last Room: ${session.lastRoom.roomNumber}`);
  if (session?.lastGuest?.fullName) ctxBits.push(`Last Guest: ${session.lastGuest.fullName}`);
  if (session?.lastDateRange?.label) ctxBits.push(`Last Date: ${session.lastDateRange.label}`);
  if (session?.lastPaymentMode) ctxBits.push(`Last Payment Mode: ${session.lastPaymentMode}`);

  const currentMsg = ctxBits.length > 0
    ? `[Active Context: ${ctxBits.join(' | ')}]\n${transcript}`
    : transcript;

  msgs.push({ role: 'user', content: currentMsg });
  return msgs;
}

async function planWithFreeLlm({ transcript, role, session }) {
  const cfg = detectFreeProvider();
  if (!cfg) return null;

  const catalog = getToolCatalogForRole(role);
  const allowedNames = new Set(catalog.map((t) => t.name));
  const systemPrompt = buildSystemPrompt(role, catalog);
  const messages = buildConversationMessages(transcript, session);

  try {
    const { parsed, model } = await callProviderJson(cfg, systemPrompt, messages);
    const providerTag = `${cfg.provider}:${model}`;

    if (parsed?.mode === 'tool_calls' && Array.isArray(parsed.tools)) {
      const validTools = parsed.tools
        .filter((t) => t && typeof t.name === 'string' && allowedNames.has(t.name))
        .slice(0, 3)
        .map((t) => ({ name: t.name, args: t.args && typeof t.args === 'object' ? t.args : {} }));
      if (validTools.length > 0) {
        return { mode: 'tool_calls', tools: validTools, provider: providerTag, badge: cfg.badge };
      }
    }

    if (
      parsed?.mode === 'action' &&
      ['CHECK_IN', 'CHECK_OUT', 'EXTEND_STAY', 'COLLECT_PAYMENT', 'ADD_EXPENSE'].includes(parsed.intent)
    ) {
      return {
        mode: 'action',
        intent: parsed.intent,
        entities: parsed.entities && typeof parsed.entities === 'object' ? parsed.entities : {},
        provider: providerTag,
        badge: cfg.badge
      };
    }

    if (parsed?.mode === 'reply' && parsed.replyText) {
      return {
        mode: 'reply',
        replyText: String(parsed.replyText).trim(),
        replySpoken: String(parsed.replySpoken || parsed.replyText).trim(),
        provider: providerTag,
        badge: cfg.badge
      };
    }
    return null;
  } catch (err) {
    console.warn(`[NX LLM:${cfg.provider}] fallback:`, err.message);
    return null;
  }
}

async function summarizeToolResultsWithFreeLlm({ transcript, toolResults, session }) {
  const cfg = detectFreeProvider();
  if (!cfg) return null;

  const compactData = toolResults.map((r) => ({ tool: r.toolName, ok: r.ok, data: r.data, error: r.error }));
  const sys = [
    'You are NX AI, a warm, human-like Indian Hotel Manager for NX Hotel (NexisparkX).',
    'Summarize ONLY the verified JSON tool results below in natural, conversational Hinglish (Roman Hindi + English, ₹ Indian formatting, NO Devanagari).',
    'Never invent numbers or facts not present in the JSON. Keep replySpoken crisp (1-2 natural sentences for voice).',
    'Output STRICT JSON: {"replyText":"...","replySpoken":"..."}'
  ].join('\n');

  const usr = `User asked: ${transcript}\nVerified Live Hotel Data:\n${JSON.stringify(compactData).slice(0, 3800)}`;

  try {
    const { parsed, model } = await callProviderJson(cfg, sys, [{ role: 'user', content: usr }]);
    if (parsed?.replyText) {
      return {
        replyText: String(parsed.replyText).trim(),
        replySpoken: String(parsed.replySpoken || parsed.replyText).trim(),
        provider: `${cfg.provider}:${model}`,
        badge: cfg.badge
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function transcribeAudioWithGemini({ audioBase64, mimeType = 'audio/webm', language = 'hi-IN' }) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!apiKey || !audioBase64) return null;

  const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const cleanB64 = String(audioBase64).replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64) return null;

  const prompt = [
    'Transcribe this Indian hotel front-desk voice command accurately in natural Roman Hinglish or English.',
    'Use numeric digits for room numbers, mobile numbers, and amounts (e.g. "Room 104 check out cash", "Aaj kitna collection hua", "1 guest room 12 1000 me").',
    `Language hint: ${language}. Output ONLY the spoken words (empty string if silent/noise).`
  ].join(' ');

  const models = [
    process.env.GEMINI_AUDIO_MODEL,
    'gemini-transcribe-1',
    'gemini-3.5-transcribe',
    'gemini-flash-latest'
  ].filter(Boolean);

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType: cleanMime, data: cleanB64 } }
                ]
              }
            ],
            generationConfig: { temperature: 0.05, maxOutputTokens: 160 }
          }),
          signal: AbortSignal.timeout(8000)
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const cand = data.candidates?.[0];
      if (!cand) continue;
      const parts = cand.content?.parts || [];
      const raw = (parts.find((p) => !p.thought && p.text) || parts[0])?.text || '';
      const cleaned = String(raw).replace(/^```[\s\S]*?\n|\n```$/g, '').trim();
      return { text: cleaned, model };
    } catch (_) {}
  }
  return null;
}

module.exports = {
  detectFreeProvider,
  callProviderJson,
  planWithFreeLlm,
  summarizeToolResultsWithFreeLlm,
  transcribeAudioWithGemini
};
