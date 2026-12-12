import { getBaseHotelBrain, extractTokensAndBigrams, HOSPITALITY_KNOWLEDGE } from './hotelVoiceDataset.js';

/**
 * 100% In-House Smart Hindi / Hinglish / English NLP Command Parser for Hotel Operations.
 * Zero 3rd-party AI APIs — runs locally in <1ms with real-time room & guest cross-matching
 * + pre-trained 150+ Indian Hotel Corpus + per-hotel MongoDB self-learning Naive-Bayes brain.
 */

const DEVANAGARI_DIGITS = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9'
};

const ROMAN_NUMBERS = [
  [/\b(?:dedh\s*hazaar|dedh\s*hajar)\b/gi, '1500'],
  [/\b(?:dhai\s*hazaar|dhai\s*hajar)\b/gi, '2500'],
  [/\b(?:saadhe\s*teen\s*hazaar)\b/gi, '3500'],
  [/\b(?:saadhe\s*char\s*hazaar)\b/gi, '4500'],
  [/\b(?:dedh\s*sau)\b/gi, '150'],
  [/\b(?:dhai\s*sau)\b/gi, '250'],
  [/\b(?:pandrah\s*sau)\b/gi, '1500'],
  [/\b(?:barah\s*sau|baarah\s*sau)\b/gi, '1200'],
  [/\b(?:gyarah\s*sau)\b/gi, '1100'],
  [/\b(?:terah\s*sau)\b/gi, '1300'],
  [/\b(?:chaudah\s*sau)\b/gi, '1400'],
  [/\b(?:solah\s*sau)\b/gi, '1600'],
  [/\b(?:satrah\s*sau)\b/gi, '1700'],
  [/\b(?:atharah\s*sau)\b/gi, '1800'],
  [/\b(?:unnis\s*sau)\b/gi, '1900'],
  [/\b(?:ek\s*sau|one\s*hundred|sau)\b/gi, '100'],
  [/\b(?:do\s*sau|two\s*hundred)\b/gi, '200'],
  [/\b(?:teen\s*sau|three\s*hundred)\b/gi, '300'],
  [/\b(?:char\s*sau|chaar\s*sau|four\s*hundred)\b/gi, '400'],
  [/\b(?:paanch\s*sau|panch\s*sau|five\s*hundred)\b/gi, '500'],
  [/\b(?:chhe\s*sau|chhah\s*sau|six\s*hundred)\b/gi, '600'],
  [/\b(?:saat\s*sau|seven\s*hundred)\b/gi, '700'],
  [/\b(?:aath\s*sau|eight\s*hundred)\b/gi, '800'],
  [/\b(?:nau\s*sau|nine\s*hundred)\b/gi, '900'],
  [/\b(?:ek\s*hazaar|ek\s*hajar|one\s*thousand)\b/gi, '1000'],
  [/\b(?:do\s*hazaar|do\s*hajar|two\s*thousand)\b/gi, '2000'],
  [/\b(?:teen\s*hazaar|teen\s*hajar|three\s*thousand)\b/gi, '3000'],
  [/\b(?:char\s*hazaar|chaar\s*hajar|four\s*thousand)\b/gi, '4000'],
  [/\b(?:paanch\s*hazaar|panch\s*hajar|five\s*thousand)\b/gi, '5000'],
  [/\b(?:zero)\b/gi, '0'],
  [/\b(?:ek|one)\b/gi, '1'],
  [/\b(?:do|two)\b/gi, '2'],
  [/\b(?:teen|three)\b/gi, '3'],
  [/\b(?:char|chaar|four)\b/gi, '4'],
  [/\b(?:paanch|panch|five)\b/gi, '5'],
  [/\b(?:chhe|chhah|six)\b/gi, '6'],
  [/\b(?:saat|seven)\b/gi, '7'],
  [/\b(?:aath|eight)\b/gi, '8'],
  [/\b(?:nau|nine)\b/gi, '9'],
  [/\b(?:das|ten)\b/gi, '10']
];

// Unicode-safe Devanagari number words (JS \b does NOT work on Devanagari script!)
const HINDI_NUMBERS = [
  ['डेढ़ हजार', '1500'], ['डेढ़ हज़ार', '1500'],
  ['ढाई हजार', '2500'], ['ढाई हज़ार', '2500'],
  ['साढ़े तीन हजार', '3500'], ['साढ़े तीन हज़ार', '3500'],
  ['साढ़े चार हजार', '4500'], ['साढ़े चार हज़ार', '4500'],
  ['डेढ़ सौ', '150'], ['ढाई सौ', '250'],
  ['पंद्रह सौ', '1500'], ['पन्द्रह सौ', '1500'],
  ['बारह सौ', '1200'], ['ग्यारह सौ', '1100'], ['तेरह सौ', '1300'],
  ['चौदह सौ', '1400'], ['सोलह सौ', '1600'], ['सत्रह सौ', '1700'],
  ['अठारह सौ', '1800'], ['उन्नीस सौ', '1900'],
  ['एक सौ', '100'], ['दो सौ', '200'], ['तीन सौ', '300'], ['चार सौ', '400'],
  ['पांच सौ', '500'], ['पाँच सौ', '500'],
  ['छह सौ', '600'], ['सात सौ', '700'], ['आठ सौ', '800'], ['नौ सौ', '900'],
  ['सौ', '100'],
  ['एक हजार', '1000'], ['एक हज़ार', '1000'],
  ['दो हजार', '2000'], ['दो हज़ार', '2000'],
  ['तीन हजार', '3000'], ['तीन हज़ार', '3000'],
  ['चार हजार', '4000'], ['चार हज़ार', '4000'],
  ['पांच हजार', '5000'], ['पाँच हज़ार', '5000'],
  ['शून्य', '0'], ['जीरो', '0'], ['ज़ीरो', '0'],
  ['एक', '1'], ['दो', '2'], ['तीन', '3'], ['चार', '4'],
  ['पांच', '5'], ['पाँच', '5'], ['छह', '6'], ['छे', '6'],
  ['सात', '7'], ['आठ', '8'], ['नौ', '9'], ['दस', '10']
];

export function normalizeSpokenText(raw) {
  let s = String(raw || '').trim();
  // Devanagari digits -> ASCII digits
  s = s.replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] || ch);
  // Replace multi-word & single-word Devanagari numbers with space boundaries
  for (const [hi, num] of HINDI_NUMBERS) {
    s = s.replace(new RegExp(`(^|\\s)${hi}(?=\\s|$|[,.।!?])`, 'g'), `$1${num}`);
  }
  // Normalize common Hindi / Devanagari / Hinglish hotel phrases + real Google Hindi STT phonetic variants
  s = s
    .replace(/चेक\s*आउट|चेकआउट|चेकाउट|check[\s-]*out/gi, 'checkout')
    .replace(/चेक\s*इन|चेकइन|चेकिंग|चेकीन|चेकन|check[\s-]*in|\bchecking\b/gi, 'checkin')
    .replace(/रूम|रुम|कमरा|कमरे|\bkamra\b|\bkamre\b/gi, 'room')
    .replace(/₹\s*(\d[\d,]*)/g, ' $1 rupees ')
    .replace(/\brs\.?\s*(\d[\d,]*)/gi, ' $1 rupees ')
    .replace(/रुपये|रुपए|रुपया|\brupaye\b|\brupaya\b|\brupess?\b|\brupees?\b|\brs\.?(?=\s|\d|$)|₹/gi, ' rupees ')
    .replace(/नंबर|नम्बर|\bno\.?(?=\s|\d|$)/gi, 'number')
    .replace(/रेट|किराया|किराए|\bkiraya\b|\btariff\b/gi, 'rate')
    .replace(/नकद|नगद|कैश|\bnakad\b/gi, 'cash')
    .replace(/यूपीआई|फोनपे|फोन\s*पे|गूगल\s*पे|पेटीएम|phonepe|gpay|google\s*pay|paytm|online|ऑनलाइन/gi, 'upi')
    .replace(/कार्ड/gi, 'card')
    .replace(/खाता|उधार|\budhaar\b|\budhar\b/gi, 'khata')
    .replace(/एडवांस|अडवांस|जमा|\bjama\b/gi, 'advance')
    .replace(/दिन|रात|\bdin\b|\braat\b|\bnights?\b|\bdays?\b/gi, 'days')
    .replace(/घंटे|घंटा|\bghante\b|\bghanta\b|\bhours?\b|\bhrs?\b/gi, 'hours')
    .replace(/महीने|महीना|महिनों|\bmonths?\b|\bmahine?\b|\bmahina\b/gi, 'months')
    .replace(/हफ्ते|हफ्ता|सप्ताह|\bweeks?\b|\bhafte\b|\bhafta\b/gi, 'weeks')
    .replace(/साल|वर्ष|\byears?\b|\bsaal\b/gi, 'years')
    .replace(/कमाया|कमाई|अर्न|इनकम|प्रॉफिट|मुनाफा|रेवेन्यू|रेवेन्यु|\bearn(?:ed|ing|ings)?\b|\bkamaya\b|\bkamai\b|\bincome\b|\bprofit\b|\brevenue\b/gi, 'earn')
    .replace(/परसों|परसो/gi, 'parso')
    .replace(/पुराना|पुरानी|पहले|बैकडेटेड|बैकडेट|\bpuran[aei]?\b|\bpehle\b|\bpahle\b|\bago\b|\bbackdated?\b|\bback\s*date\b/gi, 'backdated')
    .replace(/लोग|व्यक्ति|आदमी|मेहमान|\blog\b|\baadmi\b|\bvyakti\b|\bguests?\b|\bpersons?\b|\bmembers?\b/gi, 'occupants')
    .replace(/बढ़ाओ|बढ़ाना|बढ़ा|एक्सटेंड|\bextend\b/gi, 'extend')
    .replace(/बुकिंग|रिजर्वेशन|\breservations?\b/gi, 'reservations')
    .replace(/खाली|वेकेंट|\bkhali\b|\bvacant\b|\bavailable\b|\bfree\b/gi, 'vacant')
    .replace(/बकाया|बाकी|ड्यू|\bbakaya\b|\bba?aki\b|\bdues?\b|\bpending\b|\bbalance\b/gi, 'dues')
    .replace(/कलेक्शन|कमाई|हिसाब|गल्ला|ड्रॉअर|\bgalla\b|\bcollection\b|\bdrawer\b/gi, 'collection')
    .replace(/पेमेंट|भुगतान|पैसा|पैसे|\bpaisa\b|\bpaise\b|\bpayment\b/gi, 'payment')
    .replace(/पता|एड्रेस|ऐड्रेस|\bpata\b/gi, 'address')
    .replace(/आधार|अधार|\badhar\b|\baadhaar\b|\baadhar\b/gi, 'aadhaar')
    .replace(/पैन\s*कार्ड|\bpan\s*card\b/gi, 'pancard')
    .replace(/ड्राइविंग\s*लाइसेंस|\bdriving\s*licen[cs]e\b|\bdl\b/gi, 'drivinglicense')
    .replace(/वोटर\s*आईडी|\bvoter\s*id\b/gi, 'voterid')
    .replace(/पासपोर्ट|\bpassport\b/gi, 'passport')
    .replace(/डैशबोर्ड|होम/gi, 'dashboard')
    .replace(/ओपन|ऑपन|खोलो|खोलना|खोल\s*दो|\bopn\b/gi, 'open')
    .replace(/हिस्ट्री|हिस्टरी|\bhistoy\b|\bhistry\b|\bhistory\b/gi, 'history')
    .replace(/फीचर्स|फिचर्स|फीचर|\bfetrus\b|\bfeaturs\b|\bfeatures?\b/gi, 'features')
    .replace(/सॉफ्टवेयर|ऐप|एप्प|\bsftware\b|\bsoftware\b|\bapp\b/gi, 'app')
    .replace(/तारीख|तारीक|डेट|\btarikh\b|\btareekh\b|\bdate\b/gi, 'date')
    .replace(/समय|टाइम|वक्त|\bsamay\b|\bwaqt\b|\btime\b/gi, 'time')
    .replace(/रेस्टोरेंट|रेस्तरां|किचन|फूड|खाना|खाने|\brestaurant\b|\bpos\b|\bkot\b|\bkitchen\b|\bfood\b/gi, 'restaurant')
    .replace(/लॉन्ड्री|लांड्री|धोबी|कपड़े|कपडे|\blaundry\b|\bdhobi\b|\blinen\b/gi, 'laundry')
    .replace(/खर्चा|खर्चे|एक्सपेंस|\bkharcha\b|\bkharche\b|\bexpenses?\b/gi, 'expenses')
    .replace(/मेंटेनेंस|खराब|रिपेयर|\bmaintenance\b|\bkharab\b|\brepair\b|\bbroken\b/gi, 'maintenance')
    .replace(/रिमाइंडर|मैसेज|व्हाट्सएप|\breminder\b|\bmessage\b|\bwhatsapp\b/gi, 'reminder')
    .replace(/कंपेयर|तुलना|\bcompare\b|\bcomparison\b|\btulna\b/gi, 'compare')
    .replace(/ऑडिट|\baudit\b/gi, 'audit')
    .replace(/सर्च|ढूंढो|खोजो|\bsearch\b|\bdhundo\b|\bfind\b|\bkhojo\b/gi, 'search')
    .replace(/ऑक्यूपेंसी|भरे|भरा|\boccupancy\b|\boccupied\b|\bbhare\b|\binhouse\b|\bin-house\b/gi, 'occupied')
    .replace(/ओवरड्यू|डिपार्चर|\boverdue\b|\bdepartures?\b/gi, 'overdue')
    .replace(/ओटीए|मेकमाईट्रिप|गोआईबीबो|\bota\b|\bmakemytrip\b|\bgoibibo\b|\bbooking\.com\b|\bagoda\b/gi, 'ota')
    .replace(/रिपोर्ट्स|रिपोर्ट|\breports?\b/gi, 'reports')
    .replace(/स्टाफ|\bstaff\b|\breceptionists?\b/gi, 'staff')
    .replace(/समरी|ओवरव्यू|ब्रीफिंग|\bsummary\b|\boverview\b|\bbriefing\b/gi, 'summary')
    .replace(/रजिस्टर|डेबुक|\bregister\b|\bdaybook\b/gi, 'register');

  // Protect Hindi verb "दो" ("kar do", "de do", "bata do", "likh do", "dal do") from turning into number "2"!
  s = s.replace(/(कर|दे|बता|दिखा|खोल|लिख|डाल|बना|निकाल|भेज|जोड़|हटा)\s+दो(?=\s|$)/g, '$1 do');

  // Replace Roman/English number words
  for (const [re, val] of ROMAN_NUMBERS) {
    s = s.replace(re, val);
  }
  // Handle "X sau" / "X hundred" and "X hazaar"
  s = s.replace(/\b(\d{1,2})\s*(?:sau|सौ|hundred)(?=\s|$)/gi, (_, n) => String(Number(n) * 100));
  s = s.replace(/\b(\d{1,2})\s*(?:hazaar|hajar|हजार|हज़ार|thousand)(?=\s|$)/gi, (_, n) => String(Number(n) * 1000));
  return s.replace(/\s+/g, ' ').trim();
}

