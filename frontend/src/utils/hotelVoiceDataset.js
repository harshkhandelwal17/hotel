/**
 * Open-Source Indian & International Hotel Hospitality Training Corpus
 * (Hindi Devanagari + Hinglish + English + Full Software Tab Knowledge + Hospitality Glossary).
 *
 * Pre-trains our 100% in-house Unigram + Bi-gram Naive-Bayes model in <2ms on Day 1,
 * and every hotel's MongoDB VoiceAgentMemory auto-trains & upgrades on top of this daily
 * from live room categories, menu items, staff usage, and open-source vocabulary.
 */

export const HOTEL_VOICE_CORPUS = {
  CHECK_IN: [
    'room check in karo', 'naya check in karna hai', 'guest aaya hai room dena hai',
    'kamra allot karo', 'room book karo walk in', 'entry karo room ki',
    'nai entry dal do', 'kamra de do guest ko', 'check in kar do',
    'new guest check in', 'allot room for guest', 'walk in entry',
    'early check in karna hai', 'couple room chahiye', 'group check in karna hai',
    'corporate guest check in', 'guest ki entry lagao', 'room assign karo',
    'रूम चेक इन करो', 'कमरा देना है गेस्ट को', 'नई एंट्री करो',
    'रूम बुक कर दो', 'गेस्ट आया है चेक इन करना है', 'कमरा अलॉट कर दो',
    'चेकइन कर दो', 'चेकिंग करना है', 'वॉक इन एंट्री करो', 'नया गेस्ट आया है'
  ],
  CHECK_OUT: [
    'room check out karo', 'kamra khali kar do', 'room khali karwa de',
    'guest ja raha hai bill final karo', 'check out kar do cash se', 'check out upi payment',
    'kamra chhod rahe hain', 'departure process karo', 'final bill settle check out',
    'guest nikal raha hai', 'room free kar do', 'late checkout process karo',
    'early checkout karna hai', 'final invoice banao checkout', 'bill close karo',
    'रूम चेक आउट करो', 'कमरा खाली कर दो', 'कमरा खाली करवा दो',
    'गेस्ट जा रहे हैं चेक आउट करो', 'बिल फाइनल करके चेक आउट करो',
    'चेकआउट कर दो कैश से', 'कमरा छोड़ रहे हैं', 'डिपार्चर करो'
  ],
  EXTEND_STAY: [
    'room extend karo', 'ek din aur badha do', 'stay badha do',
    'guest kal bhi rukega', 'do din extend kar do', 'checkout date badhao',
    'aur rukna hai guest ko', 'extend stay by one day', 'increase stay duration',
    'hold room for one more night', 'overstay extend karo', 'tarikh badha do',
    'रूम एक दिन बढ़ा दो', 'स्टे एक्सटेंड करो', 'कल भी रुकेंगे दिन बढ़ाओ',
    'दो दिन और बढ़ा दो', 'चेकआउट डेट बढ़ा दो', 'एक रात और रुकना है'
  ],
  COLLECT_PAYMENT: [
    'payment jama karo', 'advance jama kar do', 'cash receive karo',
    'upi aaya hai jama karo', 'paise jama kar do room me', 'balance receive karo',
    'add payment to room', 'collect cash from room', 'record upi payment',
    'part payment receive karo', 'khata jama karo', 'dues clear karo',
    'पेमेंट जमा करो', 'रुपये जमा कर दो', 'एडवांस आया है जमा करो',
    'कैश मिला है एंट्री करो', 'यूपीआई पेमेंट जमा करो', 'बकाया जमा करो'
  ],
  QUERY_VACANT: [
    'kitne room khali hain', 'kaun sa kamra khali hai', 'khali room batao',
    'vacant rooms list', 'available rooms dikhao', 'free rooms kitne hain',
    'koi room khali hai kya', 'availability batao', 'ready to sell rooms',
    'कितने रूम खाली हैं', 'कौन सा कमरा खाली है', 'खाली कमरे बताओ',
    'अभी कितने कमरे खाली हैं', 'रूम अवेलेबिलिटी बताओ'
  ],
  QUERY_OCCUPIED: [
    'kitne room bhare hain', 'occupancy kitni hai', 'aaj ki occupancy batao',
    'kitne guest ruke hain', 'in house guests kitne hain', 'occupied rooms batao',
    'hotel kitna bhara hai', 'total active stays kitne hain', 'occupancy rate kya hai',
    'कितने रूम भरे हैं', 'आज की ऑक्यूपेंसी कितनी है', 'कितने गेस्ट रुके हैं',
    'होटल कितना भरा हुआ है', 'इन हाउस गेस्ट बताओ'
  ],
  QUERY_OVERDUE: [
    'overdue checkouts batao', 'kis room ka time nikal gaya', 'aaj kaun jaane wala hai',
    'today departures list', 'expected checkouts today', 'late checkout kaun hai',
    'kiska checkout due hai', 'aaj kitne checkout hain', 'departure list batao',
    'आज कौन जाने वाला है', 'किसका चेकआउट टाइम निकल गया', 'ओवरड्यू रूम बताओ',
    'आज कितने चेकआउट हैं', 'आज के डिपार्चर बताओ'
  ],
  QUERY_COLLECTION: [
    'aaj ka collection kitna hua', 'drawer me kitna cash hai', 'aaj ki kamai batao',
    'aaj ka galla batao', 'kitna cash aaya aaj', 'aaj ka hisab kitna hai',
    'today cash and upi collection', 'drawer cash balance', 'total revenue today',
    'kitna upi aaya aaj', 'today payment summary', 'net cash in hand',
    'आज का कलेक्शन कितना हुआ', 'गल्ले में कितना कैश है', 'ड्रॉअर में कितना पैसा है',
    'आज की कमाई बताओ', 'आज का हिसाब बताओ', 'आज कितना यूपीआई आया'
  ],
  QUERY_EXPENSES: [
    'aaj ka kharcha kitna hua', 'today expenses batao', 'total kharcha kitna hai',
    'aaj ke kharche dikhao', 'cash expense kitna hua', 'expense summary batao',
    'petty cash kharcha', 'hotel kharcha kitna hua', 'daily expense report',
    'आज का खर्चा कितना हुआ', 'आज के खर्चे बताओ', 'कुल खर्चा कितना है',
    'एक्सपेंस बताओ', 'आज कितना पैसा खर्च हुआ'
  ],
  QUERY_DUES: [
    'pending dues batao', 'kiska paisa baki hai', 'kitna bakaya hai',
    'unpaid balance dikhao', 'kin guest ka payment baki hai', 'dues list batao',
    'outstanding balance kitna hai', 'khata me kitna baki hai', 'receivables batao',
    'किसका पैसा बाकी है', 'बकाया बताओ', 'कितना बकाया है',
    'किस किस का पेमेंट बाकी है', 'उधार कितना बाकी है'
  ],
  QUERY_ARRIVALS: [
    'aaj ke arrivals kaun hain', 'aaj ki booking batao', 'kaun aane wala hai aaj',
    'today reservations list', 'expected arrivals today', 'aaj kitni booking hai',
    'upcoming reservations batao', 'advance booking kitni hai', 'aaj kaun check in karega',
    'आज की बुकिंग बताओ', 'आज कौन आने वाला है', 'आज के अराइवल बताओ',
    'रिजर्वेशन लिस्ट बताओ', 'आज कितनी बुकिंग हैं'
  ],
  QUERY_RESTAURANT: [
    'restaurant ki sale kitni hui', 'aaj ka food bill kitna hua', 'pos sales today',
    'kitchen orders kitne aaye', 'restaurant collection batao', 'aaj khane ki kamai',
    'room service orders kitne hain', 'kot sales batao', 'dine in sales today',
    'रेस्टोरेंट की सेल कितनी हुई', 'आज खाने की कमाई बताओ', 'किचन के कितने ऑर्डर हैं',
    'रूम सर्विस बिल कितना हुआ', 'पीओएस सेल बताओ'
  ],
  QUERY_LAUNDRY: [
    'laundry status batao', 'dhobi ke paas kitne kapde hain', 'pending laundry kitni hai',
    'linen kitna bheja hai', 'laundry orders dikhao', 'laundry ka hisab batao',
    'लॉन्ड्री स्टेटस बताओ', 'धोबी के पास कितने कपड़े हैं', 'लॉन्ड्री में क्या पेंडिंग है',
    'चादर तौलिया कितने भेजे हैं'
  ],
  QUERY_GUEST: [
    'guest record batao', 'guest history dhundo', 'customer detail batao',
    'kya ye guest pehle aaya hai', 'guest directory search', 'is number ka guest kaun hai',
    'पुराना गेस्ट ढूंढो', 'गेस्ट की हिस्ट्री बताओ', 'कस्टमर रिकॉर्ड दिखाओ'
  ],
  QUERY_OTA: [
    'ota sync status batao', 'makemytrip connected hai kya', 'booking com sync status',
    'goibibo channel status', 'ota channels kitne active hain', 'online booking sync status',
    'ओटीए सिंक स्टेटस बताओ', 'ऑनलाइन बुकिंग चैनल स्टेटस'
  ],
  QUERY_SUMMARY: [
    'aaj ka poora summary batao', 'hotel ka haal batao', 'overall dashboard report',
    'sab kuch batao aaj ka', 'full hotel status', 'morning briefing do',
    'aaj ka overview batao', 'business update do', 'today hotel report',
    'आज की पूरी रिपोर्ट बताओ', 'होटल का पूरा हाल बताओ', 'आज का ओवरव्यू बताओ',
    'सब कुछ बताओ आज का', 'डैशबोर्ड समरी बताओ'
  ],
  QUERY_ROOM: [
    'room me kaun hai', 'kamre me kaun ruka hai', 'room ka status batao',
    'room ka bill kitna hai', 'who is in room', 'check room status',
    'room ka rate kya hai', 'room tariff kitna hai',
    'रूम में कौन है', 'कमरे में कौन रुका है', 'रूम का बिल कितना है',
    'रूम का स्टेटस बताओ', 'रूम का किराया कितना है'
  ],
  NAVIGATE: [
    'dashboard kholo', 'reservations dikhao', 'restaurant pos kholo',
    'daily register kholo', 'rooms view dikhao', 'payments page kholo',
    'active stays dikhao', 'laundry page kholo', 'guest directory kholo',
    'ota sync kholo', 'reports kholo', 'staff management kholo',
    'manage rooms kholo', 'properties kholo', 'daybook dikhao',
    'डैशबोर्ड खोलो', 'रिजर्वेशन दिखाओ', 'रेस्टोरेंट खोलो', 'रजिस्टर खोलो',
    'लॉन्ड्री खोलो', 'गेस्ट डायरेक्टरी खोलो', 'रिपोर्ट्स खोलो', 'स्टाफ पेज खोलो',
    'ओटीए पेज खोलो', 'पेमेंट्स दिखाओ'
  ]
};

