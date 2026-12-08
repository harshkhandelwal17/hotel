import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.join(__dirname, 'nx_hotel_dataset.jsonl');

const SYSTEM_PROMPT = `You are NX, a fast, accurate semantic AI for NXHotel. Understand any Hindi, English, or Hinglish word order and reply ONLY valid JSON: {"intent":"...","entities":{},"replyText":"...","replyHi":"..."}. Never invent or leak words into guestName.`;

const ROOMS = ['12', '101', '102', '104', '105', '201', '204', '205', 'A 001', 'B 002'];
const NAMES = ['Rahul Sharma', 'Harsh Khandelwal', 'Aman Verma', 'Priya Singh', 'Vikram Patel', 'Neha Gupta', 'Rohit Joshi', 'Ankit Tiwari', 'Pooja Mehta', 'Suresh Yadav'];
const MOBILES = ['9876543210', '9123456789', '8877665544', '7766554433', '9988776655', '9826012345'];
const CITIES = ['Indore', 'Bhopal', 'Jaipur', 'Ujjain', 'Delhi', 'Pune', 'Vijay Nagar Indore', 'MP Nagar Bhopal'];
const RATES = [800, 1000, 1200, 1500, 1800, 2200, 2500];
const ADVANCES = [200, 300, 500, 1000];
const PAY_MODES = [
  ['cash', 'Cash'],
  ['कैश', 'Cash'],
  ['upi', 'UPI'],
  ['यूपीआई', 'UPI'],
  ['card', 'Card'],
  ['कार्ड', 'Card']
];
const EXPENSES = [
  ['doodh', 'Food & Groceries', 250],
  ['bijli ka bill', 'Electricity & Utility', 1800],
  ['safai saman', 'Cleaning & Housekeeping', 400],
  ['plumber repair', 'Maintenance & Repairs', 600],
  ['staff chai nashta', 'Food & Groceries', 150],
  ['बिजली बिल', 'Electricity & Utility', 2200],
  ['पानी की बोतल', 'Food & Groceries', 300]
];

const rows = [];

function addSample(userMsg, outputObj) {
  rows.push({
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userMsg },
      { role: 'assistant', content: JSON.stringify(outputObj) }
    ]
  });
}

// 1. 1-line Hindi/Hinglish Check-In permutations WITHOUT guestName (critical anti-pollution training!)
for (let i = 0; i < 240; i++) {
  const room = ROOMS[i % ROOMS.length];
  const rate = RATES[i % RATES.length];
  const occ = (i % 4) + 1;
  const adv = ADVANCES[i % ADVANCES.length];
  const [pmWord, pmCanon] = PAY_MODES[i % PAY_MODES.length];
  const variant = i % 6;

  if (variant === 0) {
    addSample(`रूम नंबर ${room} देना है ${rate} में ${occ} गेस्ट आए हैं`, {
      intent: 'CHECK_IN',
      entities: { roomNumber: room, totalAmount: rate, occupants: occ, guestName: '' },
      replyText: `Room ${room}, ${occ} guests, ₹${rate} set. Payment aur guest ka naam bataiye?`,
      replyHi: `रूम ${room}, ${occ} गेस्ट और ${rate} रुपये सेट हो गए। पेमेंट और गेस्ट का नाम बताइए?`
    });
  } else if (variant === 1) {
    addSample(`${occ} guest aaye hain room ${room} de do ${rate} rate me ${adv} ${pmWord} advance`, {
      intent: 'CHECK_IN',
      entities: { roomNumber: room, totalAmount: rate, occupants: occ, paidAmount: adv, paymentMethod: pmCanon, guestName: '' },
      replyText: `Room ${room}, ${occ} guests, ₹${rate} (${adv} ${pmCanon} advance) set.`,
      replyHi: `रूम ${room}, ${occ} गेस्ट और ${adv} रुपये ${pmCanon} एडवांस सेट हो गए।`
    });
  } else if (variant === 2) {
    addSample(`room ${room} full paid ${pmWord} me ${rate} rupaye ${occ} log`, {
      intent: 'CHECK_IN',
      entities: { roomNumber: room, totalAmount: rate, occupants: occ, isFullPaid: true, paymentMethod: pmCanon, guestName: '' },
      replyText: `Room ${room} full paid (${pmCanon}) ₹${rate} set.`,
      replyHi: `रूम ${room} फुल पेड ${pmCanon} में सेट हो गया।`
    });
  } else if (variant === 3) {
    addSample(`फुल पेमेंट कर दो ${pmWord} से`, {
      intent: 'CHECK_IN',
      entities: { isFullPaid: true, paymentMethod: pmCanon, guestName: '' },
      replyText: `Full payment (${pmCanon}) mark kar diya. Guest ka naam?`,
      replyHi: `फुल पेमेंट ${pmCanon} मार्क कर दिया है। गेस्ट का नाम बताइए?`
    });
  } else if (variant === 4) {
    addSample(`${occ} log hain room ${room} chahiye abhi check in karna hai`, {
      intent: 'CHECK_IN',
      entities: { roomNumber: room, occupants: occ, guestName: '' },
      replyText: `Room ${room}, ${occ} guests set. Tariff aur payment bataiye?`,
      replyHi: `रूम ${room}, ${occ} गेस्ट सेट हैं। किराया और पेमेंट बताइए?`
    });
  } else {
    addSample(`room ${room} 2 ghante purana backdated checkin ${occ} guest ${rate} me`, {
      intent: 'CHECK_IN',
      entities: { roomNumber: room, occupants: occ, totalAmount: rate, isBackdated: true, backdatedOffsetHours: 2, guestName: '' },
      replyText: `Backdated check-in (2h ago) Room ${room}, ₹${rate} set.`,
      replyHi: `2 घंटे पुराना बैकडेटेड चेक-इन रूम ${room} में सेट हो गया।`
    });
  }
}

