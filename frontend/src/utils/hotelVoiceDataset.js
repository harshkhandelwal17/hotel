/**
 * Built-in Open Indian Hotel Reception Training Corpus (Hindi Devanagari + Hinglish + English).
 * Pre-trains the in-house Naive-Bayes intent classifier so Day-1 accuracy is high,
 * and every hotel's MongoDB VoiceAgentMemory continuously upgrades on top of this base model daily.
 */

export const HOTEL_VOICE_CORPUS = {
  CHECK_IN: [
    'room check in karo',
    'naya check in karna hai',
    'guest aaya hai room dena hai',
    'kamra allot karo',
    'room book karo walk in',
    'entry karo room ki',
    'nai entry dal do',
    'kamra de do guest ko',
    'check in kar do',
    'new guest check in',
    'allot room for guest',
    'walk in entry',
    'रूम चेक इन करो',
    'कमरा देना है गेस्ट को',
    'नई एंट्री करो',
    'रूम बुक कर दो',
    'गेस्ट आया है चेक इन करना है',
    'कमरा अलॉट कर दो',
    'चेकइन कर दो'
  ],
  CHECK_OUT: [
    'room check out karo',
    'kamra khali kar do',
    'room khali karwa de',
    'guest ja raha hai bill final karo',
    'check out kar do cash se',
    'check out upi payment',
    'kamra chhod rahe hain',
    'departure process karo',
    'final bill settle check out',
    'guest nikal raha hai',
    'room free kar do',
    'रूम चेक आउट करो',
    'कमरा खाली कर दो',
    'कमरा खाली करवा दो',
    'गेस्ट जा रहे हैं चेक आउट करो',
    'बिल फाइनल करके चेक आउट करो',
    'चेकआउट कर दो कैश से',
    'कमरा छोड़ रहे हैं'
  ],
  EXTEND_STAY: [
    'room extend karo',
    'ek din aur badha do',
    'stay badha do',
    'guest kal bhi rukega',
    'do din extend kar do',
    'checkout date badhao',
    'aur rukna hai guest ko',
    'extend stay by one day',
    'increase stay duration',
    'रूम एक दिन बढ़ा दो',
    'स्टे एक्सटेंड करो',
    'कल भी रुकेंगे दिन बढ़ाओ',
    'दो दिन और बढ़ा दो',
    'चेकआउट डेट बढ़ा दो'
  ],
  COLLECT_PAYMENT: [
    'payment jama karo',
    'advance jama kar do',
    'cash receive karo',
    'upi aaya hai jama karo',
    'paise jama kar do room me',
    'balance receive karo',
    'add payment to room',
    'collect cash from room',
    'record upi payment',
    'पेमेंट जमा करो',
    'रुपये जमा कर दो',
    'एडवांस आया है जमा करो',
    'कैश मिला है एंट्री करो',
    'यूपीआई पेमेंट जमा करो'
  ],
  QUERY_VACANT: [
    'kitne room khali hain',
    'kaun sa kamra khali hai',
    'khali room batao',
    'vacant rooms list',
    'available rooms dikhao',
    'free rooms kitne hain',
    'koi room khali hai kya',
    'कितने रूम खाली हैं',
    'कौन सा कमरा खाली है',
    'खाली कमरे बताओ',
    'अभी कितने कमरे खाली हैं'
  ],
  QUERY_COLLECTION: [
    'aaj ka collection kitna hua',
    'drawer me kitna cash hai',
    'aaj ki kamai batao',
    'aaj ka galla batao',
    'kitna cash aaya aaj',
    'aaj ka hisab kitna hai',
    'today cash and upi collection',
    'drawer cash balance',
    'total revenue today',
    'आज का कलेक्शन कितना हुआ',
    'गल्ले में कितना कैश है',
    'ड्रॉअर में कितना पैसा है',
    'आज की कमाई बताओ',
    'आज का हिसाब बताओ'
  ],
  QUERY_DUES: [
    'pending dues batao',
    'kiska paisa baki hai',
    'kitna bakaya hai',
    'unpaid balance dikhao',
    'kin guest ka payment baki hai',
    'dues list batao',
    'किसका पैसा बाकी है',
    'बकाया बताओ',
    'कितना बकाया है',
    'किस किस का पेमेंट बाकी है'
  ],
  QUERY_ARRIVALS: [
    'aaj ke arrivals kaun hain',
    'aaj ki booking batao',
    'kaun aane wala hai aaj',
    'today reservations list',
    'expected arrivals today',
    'aaj kitni booking hai',
    'आज की बुकिंग बताओ',
    'आज कौन आने वाला है',
    'आज के अराइवल बताओ',
    'रिजर्वेशन लिस्ट बताओ'
  ],
  QUERY_ROOM: [
    'room me kaun hai',
    'kamre me kaun ruka hai',
    'room ka status batao',
    'room ka bill kitna hai',
    'who is in room',
    'check room status',
    'रूम में कौन है',
    'कमरे में कौन रुका है',
    'रूम का बिल कितना है',
    'रूम का स्टेटस बताओ'
  ],
  NAVIGATE: [
    'dashboard kholo',
    'reservations dikhao',
    'restaurant pos kholo',
    'daily register kholo',
    'rooms view dikhao',
    'payments page kholo',
    'active stays dikhao',
    'डैशबोर्ड खोलो',
    'रिजर्वेशन दिखाओ',
    'रेस्टोरेंट खोलो',
    'रजिस्टर खोलो'
  ]
};

const CORPUS_STOP_WORDS = new Set([
  'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'me', 'mein', 'se', 'par', 'pe',
  'the', 'a', 'an', 'is', 'are', 'to', 'of', 'in', 'for', 'please', 'bhai',
  'bro', 'sir', 'ji', 'karo', 'kar', 'do', 'de', 'dena', 'karna', 'kardo',
  'है', 'हैं', 'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'करो', 'कर', 'दो', 'दे'
]);

/**
 * Compile base Naive-Bayes token weights once in memory (<1ms)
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
      const tokens = clean
        .replace(/\b\d+\b/g, ' ')
        .replace(/[^a-z\u0900-\u097F\s]/g, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !CORPUS_STOP_WORDS.has(t));

      for (const tok of tokens) {
        if (!tokenWeights[tok]) tokenWeights[tok] = {};
        tokenWeights[tok][intent] = (tokenWeights[tok][intent] || 0) + 1;
      }
    }
  }

  _baseBrainCache = { phrases, tokenWeights, intentCounts };
  return _baseBrainCache;
}
