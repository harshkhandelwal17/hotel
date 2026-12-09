/**
 * Free AI API Structured Tool-Calling Planner (Groq / Google Gemini / OpenRouter / Self-Hosted)
 *
 * Priority (auto-detected from backend/.env — zero credit card free tiers supported):
 *   1. GROQ_API_KEY       -> Groq Free Tier (llama-3.3-70b-versatile, ~250ms, OpenAI-compatible)
 *   2. GEMINI_API_KEY     -> Google AI Studio Free Tier (gemini-2.0-flash)
 *   3. OPENROUTER_API_KEY -> OpenRouter Free Models (meta-llama/llama-3.3-70b-instruct:free)
 *   4. AI_ENGINE_URL      -> Any self-hosted OpenAI-compatible server (vLLM / llama.cpp / Ollama)
 *
 * Security:
 * - Never sends raw DB records, Aadhaar/PAN/Passport numbers, or API keys.
 * - Only sends the authorized tool catalog for the authenticated user's role.
 * - Model outputs are strictly validated against allowlisted tool names & schemas before execution.
 */

const { getToolCatalogForRole } = require('./toolRegistry');

function detectFreeProvider() {
  if (process.env.GROQ_API_KEY) {
    return {
      provider: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: process.env.GROQ_API_KEY.trim(),
      model: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim()
    };
  }
  if (process.env.GEMINI_API_KEY) {
    return {
      provider: 'gemini',
      apiKey: process.env.GEMINI_API_KEY.trim(),
      model: (process.env.GEMINI_MODEL || 'gemini-2.0-flash').trim()
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      provider: 'openrouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: process.env.OPENROUTER_API_KEY.trim(),
      model: (process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free').trim()
    };
  }
  if (process.env.AI_ENGINE_URL) {
    const base = process.env.AI_ENGINE_URL.replace(/\/+$/, '');
    return {
      provider: 'selfhosted',
      url: `${base}/v1/chat/completions`,
      apiKey: (process.env.AI_ENGINE_TOKEN || '').trim(),
      model: (process.env.AI_MODEL || 'qwen2.5:7b').trim()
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
  const compactTools = toolCatalog
    .map((t) => `- ${t.name}(${JSON.stringify(t.schema)}): ${t.description}`)
    .join('\n');

  return [
    'You are NX AI, the official Hotel Operations Assistant for NX Hotel (powered by NexisparkX).',
    `Current authenticated user role: ${role}.`,
    'You understand natural Indian Hindi, Hinglish, and English.',
    'Always reply in crisp, friendly Hinglish (Roman Hindi + English, NO pure Devanagari script).',
    'NEVER invent hotel numbers, revenue, guest names, room occupancy, or salaries.',
    'If the user asks for live hotel data or wants to open a page/filter, return JSON with "mode": "tool_calls" and up to 3 tools from this allowlist:',
    compactTools,
    'If the user is asking a general hospitality/software question or casual chat that needs no DB tool, return JSON with "mode": "reply".',
    'STRICT JSON OUTPUT FORMAT ONLY (no markdown, no extra text):',
    'Option A: {"mode":"tool_calls","tools":[{"name":"tool_name","args":{}}]}',
    'Option B: {"mode":"reply","replyText":"concise Hinglish reply","replySpoken":"short 1-sentence spoken Hinglish reply"}'
  ].join('\n');
}

async function callProviderJson(cfg, systemPrompt, userPrompt) {
  if (cfg.provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 320,
          responseMimeType: 'application/json'
        }
      }),
      signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return parseJsonLoose(text);
  }

  // OpenAI-compatible (Groq, OpenRouter, Self-Hosted vLLM/llama.cpp)
  const headers = {
    'Content-Type': 'application/json',
    ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
    ...(cfg.provider === 'openrouter' ? { 'HTTP-Referer': 'https://nxhotel.nexisparkx.com', 'X-Title': 'NX Hotel AI' } : {})
  };
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.1,
      max_tokens: 320,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    }),
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) throw new Error(`${cfg.provider} HTTP ${res.status}`);
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content || '';
  return parseJsonLoose(content);
}

/**
 * Ask the configured Free LLM to pick allowlisted backend tools or generate a Hinglish reply.
 */
async function planWithFreeLlm({ transcript, role, session }) {
  const cfg = detectFreeProvider();
  if (!cfg) return null;

  const catalog = getToolCatalogForRole(role);
  const allowedNames = new Set(catalog.map((t) => t.name));
  const systemPrompt = buildSystemPrompt(role, catalog);

  const ctxBits = [];
  if (session?.lastRoom?.roomNumber) ctxBits.push(`Last Room: ${session.lastRoom.roomNumber}`);
  if (session?.lastGuest?.fullName) ctxBits.push(`Last Guest: ${session.lastGuest.fullName}`);
  if (session?.lastDateRange?.label) ctxBits.push(`Last Date: ${session.lastDateRange.label}`);
  if (session?.lastPaymentMode) ctxBits.push(`Last Payment Mode: ${session.lastPaymentMode}`);

  const userPrompt = ctxBits.length > 0
    ? `Context: ${ctxBits.join(' | ')}\nUser: ${transcript}`
    : `User: ${transcript}`;

  try {
    const parsed = await callProviderJson(cfg, systemPrompt, userPrompt);
    if (parsed?.mode === 'tool_calls' && Array.isArray(parsed.tools)) {
      const validTools = parsed.tools
        .filter((t) => t && typeof t.name === 'string' && allowedNames.has(t.name))
        .slice(0, 3)
        .map((t) => ({ name: t.name, args: t.args && typeof t.args === 'object' ? t.args : {} }));
      if (validTools.length > 0) {
        return { mode: 'tool_calls', tools: validTools, provider: `${cfg.provider}:${cfg.model}` };
      }
    }
    if (parsed?.mode === 'reply' && parsed.replyText) {
      return {
        mode: 'reply',
        replyText: String(parsed.replyText).trim(),
        replySpoken: String(parsed.replySpoken || parsed.replyText).trim(),
        provider: `${cfg.provider}:${cfg.model}`
      };
    }
    return null;
  } catch (err) {
    console.warn(`[NX Free LLM:${cfg.provider}] fallback:`, err.message);
    return null;
  }
}

/**
 * Summarize verified tool results into natural Hinglish using the configured Free LLM.
 */
async function summarizeToolResultsWithFreeLlm({ transcript, toolResults }) {
  const cfg = detectFreeProvider();
  if (!cfg) return null;

  const compactData = toolResults.map((r) => ({ tool: r.toolName, ok: r.ok, data: r.data, error: r.error }));
  const sys =
    'You are NX AI for NX Hotel (NexisparkX). Summarize ONLY the verified JSON tool results below in crisp Hinglish (Roman Hindi + English, ₹ Indian formatting). Never invent numbers. Output strict JSON: {"replyText":"...","replySpoken":"short 1 sentence"}';
  const usr = `User asked: ${transcript}\nVerified Tool Results:\n${JSON.stringify(compactData).slice(0, 3500)}`;

  try {
    const out = await callProviderJson(cfg, sys, usr);
    if (out?.replyText) {
      return {
        replyText: String(out.replyText).trim(),
        replySpoken: String(out.replySpoken || out.replyText).trim(),
        provider: `${cfg.provider}:${cfg.model}`
      };
    }
    return null;
  } catch {
    return null;
  }
}

module.exports = {
  detectFreeProvider,
  planWithFreeLlm,
  summarizeToolResultsWithFreeLlm
};