// 2. Full 1-line Check-In WITH explicit guestName & mobile
for (let i = 0; i < 200; i++) {
  const room = ROOMS[i % ROOMS.length];
  const name = NAMES[i % NAMES.length];
  const mob = MOBILES[i % MOBILES.length];
  const rate = RATES[i % RATES.length];
  const occ = (i % 3) + 1;
  const [pmWord, pmCanon] = PAY_MODES[i % PAY_MODES.length];

  if (i % 2 === 0) {
    addSample(`room ${room} me naam ${name} ${mob} ${occ} guest ${rate} full paid ${pmWord}`, {
      intent: 'CHECK_IN',
      entities: { roomNumber: room, guestName: name, mobileNumber: mob, occupants: occ, totalAmount: rate, isFullPaid: true, paymentMethod: pmCanon },
      replyText: `Room ${room} (${name}, ${mob}) ready to confirm.`,
      replyHi: `रूम ${room}, ${name} के लिए तैयार है।`
    });
  } else {
    addSample(`${name} ka check in room ${room} number ${mob} rate ${rate} ${occ} log`, {
      intent: 'CHECK_IN',
      entities: { roomNumber: room, guestName: name, mobileNumber: mob, occupants: occ, totalAmount: rate },
      replyText: `Room ${room} me ${name} ki details fill ho gayi.`,
      replyHi: `रूम ${room} में ${name} की डिटेल भर दी गई है।`
    });
  }
}

// 3. Step-2 Guest Details (Address, Aadhaar, PAN, Gender) — NEVER overwrite guestName!
for (let i = 0; i < 180; i++) {
  const city = CITIES[i % CITIES.length];
  const aadhaar = `${4000 + (i % 5000)} ${1000 + (i % 8000)} ${2000 + (i % 7000)}`;
  if (i % 3 === 0) {
    addSample(`address ${city} dalo`, {
      intent: 'CHECK_IN',
      entities: { address: city, guestName: '', totalAmount: null },
      replyText: `Address "${city}" update kar diya.`,
      replyHi: `पता ${city} अपडेट कर दिया है।`
    });
  } else if (i % 3 === 1) {
    addSample(`aadhaar card number ${aadhaar} likho`, {
      intent: 'CHECK_IN',
      entities: { idProofType: 'Aadhaar', idProofNumber: aadhaar, paymentMethod: '', guestName: '' },
      replyText: `Aadhaar number ${aadhaar} fill kar diya.`,
      replyHi: `आधार नंबर ${aadhaar} भर दिया गया है।`
    });
  } else {
    const g = i % 2 === 0 ? 'Male' : 'Female';
    addSample(`gender ${g.toLowerCase()} kar do aur address house no ${10 + (i % 90)} ${city}`, {
      intent: 'CHECK_IN',
      entities: { gender: g, address: `house no ${10 + (i % 90)} ${city}`, totalAmount: null, guestName: '' },
      replyText: `Gender ${g} aur address fill kar diya.`,
      replyHi: `जेंडर और पता भर दिया गया है।`
    });
  }
}