const DEVA_WORD_MAP = {
  'मुझे': 'mujhe', 'मेरा': 'mera', 'मेरी': 'meri', 'मेरे': 'mere', 'मैं': 'main',
  'हमारा': 'hamara', 'हमारे': 'hamare', 'आपका': 'aapka', 'तुम्हारा': 'tumhara',
  'की': 'ki', 'का': 'ka', 'के': 'ke', 'को': 'ko', 'से': 'se', 'में': 'me', 'पर': 'par', 'ने': 'ne',
  'है': 'hai', 'हैं': 'hain', 'था': 'tha', 'थे': 'the', 'थी': 'thi', 'हो': 'ho', 'होगा': 'hoga',
  'हिस्ट्री': 'history', 'डिटेल': 'detail', 'डिटेल्स': 'details', 'डाटा': 'data', 'रिकॉर्ड': 'record',
  'देखनी': 'dekhni', 'देखना': 'dekhna', 'दिखाओ': 'dikhao', 'बताओ': 'batao', 'खोलो': 'kholo',
  'करो': 'karo', 'करना': 'karna', 'कर': 'kar', 'दो': 'do', 'देना': 'dena', 'लिखो': 'likho', 'डालो': 'dalo',
  'रूम': 'room', 'कमरा': 'kamra', 'नंबर': 'number', 'गेस्ट': 'guest', 'नाम': 'naam', 'मोबाइल': 'mobile',
  'फोन': 'phone', 'रेट': 'rate', 'किराया': 'kiraya', 'रुपये': 'rupees', 'रुपए': 'rupees',
  'पेमेंट': 'payment', 'फुल': 'full', 'पेड': 'paid', 'कैश': 'cash', 'यूपीआई': 'upi', 'कार्ड': 'card',
  'चेक': 'check', 'इन': 'in', 'आउट': 'out', 'बुकिंग': 'booking', 'खर्चा': 'kharcha',
  'रेवेन्यू': 'revenue', 'कलेक्शन': 'collection', 'कमाया': 'kamaya', 'कमाई': 'kamai',
  'आज': 'aaj', 'कल': 'kal', 'परसों': 'parso', 'कितना': 'kitna', 'कितने': 'kitne', 'कितनी': 'kitni',
  'कौन': 'kaun', 'क्या': 'kya', 'कहाँ': 'kahan', 'कब': 'kab', 'कैसे': 'kaise',
  'फर्स्ट': 'first', 'सेकंड': 'second', 'पहला': 'pehla', 'पहले': 'pehle', 'दूसरा': 'dusra', 'वाला': 'wala',
  'स्टाफ': 'staff', 'रिसेप्शनिस्ट': 'receptionist', 'सैलरी': 'salary', 'पगार': 'salary',
  'हाफ': 'half', 'डे': 'day', 'एब्सेंट': 'absent', 'प्रेजेंट': 'present', 'छुट्टी': 'chutti',
  'हर्ष': 'harsh', 'रजत': 'rajat', 'अभिषेक': 'abhishek', 'राहुल': 'rahul', 'अमन': 'aman', 'रोहित': 'rohit',
  'अमित': 'amit', 'सुमित': 'sumit', 'अंकित': 'ankit', 'दीपक': 'deepak', 'संदीप': 'sandeep', 'प्रदीप': 'pradeep',
  'कुलदीप': 'kuldeep', 'विवेक': 'vivek', 'निखिल': 'nikhil', 'नितिन': 'nitin', 'गौरव': 'gaurav', 'सौरभ': 'saurabh',
  'विकास': 'vikas', 'आकाश': 'aakash', 'अजय': 'ajay', 'विजय': 'vijay', 'संजय': 'sanjay', 'मनीष': 'manish',
  'राजेश': 'rajesh', 'सुरेश': 'suresh', 'रमेश': 'ramesh', 'महेश': 'mahesh', 'दिनेश': 'dinesh', 'कमलेश': 'kamlesh',
  'राकेश': 'rakesh', 'मुकेश': 'mukesh', 'गणेश': 'ganesh', 'मोहित': 'mohit', 'रोहन': 'rohan', 'मोहन': 'mohan',
  'सोहन': 'sohan', 'शिवम': 'shivam', 'शुभम': 'shubham', 'आयुष': 'ayush', 'पीयूष': 'piyush', 'कार्तिक': 'kartik',
  'अर्जुन': 'arjun', 'करण': 'karan', 'वरुण': 'varun', 'सागर': 'sagar', 'आनंद': 'anand', 'गोपाल': 'gopal',
  'प्रिया': 'priya', 'पूजा': 'pooja', 'नेहा': 'neha', 'अंजलि': 'anjali', 'काजल': 'kajal', 'कविता': 'kavita',
  'सुनीता': 'sunita', 'अनीता': 'anita', 'सविता': 'savita', 'मीना': 'meena', 'रीना': 'reena', 'सीमा': 'seema',
  'राधा': 'radha', 'लक्ष्मी': 'lakshmi', 'कृष्णा': 'krishna', 'रिया': 'riya', 'दीया': 'diya', 'निशा': 'nisha',
  'शर्मा': 'sharma', 'वर्मा': 'verma', 'गुप्ता': 'gupta', 'सिंह': 'singh', 'पटेल': 'patel', 'यादव': 'yadav',
  'जैन': 'jain', 'अग्रवाल': 'agrawal', 'खंडेलवाल': 'khandelwal', 'तिवारी': 'tiwari', 'मिश्रा': 'mishra',
  'शुक्ला': 'shukla', 'पांडे': 'pandey', 'चौहान': 'chauhan', 'मेहता': 'mehta', 'जोशी': 'joshi', 'कुमार': 'kumar',
  'कुमारी': 'kumari', 'देवी': 'devi', 'सोनू': 'sonu', 'मोनू': 'monu', 'रवि': 'ravi', 'इंदौर': 'indore', 'भोपाल': 'bhopal', 'जयपुर': 'jaipur', 'दिल्ली': 'delhi',
  'नहीं': 'nahi', 'हाँ': 'haan', 'हां': 'haan', 'ठीक': 'theek', 'ओके': 'ok', 'कन्फर्म': 'confirm', 'कैंसिल': 'cancel',
  'आए': 'aaye', 'आया': 'aaya', 'आई': 'aayi', 'गया': 'gaya', 'गए': 'gaye', 'हुआ': 'hua', 'चाहिए': 'chahiye'
};

const DEVA_VOWELS = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'अं': 'an', 'अः': 'ah'
};

const DEVA_CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'क़': 'q', 'ख़': 'kh',
  'ग़': 'gh', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f', 'य़': 'y'
};

const DEVA_MATRAS = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '', '़': ''
};

const DEVA_CONJUNCTS = {
  'क्ष': 'ksh',
  'त्र': 'tr',
  'ज्ञ': 'gy',
  'श्र': 'shr',
  'द्य': 'dy'
};

function transliterateDevaWord(word) {
  if (!/[\u0900-\u097F]/.test(word)) return word;
  if (DEVA_WORD_MAP[word]) return DEVA_WORD_MAP[word];
  const chars = [...word];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1] || '';
    const third = chars[i + 2] || '';
    const two = ch + next;
    const three = ch + next + third;
    if (DEVA_CONJUNCTS[three]) {
      out += DEVA_CONJUNCTS[three];
      i += 2;
      const after = chars[i + 1] || '';
      if (DEVA_MATRAS[after] !== undefined) {
        out += DEVA_MATRAS[after];
        i += 1;
      } else if (i < chars.length - 1 && (DEVA_CONS[after] || DEVA_VOWELS[after])) {
        out += 'a';
      }
      continue;
    }
    if (DEVA_CONJUNCTS[two]) {
      out += DEVA_CONJUNCTS[two];
      i += 1;
      const after = chars[i + 1] || '';
      if (DEVA_MATRAS[after] !== undefined) {
        out += DEVA_MATRAS[after];
        i += 1;
      } else if (i < chars.length - 1 && (DEVA_CONS[after] || DEVA_VOWELS[after])) {
        out += 'a';
      }
      continue;
    }
    if (DEVA_VOWELS[ch]) {
      out += DEVA_VOWELS[ch];
    } else if (DEVA_CONS[ch]) {
      out += DEVA_CONS[ch];
      if (next === '्') {
        i += 1; // skip halant (no inherent 'a')
      } else if (DEVA_MATRAS[next] !== undefined) {
        out += DEVA_MATRAS[next];
        i += 1;
      } else if (i < chars.length - 1 && (DEVA_CONS[next] || DEVA_VOWELS[next])) {
        out += 'a';
      }
    } else if (DEVA_MATRAS[ch] !== undefined) {
      out += DEVA_MATRAS[ch];
    } else if (/[\u0966-\u096F]/.test(ch)) {
      out += String(ch.charCodeAt(0) - 0x0966);
    } else {
      out += ch;
    }
  }
  return out;
}

