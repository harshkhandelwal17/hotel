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

const { selectRelevantToolsForQuery } = require('./toolRegistry');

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
    '- Talk like a real, helpful, sharp Indian hotel manager — natural, warm, polite, confident Hinglish (Roman Latin script A-Z ONLY, NEVER Devanagari/Hindi Unicode script!).',
    '- ALL guest names, cities, addresses, and outputs MUST be in clean English/Roman Hinglish (e.g. "Rahul Sharma", "Priya Verma", "Indore").',
    '- Keep replySpoken crisp and natural (1-2 clear sentences) so voice sounds smooth and human.',
    '- When the user says "band karo / close karo / bahar jao / back jao / wapas jao", call close_or_back(mode:"close" or "back").',
    '- NEVER say "I did not understand" or "please repeat" unless truly impossible; instead reason from context or ask 1 short focused question.',
    '- NEVER invent hotel numbers, revenue, guest names, occupancy, or salaries — ALWAYS call a tool for live hotel data!',
    '',
    'COMPLETE NX HOTEL SOFTWARE KNOWLEDGE (use this when user asks "how-to", where is any feature, or how a workflow works):',
    '- Dashboard (/dashboard): Occupancy %, today check-ins/checkouts, overdue checkouts, pending dues, expected arrivals.',
    '- Check-In (/checkin): Step 1 (Walk-in / Multi-room Group Booking / Backdated / Morning 10 AM Checkout, Floor & Room Type filter, Broker/Auto Commission, GST Slab 0/5/12/18%, Cash/UPI/Card/Khata/Mixed Split payment) -> Step 2 (Guest Details, Aadhaar Secure QR auto-scan, Live Camera ID Scanner, Crop/Rotate Enhancer, WhatsApp ID Inbox sync, Foreign Guest Passport/Visa/FRRO Form-C) -> Post check-in 1-click GRC Print & WhatsApp Welcome.',
    '- Stays & Checkouts (/checkouts): Active & Past Checked-Out stays, Stay Folio, Add Extra Charges, Extend Stay, Shift Room, Record Split/Partial Payment, GST/Non-GST 58mm/80mm/A4 Invoice Print, GRC Reprint.',
    '- Rooms (/rooms): Live Room Matrix, floor filters, Vacant/Occupied/Maintenance/Clean/Dirty status toggle.',
    '- Reservations (/reservations): Advance bookings, Expected Arrivals, Confirm/Cancel, 1-click Convert Reservation to Check-In.',
    '- Guests (/guests & /guests/:id): Guest Directory search, Returning Guest Profile, Past Stay History + GRC/Invoice print, Khata & Advance Passbook, FRRO Form-C submit status.',
    '- Payments (/payments): Payment receipts ledger filtered by Cash/UPI/Card/Khata/Date.',
    '- Restaurant & POS (/pos): Fast POS with dish codes (#101 etc.), Veg filter, Dynamic Food Categories, Excel(.xlsx)/CSV Bulk Menu Upload, Running Table KOTs, Room Folio Post, Counter Cash/UPI/Card/Split billing, Persistent GST %, Thermal receipt.',
    '- Banquet & Conference Hall (/banquet): Halls/Lawns/Conference Room master (capacity, Full-Day/Half-Day/Hourly rent), Catering Per-Plate & DJ/Decor/AV Add-On Packages, Double-booking conflict check, Morning/Evening/Full-Day calendar grid, Mixed payments, Quotation & GST Tax Invoice.',
    '- Laundry (/laundry): Dhobi dispatch, Pending & Returned batches, Linen stock & discrepancy tracking.',
    '- Daily Register / Rokad Bahi (/register): Cash drawer opening/closing, shift handover, cash vs online vs expenses reconciliation.',
    '- OTA Sync (/ota-sync): MakeMyTrip, Goibibo, Booking.com iCal channel links, Manual Sync Now, sync history.',
    '- Financial Reports & Payroll (/admin/reports): Transactions, Expenses, GST / GSTR-1 CA CSV Export, P&L statement, Staff Attendance & Pro-rata Salary slips, Restaurant & Laundry reports, Brokers summary.',
    '- Property Setup (/admin/hostels, /admin/rooms, /admin/staff): GSTIN, FSSAI, UPI QR config, WhatsApp connection, Single/Bulk Room creation & Fixed/Flexible room pricing, Staff accounts.',
    '- Police Report & FRRO Modal (top navbar): Daily/date-range Indian Police Verification & Foreigner Form-C register + export.',
    '',
    'AVAILABLE SECURE BACKEND TOOLS (for live DB data & UI navigation):',
    compactTools,
    '',
    'SUPPORTED OPERATIONAL WRITE ACTIONS (use mode:"action" when user asks to DO/CREATE/CHANGE/SEND any of these):',
    '- CHECK_IN: { roomNumber, guestName, guest2Name, mobileNumber, occupants, durationDays, totalAmount, paidAmount, paymentMethod, isFullPaid, address }',
    '- CHECK_OUT: { roomNumber, guestName, paymentMethod }',
    '- EXTEND_STAY: { roomNumber, guestName, durationDays, extensionPayment, paymentMethod }',
    '- COLLECT_PAYMENT: { roomNumber, guestName, amount, paymentMethod }',
    '- ADD_EXPENSE: { title, amount, paymentMethod, category }',
    '- CREATE_RESERVATION: { guestName, mobileNumber, roomNumber, checkInDate, durationDays, advanceAmount, paymentMethod }',
    '- RESERVATION_ACTION: { guestName, roomNumber, subAction: "checkin"|"cancel" }',
    '- SHIFT_ROOM: { fromRoomNumber, toRoomNumber, guestName }',
    '- ROOM_MAINTENANCE: { roomNumber, reason }',
    '- ROOM_ACTIVATE: { roomNumber }',
    '- ROOM_HOUSEKEEPING: { roomNumber, housekeepingStatus: "Clean"|"Dirty"|"In Progress" }',
    '- STAFF_MARK_ATTENDANCE: { staffName, status: "P"|"HD"|"L"|"WO" }',
    '- POS_ORDER: { roomNumber, guestName, rawOrderText, paymentMethod }',
    '- LAUNDRY_DISPATCH: { vendorName, items: [{ itemName, sentCount }] }',
    '- SHARE_BILL: { roomNumber, guestName }',
    '- SEND_REMINDER: { roomNumber, guestName, isBulk }',
    '',
    'STRICT JSON OUTPUT ONLY (choose exactly ONE mode):',
    '1) Live DB query or UI navigation: {"mode":"tool_calls","tools":[{"name":"tool_name","args":{}}]}',
    '2) Front-desk write command: {"mode":"action","intent":"<ONE OF THE 16 WRITE ACTIONS ABOVE>","entities":{...}}',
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
          signal: AbortSignal.timeout(7000)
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
        signal: AbortSignal.timeout(7500)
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

  const catalog = selectRelevantToolsForQuery(role, transcript);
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

    const ALLOWED_LLM_ACTION_INTENTS = new Set([
      'CHECK_IN', 'CHECK_OUT', 'EXTEND_STAY', 'COLLECT_PAYMENT', 'ADD_EXPENSE',
      'CREATE_RESERVATION', 'RESERVATION_ACTION', 'SHIFT_ROOM', 'ROOM_MAINTENANCE',
      'ROOM_ACTIVATE', 'ROOM_HOUSEKEEPING', 'STAFF_MARK_ATTENDANCE', 'POS_ORDER',
      'LAUNDRY_DISPATCH', 'SHARE_BILL', 'SEND_REMINDER'
    ]);
    if (
      parsed?.mode === 'action' &&
      ALLOWED_LLM_ACTION_INTENTS.has(parsed.intent)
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
    'Transcribe this Indian hotel front-desk voice command accurately.',
    'CRITICAL RULE: STRICTLY output ONLY English / Roman Latin characters (A-Z, a-z, 0-9, spaces, punctuation). NEVER output Devanagari or any Hindi Unicode script!',
    'Transliterate EVERY Hindi name, address, or sentence into crisp Hinglish/English spelling (e.g. "Rahul Sharma", "Priya Verma", "Room 104 check out cash", "Aaj kitna collection hua", "1 guest room 12 1000 me").',
    `Spoken language hint: ${language}. Output ONLY the spoken words (empty string if silent/noise).`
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