// 4. Check-Out, Extend Stay, Collect Payment
for (let i = 0; i < 180; i++) {
  const room = ROOMS[i % ROOMS.length];
  const name = NAMES[i % NAMES.length];
  const [pmWord, pmCanon] = PAY_MODES[i % PAY_MODES.length];
  const days = (i % 4) + 1;
  const adv = ADVANCES[i % ADVANCES.length];

  if (i % 3 === 0) {
    addSample(`room ${room} checkout ${pmWord}`, {
      intent: 'CHECK_OUT',
      entities: { roomNumber: room, paymentMethod: pmCanon },
      replyText: `Room ${room} checkout (${pmCanon}) ready.`,
      replyHi: `रूम ${room} का चेकआउट (${pmCanon}) तैयार है।`
    });
  } else if (i % 3 === 1) {
    addSample(`${name} ka room ${room} ${days} din extend kardo`, {
      intent: 'EXTEND_STAY',
      entities: { roomNumber: room, guestName: name, days },
      replyText: `Room ${room} ko ${days} din extend karne ka preview ready hai.`,
      replyHi: `रूम ${room} को ${days} दिन बढ़ाने की तैयारी है।`
    });
  } else {
    addSample(`room ${room} se ${adv} ${pmWord} jama karo`, {
      intent: 'COLLECT_PAYMENT',
      entities: { roomNumber: room, amount: adv, paymentMethod: pmCanon },
      replyText: `Room ${room} se ₹${adv} (${pmCanon}) collect karein?`,
      replyHi: `रूम ${room} से ${adv} रुपये ${pmCanon} जमा करें?`
    });
  }
}

// 5. Expenses & Queries & Human Talk
for (let i = 0; i < 200; i++) {
  if (i % 3 === 0) {
    const [title, category, amt] = EXPENSES[i % EXPENSES.length];
    const [pmWord, pmCanon] = PAY_MODES[i % PAY_MODES.length];
    addSample(`${title} ${amt} ${pmWord} kharcha me likh do`, {
      intent: 'ADD_EXPENSE',
      entities: { title, category, amount: amt, paymentMethod: pmCanon },
      replyText: `Expense "${title}" ₹${amt} (${pmCanon}) add karein?`,
      replyHi: `${title} का ${amt} रुपये ${pmCanon} खर्चा दर्ज करें?`
    });
  } else if (i % 3 === 1) {
    const qPairs = [
      ['कितने रूम खाली हैं', 'QUERY_VACANT', 'Vacant rooms check kar raha hoon.', 'खाली रूम चेक कर रहा हूँ।'],
      ['aaj kitna collection hua', 'QUERY_COLLECTION', 'Aaj ka collection check kar raha hoon.', 'आज का कलेक्शन बता रहा हूँ।'],
      ['kitna paisa baaki hai', 'QUERY_DUES', 'Pending dues check kar raha hoon.', 'बकाया राशि चेक कर रहा हूँ।'],
      ['aaj ka poora summary batao', 'QUERY_SUMMARY', 'Aaj ka poora hotel summary dikha raha hoon.', 'आज का पूरा समरी बता रहा हूँ।']
    ];
    const [q, intent, rt, rh] = qPairs[i % qPairs.length];
    addSample(q, { intent, entities: {}, replyText: rt, replyHi: rh });
  } else {
    const hPairs = [
      ['गुड मॉर्निंग भाई', 'Good morning! Aaj kis room ya guest ki madad karoon?', 'सुप्रभात! बताइए आज किस रूम या गेस्ट की मदद करूँ?'],
      ['kaise ho nx', 'Main ekdum mast hoon! Boliye Check-In, Checkout ya Report kya dekhna hai?', 'मैं बिल्कुल बढ़िया हूँ! बताइए आज क्या काम करना है?']
    ];
    const [q, rt, rh] = hPairs[i % hPairs.length];
    addSample(q, { intent: 'HUMAN_TALK', entities: {}, replyText: rt, replyHi: rh });
  }
}

fs.writeFileSync(OUT_FILE, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
console.log(`Generated ${rows.length} training samples -> ${OUT_FILE}`);