export function devanagariToHinglish(text) {
  const s = String(text || '').trim();
  if (!s || !/[\u0900-\u097F]/.test(s)) return s;
  return s
    .split(/(\s+)/)
    .map((tok) => (/[\u0900-\u097F]/.test(tok) ? transliterateDevaWord(tok) : tok))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toEnglishNameCase(text) {
  const converted = devanagariToHinglish(text || '')
    .replace(/[^A-Za-z0-9\s.'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!converted) return '';
  return converted
    .split(' ')
    .filter(Boolean)
    .map((w) => (/^[a-zA-Z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(' ');
}

function extractPaymentMethod(norm) {
  const payNorm = String(norm || '').replace(/\b(?:aadhaar|aadhar|pan|voter\s*id|id|ration)\s*card\b/gi, ' ');
  if (/\bupi\b/i.test(payNorm)) return 'UPI';
  if (/\bcard\b/i.test(payNorm)) return 'Card';
  if (/\bkhata\b/i.test(payNorm)) return 'Khata';
  if (/\bcash\b/i.test(payNorm)) return 'Cash';
  return '';
}

function extractRoomNumber(norm, knownRooms = []) {
  // 1. Explicit "room <num>" pattern
  const explicit = norm.match(/\broom\s*(?:no\.?|number|#)?\s*([a-zA-Z]?-?\d{1,4}[a-zA-Z]?)\b/i);
  if (explicit) return explicit[1].toUpperCase();

  // 2. Pattern "<num> room" or "<num> me/ko/ka/se checkout/checkin"
  const beforeRoom = norm.match(/\b([a-zA-Z]?\d{2,4}[a-zA-Z]?)\s*(?:number\s*)?room\b/i);
  if (beforeRoom) return beforeRoom[1].toUpperCase();

  // 3. Cross-match against actual hotel room numbers (highest accuracy — supports "A 001", "A001", "12"!)
  // Skip numbers immediately followed by money/duration/occupant units so "500 rupees" never hits Room 500
  if (Array.isArray(knownRooms) && knownRooms.length > 0) {
    const unitSafe = norm.replace(/\b\d{1,6}\s*(?:rupees|advance|cash|upi|card|khata|days|hours|occupants|rate)\b/gi, ' ');
    const upperSafe = unitSafe.toUpperCase();
    // First check exact/space-normalized match for multi-part room numbers like "A 001"
    for (const r of knownRooms) {
      const rn = String(r.roomNumber || '').trim();
      if (!rn) continue;
      const rnUpper = rn.toUpperCase();
      const rnCompact = rnUpper.replace(/\s+/g, '');
      const pattern = rnCompact.replace(/([A-Z])(\d)/g, '$1\\s*$2').replace(/(\d)([A-Z])/g, '$1\\s*$2');
      if (new RegExp(`(^|[^A-Z0-9])${pattern}(?=[^A-Z0-9]|$)`, 'i').test(upperSafe)) {
        return rn;
      }
    }
    const tokens = upperSafe.match(/\b[A-Z]?\d{1,4}[A-Z]?\b/g) || [];
    for (const tok of tokens) {
      const hit = knownRooms.find((r) => String(r.roomNumber || '').replace(/\s+/g, '').toUpperCase() === tok);
      if (hit) return String(hit.roomNumber);
    }
  }
  return '';
}

function extractStep2Details(norm, original) {
  let idProofType = '';
  let idProofNumber = '';
  let address = '';
  let gender = '';
  let consumed = norm;

  // 1. Aadhaar 12-digit extraction (must run BEFORE 10-digit mobile so 12 digits never get truncated to 10!)
  const aadhaarCtx = /\baadhaar\b/i.test(norm);
  const spaced12 = norm.match(/(?:^|[^\d])(\d{4}[\s-]?\d{4}[\s-]?\d{4})(?=[^\d]|$)/);
  if (spaced12 && (aadhaarCtx || spaced12[1].replace(/\D/g, '').length === 12)) {
    const d12 = spaced12[1].replace(/\D/g, '');
    if (d12.length === 12) {
      idProofType = 'Aadhaar';
      idProofNumber = `${d12.slice(0, 4)} ${d12.slice(4, 8)} ${d12.slice(8, 12)}`;
      consumed = consumed.replace(spaced12[1], ' ');
    }
  }

  // 2. PAN Card (ABCDE1234F)
  const panM = original.toUpperCase().match(/\b([A-Z]{5}\d{4}[A-Z])\b/);
  if (!idProofNumber && panM) {
    idProofType = 'PAN Card';
    idProofNumber = panM[1];
    consumed = consumed.replace(new RegExp(panM[1], 'gi'), ' ');
  }

  // 3. Explicit ID type without number yet or with alphanumeric ID (Passport / DL / Voter ID)
  if (!idProofType) {
    if (/\bpancard\b/i.test(norm)) idProofType = 'PAN Card';
    else if (/\bdrivinglicense\b/i.test(norm)) idProofType = 'Driving License';
    else if (/\bvoterid\b/i.test(norm)) idProofType = 'Voter ID';
    else if (/\bpassport\b/i.test(norm)) idProofType = 'Passport';
    else if (aadhaarCtx) idProofType = 'Aadhaar';
  }
  if (idProofType && !idProofNumber && idProofType !== 'Aadhaar') {
    const idTok = norm.match(/\b(?:pancard|drivinglicense|voterid|passport)\s*(?:number|no\.?|#)?\s*([A-Za-z0-9-]{6,18})\b/i);
    if (idTok) {
      idProofNumber = idTok[1].toUpperCase();
      consumed = consumed.replace(idTok[0], ' ');
    }
  }

  // 4. Address extraction ("address Indore Vijay Nagar dalo", "address dalna hai Jaipur", "pata Bhopal hai")
  const addrMatch =
    norm.match(/\baddress\s*(?:dalna\s*hai|daalna\s*hai|likhna\s*hai|dena\s*hai|me|mein|is|hai|:|-)?\s*([A-Za-z0-9\u0900-\u097F,.\-\/\s]{2,90})/i);
  if (addrMatch) {
    const cleanedAddr = addrMatch[1]
      .replace(/\b(?:dalo|daalo|dal|daal|likho|likh|set|update|change|badlo|add|karo|karna|kardo|kar|do|hai|hain|me|mein|ko|please)\b/gi, ' ')
      .replace(/(?:डालो|डाल|लिखो|लिख|सेट|अपडेट|चेंज|बदलो|करो|करना|करदो|दो|है|हैं)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanedAddr.length >= 2) {
      address = devanagariToHinglish(cleanedAddr)
        .split(' ')
        .map((w) => (/^[a-zA-Z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w))
        .join(' ');
      consumed = consumed.replace(addrMatch[0], ' ');
    }
  }

  // 5. Gender extraction
  if (/\b(?:female|lady|woman|girl|ladki)\b/i.test(original) || /(?:महिला|लड़की|फीमेल)/.test(original)) {
    gender = 'Female';
  } else if (/\b(?:male|man|boy|ladka|gents)\b/i.test(original) || /(?:पुरुष|लड़का|मेल)/.test(original)) {
    gender = 'Male';
  }

  return { idProofType, idProofNumber, address, gender, normWithoutStep2: consumed };
}

function extractMobile(rawNorm) {
  // Match exactly 10 digits starting with 6-9 even with spaces/hyphens (e.g. "98765 43210" before "500 UPI")
  const m = rawNorm.match(/(?:^|[^\d])(?:\+?91[\s-]*)?([6-9](?:[\s-]?\d){9})(?=\s|$|[^\d])/);
  if (m) {
    const digits = m[1].replace(/\D/g, '');
    if (digits.length === 10) return { mobile: digits, matchedRaw: m[1] };
  }
  return { mobile: '', matchedRaw: '' };
}

function extractGuestName(originalRaw, norm, roomNumber, mobileNumber, activeStays = [], askedSlot = '') {
  // 1. If matching an existing active stay guest name (for checkout/extend/payment/room query)
  // Skip fuzzy substring matching when user is specifically supplying 2nd co-guest's name
  const lowerOrig = originalRaw.toLowerCase();
  if (askedSlot !== 'guest2Name') {
    for (const st of activeStays || []) {
      const full = (st.guest?.fullName || '').trim();
      if (full.length >= 3) {
        const parts = full.toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
        const escapeRe = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (
          lowerOrig.includes(full.toLowerCase()) ||
          (parts.length > 0 && parts.every((p) => lowerOrig.includes(p))) ||
          parts.some((p) => p.length >= 4 && new RegExp(`\\b${escapeRe(p)}\\b`, 'i').test(lowerOrig))
        ) {
          return toEnglishNameCase(full);
        }
      }
    }
  }

  // 2. Explicit "name <X>" or "naam <X>" or "guest name <X>" (NEVER bare "2 guest aaye hain"!)
  const named = originalRaw.match(/(?:(?:2nd|second|dusre|dusra|doosre|doosra|other)\s+)?(?:guest\s*(?:2\s*)?(?:ka\s*)?name|guest\s*(?:2\s*)?(?:ka\s*)?naam|name|naam|नाम)\s*(?:hai|is|:|-)?\s*([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})/i);
  if (named) {
    const cand = named[1]
      .replace(/\b(?:room|rooms|kamra|checkin|checkout|din|days|log|rupees|rupaye|cash|upi|card|advance|mobile|phone|number|karo|karna|hai|hain|ka|ko|me|se|ek|do|teen|char|paanch|one|two|three|four|five|single|couple|akela|akele|aaye|aaya|aayi|dena|chahiye|2nd|second|dusra|dusre|doosra|doosre|naam|name)\b/gi, '')
      .replace(/(?:एक|दो|तीन|चार|पांच|अकेला|अकेले|है|हैं|आए|आया|देना|चाहिए|दूसरा|दूसरे)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cand.length >= 2) return toEnglishNameCase(cand);
  }

  // 3. Only allow leftover-word name fallback when the agent explicitly asked for guestName,
  // OR when a 10-digit mobileNumber was spoken in the same one-shot walk-in command.
  // This prevents random Hindi/Hinglish phrases ("फुल पेड", "रूम खाली है", "इंदौर से") from leaking into guestName!
  if (askedSlot !== 'guestName' && askedSlot !== 'guest2Name' && !mobileNumber) {
    return '';
  }

  // Never guess a Guest Name from a natural question or conversational sentence unless "name/naam/नाम" was explicitly spoken!
  if (
    /\?|\b(?:kya|kyu|kyon|kaise|kaisa|kab|kahan|kaha|kitna|kitni|kitne|kaun|kon|what|why|how|when|where|who|which|tell|explain|about|batao|samjhao)\b/i.test(originalRaw) ||
    /(?:क्या|क्यों|कैसे|कैसा|कब|कहाँ|कहां|कितना|कितनी|कितने|कौन|बताओ|समझाओ)/.test(originalRaw)
  ) {
    return '';
  }

  // Strip known command tokens & numbers from normalized string to see if a clean 1-3 word name remains
  let cleaned = norm;
  if (roomNumber) cleaned = cleaned.replace(new RegExp(`\\b${roomNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), ' ');
  if (mobileNumber) cleaned = cleaned.replace(new RegExp(mobileNumber, 'g'), ' ');
  cleaned = cleaned
    .replace(/\b\d+\b/g, ' ')
    .replace(/\b(?:2nd|1st|second|first|dusra|dusre|dusri|doosra|doosre|other|room|rooms|checkin|checkout|extend|payment|advance|days|hours|months|weeks|years|earn|backdated|occupants|rupees|cash|upi|card|khata|full|paid|half|morning|am|pm|karo|karna|kardo|kar|do|de|dena|hai|hain|ko|ka|ki|ke|me|mein|se|par|pe|for|with|and|the|a|an|please|bhai|bro|sir|madam|ji|new|walkin|walk|in|out|guest|guests|directory|page|tab|list|record|history|mobile|phone|number|no|rate|tariff|price|total|bill|jama|diya|mila|lelo|lena|batao|dikhao|kholo|check|couple|single|vacant|dues|collection|reservations|nahi|nahin|no|haan|ha|han|yes|ok|okay|confirm|done|pakka|theek|thik|proceed|submit|cancel|ruko|stop|mat|reset|sorry|actually|change|update|badlo|badal|likh|set|add|bhi|aur|ab|bas|ya|ye|yeh|iska|unka|unki|unke|unhe|usko|uska|uski|uske|him|her|reminder|bhej|send|kitna|kitni|baaki|nayi|nai|zero|koi|baad|denge|naam|name|kal|yesterday|subah|raat|baje|aaya|aaye|aayi|tha|the|ruke|rukega|rukenge|chahiye|entry|booking|mene|maine|ek|one|two|three|four|five|six|seven|eight|nine|ten|akela|akele|good|afternoon|evening|night|hello|hi|hey|bye|thanks|thank|you|welcome|app|software|system|model|voice|agent|features|date|time|address|aadhaar|pancard|drivinglicense|voterid|passport|dalo|daalo|likho|male|female)\b/gi, ' ')
    .replace(/(?:दूसरा|दूसरे|दूसरी|करो|करना|करदो|देना|दो|दे|कर|है|हैं|को|का|की|के|में|से|पर|भैया|भाई|सर|जी|नया|नई|एंट्री|गेस्ट|रूम|कमरा|कमरे|मोबाइल|फोन|नंबर|रेट|किराया|बिल|टोटल|पूरा|आधा|दिया|मिला|लेलो|लेना|बताओ|दिखाओ|खोलो|बुक|आया|आए|आई|जा|रहे|रुके|रुकेंगे|छोड़|चाहिए|कितने|कितना|कौन|सा|आज|कल|और|नाम|नहीं|हाँ|हां|ठीक|कन्फर्म|कैंसिल|रुको|मत|बंद|रीसेट|बदलो|बदल|चेंज|लिख|भी|अब|बस|सॉरी|गलत|अरे|जीरो|शून्य|कोई|बाद|देंगे|एक|अकेला|अकेले|गुड|मॉर्निंग|मोर्निंग|आफ्टरनून|इवनिंग|ईवनिंग|नाइट|नाईट|हेलो|हैलो|हाय|बाय|थैंक|थैंक्स|शुक्रिया|धन्यवाद|वेलकम|बढ़िया|मस्त|अच्छा|सही|ओके|सॉफ्टवेयर|ऐप|एप्प|मॉडल|वॉइस|फीचर्स|डालो|लिखो|पता|एड्रेस|आधार|महिला|पुरुष)/g, ' ')
    .replace(/[^A-Za-z\u0900-\u097F\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(' ').filter((w) => w.length >= 2);
  if (words.length >= 1 && words.length <= 3) {
    return toEnglishNameCase(words.join(' '));
  }
  return '';
}

function extractExplicitSecondGuestName(originalRaw) {
  const m = String(originalRaw || '').match(
    /(?:(?:2nd|second|dusre|dusra|doosre|doosra)\s+guest(?:\s*(?:ka|ki)\s*(?:name|naam))?|(?:guest\s*(?:2|two|do|दूसरा))(?:\s*(?:ka|ki)\s*(?:name|naam))?|दूसरे\s*गेस्ट(?:\s*का\s*नाम)?)\s*(?:hai|is|:|-)?\s*([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})/i
  );
  if (!m) return '';
  const cand = m[1]
    .replace(/\b(?:hai|hain|ka|ki|ke|naam|name|room|mobile|phone|number)\b/gi, ' ')
    .replace(/(?:है|हैं|का|नाम)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cand.length >= 2 ? toEnglishNameCase(cand) : '';
}

const LEARN_STOP_WORDS = new Set([
  'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'me', 'mein', 'se', 'par', 'pe',
  'the', 'a', 'an', 'is', 'are', 'to', 'of', 'in', 'for', 'please', 'bhai',
  'bro', 'sir', 'ji', 'karo', 'kar', 'do', 'de', 'dena', 'karna', 'kardo',
  'है', 'हैं', 'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'करो', 'कर', 'दो', 'दे'
]);

function classifyWithLearnedBrain(rawText, hotelBrain) {
  const baseBrain = getBaseHotelBrain();
  const cleanLower = String(rawText || '').trim().toLowerCase();
  if (!cleanLower) return null;

  // 1. Exact phrase match: Hotel's own learned phrases take top priority, then pre-trained corpus
  if (Array.isArray(hotelBrain?.phrases)) {
    const exactHotel = hotelBrain.phrases.find((p) => p.phrase === cleanLower);
    if (exactHotel?.intent) return { intent: exactHotel.intent, confidence: 1.0, source: 'hotel_phrase' };
  }
  const exactBase = baseBrain.phrases.find((p) => p.phrase === cleanLower);
  if (exactBase?.intent) return { intent: exactBase.intent, confidence: 0.98, source: 'base_corpus' };

  // 2. Merged Unigram + Bi-gram Naive-Bayes scoring (Hotel MongoDB brain gets 2x boost over base corpus)
  const { tokens, bigrams } = extractTokensAndBigrams(cleanLower);
  const features = [...tokens, ...bigrams];
  if (features.length === 0) return null;

  const baseWeights = baseBrain.tokenWeights || {};
  const hotelWeights = hotelBrain?.tokenWeights || {};

  const scores = {};
  let matchedFeatureWeight = 0;
  let totalInputWeight = 0;

  for (const feat of features) {
    const isBigram = feat.includes('_');
    const mult = isBigram ? 1.8 : 1.0;
    totalInputWeight += mult;
    const combined = {};
    if (baseWeights[feat]) {
      for (const [intent, cnt] of Object.entries(baseWeights[feat])) {
        combined[intent] = (combined[intent] || 0) + (Number(cnt) || 0);
      }
    }
    if (hotelWeights[feat]) {
      for (const [intent, cnt] of Object.entries(hotelWeights[feat])) {
        combined[intent] = (combined[intent] || 0) + (Number(cnt) || 0) * 2;
      }
    }
    const tokTotal = Object.values(combined).reduce((s, v) => s + v, 0);
    if (tokTotal <= 0) continue;
    matchedFeatureWeight += mult;
    for (const [intent, cnt] of Object.entries(combined)) {
      scores[intent] = (scores[intent] || 0) + (cnt / tokTotal) * mult;
    }
  }

  // Require meaningful coverage of the input sentence so a single stray word ("ye") never hijacks a full question!
  if (matchedFeatureWeight <= 0 || matchedFeatureWeight < totalInputWeight * 0.4) return null;

  let bestIntent = null;
  let bestScore = 0;
  for (const [intent, sc] of Object.entries(scores)) {
    const normScore = sc / matchedFeatureWeight;
    if (normScore > bestScore) {
      bestScore = normScore;
      bestIntent = intent;
    }
  }

  if (bestIntent && bestScore >= 0.56) {
    return { intent: bestIntent, confidence: Math.round(bestScore * 100) / 100, source: 'naive_bayes_bigram' };
  }
  return null;
}

function extractBackdatedCheckIn(norm, original) {
  const now = new Date();
  let isBackdated = false;
  let backdatedDate = null;
  let backdatedLabel = '';
  let consumedSpan = '';

  // 1. "2 hours backdated" / "2 hours purana" / "2 ghante pehle"
  const hrsAgo = norm.match(/\b(\d{1,2})\s*hours\s*backdated\b/i) || norm.match(/\bbackdated\s*(\d{1,2})\s*hours\b/i);
  if (hrsAgo) {
    const h = Math.min(72, Math.max(1, Number(hrsAgo[1])));
    isBackdated = true;
    backdatedDate = new Date(now.getTime() - h * 3600000);
    backdatedLabel = `${h}h pehle`;
    consumedSpan = hrsAgo[0];
  }

  // 2. "1 days backdated" / "2 din purana" / "1 din pehle"
  if (!isBackdated) {
    const daysAgo = norm.match(/\b(\d{1,2})\s*days\s*backdated\b/i) || norm.match(/\bbackdated\s*(\d{1,2})\s*days\b/i);
    if (daysAgo) {
      const d = Math.min(30, Math.max(1, Number(daysAgo[1])));
      isBackdated = true;
      backdatedDate = new Date(now.getTime() - d * 86400000);
      backdatedLabel = `${d}d pehle`;
      consumedSpan = daysAgo[0];
    }
  }

  // 3. "kal ka backdated check-in" / "yesterday check-in" (NEVER hijack future "kal ki nayi booking"!)
  if (
    !isBackdated &&
    /\b(?:kal|yesterday|बीते\s*कल)\b/i.test(original) &&
    (/\b(?:backdated|yesterday)\b/i.test(`${norm} ${original}`) || /बीते\s*कल|आया\s*था|\baaya\s*tha\b/i.test(original))
  ) {
    isBackdated = true;
    backdatedDate = new Date(now.getTime() - 86400000);
    backdatedLabel = 'Kal (Yesterday)';
  }

  // 4. Explicit past clock time: "subah 10 baje ka" / "raat 9 baje ka"
  if (!isBackdated) {
    const baje = original.match(/(?:subah|morning|सुबह)?\s*(\d{1,2})\s*(?:baje|बजे|a\.?m\.?|p\.?m\.?)/i);
    if (baje && (/\bbackdated\b/i.test(norm) || /\b(?:aaya\s*tha|ka\s*check|ki\s*entry|ka\s*booking)\b/i.test(original))) {
      let hr = Number(baje[1]);
      if (/(?:raat|sham|evening|night|p\.?m\.?|रात|शाम)/i.test(original) && hr < 12) hr += 12;
      if (hr >= 0 && hr <= 23) {
        const dt = new Date(now);
        dt.setHours(hr, 0, 0, 0);
        if (dt > now) dt.setDate(dt.getDate() - 1);
        isBackdated = true;
        backdatedDate = dt;
        backdatedLabel = `${baje[1]} baje`;
      }
    }
  }

  // 5. Generic "backdated check-in" keyword without specific offset -> enable backdated mode defaulting to 1 hour ago
  if (!isBackdated && /\bbackdated\b/i.test(norm)) {
    isBackdated = true;
    backdatedDate = new Date(now.getTime() - 3600000);
    backdatedLabel = 'Backdated';
  }

  return {
    isBackdated,
    backdatedCheckInIso: backdatedDate ? backdatedDate.toISOString() : '',
    backdatedLabel,
    consumedSpan
  };
}

function extractTimeRange(norm, original) {
  const lowerOrig = String(original || '').toLowerCase();
  const nMonths = norm.match(/\b(\d{1,2})\s*months\b/i);
  if (nMonths) {
    const m = Math.max(1, Number(nMonths[1]));
    return m === 1
      ? { range: 'last_30_days', months: 1, days: 30, explicit: true }
      : { range: 'last_n_months', months: m, days: 0, explicit: true };
  }
  if (/\b(?:pichle\s*mahine|last\s*month)\b/i.test(original) || /पिछले\s*महीने/.test(original)) {
    return { range: 'last_month', months: 1, days: 0, explicit: true };
  }
  if (/\b(?:is\s*mahine|this\s*month|current\s*month|monthly)\b/i.test(original) || /(?:इस\s*महीने|महीने\s*का)/.test(original)) {
    return { range: 'this_month', months: 1, days: 0, explicit: true };
  }
  const nWeeks = norm.match(/\b(\d{1,2})\s*weeks\b/i);
  if (nWeeks) {
    const w = Math.max(1, Number(nWeeks[1]));
    return { range: 'last_n_days', days: w * 7, months: 0, explicit: true };
  }
  if (/\b(?:is\s*hafte|pichle\s*hafte|last\s*week|this\s*week|weekly)\b/i.test(original) || /(?:इस\s*हफ्ते|पिछले\s*हफ्ते)/.test(original)) {
    return { range: 'last_7_days', days: 7, months: 0, explicit: true };
  }
  const nDays = norm.match(/\b(\d{1,3})\s*days\b/i);
  if (nDays) {
    const d = Math.max(1, Number(nDays[1]));
    return { range: 'last_n_days', days: d, months: 0, explicit: true };
  }
  if (/\b(?:is\s*saal|this\s*year|yearly|1\s*years)\b/i.test(`${norm} ${lowerOrig}`) || /इस\s*साल/.test(original)) {
    return { range: 'this_year', days: 0, months: 12, explicit: true };
  }
  if (/\b(?:parso|day\s*before\s*yesterday)\b/i.test(`${norm} ${lowerOrig}`) || /(?:परसों|परसो)/.test(original)) {
    return { range: 'day_before_yesterday', days: 2, months: 0, explicit: true };
  }
  if (/\b(?:kal|yesterday)\b/i.test(original) || /(?:बीते\s*कल|कल)/.test(original)) {
    return { range: 'yesterday', days: 1, months: 0, explicit: true };
  }
  return { range: 'today', days: 1, months: 0, explicit: false };
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

// Fuzzy-correct common English/Hinglish STT typos (edit distance <= 1 for short words, <= 2 for >=6 char words)
const CANONICAL_VOCAB = [
  'checkin', 'checkout', 'extend', 'payment', 'advance', 'vacant', 'occupied', 'overdue',
  'collection', 'expenses', 'dues', 'arrivals', 'reservations', 'restaurant', 'laundry',
  'dashboard', 'register', 'history', 'features', 'reports', 'summary', 'maintenance',
  'reminder', 'compare', 'search', 'audit', 'guest', 'staff', 'rooms', 'open'
];

function fuzzyCanonicalize(normText) {
  return String(normText || '')
    .split(/\s+/)
    .map((word) => {
      if (!/^[a-z]{4,}$/i.test(word)) return word;
      const lw = word.toLowerCase();
      if (CANONICAL_VOCAB.includes(lw)) return lw;
      const maxDist = lw.length >= 6 ? 2 : 1;
      let best = word;
      let bestDist = maxDist + 1;
      for (const canon of CANONICAL_VOCAB) {
        if (Math.abs(canon.length - lw.length) > maxDist) continue;
        const d = levenshtein(lw, canon);
        if (d < bestDist) {
          bestDist = d;
          best = canon;
        }
      }
      return best;
    })
    .join(' ');
}

function matchHumanSmallTalkAndUtility(originalRaw, norm) {
  const raw = String(originalRaw || '').trim();
  const lower = raw.toLowerCase();
  const lnorm = String(norm || '').toLowerCase();

  // 1. Live Date / Day ("aaj kya date hai", "aaj kaun sa din hai", "today's date")
  if (
    (/\bdate\b/i.test(lnorm) && (/\b(?:aaj|today|kya|what|kaun|batao)\b/i.test(lower) || /(?:आज|क्या|कौन|बताओ)/.test(raw))) ||
    /\b(?:aaj\s*kaun\s*sa\s*din|what\s*day\s*is\s*it|today'?s?\s*day)\b/i.test(lower) ||
    /(?:आज\s*कौन\s*सा\s*दिन|आज\s*क्या\s*दिन)/.test(raw)
  ) {
    const now = new Date();
    const enDate = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const hiDate = now.toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: `📅 Aaj ${enDate} hai.`,
        hi: `आज ${hiDate} है।`,
        en: `Today is ${enDate}.`
      }
    };
  }

  // 2. Live Time ("abhi kya time hua hai", "kitne baje hain", "what time is it")
  if (
    (/\btime\b/i.test(lnorm) && (/\b(?:abhi|now|kya|what|hua|batao|kitna)\b/i.test(lower) || /(?:अभी|क्या|हुआ|बताओ|कितना)/.test(raw))) ||
    /\b(?:kitne\s*baje|kya\s*baje)\b/i.test(lower) ||
    /(?:कितने\s*बजे|क्या\s*बजे)/.test(raw)
  ) {
    const now = new Date();
    const tStr = now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: `⏰ Abhi ${tStr} baje hain.`,
        hi: `अभी ${tStr} बजे हैं।`,
        en: `The current time is ${tStr}.`
      }
    };
  }

  // 3. Quick Reception Calculator ("1800 * 3", "1800 into 3", "2500 minus 500", "1500 ka 12 percent")
  const pctMatch = lnorm.match(/\b(\d+(?:\.\d+)?)\s*(?:ka|of)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|प्रतिशत)\b/i);
  if (pctMatch) {
    const base = Number(pctMatch[1]);
    const pct = Number(pctMatch[2]);
    const part = Math.round((base * pct) / 100);
    const total = base + part;
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: `🧮 ₹${base.toLocaleString('en-IN')} ka ${pct}% = ₹${part.toLocaleString('en-IN')} (Total with ${pct}% = ₹${total.toLocaleString('en-IN')}).`,
        hi: `${base} का ${pct} प्रतिशत ${part} होता है, और जोड़ने पर कुल ${total} रुपये बनते हैं।`,
        en: `${pct} percent of ${base} is ${part}, making a total of ${total}.`
      }
    };
  }
  const calcMatch = lnorm.match(/\b(\d+(?:\.\d+)?)\s*(\+|\-|x|\*|\/|plus|minus|into|guna|गुणा|जोड़|घटा|divide|divided\s*by)\s*(\d+(?:\.\d+)?)\b/i);
  if (calcMatch) {
    const a = Number(calcMatch[1]);
    const op = calcMatch[2].toLowerCase();
    const b = Number(calcMatch[3]);
    let res = 0;
    let sym = '+';
    if (op === '+' || op === 'plus' || op === 'जोड़') { res = a + b; sym = '+'; }
    else if (op === '-' || op === 'minus' || op === 'घटा') { res = a - b; sym = '-'; }
    else if (op === '*' || op === 'x' || op === 'into' || op === 'guna' || op === 'गुणा') { res = a * b; sym = '×'; }
    else if ((op === '/' || op.startsWith('divide')) && b !== 0) { res = Math.round((a / b) * 100) / 100; sym = '÷'; }
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: `🧮 ${a} ${sym} ${b} = ${res.toLocaleString('en-IN')}`,
        hi: `${a} और ${b} का हिसाब ${res} होता है।`,
        en: `${a} ${sym} ${b} equals ${res}.`
      }
    };
  }

  // 4. Greetings & Natural Human Small Talk (supports BOTH English/Hinglish AND Devanagari Hindi STT!)
  if (
    /^(?:good\s*morning|gm|सुप्रभात|गुड\s*मॉर्निंग|गुड\s*मोर्निंग)(?:\s+(?:nx|bhai|bro|sir|agent|ji|एनएक्स|भाई|सर|जी))?[!.?। ]*$/i.test(raw)
  ) {
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: '☀️ Good morning! Subah ki shuruaat mast ho — bataiye aaj hotel me kya kaam karein?',
        hi: 'गुड मॉर्निंग! बताइए आज होटल में क्या मदद करूँ?',
        en: 'Good morning! How can I help you at the hotel today?'
      }
    };
  }
  if (/^(?:good\s*afternoon|ga|गुड\s*आफ्टरनून)(?:\s+(?:nx|bhai|bro|sir|agent|ji|एनएक्स|भाई|सर|जी))?[!.?। ]*$/i.test(raw)) {
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: '🌤️ Good afternoon! Bataiye abhi kaunsa kaam handle karoon?',
        hi: 'गुड आफ्टरनून! बताइए अभी कौन सा काम करना है?',
        en: 'Good afternoon! What can I help you with right now?'
      }
    };
  }
  if (/^(?:good\s*evening|ge|गुड\s*इवनिंग|गुड\s*ईवनिंग)(?:\s+(?:nx|bhai|bro|sir|agent|ji|एनएक्स|भाई|सर|जी))?[!.?। ]*$/i.test(raw)) {
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: '🌆 Good evening! Bataiye shaam ka kaunsa kaam karwana hai?',
        hi: 'गुड इवनिंग! बताइए शाम का कौन सा काम करना है?',
        en: 'Good evening! How can I assist you this evening?'
      }
    };
  }
  if (/^(?:hello|hi|hey|namaste|namaskar|हेलो|हैलो|नमस्ते|नमस्कार|हाय)(?:\s+(?:nx|bhai|bro|sir|agent|ji|एनएक्स|भाई|सर|जी))?[!.?। ]*$/i.test(raw)) {
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: '🙏 Namaste! Main NX Assistant hoon — bataiye kya madad karoon?',
        hi: 'नमस्ते! बताइए क्या मदद करूँ?',
        en: 'Hello! How can I help you today?'
      }
    };
  }
  if (/\b(?:kaise\s*ho|kya\s*haal|how\s*are\s*you|sab\s*theek)\b/i.test(lower) || /(?:कैसे\s*हो|क्या\s*हाल|सब\s*ठीक)/.test(raw)) {
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: '😊 Main ekdam badhiya hoon! Aap bataiye, hotel me aaj kaun sa kaam karwana hai?',
        hi: 'मैं एकदम बढ़िया हूँ! बताइए होटल का कौन सा काम करना है?',
        en: 'I am doing great! What hotel task would you like me to handle?'
      }
    };
  }
  if (/\b(?:tum\s*kaun\s*ho|aap\s*kaun\s*ho|who\s*are\s*you|tumhara\s*naam|your\s*name)\b/i.test(lower) || /(?:तुम\s*कौन\s*हो|आप\s*कौन\s*हो|तुम्हारा\s*नाम)/.test(raw)) {
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: '🤖 Main NX AI Voice Operating System hoon — aapke hotel ka smart assistant!',
        hi: 'मैं एनएक्स एआई वॉइस असिस्टेंट हूँ, आपके होटल का स्मार्ट ऑपरेटिंग सिस्टम।',
        en: 'I am the NX AI Voice Operating System, your smart hotel assistant.'
      }
    };
  }
  if (/^(?:thanks|thank\s*you|shukriya|dhanyavaad|dhanyawad|nice|great|awesome|mast|badhiya|good\s*job|थैंक\s*यू|थैंक्स|धन्यवाद|शुक्रिया|बढ़िया|मस्त)[!.?। ]*$/i.test(raw)) {
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: '😊 Welcome! Koi aur kaam ho to bas bol dijiye, main sun raha hoon.',
        hi: 'आपका स्वागत है! कोई और काम हो तो बताइए।',
        en: 'You are welcome! Just say the word whenever you need anything else.'
      }
    };
  }
  if (/^(?:bye|goodbye|ok\s*bye|good\s*night|alvida|ओके\s*बाय|गुड\s*नाइट|गुड\s*नाईट|बाय|शुभ\s*रात्रि)[!.?। ]*$/i.test(raw)) {
    return {
      intent: 'HUMAN_TALK',
      entities: {
        text: '👋 Bye! Jab zaroorat ho bas "Hello NX" bol dena!',
        hi: 'बाय! जब ज़रूरत हो बस हेलो एनएक्स बोल देना।',
        en: 'Goodbye! Just say Hello NX whenever you need me.'
      }
    };
  }

  return null;
}

function matchHospitalityKnowledge(originalRaw) {
  const lower = String(originalRaw || '').toLowerCase();
  const isQuestion = /\b(?:kya|what|kaise|how|kitna|kitni|lagta|explain|matlab|help|madad|batao|features|guide)\b/i.test(lower)
    || /(?:क्या|कैसे|कितना|कितनी|लगता|मतलब|मदद|समझाओ|बताओ)/.test(originalRaw);
  if (!isQuestion) return null;
  for (const item of HOSPITALITY_KNOWLEDGE) {
    if (item.keywords.some((kw) => lower.includes(kw))) {
      return item;
    }
  }
  return null;
}

/**
 * Main Smart Intent + Entity Parser (Rules + Hotel's Self-Learned Naive-Bayes Model + Generalized Multi-Turn Slot Engine)
 */
export function parseHotelVoiceCommand(rawTranscript, context = {}) {
  const {
    rooms = [],
    activeStays = [],
    hasPendingAction = false,
    learnedBrain = null,
    agentMemory = null
  } = context;
  const original = String(rawTranscript || '').trim();
  const norm = fuzzyCanonicalize(normalizeSpokenText(original));
  const lower = norm.toLowerCase();

  // 0A. Explicit Reset / Start Fresh
  if (/^(?:reset|start\s*over|naya\s*shuru|naye\s*se|fresh\s*start|clear\s*form|नया\s*शुरू|रीसेट)/i.test(original.trim())) {
    return { intent: 'RESET_FLOW', raw: original, norm, entities: {} };
  }

  // 0A2. Natural Human Talk, Live Date/Time & Instant Calculator (Always works naturally!)
  if (!hasPendingAction) {
    const humanHit = matchHumanSmallTalkAndUtility(original, norm);
    if (humanHit) {
      return { ...humanHit, raw: original, norm };
    }
  }

  // 0A3. App Features / Capabilities Discovery ("kitne features hain is app me", "is software me kya kya kaam ho sakta hai")
  if (
    (/\bfeatures\b/i.test(lower) && (/\b(?:app|kitne|kitna|kya|all|sabhi|list|batao|hain|hai|what|how\s*many)\b/i.test(`${lower} ${original}`) || /(?:कितने|क्या|सभी|बताओ)/.test(original))) ||
    /\b(?:kya\s*kya\s*kar\s*sakte|what\s*can\s*you\s*do|all\s*modules|kitne\s*module|software\s*ke\s*bare|app\s*ke\s*bare)\b/i.test(original) ||
    /(?:क्या\s*क्या\s*(?:कर\s*सकते|काम\s*हो\s*सकता)|कितने\s*मॉड्यूल|इस\s*(?:ऐप|सॉफ्टवेयर)\s*में\s*क्या|(?:ऐप|सॉफ्टवेयर)\s*के\s*बारे)/.test(original)
  ) {
    return { intent: 'QUERY_CAPABILITIES', raw: original, norm, entities: {} };
  }

  // Extract ALL entities upfront so out-of-order speech & live corrections work everywhere
  const step2Info = extractStep2Details(norm, original);
  const { mobile: mobileNumber, matchedRaw: mobileRaw } = extractMobile(step2Info.normWithoutStep2);
  const normWithoutMobile = mobileRaw ? step2Info.normWithoutStep2.replace(mobileRaw, ' ') : step2Info.normWithoutStep2;
  const roomNumber = extractRoomNumber(normWithoutMobile, rooms);
  const paymentMethod = extractPaymentMethod(normWithoutMobile);
  const askedSlot = agentMemory?.lastAskedSlot || '';
  const explicitNameGiven = /(?:name|naam|नाम)\s*[:\-]?\s*[A-Za-z\u0900-\u097F]/i.test(original);
  const explicitGuest2 = extractExplicitSecondGuestName(original);
  const rawGuestName = extractGuestName(original, normWithoutMobile, roomNumber, mobileNumber, activeStays, askedSlot);
  // Protect existing guestName: if address/ID/gender was spoken without explicitly saying "name ...", NEVER overwrite existing guestName!
  const guestName = (step2Info.address || step2Info.idProofNumber || step2Info.gender) && !explicitNameGiven
    ? ''
    : (askedSlot === 'guest2Name' ? '' : rawGuestName);
  const guest2Name = askedSlot === 'guest2Name'
    ? (explicitGuest2 || rawGuestName)
    : explicitGuest2;

  // Contextual Pronoun Resolution ("usko", "uska", "uske", "unhe", "unka", "him", "her", "is room")
  const hasPronounRef = /\b(?:usko|uska|uski|uske|unhe|unka|unki|unke|him|her|them|this\s*room|is\s*room)\b/i.test(original)
    || /(?:उसको|उसका|उसकी|उसके|उन्हें|उनका|उनके|इस\s*रूम)/.test(original);
  const effectiveRoomNumber = roomNumber || (hasPronounRef ? (agentMemory?.lastRoomNumber || '') : '');
  const effectiveGuestName = guestName || (hasPronounRef ? (agentMemory?.lastGuestName || '') : '');
  // Extract Backdated Check-In situation FIRST (so "2 hours purana" is NOT misread as stay duration!)
  const backdatedInfo = extractBackdatedCheckIn(normWithoutMobile, original);
  const normForDuration = backdatedInfo.consumedSpan
    ? normWithoutMobile.replace(backdatedInfo.consumedSpan, ' ')
    : normWithoutMobile;

  // Extract Duration (days / hours / morning 10 AM)
  let durationDays = null;
  let durationHours = null;
  const isMorningCheckout = /\b10\s*a\.?m\.?\b|subah\s*10|morning\s*checkout/i.test(original);

  const daysMatch = normForDuration.match(/\b(\d{1,2})\s*days\b/i);
  if (daysMatch) durationDays = Math.max(1, Number(daysMatch[1]));
  const hrsMatch = normForDuration.match(/\b(\d{1,2})\s*hours\b/i);
  if (hrsMatch) durationHours = Math.max(1, Number(hrsMatch[1]));

  // Bare small number when actively answering EXTEND_STAY ("kitne din?") -> treat as durationDays
  if (durationDays === null && agentMemory?.lastIntent === 'EXTEND_STAY') {
    const bareSmall = (norm.match(/\b(\d{1,2})\b/g) || [])
      .map(Number)
      .find((n) => n >= 1 && n <= 30 && String(n) !== roomNumber);
    if (bareSmall) durationDays = bareSmall;
  }

  // Extract Occupants (handles "guest 1 hai", "guest ek hai", "गेस्ट एक है", "1 guest", "2 log", "couple", "akela"!)
  let occupants = null;
  const occMatch =
    normForDuration.match(/\b(\d{1,2})\s*(?:occupants|guests?|गेस्ट)\b/i) ||
    normForDuration.match(/(?:^|\s)(\d{1,2})\s*गेस्ट(?=\s|$)/) ||
    normForDuration.match(/\b(?:occupants|guests?)\s*(?:is|are|hain|hai|:)?\s*(\d{1,2})\b/i) ||
    normForDuration.match(/(?:^|\s)गेस्ट\s*(?:हैं|है|:)?\s*(\d{1,2})(?=\s|$)/);
  if (occMatch) occupants = Math.max(1, Number(occMatch[1]));
  else if (/\bcouple\b/i.test(original)) occupants = 2;
  else if (/\b(?:single|akela|akele)\b/i.test(original) || /(?:अकेला|अकेले)/.test(original)) occupants = 1;

  // Contextual Bare-Answer Resolution during active CHECK_IN (e.g. agent asked "Kitne guests?" and user says "2" or "1")
  if (agentMemory?.lastIntent === 'CHECK_IN' && askedSlot === 'occupants' && occupants === null) {
    const bareOcc = (normWithoutMobile.match(/\b(\d{1,2})\b/g) || []).map(Number).find((n) => n >= 1 && n <= 20);
    if (bareOcc) occupants = bareOcc;
  }
  // Extract Amounts (Tariff / Total vs Advance / Payment)
  let totalAmount = null;
  let paidAmount = null;
  let explicitTariff = false;
  const isFullPaid = /\b(?:full\s*paid|full\s*payment|pura\s*(?:jama|paid|payment|diya)|poora\s*(?:jama|paid)|sab\s*jama)\b/i.test(original)
    || /(?:पूरा\s*(?:जमा|पेमेंट|पेड|दिया)|फुल\s*(?:पेड|पेमेंट|पे))/.test(original);
  const isHalfPaid = /\b(?:half\s*paid|aadha|adha|50\s*%)\b/i.test(original)
    || /(?:आधा\s*(?:जमा|दिया|पेमेंट))/.test(original);
  const explicitZeroAdvance = /\b(?:0\s*advance|advance\s*0|no\s*advance|koi\s*advance\s*nahi|baad\s*me\s*denge|baad\s*me|kuch\s*nahi|abhi\s*nahi|unpaid|zero)\b/i.test(norm)
    || /(?:कोई\s*एडवांस\s*नहीं|बाद\s*में\s*देंगे|कुछ\s*नहीं|अभी\s*नहीं|जीरो|नहीं\s*दिया)/.test(original);

  // Explicit advance amount: "500 advance", "advance 500", "500 upi", "500 cash advance"
  const advBefore = norm.match(/\b(\d{2,6})\s*(?:rupees\s*)?(?:cash\s*|upi\s*|card\s*)?advance\b/i);
  const advAfter = norm.match(/\badvance\s*(?:rupees\s*)?(\d{2,6})\b/i);
  const payModeAmt = norm.match(/\b(\d{2,6})\s*(?:rupees\s*)?(?:cash|upi|card)\b/i);
  const rateBefore = norm.match(/\b(\d{2,6})\s*(?:rupees\s*)?(?:rate|tariff|kiraya)\b/i);
  const explicitRateAmt = rateBefore || norm.match(/\b(?:rate|tariff|price|total|bill|charge)\s*(?:rupees\s*)?(\d{2,6})\b/i);
  const rupeesAmt = norm.match(/\b(\d{2,6})\s*rupees\b/i) || norm.match(/\brupees\s*(\d{2,6})\b/i);

  if (explicitZeroAdvance) {
    paidAmount = 0;
  } else if (advBefore) {
    paidAmount = Number(advBefore[1]);
  } else if (advAfter) {
    paidAmount = Number(advAfter[1]);
  }

  if (explicitRateAmt) {
    totalAmount = Number(explicitRateAmt[1]);
    explicitTariff = true;
  } else if (rupeesAmt) {
    const val = Number(rupeesAmt[1]);
    // If we already have a totalAmount in an active CHECK_IN draft and user says "500 rupaye" with advance/payment context, keep smart
    if (agentMemory?.lastIntent === 'COLLECT_PAYMENT' || agentMemory?.lastIntent === 'CHECK_OUT') {
      if (paidAmount === null) paidAmount = val;
    } else if (!advBefore && !advAfter) {
      totalAmount = val;
      explicitTariff = true;
    }
  }

  if (paidAmount === null && payModeAmt) {
    const val = Number(payModeAmt[1]);
    if (totalAmount && val !== totalAmount) paidAmount = val;
    else if (!totalAmount) paidAmount = val;
  }

  if (agentMemory?.lastIntent === 'CHECK_IN' && askedSlot === 'payment' && paidAmount === null && !isFullPaid && !isHalfPaid && !explicitZeroAdvance) {
    if (/^(?:nahi|nahin|no|na|zero|baad\s*me|नहीं|जीरो)$/i.test(original.trim())) {
      paidAmount = 0;
    } else {
      const bareAmt = (normWithoutMobile.match(/\b(\d{1,6})\b/g) || []).map(Number).find((n) => (n === 0 || n >= 10) && String(n) !== roomNumber);
      if (bareAmt !== undefined) paidAmount = bareAmt;
    }
  }

  // Guard: NEVER treat a mobile/phone number (or partial 8-9 digit mobile) as room rate / advance!
  const isMobileCtx =
    askedSlot === 'mobileNumber' ||
    askedSlot === 'mobile' ||
    /\b(?:mobile|phone|mob)\b/i.test(norm);
  const compactDigitsOnly = normWithoutMobile.replace(/[\s-]+/g, '');
  const partialMobM = !mobileNumber ? compactDigitsOnly.match(/\b([6-9]\d{7,8})\b/) : null;
  const incompleteMobile = partialMobM && isMobileCtx ? partialMobM[1] : '';

  // Generic numeric money extraction fallback (numbers >= 50 that aren't roomNumber or mobile)
  // Guard: a single unlabelled number ONLY sets totalAmount when a money/rate cue is present or askedSlot === 'rate',
  // preventing house numbers / sector numbers / mobile numbers from polluting Room Rate!
  const hasMoneyOrRateCue =
    /\b(?:rupees|rate|tariff|price|kiraya|total|bill|charge|me|cash|upi|card|khata)\b/i.test(normWithoutMobile) ||
    /(?:रुपये|रुपए|रुपया|किराया|रेट|में)/.test(original);
  const moneyNums = isMobileCtx
    ? []
    : (normWithoutMobile.match(/\b\d{2,6}\b/g) || [])
        .map(Number)
        .filter((n) => n >= 50 && n < 30000 && String(n) !== roomNumber && (!mobileNumber || !mobileNumber.includes(String(n))));

  if (totalAmount === null && moneyNums.length > 0 && !(agentMemory?.lastIntent === 'CHECK_IN' && askedSlot === 'payment')) {
    if (moneyNums.length >= 2 && (hasMoneyOrRateCue || askedSlot === 'rate' || agentMemory?.lastIntent === 'CHECK_IN')) {
      totalAmount = Math.max(moneyNums[0], moneyNums[1]);
      explicitTariff = true;
      if (paidAmount === null) paidAmount = Math.min(moneyNums[0], moneyNums[1]);
    } else if (paidAmount === null) {
      if (agentMemory?.lastIntent === 'COLLECT_PAYMENT' || agentMemory?.lastIntent === 'CHECK_OUT') {
        paidAmount = moneyNums[0];
      } else if (hasMoneyOrRateCue || askedSlot === 'rate') {
        totalAmount = moneyNums[0];
        explicitTariff = true;
      }
    }
  }

  const hasAnyEntity = Boolean(
    roomNumber ||
    mobileNumber ||
    paymentMethod ||
    guestName ||
    guest2Name ||
    durationDays !== null ||
    durationHours !== null ||
    occupants !== null ||
    totalAmount !== null ||
    paidAmount !== null ||
    isFullPaid ||
    isHalfPaid ||
    isMorningCheckout ||
    explicitZeroAdvance ||
    backdatedInfo.isBackdated ||
    Boolean(incompleteMobile) ||
    Boolean(step2Info.address || step2Info.idProofNumber || step2Info.idProofType || step2Info.gender)
  );

  // Helper to list what was freshly captured in this utterance (for crisp user feedback)
  const buildChangedFields = () => {
    const list = [];
    if (backdatedInfo.isBackdated) list.push(`Backdated (${backdatedInfo.backdatedLabel})`);
    if (roomNumber) list.push(`Room ${roomNumber}`);
    if (guestName) list.push(guestName);
    if (guest2Name) list.push(`Guest 2: ${guest2Name}`);
    if (mobileNumber) list.push(mobileNumber);
    if (step2Info.address) list.push(`Address: ${step2Info.address}`);
    if (step2Info.idProofNumber) list.push(`${step2Info.idProofType || 'ID'}: ${step2Info.idProofNumber}`);
    if (step2Info.gender) list.push(step2Info.gender);
    if (durationDays !== null) list.push(`${durationDays} din`);
    if (durationHours !== null) list.push(`${durationHours} ghante`);
    if (isMorningCheckout) list.push('10 AM checkout');
    if (occupants !== null) list.push(`${occupants} log`);
    if (explicitTariff && totalAmount !== null) list.push(`Rate ₹${totalAmount}`);
    if (isFullPaid) list.push('Full Paid');
    else if (isHalfPaid) list.push('Half Paid');
    else if (explicitZeroAdvance) list.push('No Advance');
    else if (paidAmount !== null) list.push(`₹${paidAmount}${paymentMethod ? ` ${paymentMethod}` : ''}`);
    else if (paymentMethod) list.push(paymentMethod);
    return list;
  };

  // 0B2. Multi-match Guest Disambiguation Follow-up ("pehle wala", "first wala", "फर्स्ट वाला", "2nd", "Harsh Khandelwal")
  if (agentMemory?.lastIntent === 'QUERY_GUEST_DISAMBIGUATE' && Array.isArray(agentMemory?.guestCandidates) && agentMemory.guestCandidates.length > 0) {
    let pickIdx = null;
    if (/\b(?:1|first|pehle|pehla|1st|one)\b/i.test(original) || /(?:फर्स्ट|पहला|पहले)/.test(original)) pickIdx = 0;
    else if (/\b(?:2|second|dusra|doosra|2nd|two)\b/i.test(original) || /(?:सेकंड|दूसरा|दूसरे)/.test(original)) pickIdx = 1;
    else if (/\b(?:3|third|teesra|3rd|three)\b/i.test(original) || /(?:थर्ड|तीसरा|तीसरे)/.test(original)) pickIdx = 2;
    else if (/\b(?:4|fourth|chautha|4th|four)\b/i.test(original) || /(?:फोर्थ|चौथा)/.test(original)) pickIdx = 3;
    const candMob = (original.match(/\b([6-9]\d{9})\b/) || [])[1] || '';
    const candName = original
      .replace(/\b(?:iska|unki|uska|dikhao|dikha|open|kholo|show|history|detail|details|wala|wali|ka|ki|ke|hai|karo|do)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (pickIdx !== null || candMob || candName.length >= 2) {
      return {
        intent: 'SELECT_GUEST_MATCH',
        raw: original,
        norm,
        entities: { index: pickIdx, mobileNumber: candMob, guestName: candName }
      };
    }
  }

  // 0B. Pure Voice Confirmation / Cancellation when an action card is awaiting confirmation
  // IMPORTANT: If user speaks a correction like "Nahi room 105 kar do" or "UPI se kar do" (hasAnyEntity === true),
  // do NOT cancel — fall through to live-update the active flow!
  if (hasPendingAction && !hasAnyEntity) {
    if (/^(?:(?:haan|ha|han|ji)\s+)?(?:haan|ha|han|yes|ok+|okay|confirm|done|pakka|theek|thik|kar\s*do|kardo|proceed|submit|ji|हाँ|हां|जी|ठीक|कन्फर्म|सबमिट)(?:\s*(?:karo|kardo|kar\s*do|करो|कर\s*दो))?$/i.test(original.trim())) {
      return { intent: 'CONFIRM', raw: original, norm };
    }
    if (/^(?:nahi|nahin|no|cancel|ruko|stop|mat\s*karo|नहीं|कैंसिल|रुको)(?:\s*(?:karo|kardo|kar\s*do|करो|कर\s*दो))?$/i.test(original.trim())) {
      return { intent: 'CANCEL', raw: original, norm };
    }
  }

  // Helper to merge new entities into an active multi-turn flow draft
  const mergeWithActiveFlow = (flowIntent, isCorrection = false) => {
    const prev = agentMemory?.lastDraft || {};
    const changedFields = buildChangedFields();

    if (flowIntent === 'CHECK_IN') {
      const nextRoom = roomNumber || prev.roomNumber || '';
      const roomChanged = Boolean(roomNumber && roomNumber !== prev.roomNumber);
      const daysChanged = Boolean(durationDays !== null && durationDays !== prev.durationDays);
      const nextExplicitTariff = explicitTariff ? true : (roomChanged || daysChanged ? false : Boolean(prev.explicitTariff));

      const nextOccupants = occupants !== null ? occupants : (prev.occupants || null);
      const nextPaid = explicitZeroAdvance
        ? 0
        : paidAmount !== null
          ? paidAmount
          : (isFullPaid || isHalfPaid ? null : (prev.paidAmount ?? null));
      const nextIsFullPaid = isFullPaid || (Boolean(prev.isFullPaid) && paidAmount === null && !explicitZeroAdvance && !isHalfPaid);
      const nextIsHalfPaid = isHalfPaid || (Boolean(prev.isHalfPaid) && paidAmount === null && !explicitZeroAdvance && !isFullPaid);
      const nextPaymentConfirmed = Boolean(
        prev.paymentConfirmed ||
        explicitZeroAdvance ||
        paidAmount !== null ||
        isFullPaid ||
        isHalfPaid ||
        paymentMethod ||
        (agentMemory?.lastAskedSlot === 'payment' && paidAmount === 0)
      );

      return {
        intent: 'CHECK_IN',
        raw: original,
        norm,
        isFollowUp: true,
        isCorrection,
        changedFields,
        entities: {
          roomNumber: nextRoom,
          guestName: askedSlot === 'guest2Name'
            ? (prev.guestName || '')
            : ((prev.guestName && !explicitNameGiven && (step2Info.address || step2Info.idProofNumber || step2Info.gender))
                ? prev.guestName
                : (guestName || prev.guestName || '')),
          guest2Name: guest2Name || prev.guest2Name || '',
          mobileNumber: mobileNumber || prev.mobileNumber || '',
          incompleteMobile: incompleteMobile || '',
          address: step2Info.address || prev.address || '',
          idProofType: step2Info.idProofType || prev.idProofType || 'Aadhaar',
          idProofNumber: step2Info.idProofNumber || prev.idProofNumber || '',
          gender: step2Info.gender || prev.gender || '',
          occupants: nextOccupants,
          occupantsConfirmed: Boolean(prev.occupantsConfirmed || occupants !== null),
          durationDays: durationDays !== null ? durationDays : (durationHours !== null ? 0 : (prev.durationDays ?? 1)),
          durationHours: durationHours !== null ? durationHours : (durationDays !== null ? 0 : (prev.durationHours || 0)),
          isMorningCheckout: isMorningCheckout || Boolean(prev.isMorningCheckout),
          isBackdated: backdatedInfo.isBackdated || Boolean(prev.isBackdated),
          backdatedCheckInIso: backdatedInfo.backdatedCheckInIso || prev.backdatedCheckInIso || '',
          backdatedLabel: backdatedInfo.backdatedLabel || prev.backdatedLabel || '',
          totalAmount: explicitTariff ? totalAmount : (roomChanged || daysChanged ? null : (prev.totalAmount || null)),
          explicitTariff: nextExplicitTariff,
          paidAmount: nextPaid,
          paymentConfirmed: nextPaymentConfirmed,
          isFullPaid: nextIsFullPaid,
          isHalfPaid: nextIsHalfPaid,
          paymentMethod: paymentMethod || prev.paymentMethod || ''
        }
      };
    }

    if (flowIntent === 'CHECK_OUT') {
      return {
        intent: 'CHECK_OUT',
        raw: original,
        norm,
        isFollowUp: true,
        isCorrection,
        changedFields,
        entities: {
          roomNumber: roomNumber || prev.roomNumber || '',
          guestName: guestName || prev.guestName || '',
          paymentMethod: paymentMethod || prev.paymentMethod || 'Cash',
          paidAmount: paidAmount !== null ? paidAmount : (prev.paidAmount ?? null),
          isFullPaid: isFullPaid || Boolean(prev.isFullPaid)
        }
      };
    }

    if (flowIntent === 'EXTEND_STAY') {
      return {
        intent: 'EXTEND_STAY',
        raw: original,
        norm,
        isFollowUp: true,
        isCorrection,
        changedFields,
        entities: {
          roomNumber: roomNumber || prev.roomNumber || '',
          guestName: guestName || prev.guestName || '',
          durationDays: durationDays !== null ? durationDays : (prev.durationDays ?? null),
          extensionPayment: paidAmount !== null ? paidAmount : (totalAmount !== null ? totalAmount : (prev.extensionPayment || 0)),
          paymentMethod: paymentMethod || prev.paymentMethod || 'Cash'
        }
      };
    }

    if (flowIntent === 'COLLECT_PAYMENT') {
      const nextAmt = paidAmount !== null ? paidAmount : (totalAmount !== null ? totalAmount : (prev.amount || null));
      return {
        intent: 'COLLECT_PAYMENT',
        raw: original,
        norm,
        isFollowUp: true,
        isCorrection,
        changedFields,
        entities: {
          roomNumber: roomNumber || prev.roomNumber || '',
          guestName: guestName || prev.guestName || '',
          amount: nextAmt,
          paymentMethod: paymentMethod || prev.paymentMethod || 'Cash'
        }
      };
    }
    return null;
  };

  // 1. INTENT: CHECK-OUT (never hijack "check in ... morning 10 AM checkout")
  if (
    (/\bcheckout\b/i.test(lower) || /\b(?:nikal|nikalna|khali\s*karo|khali\s*kar|depart|leaving)\b/i.test(original) || /(?:खाली\s*कर|छोड़\s*रहे|जा\s*रहे|निकल\s*रहे|बिल\s*फाइनल)/.test(original)) &&
    !/\bcheckin\b/i.test(lower) &&
    !isMorningCheckout
  ) {
    return {
      intent: 'CHECK_OUT',
      raw: original,
      norm,
      changedFields: buildChangedFields(),
      entities: {
        roomNumber: effectiveRoomNumber,
        guestName: effectiveGuestName,
        paymentMethod: paymentMethod || '',
        paidAmount,
        isFullPaid
      }
    };
  }

  // 2. INTENT: EXTEND STAY
  if (/\bextend\b/i.test(lower) || /\b(?:badha|badhao|aur\s*ruk|stay\s*increase)\b/i.test(original) || /(?:बढ़ा|और\s*रुक|एक\s*दिन\s*और|कल\s*भी\s*रुक)/.test(original)) {
    return {
      intent: 'EXTEND_STAY',
      raw: original,
      norm,
      changedFields: buildChangedFields(),
      entities: {
        roomNumber: effectiveRoomNumber,
        guestName: effectiveGuestName,
        durationDays: durationDays,
        extensionPayment: paidAmount || totalAmount || 0,
        paymentMethod: paymentMethod || 'Cash'
      }
    };
  }

  // 2A. INTENT: SHIFT / TRANSFER ROOM ("Room 104 ko 205 me shift kar do", "104 se 205 transfer karo")
  if (/\b(?:shift|transfer|badal|change\s*room)\b/i.test(original) || /(?:शिफ्ट|ट्रांसफर|रूम\s*बदल)/.test(original)) {
    const allNums = (normWithoutMobile.match(/\b[A-Z]?\d{2,4}[A-Z]?\b/gi) || [])
      .map((x) => x.toUpperCase())
      .filter((tok) => rooms.length === 0 || rooms.some((r) => String(r.roomNumber || '').toUpperCase() === tok));
    if (allNums.length >= 2 || effectiveRoomNumber) {
      return {
        intent: 'SHIFT_ROOM',
        raw: original,
        norm,
        entities: {
          fromRoomNumber: allNums[0] || effectiveRoomNumber || '',
          toRoomNumber: allNums[1] || '',
          guestName: effectiveGuestName
        }
      };
    }
  }

  // 2A2. INTENT: SHARE BILL / INVOICE ON WHATSAPP ("Room 104 ka bill WhatsApp kar do", "invoice bhej do")
  if (
    (/\b(?:bill|invoice|receipt)\b/i.test(original) || /(?:बिल|इनवॉइस|रसीद)/.test(original)) &&
    (/\b(?:whatsapp|bhej|send|share)\b/i.test(original) || /(?:व्हाट्सएप|भेज|शेयर)/.test(original))
  ) {
    return {
      intent: 'SHARE_BILL',
      raw: original,
      norm,
      entities: {
        roomNumber: effectiveRoomNumber,
        guestName: effectiveGuestName
      }
    };
  }

  // 2A3. INTENT: LAUNDRY DISPATCH ("Dhobi ko 10 chadar aur 15 tauliya bheje hain entry kar do")
  if (
    (/\blaundry\b/i.test(lower) || /\b(?:chadar|bedsheet|towel|tauliya|pillow|kapde)\b/i.test(original) || /(?:चादर|तौलिया|कपड़े|धोबी)/.test(original)) &&
    (/\b(?:bhej|bheje|dispatch|send|add|entry|karo|dal|daal)\b/i.test(original) || /(?:भेज|भेजे|एंट्री|डाल|करो)/.test(original)) &&
    /\b\d{1,3}\b/.test(normWithoutMobile)
  ) {
    const itemMatches = [...normWithoutMobile.matchAll(/\b(\d{1,3})\s*([A-Za-z\u0900-\u097F]{2,20})\b/g)];
    const skipWords = new Set(['room', 'days', 'hours', 'rupees', 'cash', 'upi', 'card', 'occupants']);
    const items = itemMatches
      .filter((m) => !skipWords.has(m[2].toLowerCase()))
      .map((m) => ({ itemName: m[2], sentCount: Math.max(1, Number(m[1])) }));
    if (items.length > 0) {
      return {
        intent: 'LAUNDRY_DISPATCH',
        raw: original,
        norm,
        entities: {
          items,
          vendorName: 'Hotel Dhobi'
        }
      };
    }
  }

  // 2A4. INTENT: RESTAURANT POS / TABLE / CUSTOMER BILLING ORDER
  // ("restaurant me customer ko 2 chai aur 1 paneer tikka chahiye bill bana do", "table 3 pe 2 coffee order karo")
  const hasFoodOrPosCue =
    /\b(?:restaurant|pos|kot|table|order|menu|dish|khana|food|chai|tea|coffee|paneer|roti|naan|dal|thali|maggi|paratha|biryani|water|bottle|sandwich|breakfast|lunch|dinner|burger|pizza|pasta|dosa|samosa|poha|lassi|shake|juice|rice|pulao|gulab|jamun|ice\s*cream|cold\s*drink|chowmein|momos|fries|soup|salad|omelette|egg|chicken|mutton|pastry|cake|lassi|chaas|chole|bhature)\b/i.test(original) ||
    /(?:रेस्टोरेंट|ऑर्डर|टेबल|चाय|कॉफी|पनीर|रोटी|नान|दाल|थाली|पराठा|बिरयानी|नाश्ता|खाना|समोसा|बर्गर|डोसा|पिज़्ज़ा|लस्सी)/.test(original);
  const hasOrderOrBillVerb =
    /\b(?:chahiye|chaie|chiye|order|kot|bhej|bhejo|de\s*do|dedo|bill\s*(?:bana|banado|banao|nikal)|bana\s*do|banao|lagao|laga\s*do|pack\s*karo)\b/i.test(original) ||
    /(?:चाहिए|ऑर्डर|भेज|दे\s*दो|बिल\s*बना|बना\s*दो|लगा\s*दो)/.test(original);
  const isSalesOrNavQuery =
    /\b(?:sale|sales|earning|revenue|collection|kamai|hisab|history|kholo|open|dikhao|show|running|pending|list|upload|settings?)\b|सेल|कमाई|खोलो|दिखाओ|हिस्ट्री|रनिंग/i.test(original);
  const tableMatch = original.match(/\btable\s*(?:no\.?|number|#)?\s*(\d{1,3}|[A-Z]\d+)\b/i);
  if (
    hasFoodOrPosCue &&
    hasOrderOrBillVerb &&
    !isSalesOrNavQuery &&
    !/\bcheckin\b|\bcheckout\b|\bextend\b|\bexpenses\b|\blaundry\b|\breminder\b|\bpolice\b/i.test(lower)
  ) {
    return {
      intent: 'POS_ORDER',
      raw: original,
      norm: normWithoutMobile,
      entities: {
        roomNumber: effectiveRoomNumber,
        tableNumber: tableMatch ? `Table ${tableMatch[1]}` : '',
        guestName: effectiveGuestName,
        rawOrderText: normWithoutMobile,
        wantsBillPrint: /\b(?:bill|receipt|print|invoice)\b|बिल|प्रिंट/i.test(original),
        paymentMethod: paymentMethod || 'Cash'
      }
    };
  }

  // 2A5. INTENT: RESERVATION CANCEL OR CONVERT TO CHECK-IN ("Aman ki booking cancel kar do", "Aman ki booking check in kar do")
  if (
    (/\breservations\b/i.test(lower) || /\bbooking\b/i.test(original) || /बुकिंग/.test(original)) &&
    (/\b(?:cancel|radd|hata|convert|checkin|check\s*in|aa\s*gaya|load)\b/i.test(`${lower} ${original}`) || /(?:कैंसिल|रद्द|आ\s*गया|चेक\s*इन)/.test(original))
  ) {
    const isCancel = /\b(?:cancel|radd|hata)\b/i.test(original) || /(?:कैंसिल|रद्द)/.test(original);
    return {
      intent: 'RESERVATION_ACTION',
      raw: original,
      norm,
      entities: {
        subAction: isCancel ? 'cancel' : 'checkin',
        guestName: effectiveGuestName,
        roomNumber: effectiveRoomNumber
      }
    };
  }

  // 2B. INTENT: SEND PAYMENT REMINDER (Single guest / Contextual "usko" / Bulk pending dues!)
  if (/\breminder\b/i.test(lower) && (/\b(?:bhej|send|karo|do|de|dena)\b/i.test(original) || /(?:भेज|करो|दो)/.test(original))) {
    const isBulk = /\b(?:sabko|sabhi|all|jitne|everyone|pending\s*walo)\b/i.test(original) || /(?:सबको|सभी|जितने)/.test(original);
    return {
      intent: 'SEND_REMINDER',
      raw: original,
      norm,
      entities: {
        isBulk,
        roomNumber: effectiveRoomNumber,
        guestName: effectiveGuestName
      }
    };
  }

  // 2C. INTENT: ROOM MAINTENANCE / ACTIVATE / HOUSEKEEPING
  if (effectiveRoomNumber && (/\bmaintenance\b/i.test(lower) || /\b(?:active\s*(?:kar|kardo|karna)|chalu\s*(?:kar|kardo))\b|एक्टिव\s*कर/i.test(original))) {
    const isResolve = /\b(?:hata|resolve|end|fix|fixed|theek|thik|ho\s*gaya|active|chalu|ready|complete)\b/i.test(original)
      || /(?:हटा|ठीक|हो\s*गया|चालू|एक्टिव|पूरा)/.test(original);
    return {
      intent: isResolve ? 'ROOM_ACTIVATE' : 'ROOM_MAINTENANCE',
      raw: original,
      norm,
      entities: {
        roomNumber: effectiveRoomNumber,
        reason: isResolve ? '' : 'Reported via Voice OS'
      }
    };
  }
  if (effectiveRoomNumber && (/\b(?:clean|dirty|cleaning|saaf|ganda|housekeeping)\b/i.test(original) || /(?:साफ|गंदा|सफाई)/.test(original))) {
    const hkStatus = /\b(?:dirty|ganda)\b/i.test(original) || /गंदा/.test(original)
      ? 'Dirty'
      : /\b(?:cleaning|safai)\b/i.test(original) || /सफाई/.test(original)
        ? 'Cleaning'
        : 'Clean';
    return {
      intent: 'ROOM_HOUSEKEEPING',
      raw: original,
      norm,
      entities: {
        roomNumber: effectiveRoomNumber,
        housekeepingStatus: hkStatus
      }
    };
  }

  // 2D. INTENT: ADD EXPENSE (Real CREATE on /api/expenses)
  if (
    /\bexpenses\b/i.test(lower) &&
    (paidAmount || totalAmount) &&
    (/\b(?:add|likh|dal|daal|entry|karo|karna|note|record|hua)\b/i.test(original) || /(?:लिख|डाल|जोड़|एंट्री|करो|हुआ)/.test(original) || Boolean(paidAmount || totalAmount)) &&
    !/\b(?:kitna|kitni|batao|dikhao|total|summary|report)\b/i.test(original)
  ) {
    const expAmt = paidAmount || totalAmount;
    const rawCat = original.toLowerCase();
    let category = 'Miscellaneous';
    if (/bijli|electricity|light|bill|बिजली/.test(rawCat)) category = 'Electricity & Utility';
    else if (/clean|safai|jhadu|housekeeping|सफाई/.test(rawCat)) category = 'Cleaning & Housekeeping';
    else if (/food|grocery|sabzi|doodh|ration|किराना|राशन|सब्जी/.test(rawCat)) category = 'Food & Groceries';
    else if (/salary|staff|advance|वेतन|स्टाफ/.test(rawCat)) category = 'Staff Salary / Advance';
    else if (/water|pani|पानी/.test(rawCat)) category = 'Water Supply';
    else if (/repair|plumber|ac|maintenance|रिपेयर/.test(rawCat)) category = 'Maintenance & Repairs';
    else if (/laundry|dhobi|धोबी|लॉन्ड्री/.test(rawCat)) category = 'Laundry Expense';
    else if (/wifi|internet|इंटरनेट/.test(rawCat)) category = 'Internet & Software';
    const titleWords = original
      .replace(/\b\d+\b/g, ' ')
      .replace(/\b(?:rupees|rupaye|rs|cash|upi|card|kharcha|expense|expenses|add|likh|dal|daal|entry|karo|karna|kar|do|se|ka|ki|ke|me|mein|note|record|hua)\b/gi, ' ')
      .replace(/(?:रुपये|रुपए|खर्चा|एक्सपेंस|लिख|डाल|जोड़|करो|दो|से|का|की|के|में|कैश|यूपीआई)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      intent: 'ADD_EXPENSE',
      raw: original,
      norm,
      entities: {
        title: titleWords.length >= 2 ? titleWords : category,
        category,
        amount: expAmt,
        paymentMethod: paymentMethod || 'Cash'
      }
    };
  }

  // 2E. INTENT: CREATE RESERVATION / NEW ADVANCE BOOKING (e.g. "Aman ke liye kal ki booking add karo room 104")
  if (
    (/\breservations\b/i.test(lower) || /\b(?:booking|book)\b/i.test(original)) &&
    (/\b(?:add|create|nayi|nai|new|karo|karna|kardo|likh|confirm)\b/i.test(original) || /(?:नई|नया|बुक|बुकिंग\s*कर|ऐड\s*कर)/.test(original)) &&
    !backdatedInfo.isBackdated &&
    !/\bcheckin\b/i.test(lower) &&
    !/\b(?:kholo|open|dikhao|show|batao|kitni|list)\b/i.test(original)
  ) {
    const isTomorrow = /\b(?:kal|tomorrow)\b/i.test(original) || /कल/.test(original);
    const checkInDt = new Date();
    if (isTomorrow) checkInDt.setDate(checkInDt.getDate() + 1);
    checkInDt.setHours(12, 0, 0, 0);
    return {
      intent: 'CREATE_RESERVATION',
      raw: original,
      norm,
      entities: {
        guestName: effectiveGuestName,
        mobileNumber,
        roomNumber: effectiveRoomNumber,
        checkInDate: checkInDt.toISOString(),
        durationDays: durationDays || 1,
        advanceAmount: paidAmount || 0,
        paymentMethod: paymentMethod || 'Cash'
      }
    };
  }

  // 3. INTENT: COLLECT PAYMENT (on existing occupied room — never hijack Check-In with occupants/mobile/vacant room!)
  const matchedRoomObj = effectiveRoomNumber
    ? (rooms || []).find((r) => String(r.roomNumber || '').replace(/\s+/g, '').toLowerCase() === effectiveRoomNumber.replace(/\s+/g, '').toLowerCase())
    : null;
  if (
    (/\bpayment\b|\badvance\b|\bjama\b|\bcollect\b|\breceive\b/i.test(lower)) &&
    !/\bcheckin\b|\bdues\b|\bhistory\b|\bopen\b/i.test(lower) &&
    !/\b(?:kitna|kitni|kiska|batao|dikhao|kholo|show|page|list)\b/i.test(original) &&
    occupants === null &&
    !mobileNumber &&
    !(matchedRoomObj && !matchedRoomObj.isOccupied) &&
    agentMemory?.lastIntent !== 'CHECK_IN' &&
    agentMemory?.lastIntent !== 'CHECK_OUT' &&
    agentMemory?.lastIntent !== 'EXTEND_STAY'
  ) {
    return {
      intent: 'COLLECT_PAYMENT',
      raw: original,
      norm,
      changedFields: buildChangedFields(),
      entities: {
        roomNumber: effectiveRoomNumber,
        guestName: effectiveGuestName,
        amount: paidAmount || totalAmount || null,
        paymentMethod: paymentMethod || 'Cash'
      }
    };
  }

  // 4. INTENT: CHECK-IN (including situational backdated booking/entry like "2 hours purana booking karna hai"!)
  if (
    /\bcheckin\b/i.test(lower) ||
    /\b(?:room\s*de\s*do|room\s*book|book\s*room|allot|new\s*entry|entry\s*karo)\b/i.test(original) ||
    /(?:एंट्री\s*कर|कमरा\s*देना|कमरा\s*बुक|रूम\s*बुक|रूम\s*दे\s*दो|गेस्ट\s*आया)/.test(original) ||
    (backdatedInfo.isBackdated && /\b(?:reservations|booking|book|entry|room|guest|karna|karo)\b/i.test(`${lower} ${original}`))
  ) {
    if (agentMemory?.lastIntent === 'CHECK_IN' && agentMemory?.lastDraft) {
      return mergeWithActiveFlow('CHECK_IN', false);
    }
    return {
      intent: 'CHECK_IN',
      raw: original,
      norm,
      changedFields: buildChangedFields(),
      entities: {
        roomNumber,
        guestName,
        mobileNumber,
        address: step2Info.address,
        idProofType: step2Info.idProofType || 'Aadhaar',
        idProofNumber: step2Info.idProofNumber,
        gender: step2Info.gender,
        occupants,
        occupantsConfirmed: occupants !== null,
        durationDays,
        durationHours,
        isMorningCheckout,
        isBackdated: backdatedInfo.isBackdated,
        backdatedCheckInIso: backdatedInfo.backdatedCheckInIso,
        backdatedLabel: backdatedInfo.backdatedLabel,
        totalAmount,
        explicitTariff,
        paidAmount: explicitZeroAdvance ? 0 : paidAmount,
        paymentConfirmed: Boolean(explicitZeroAdvance || paidAmount !== null || isFullPaid || isHalfPaid || paymentMethod),
        isFullPaid,
        isHalfPaid,
        paymentMethod: paymentMethod || ''
      }
    };
  }

  // 4B. DYNAMIC DATE-RANGE FINANCIAL ANALYTICS ("1 month me kitna earn kiya", "pichle 7 din ka kharcha", "last month ki earning")
  const timeRange = extractTimeRange(norm, original);
  if (
    timeRange.explicit &&
    !roomNumber &&
    (/\b(?:earn(?:ing|ings)?|earign|income|collection|expenses|restaurant|hisab|drawer|sales?|cash|upi|card|revenue|profit|kamai|kamaai)\b/i.test(lower) || /(?:कमाया|कमाई|खर्चा|सेल|कलेक्शन|प्रॉफिट|रेवेन्यू|कैश|यूपीआई|आमदनी)/.test(original))
  ) {
    const focus = /\bexpenses\b/i.test(lower)
      ? 'expenses'
      : /\brestaurant\b/i.test(lower)
        ? 'restaurant'
        : 'earning';
    return {
      intent: 'QUERY_ANALYTICS',
      raw: original,
      norm,
      entities: {
        range: timeRange.range,
        days: timeRange.days,
        months: timeRange.months,
        focus
      }
    };
  }

  // 5. INTENT: LIVE QUERIES ACROSS EVERY TAB IN THE SOFTWARE
  if (/\bcompare\b/i.test(lower)) {
    return { intent: 'QUERY_COMPARE', raw: original, norm, entities: {} };
  }
  if (/\baudit\b/i.test(lower) || /\b(?:voice\s*history|ai\s*ne\s*kya\s*kiya)\b/i.test(original)) {
    return { intent: 'QUERY_AUDIT_LOGS', raw: original, norm, entities: {} };
  }
  if (/\bsearch\b/i.test(lower)) {
    const q = original
      .replace(/\b(?:search|dhundo|find|khojo|karo|kar|do|me|mein|all|sabhi|software)\b/gi, ' ')
      .replace(/(?:सर्च|ढूंढो|खोजो|करो|दो|में)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { intent: 'UNIVERSAL_SEARCH', raw: original, norm, entities: { query: q } };
  }
  if (/\bsummary\b/i.test(lower) || /\b(?:hotel\s*ka\s*haal|sab\s*kuch\s*batao|full\s*hotel\s*status|poora\s*summary|puri\s*report)\b/i.test(original) || /(?:पूरा\s*हाल|पूरी\s*रिपोर्ट|सब\s*कुछ\s*बताओ)/.test(original)) {
    return { intent: 'QUERY_SUMMARY', raw: original, norm, entities: {} };
  }
  if (/\bvacant\b/i.test(lower) && /\broom\b/i.test(lower)) {
    return { intent: 'QUERY_VACANT', raw: original, norm, entities: {} };
  }
  if (/\boccupied\b/i.test(lower) || /\b(?:in\s*house\s*guests?|kitne\s*guest\s*ruke|hotel\s*kitna\s*bhara)\b/i.test(original) || /(?:कितने\s*गेस्ट\s*रुके|होटल\s*कितना\s*भरा)/.test(original)) {
    return { intent: 'QUERY_OCCUPIED', raw: original, norm, entities: {} };
  }
  if (/\boverdue\b/i.test(lower) || /\b(?:aaj\s*kaun\s*jaane\s*wala|time\s*nikal\s*gaya|late\s*checkout\s*kaun|aaj\s*kitne\s*checkout)\b/i.test(original) || /(?:आज\s*कौन\s*जाने\s*वाला|टाइम\s*निकल\s*गया|आज\s*कितने\s*चेकआउट)/.test(original)) {
    return { intent: 'QUERY_OVERDUE', raw: original, norm, entities: {} };
  }
  if (/\bexpenses\b/i.test(lower) && totalAmount === null && paidAmount === null && !/\b(?:kholo|open|dikhao|show|jao)\b/i.test(original)) {
    return { intent: 'QUERY_EXPENSES', raw: original, norm, entities: {} };
  }
  if (/\brestaurant\b/i.test(lower) && !/\b(?:kholo|open|jao|history)\b/i.test(`${lower} ${original}`) && (/\b(?:sale|sales|bill|order|orders|kitna|kitni|kitne|kamai|collection|batao|status)\b/i.test(original) || /(?:सेल|कितनी|कितने|कमाई|बिल|ऑर्डर|बताओ)/.test(original))) {
    return { intent: 'QUERY_RESTAURANT', raw: original, norm, entities: {} };
  }
  if (/\blaundry\b/i.test(lower) && !/\b(?:kholo|open|jao)\b/i.test(original)) {
    return { intent: 'QUERY_LAUNDRY', raw: original, norm, entities: {} };
  }
  if (/\bota\b/i.test(lower) && !/\b(?:kholo|open|jao)\b/i.test(original) && !/\b(?:kya\s*hota|what\s*is|kaise)\b/i.test(original)) {
    return { intent: 'QUERY_OTA', raw: original, norm, entities: {} };
  }
  // 5A-Staff. Voice Staff Attendance & Salary Queries ("Ramesh ko aaj half day mark karo", "Ramesh ki salary kitni bani")
  if (
    (/\b(?:half\s*day|present|absent|leave|week\s*off|attendance|haajri)\b/i.test(original) || /(?:हाफ\s*डे|एब्सेंट|प्रेजेंट|छुट्टी|हाजिरी)/.test(original)) &&
    !roomNumber && !occupants
  ) {
    let attStatus = 'P';
    if (/\b(?:half\s*day|hd)\b|हाफ\s*डे/i.test(original)) attStatus = 'HD';
    else if (/\b(?:absent|leave)\b|एब्सेंट|छुट्टी/i.test(original)) attStatus = 'L';
    else if (/\b(?:week\s*off|wo)\b/i.test(original)) attStatus = 'WO';
    const staffM = original.match(/^([A-Za-z\u0900-\u097F]{2,25})\s+(?:ko|ka|ki|ke|is|aaj|half|present|absent|leave)/i);
    const sName = staffM?.[1] && !/^(?:aaj|kal|staff|sab|kisko|kaun|today)$/i.test(staffM[1]) ? staffM[1] : '';
    if (sName) {
      return { intent: 'STAFF_MARK_ATTENDANCE', raw: original, norm, entities: { staffName: sName, status: attStatus } };
    }
  }

  if (
    (/\bsalary\b|पगार|सैलरी/i.test(original)) &&
    !roomNumber && !occupants
  ) {
    const staffM = original.match(/^([A-Za-z\u0900-\u097F]{2,25})\s+(?:ki|ka|ke)\s+(?:salary|पगार|सैलरी)/i);
    const sName = staffM?.[1] && !/^(?:staff|sab|total|kitni|meri|hamari)$/i.test(staffM[1]) ? staffM[1] : '';
    return { intent: 'QUERY_STAFF_SALARY', raw: original, norm, entities: { staffName: sName } };
  }

  // 5A-Owner. Staff / Receptionist / Working Person Earnings & Cash in Hand
  if (
    (/\b(?:receptionist|staff|employee|working\s*person|operator|manager|kaam\s*karne)\b/i.test(original) ||
      /रिसेप्शनिस्ट|स्टाफ/.test(original) ||
      (/\b(?:usne|uske\s*(?:paas|pas)|kiske\s*(?:paas|pas))\b/i.test(original) && /\b(?:collect|cash|earn|kamaya)\b/i.test(original))) &&
    (/\b(?:earn|kamai|collection|kamaya|jama|kitna|revenue|collect|cash)\b/i.test(`${lower} ${original}`) || /(?:कमाया|कमाई|कलेक्शन|कितना|कैश)/.test(original))
  ) {
    const staffM = original.match(/\b(?:mere|hamare|staff|receptionist)?\s*([A-Za-z\u0900-\u097F]{2,20})\s*(?:receptionist|staff|operator)\b/i)
      || original.match(/\b(?:receptionist|staff|operator)\s*([A-Za-z\u0900-\u097F]{2,20})\b/i);
    const sCandidate = staffM?.[1] && !/^(?:mere|hamare|kaun|kis|sab|all|total|aaj|ne|working|person)$/i.test(staffM[1]) ? staffM[1] : '';
    return { intent: 'QUERY_STAFF_EARNINGS', raw: original, norm, entities: { staffName: sCandidate } };
  }

  if (
    (/\b(?:receptionist|staff|employee)\b/i.test(original) || /रिसेप्शनिस्ट|स्टाफ/.test(original)) &&
    (/\b(?:naam|name|kaun|kon|list|batao|dikhao|kitne|who)\b/i.test(original) || /(?:नाम|कौन|लिस्ट|बताओ|दिखाओ|कितने)/.test(original))
  ) {
    return { intent: 'QUERY_STAFF_LIST', raw: original, norm, entities: {} };
  }

  if (
    (/\b(?:kal|yesterday)\b/i.test(original) || /कल/.test(original)) &&
    (/\b(?:earn|kamaya|kamai|collection|paisa|paise|cash|upi|revenue|aaya|hua)\b/i.test(`${lower} ${original}`) || /(?:कमाया|कमाई|कलेक्शन|पैसा|आया|हुआ)/.test(original))
  ) {
    return { intent: 'QUERY_YESTERDAY_COLLECTION', raw: original, norm, entities: {} };
  }

  if (
    (/\b(?:kitne|total|how\s*many)\b/i.test(original) || /कितने|कुल/.test(original)) &&
    (/\b(?:guest|guests|aaye|aye|checkin|arrived)\b/i.test(original) || /गेस्ट|आए/.test(original)) &&
    (/\b(?:aaj|kal|today|yesterday|total)\b/i.test(original) || /आज|कल/.test(original)) &&
    !roomNumber && !mobileNumber && !/\boccupied\b|\bvacant\b/i.test(lower)
  ) {
    return { intent: 'QUERY_GUEST_COUNT', raw: original, norm, entities: {} };
  }

  if (
    (/\b(?:total\s*revenue|overall\s*revenue|total\s*kamai|month\s*revenue|revenue|profit|munafa|pnl|p&l|net\s*income|fayda)\b/i.test(original) || /(?:कुल\s*रेवेन्यू|टोटल\s*रेवेन्यू|टोटल\s*कमाई|मुनाफा|फायदा|प्रॉफिट)/.test(original)) &&
    !/\bcompare\b|\btulna\b/i.test(lower)
  ) {
    return { intent: 'QUERY_REVENUE', raw: original, norm, entities: {} };
  }

  if (
    (/\b(?:room\s*rate|tariff|kiraya|price\s*list|rooms?\s*kitne\s*ka)\b/i.test(original) || /(?:रूम\s*(?:रेट|किराया)|कितने\s*का\s*है)/.test(original)) &&
    !roomNumber && !occupants && !mobileNumber &&
    !/\b(?:change|badlo|update|edit|set)\b|बदलो/i.test(original)
  ) {
    return { intent: 'QUERY_VACANT', raw: original, norm, entities: {} };
  }

  const detailNameM =
    original.match(/\bguest\s+(?:jo\s+)?([A-Za-z\u0900-\u097F]{2,25})(?:\s+hai)?/i) ||
    original.match(/(?:^|\b(?:mujhe|batao|show|dekhna\s*hai|dekhni\s*hai|dikhao|open)\s+|(?:मुझे|दिखाओ|बताओ)\s+)([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})\s+(?:ki|ka|ke|uski|uska|की|का|के|उसकी|उसका)\s+(?:detail|details|data|record|profile|info|history|डिटेल|डाटा|रिकॉर्ड|हिस्ट्री)/i) ||
    original.match(/(?:history|हिस्ट्री)\s+(?:dekhna\s*hai|dekhni\s*hai|dikhao|batao|kholo|दिखाओ|बताओ|खोलो)?\s*([A-Za-z\u0900-\u097F]+(?:\s+[A-Za-z\u0900-\u097F]+){0,2})\s*(?:ki|ka|ke|की|का|के)?/i);
  const wantsHistoryUi = /\bhistory\b|हिस्ट्री/i.test(`${lower} ${original}`);
  const isCheckInLike =
    Boolean(roomNumber) ||
    occupants !== null ||
    totalAmount !== null ||
    /\b(?:checkin|dena\s*hai|dena\s*h|book\s*kar|rupees)\b/i.test(`${lower} ${norm}`);
  if (
    agentMemory?.lastIntent !== 'CHECK_IN' &&
    !isCheckInLike &&
    !/\b(?:directory|page|tab|payment\s*history|booking\s*history|food\s*history|order\s*history|restaurant\s*history)\b/i.test(`${lower} ${original}`) &&
    (detailNameM ||
      (/\b(?:guest\s*record|guest\s*history|customer\s*detail|purana\s*guest|pehle\s*aaya)\b/i.test(original) || /(?:गेस्ट\s*(?:रिकॉर्ड|हिस्ट्री)|पुराना\s*गेस्ट|पहले\s*आया)/.test(original)) ||
      (/\bguest\b/i.test(original) && (guestName || mobileNumber) && occupants === null && !/\bcheckin\b/i.test(lower)))
  ) {
    const rawCand = (detailNameM?.[1] || '')
      .replace(/^(?:mujhe|bhai|sir|mere|hotel|jo|dekhna|dekhni|hai|dikhao|batao|kholo|मुझे|भाई|मेरे|होटल|जो|देखनी|देखना|दिखाओ|बताओ|खोलो)\s+/gi, '')
      .replace(/\s+(?:ki|ka|ke|hai|की|का|के|है)$/i, '')
      .trim();
    const isStop = /^(?:kitne|kaun|kon|kya|record|history|aaye|aye|total|sab|payment|stay|booking|checkout|hai|hain|h|dena|room|rupees?|rs|aur|or|me|mein|ek|do|teen|char)$/i.test(rawCand);
    const pickedName = guestName || (!isStop ? rawCand : '') || '';
    if (pickedName || mobileNumber) {
      return { intent: 'QUERY_GUEST', raw: original, norm, entities: { guestName: pickedName, mobileNumber, openHistoryUi: wantsHistoryUi } };
    }
  }
  if ((/\bcollection\b|\bdrawer\b|\bkamai\b|\bhisab\b/i.test(lower) || /\b(?:aaj\s*kitna\s*(?:cash|upi|card|earn|paisa)|kitna\s*(?:cash|upi)\s*aaya)\b/i.test(original)) && !roomNumber) {
    return { intent: 'QUERY_COLLECTION', raw: original, norm, entities: {} };
  }
  if (/\bdues\b/i.test(lower)) {
    return { intent: 'QUERY_DUES', raw: original, norm, entities: { guestName: effectiveGuestName, roomNumber: effectiveRoomNumber } };
  }
  if (/\barrivals?\b|\baaj\s*ki\s*booking\b|\btoday.*reservations?\b/i.test(lower) || /(?:आज\s*की\s*बुकिंग|कौन\s*आने\s*वाला|अराइवल)/.test(original)) {
    return { intent: 'QUERY_ARRIVALS', raw: original, norm, entities: {} };
  }
  if (roomNumber && !guestName && !mobileNumber && occupants === null && paidAmount === null && (/\b(?:kaun|kon|who|status|detail|bill|kiska|kitna|rate)\b/i.test(original) || /(?:कौन|स्टेटस|बिल|कितना|किसका|रुका|किराया)/.test(original))) {
    return { intent: 'QUERY_ROOM', raw: original, norm, entities: { roomNumber } };
  }

  // 5B. INTENT: OPEN GLOBAL SYSTEM MODALS & NESTED SHORTCUTS
  if (/\b(?:grc|registration\s*card|invoice|bill\s*print|receipt|print\s*bill)\b/i.test(original) || /(?:बिल\s*प्रिंट|रसीद|जीआरसी)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/checkouts', label: 'Stays & Billing (GRC / Invoice)' } };
  }
  if (/\b(?:police\s*(?:(?:ka|ki|ke)\s*)?(?:report|verification|register|list)|thana\s*report|c[\s-]*form|form[\s-]*c|frro)\b/i.test(original) || /(?:पुलिस\s*(?:की\s*)?(?:रिपोर्ट|वेरिफिकेशन|रजिस्टर)|फॉर्म\s*सी)/.test(original)) {
    const wantsDownload = /\b(?:download|dowlaod|downlod|downlaod|csv|export|save|nikal|nikalo|excel|sheet)\b|डाउनलोड/i.test(original);
    const wantsPrint = /\b(?:print|pdf)\b|प्रिंट/i.test(original);
    const autoAction = wantsDownload ? 'download_csv' : wantsPrint ? 'print' : '';
    const datePreset = /\b(?:kal|yesterday)\b|कल/i.test(original)
      ? 'yesterday'
      : /\b(?:7\s*din|week|hafta)\b/i.test(original)
        ? 'last7days'
        : /\b(?:month|mahin[ae])\b/i.test(original)
          ? 'thisMonth'
          : /\b(?:all|sab|sabhi|pura|poora)\b/i.test(original)
            ? 'all'
            : 'today';
    return {
      intent: 'OPEN_MODAL',
      raw: original,
      norm,
      entities: { modal: 'police_report', autoAction, datePreset, label: 'Police Verification & Form-C Report' }
    };
  }
  if (/\b(?:shortcuts?|keyboard\s*shortcuts?)\b/i.test(original) || /शॉर्टकट/.test(original)) {
    return { intent: 'OPEN_MODAL', raw: original, norm, entities: { modal: 'shortcuts', label: 'Keyboard Shortcuts' } };
  }
  if (/\b(?:language\s*(?:settings?|change|badlo)|change\s*language|bhasha\s*(?:change|badlo|settings?)|hindi\s*(?:me|mein)\s*karo|english\s*(?:me|mein)\s*karo)\b/i.test(original) || /(?:भाषा\s*(?:बदलो|सेटिंग)|हिंदी\s*में\s*करो|इंग्लिश\s*में\s*करो)/.test(original)) {
    return { intent: 'OPEN_MODAL', raw: original, norm, entities: { modal: 'language', label: 'Language Settings' } };
  }
  if (/\b(?:change\s*password|password\s*(?:change|badlo|update|reset))\b/i.test(original) || /(?:पासवर्ड\s*(?:बदलो|चेंज))/.test(original)) {
    return { intent: 'OPEN_MODAL', raw: original, norm, entities: { modal: 'change_password', label: 'Change Password' } };
  }
  if (/\b(?:command\s*palette|quick\s*search)\b/i.test(original)) {
    return { intent: 'OPEN_MODAL', raw: original, norm, entities: { modal: 'command_palette', label: 'Command Palette' } };
  }

  // 6. UNIVERSAL DEEP-LINK & NESTED FEATURE ROUTER (Works with OR without "kholo/open"!)
  const combinedText = `${lower} ${original}`;
  const isNavOrActionPhrase =
    /\b(?:kholo|open|dikhao|show|go\s*to|jao|le\s*chalo|karna\s*hai|karo|banao|add|upload|edit|change|badlo|set|settings?|list|tab|page|section|nikalo|dekhna|dekhni|manage|connect|sync|print|download)\b/i.test(combinedText) ||
    /(?:खोलो|दिखाओ|जाओ|ले\s*चलो|करना\s*है|करो|बनाओ|जोड़ो|अपलोड|बदलो|सेटिंग|लिस्ट|देखना|देखनी|निकालो)/.test(original);

  // 6A. Restaurant & POS Nested Tabs (Add Dish, Bulk Menu Upload, Tables/KOT, Order History, Fast POS)
  if (/\b(?:menu|dish|dishes|food\s*item|item\s*code|excel\s*menu|csv\s*menu|bulk\s*upload)\b/i.test(combinedText) || /(?:मेनू|डिश|आइटम\s*जोड़)/.test(original)) {
    if (/\b(?:add|naya|new|create|jodo|jodna|dalna|daalna)\b/i.test(combinedText) || /(?:नया|जोड़|डाल)/.test(original)) {
      return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/pos?tab=menu&action=add', label: 'Restaurant Menu → Add New Dish' } };
    }
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/pos?tab=menu', label: 'Restaurant Menu & Bulk Upload' } };
  }
  if (/\b(?:running\s*kot|kot\s*list|tables?\s*floor|table\s*view|table\s*status|restaurant\s*tables?|all\s*tables?)\b/i.test(combinedText) || /(?:रनिंग\s*केओटी|टेबल\s*स्टेटस)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/pos?tab=tables', label: 'Restaurant Tables & Running KOTs' } };
  }
  if (/\b(?:restaurant\s*history|food\s*(?:order\s*)?history|pos\s*history|food\s*bills?|restaurant\s*bills?|purane\s*food\s*orders?)\b/i.test(combinedText) || /(?:रेस्टोरेंट\s*हिस्ट्री|फूड\s*बिल)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/pos?tab=history', label: 'Restaurant Order History' } };
  }

  // 6B. Property Settings (UPI, FSSAI, WhatsApp Connect, GST Settings)
  if (/\b(?:whatsapp\s*(?:connect|qr|sync|pair|link)|upi\s*(?:id|settings?|change|set)|fssai|hotel\s*settings?|property\s*settings?|gst\s*settings?)\b/i.test(combinedText) || /(?:व्हाट्सएप\s*कनेक्ट|यूपीआई\s*सेटिंग|होटल\s*सेटिंग)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/admin/hostels', label: 'Property Settings (UPI / GST / WhatsApp / FSSAI)' } };
  }

  // 6C. Foreign / International Guests
  if (/\b(?:foreign\s*guests?|international\s*guests?|passport\s*guests?|videshi\s*guests?)\b/i.test(combinedText) || /(?:विदेशी\s*गेस्ट|फॉरेन\s*गेस्ट)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/guests', label: 'Guest Directory (Foreign / FRRO Guests)' } };
  }

  // 6D. Staff, Attendance, Payroll & Salary Slip
  if (/\b(?:payroll|salary\s*slip|staff\s*attendance|attendance\s*sheet|naya\s*staff|add\s*staff|add\s*receptionist|manage\s*staff|employee\s*list)\b/i.test(combinedText) || /(?:सैलरी\s*स्लिप|अटेंडेंस|पेरोल|नया\s*स्टाफ)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/admin/staff', label: 'Staff, Attendance & Payroll' } };
  }

  // 6E. Manage Rooms & Tariffs (Add Room / Edit Room Rate)
  if (/\b(?:add\s*room|naya\s*room|new\s*room|manage\s*rooms?|room\s*settings?|tariff\s*settings?|room\s*rate\s*(?:change|badlo|update|edit))\b/i.test(combinedText) || /(?:नया\s*रूम|कमरा\s*जोड़|रूम\s*रेट\s*बदलो)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/admin/rooms', label: 'Manage Rooms & Tariffs' } };
  }

  // 6F. GST / Broker / Discount on Check-In (only when not asking for GST report/settings)
  if (/\b(?:gst\s*report|shift\s*handover|profit\s*and\s*loss|pnl\s*report|monthly\s*report|financial\s*report|expense\s*report)\b/i.test(combinedText) || /(?:जीएसटी\s*रिपोर्ट|मंथली\s*रिपोर्ट|शिफ्ट\s*हैंडओवर)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/admin/reports', label: 'Financial & GST Reports' } };
  }
  if (/\b(?:gst|tax|discount|broker|commission|extra\s*bed)\b/i.test(original) || /(?:जीएसटी|टैक्स|डिस्काउंट|ब्रोकर|कमीशन|एक्स्ट्रा\s*बेड)/.test(original)) {
    return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/checkin', label: 'Check-In (GST / Broker / Discount)' } };
  }

  // 6G. General Navigation Across All Modules (never steal active multi-turn flows or count/status questions!)
  const isQuestionPhrase = /\b(?:kitne|kitna|kaun|kon|kya|how\s*many|vacant|khali)\b|कितने|कितना|कौन|क्या|खाली/i.test(combinedText);
  const isActiveFlowReply = Boolean(agentMemory?.lastIntent && ['CHECK_IN', 'CHECK_OUT', 'EXTEND_STAY', 'COLLECT_PAYMENT'].includes(agentMemory.lastIntent) && (hasAnyEntity || isFullPaid || isHalfPaid));
  if (!isQuestionPhrase && !isActiveFlowReply && (isNavOrActionPhrase || original.trim().split(/\s+/).length <= 3)) {
    if (/\bhistory\b/i.test(lower)) {
      if (/\bpayment\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/payments', label: 'Payment History' } };
      if (/\bguests?\b|गेस्ट/i.test(original)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/guests', label: 'Guest History' } };
      if (/\breservations\b|\bbooking\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/reservations', label: 'Booking History' } };
      if (/\bcheckout\b|\bstay\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/checkouts', label: 'Stay & Checkout History' } };
      return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/register', label: 'Daily Register & History' } };
    }
    if (/\bdashboard\b|\bhome\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/dashboard', label: 'Dashboard' } };
    if (/\bcheckin\b/i.test(lower)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/checkin', label: 'Check-In' } };
    if (/\breservations\b|\bbookings?\b|\badvance\s*booking\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/reservations', label: 'Reservations' } };
    if (/\brestaurant\b|\bpos\b|\bcafe\b|\bkitchen\b|\bfood\s*billing\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/pos?tab=pos', label: 'Restaurant POS' } };
    if (/\blaundry\b|\bdhobi\b|\blinen\b|\bbedsheet\b|\btowel\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/laundry', label: 'Laundry & Linen' } };
    if (/\bota\b|\bmakemytrip\b|\bmmt\b|\bgoibibo\b|\bbooking\.com\b|\bical\b|\bchannel\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/ota-sync', label: 'OTA Channel Sync' } };
    if (/\breports?\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/admin/reports', label: 'Financial Reports' } };
    if (/\bstaff\b|\bemployees?\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/admin/staff', label: 'Manage Staff & Payroll' } };
    if (/\b(?:hostels?|propert(?:y|ies)|hotels?)\b/i.test(original) && isNavOrActionPhrase) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/admin/hostels', label: 'Manage Properties' } };
    if (/\b(?:guests?|customers?|clients?|directory)\b/i.test(original) || /(?:गेस्ट\s*डायरेक्टरी)/.test(original)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/guests', label: 'Guest Directory' } };
    if (/\bregister\b|\bexpenses\b|\bdaybook\b|\brokad\b|\bgalla\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/register', label: 'Daily Register & Expenses' } };
    if (/\brooms?\b/i.test(combinedText) && !roomNumber) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/rooms', label: 'Rooms View' } };
    if (/\bpayments?\b/i.test(combinedText) && !isFullPaid && !isHalfPaid) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/payments', label: 'Payments' } };
    if (/\bcheckout\b|\bstays?\b/i.test(combinedText)) return { intent: 'NAVIGATE', raw: original, norm, entities: { path: '/checkouts', label: 'Active Stays & Checkouts' } };
  }

  // 6B. HOSPITALITY & SOFTWARE EXPERT Q&A (Built-in open-source hotel glossary)
  const knowledgeHit = matchHospitalityKnowledge(original);
  if (knowledgeHit) {
    return { intent: 'KNOWLEDGE_QA', raw: original, norm, entities: { hi: knowledgeHit.hi, en: knowledgeHit.en } };
  }

  // 7. UNIVERSAL MULTI-TURN FOLLOW-UP & LIVE CORRECTION MERGER (Works for ALL 4 Flows!)
  // Handles out-of-order slot filling AND corrections on active confirmation cards (e.g., "Nahi room 105", "Rate 2000", "UPI se")
  const activeFlowIntents = ['CHECK_IN', 'CHECK_OUT', 'EXTEND_STAY', 'COLLECT_PAYMENT'];
  if (agentMemory?.lastIntent && activeFlowIntents.includes(agentMemory.lastIntent) && hasAnyEntity) {
    return mergeWithActiveFlow(agentMemory.lastIntent, Boolean(hasPendingAction));
  }

  // 7B. SMART SITUATIONAL ROOM-STATE AUTO-DETECTION (Takes priority over fuzzy Naive-Bayes!)
  // - Occupied room + money -> COLLECT_PAYMENT
  // - Vacant room + (duration / guest / money / occupants) -> CHECK_IN (never EXTEND_STAY on a vacant room!)
  if (roomNumber) {
    const matchedRoomObj = rooms.find(
      (r) => String(r.roomNumber || '').replace(/\s+/g, '').toUpperCase() === String(roomNumber).replace(/\s+/g, '').toUpperCase()
    );
    if (matchedRoomObj?.isOccupied && (paidAmount || totalAmount)) {
      return {
        intent: 'COLLECT_PAYMENT',
        raw: original,
        norm,
        autoInferred: true,
        changedFields: buildChangedFields(),
        entities: {
          roomNumber,
          guestName,
          amount: paidAmount || totalAmount,
          paymentMethod: paymentMethod || 'Cash'
        }
      };
    }
    if (matchedRoomObj && !matchedRoomObj.isOccupied && (durationDays || durationHours || occupants || mobileNumber || guestName || paidAmount || totalAmount)) {
      return {
        intent: 'CHECK_IN',
        raw: original,
        norm,
        autoInferred: true,
        changedFields: buildChangedFields(),
        entities: {
          roomNumber,
          guestName,
          guest2Name,
          mobileNumber,
          occupants,
          durationDays,
          durationHours,
          isMorningCheckout,
          isBackdated: backdatedInfo.isBackdated,
          backdatedCheckInIso: backdatedInfo.backdatedCheckInIso,
          backdatedLabel: backdatedInfo.backdatedLabel,
          totalAmount,
          explicitTariff,
          paidAmount,
          isFullPaid,
          isHalfPaid,
          paymentMethod: paymentMethod || ''
        }
      };
    }
  }

  // 8. SELF-LEARNED HOTEL BRAIN + PRE-TRAINED INDIAN HOTEL CORPUS (Naive-Bayes + Learned Phrases)
  const learnedHit = classifyWithLearnedBrain(original, learnedBrain);
  if (learnedHit?.intent) {
    return {
      intent: learnedHit.intent,
      raw: original,
      norm,
      learnedMatch: true,
      confidence: learnedHit.confidence,
      changedFields: buildChangedFields(),
      entities: {
        roomNumber: roomNumber || agentMemory?.lastRoomNumber || '',
        guestName,
        mobileNumber,
        occupants,
        durationDays: durationDays || (learnedHit.intent === 'EXTEND_STAY' ? null : null),
        durationHours,
        isMorningCheckout,
        totalAmount,
        explicitTariff,
        paidAmount,
        amount: paidAmount || totalAmount || null,
        extensionPayment: paidAmount || totalAmount || 0,
        isFullPaid,
        isHalfPaid,
        paymentMethod: paymentMethod || (learnedHit.intent === 'CHECK_OUT' || learnedHit.intent === 'COLLECT_PAYMENT' ? 'Cash' : '')
      }
    };
  }

  // 9. SMART INTENTLESS AUTO-DETECTION (No active flow & no explicit keyword — infer directly from spoken entities!)
  // e.g. "Rahul Sharma 9876543210 room 104" or "Room 104 2 din" -> auto-starts CHECK_IN!
  // e.g. Occupied "Room 102 500 UPI" -> auto-starts COLLECT_PAYMENT!
  // e.g. Bare "Room 102" -> QUERY_ROOM if occupied, CHECK_IN if vacant!
  if (hasAnyEntity) {
    const matchedRoomObj = roomNumber
      ? rooms.find((r) => String(r.roomNumber || '').toUpperCase() === String(roomNumber).toUpperCase())
      : null;

    if (matchedRoomObj?.isOccupied) {
      if (paidAmount || totalAmount) {
        return {
          intent: 'COLLECT_PAYMENT',
          raw: original,
          norm,
          autoInferred: true,
          changedFields: buildChangedFields(),
          entities: {
            roomNumber,
            guestName,
            amount: paidAmount || totalAmount,
            paymentMethod: paymentMethod || 'Cash'
          }
        };
      }
      return { intent: 'QUERY_ROOM', raw: original, norm, autoInferred: true, entities: { roomNumber } };
    }

    if (mobileNumber || (matchedRoomObj && !matchedRoomObj.isOccupied) || (guestName && (durationDays || totalAmount || paidAmount || occupants))) {
      return {
        intent: 'CHECK_IN',
        raw: original,
        norm,
        autoInferred: true,
        changedFields: buildChangedFields(),
        entities: {
          roomNumber,
          guestName,
          guest2Name,
          mobileNumber,
          occupants,
          durationDays,
          durationHours,
          isMorningCheckout,
          totalAmount,
          explicitTariff,
          paidAmount,
          isFullPaid,
          isHalfPaid,
          paymentMethod: paymentMethod || ''
        }
      };
    }
  }

  return {
    intent: 'UNKNOWN',
    raw: original,
    norm,
    entities: { roomNumber, guestName, mobileNumber, totalAmount, paidAmount, paymentMethod }
  };
}