/**
 * Built-in Open-Source Hospitality & Hotel PMS Knowledge Base (Zero paid APIs!)
 * Answers human hospitality & software workflow questions cleanly in Hindi & English.
 */
export const HOSPITALITY_KNOWLEDGE = [
  {
    keywords: ['adr', 'average daily rate'],
    hi: 'ADR का मतलब Average Daily Rate होता है — यानी आज बिके हुए रूम से औसतन प्रति रूम कितनी कमाई हुई।',
    en: 'ADR stands for Average Daily Rate: total room revenue divided by number of occupied rooms.'
  },
  {
    keywords: ['revpar', 'revenue per available'],
    hi: 'RevPAR का मतलब Revenue Per Available Room होता है — कुल रूम रेवेन्यू को होटल के कुल रूम से भाग देकर निकाला जाता है।',
    en: 'RevPAR is Revenue Per Available Room: total room revenue divided by total available rooms.'
  },
  {
    keywords: ['kot', 'kitchen order ticket'],
    hi: 'KOT का मतलब Kitchen Order Ticket होता है — Restaurant POS से ऑर्डर डालते ही किचन के लिए KOT प्रिंट होता है।',
    en: 'KOT stands for Kitchen Order Ticket — generated from Restaurant POS to send food orders to the kitchen.'
  },
  {
    keywords: ['gst', 'tax slab', 'sac code', 'hsn'],
    hi: 'होटल रूम टैरिफ ₹1000 से ₹7500 तक 12% GST (6% CGST + 6% SGST) और ₹7500 से ऊपर 18% GST लगता है। रेस्टोरेंट फूड पर सामान्यतः 5% GST लगता है।',
    en: 'Indian hotel room GST is 12% for tariffs ₹1,001–₹7,500 and 18% above ₹7,500. Standard non-AC/hotel restaurant GST is 5%.'
  },
  {
    keywords: ['ota', 'ical', 'channel manager', 'makemytrip', 'goibibo', 'booking.com'],
    hi: 'OTA (MakeMyTrip, Goibibo, Booking.com, Agoda) को आप OTA Sync टैब से iCal लिंक या ईमेल के ज़रिए जोड़ सकते हैं ताकि ऑनलाइन बुकिंग अपने आप रिजर्वेशन में आ जाएं।',
    en: 'Connect MakeMyTrip, Goibibo, Booking.com, or Agoda in the OTA Sync tab via iCal URLs so online bookings auto-sync into Reservations.'
  },
  {
    keywords: ['aadhaar qr', 'qr scan', 'id scan', 'scanner'],
    hi: 'Check-In पेज पर Scan Aadhaar QR से आप आधार कार्ड का QR कोड बिना इंटरनेट के तुरंत स्कैन कर सकते हैं — नाम, पता और जेंडर अपने आप भर जाता है।',
    en: 'Use Scan Aadhaar QR on the Check-In page for instant offline decoding of guest name, address, and DOB.'
  },
  {
    keywords: ['early checkout', 'late checkout', 'overstay'],
    hi: 'Early या Late Check-Out करने के लिए बस बोलें "Room 104 checkout cash" या Active Stays पेज से Checkout बटन दबाएं।',
    en: 'For Early or Late Check-Out, just say "Room 104 checkout cash" or use the Active Stays tab.'
  },
  {
    keywords: ['khata', 'credit', 'udhar', 'udhaar', 'ledger'],
    hi: 'अगर गेस्ट बाद में पेमेंट देगा तो Payment Mode में Khata चुनें — वह अपने आप Pending Dues और Guest Ledger में जुड़ जाएगा।',
    en: 'Select Khata as the payment mode for credit stays — balances are tracked automatically in Pending Dues and Guest Ledger.'
  },
  {
    keywords: ['kya kar sakte ho', 'what can you do', 'help', 'madad', 'features', 'guide'],
    hi: 'मैं आपका पूरा होटल संभाल सकता हूँ: वॉइस से Check-In, Check-Out, Stay Extend, Payment जमा करना, खाली/भरे रूम, आज का कलेक्शन, खर्चा, बकाया, अराइवल, रेस्टोरेंट सेल, लॉन्ड्री, गेस्ट हिस्ट्री और कोई भी टैब खोलना!',
    en: 'I can handle your entire hotel by voice: Check-In, Check-Out, Extend Stay, Collect Payments, Vacant/Occupied Rooms, Collection, Expenses, Dues, Arrivals, Restaurant POS, Laundry, Guest lookup, and opening any tab!'
  }
];

const CORPUS_STOP_WORDS = new Set([
  'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'me', 'mein', 'se', 'par', 'pe',
  'the', 'a', 'an', 'is', 'are', 'to', 'of', 'in', 'for', 'please', 'bhai',
  'bro', 'sir', 'ji', 'karo', 'kar', 'do', 'de', 'dena', 'karna', 'kardo',
  'है', 'हैं', 'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'करो', 'कर', 'दो', 'दे'
]);

export function extractTokensAndBigrams(cleanLower) {
  const tokens = String(cleanLower || '')
    .replace(/\b\d+\b/g, ' ')
    .replace(/[^a-z\u0900-\u097F\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !CORPUS_STOP_WORDS.has(t));

  const bigrams = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return { tokens, bigrams };
}

/**
 * Compile base Unigram + Bi-gram Naive-Bayes brain once in memory (<2ms)
 */
let _baseBrainCache = null;

export function getBaseHotelBrain() {
  if (_baseBrainCache) return _baseBrainCache;
  const tokenWeights = {};
  const intentCounts = {};
  const phrases = [];

  for (const [intent, samples] of Object.entries(HOTEL_VOICE_CORPUS)) {
    intentCounts[intent] = samples.length;
    for (const sample of samples) {
      const clean = sample.trim().toLowerCase();
      phrases.push({ phrase: clean, intent, hits: 1 });
      const { tokens, bigrams } = extractTokensAndBigrams(clean);

      for (const tok of tokens) {
        if (!tokenWeights[tok]) tokenWeights[tok] = {};
        tokenWeights[tok][intent] = (tokenWeights[tok][intent] || 0) + 1;
      }
      // Bi-grams carry 2x weight so phrase context ("khali room" vs "aaj kharcha") beats isolated words!
      for (const bg of bigrams) {
        if (!tokenWeights[bg]) tokenWeights[bg] = {};
        tokenWeights[bg][intent] = (tokenWeights[bg][intent] || 0) + 2;
      }
    }
  }

  _baseBrainCache = { phrases, tokenWeights, intentCounts };
  return _baseBrainCache;
}
