import { parseHotelVoiceCommand, devanagariToHinglish, toEnglishNameCase } from '../src/utils/voiceCommandParser.js';

const rooms = [
  { _id: 'r1', roomNumber: '12', status: 'vacant', isOccupied: false, price24h: 1200, roomType: { name: 'Double', basePrice: 1200 } },
  { _id: 'r2', roomNumber: 'A 001', status: 'vacant', isOccupied: false, price24h: 1800, roomType: { name: 'Suite', basePrice: 1800 } },
  { _id: 'r3', roomNumber: '104', status: 'occupied', isOccupied: true, price24h: 1000, roomType: { name: 'Single', basePrice: 1000 } },
  { _id: 'r4', roomNumber: '205', status: 'occupied', isOccupied: true, price24h: 1500, roomType: { name: 'Deluxe', basePrice: 1500 } }
];

const activeStays = [
  { _id: 's1', room: { roomNumber: '104' }, guest: { fullName: 'Aman Verma' }, totalAmount: 2000, paidAmount: 500 },
  { _id: 's2', room: { roomNumber: '205' }, guest: { fullName: 'Priya Singh' }, totalAmount: 1500, paidAmount: 1500 }
];

const cases = [
  // --- 1-Line Check-In Permutations ---
  {
    name: 'Check-In Hindi 1-line: रूम नंबर 12 देना है 1000 में 2 गेस्ट आए हैं',
    run: () => parseHotelVoiceCommand('रूम नंबर 12 देना है 1000 में 2 गेस्ट आए हैं', { rooms, activeStays }),
    check: (r) => r.intent === 'CHECK_IN' && r.entities.roomNumber === '12' && r.entities.totalAmount === 1000 && r.entities.occupants === 2 && !r.entities.guestName
  },
  {
    name: 'Check-In Hinglish 1-line with name & mobile',
    run: () => parseHotelVoiceCommand('room 12 me naam Rahul Sharma 9876543210 2 guest 1500 rate 500 upi advance', { rooms, activeStays }),
    check: (r) =>
      r.intent === 'CHECK_IN' &&
      r.entities.roomNumber === '12' &&
      r.entities.guestName === 'Rahul Sharma' &&
      r.entities.mobileNumber === '9876543210' &&
      r.entities.occupants === 2 &&
      r.entities.totalAmount === 1500 &&
      r.entities.paidAmount === 500 &&
      r.entities.paymentMethod === 'UPI'
  },
  {
    name: 'Check-In Alphanumeric room A 001 with couple',
    run: () => parseHotelVoiceCommand('room A 001 couple check in 1800 full paid cash', { rooms, activeStays }),
    check: (r) =>
      r.intent === 'CHECK_IN' &&
      r.entities.roomNumber === 'A 001' &&
      r.entities.occupants === 2 &&
      r.entities.totalAmount === 1800 &&
      r.entities.isFullPaid === true &&
      r.entities.paymentMethod === 'Cash' &&
      !r.entities.guestName
  },
  {
    name: 'Check-In Backdated 2 hours ago',
    run: () => parseHotelVoiceCommand('room 12 me 2 ghante purana checkin 1 guest', { rooms, activeStays }),
    check: (r) => r.intent === 'CHECK_IN' && r.entities.roomNumber === '12' && r.entities.isBackdated === true && r.entities.occupants === 1
  },
  {
    name: 'Check-In 10 AM morning checkout',
    run: () => parseHotelVoiceCommand('room 12 check in subah 10 baje checkout 2 log', { rooms, activeStays }),
    check: (r) => r.intent === 'CHECK_IN' && r.entities.roomNumber === '12' && r.entities.isMorningCheckout === true && r.entities.occupants === 2
  },

  // --- Cross-Field Pollution Traps ---
  {
    name: 'Trap: Full payment Hindi never leaks into guestName or ₹2',
    run: () => parseHotelVoiceCommand('फुल पेमेंट कर दो', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'payment' } }),
    check: (r) => !r.entities.guestName && r.entities.isFullPaid === true && r.entities.paidAmount === null
  },
  {
    name: 'Trap: Random Hindi city phrase never leaks into guestName',
    run: () => parseHotelVoiceCommand('इंदौर से आए हैं', { rooms, activeStays }),
    check: (r) => !r.entities.guestName
  },
  {
    name: 'Trap: House number in address never overwrites totalAmount',
    run: () => parseHotelVoiceCommand('address house no 450 Indore dalo', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'address' } }),
    check: (r) => r.entities.totalAmount === null && !r.entities.guestName && /450.*Indore/i.test(r.entities.address || '')
  },
  {
    name: 'Trap: Aadhaar card never sets paymentMethod=Card or guestName',
    run: () => parseHotelVoiceCommand('aadhaar card number 9876 5432 1012 likho', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'idProofNumber' } }),
    check: (r) => !r.entities.guestName && !r.entities.paymentMethod && r.entities.idProofType === 'Aadhaar' && r.entities.idProofNumber === '9876 5432 1012'
  },
  {
    name: 'Trap: PAN card never sets paymentMethod=Card',
    run: () => parseHotelVoiceCommand('pan card ABCDE1234F dalo', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'idProofNumber' } }),
    check: (r) => !r.entities.guestName && !r.entities.paymentMethod && r.entities.idProofType === 'PAN Card' && /ABCDE1234F/i.test(r.entities.idProofNumber || '')
  },
  {
    name: 'Trap: Greeting Good Morning never becomes guestName',
    run: () => parseHotelVoiceCommand('गुड मॉर्निंग', { rooms, activeStays }),
    check: (r) => r.intent === 'HUMAN_TALK' && !r.entities?.guestName
  },
  {
    name: 'Trap: Room vacancy question never becomes guestName',
    run: () => parseHotelVoiceCommand('रूम 12 खाली है क्या', { rooms, activeStays }),
    check: (r) => !r.entities?.guestName
  },

  // --- Multi-Turn Slot Follow-ups ---
  {
    name: 'Slot follow-up: Bare name when lastAskedSlot === guestName',
    run: () => parseHotelVoiceCommand('Harsh Khandelwal', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'guestName' } }),
    check: (r) => r.entities.guestName === 'Harsh Khandelwal'
  },
  {
    name: 'Slot follow-up: Bare mobile number',
    run: () => parseHotelVoiceCommand('9876543210', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'mobile' } }),
    check: (r) => r.entities.mobileNumber === '9876543210' && !r.entities.guestName
  },
  {
    name: 'Slot follow-up: Bare occupants count',
    run: () => parseHotelVoiceCommand('3', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'occupants' } }),
    check: (r) => r.entities.occupants === 3 && !r.entities.guestName
  },
  {
    name: 'Slot follow-up: Zero advance ("koi advance nahi")',
    run: () => parseHotelVoiceCommand('koi advance nahi baad me denge', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'payment' } }),
    check: (r) => r.entities.paidAmount === 0 && !r.entities.guestName
  },
  {
    name: 'Slot follow-up: Gender female',
    run: () => parseHotelVoiceCommand('gender female', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'gender' } }),
    check: (r) => r.entities.gender === 'Female' && !r.entities.guestName
  },

  // --- Check-Out / Extend / Payment / Expense / Queries ---
  {
    name: 'Check-Out room 104 cash',
    run: () => parseHotelVoiceCommand('104 checkout cash', { rooms, activeStays }),
    check: (r) => r.intent === 'CHECK_OUT' && r.entities.roomNumber === '104' && r.entities.paymentMethod === 'Cash'
  },
  {
    name: 'Check-Out by guest name Aman Verma',
    run: () => parseHotelVoiceCommand('Aman Verma ka checkout kar do upi se', { rooms, activeStays }),
    check: (r) => r.intent === 'CHECK_OUT' && r.entities.guestName === 'Aman Verma' && r.entities.paymentMethod === 'UPI'
  },
  {
    name: 'Extend stay 104 by 2 days',
    run: () => parseHotelVoiceCommand('room 104 ko 2 din extend kardo', { rooms, activeStays }),
    check: (r) => r.intent === 'EXTEND_STAY' && r.entities.roomNumber === '104' && r.entities.durationDays === 2
  },
  {
    name: 'Collect payment 500 UPI from 104',
    run: () => parseHotelVoiceCommand('room 104 se 500 upi payment jama karo', { rooms, activeStays }),
    check: (r) => r.intent === 'COLLECT_PAYMENT' && r.entities.roomNumber === '104' && r.entities.amount === 500 && r.entities.paymentMethod === 'UPI'
  },
  {
    name: 'Add Expense: Doodh 250 cash',
    run: () => parseHotelVoiceCommand('expense doodh 250 cash', { rooms, activeStays }),
    check: (r) => r.intent === 'ADD_EXPENSE' && r.entities.amount === 250 && r.entities.paymentMethod === 'Cash' && /doodh/i.test(r.entities.title || '')
  },
  {
    name: 'Query Vacant rooms Hindi',
    run: () => parseHotelVoiceCommand('कितने रूम खाली हैं', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_VACANT'
  },
  {
    name: 'Query Dues Hinglish',
    run: () => parseHotelVoiceCommand('kitna paisa baaki hai aaj', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_DUES'
  },
  {
    name: 'Query Today Collection',
    run: () => parseHotelVoiceCommand('aaj kitna collection hua', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_COLLECTION'
  },
  {
    name: 'Query Today Summary',
    run: () => parseHotelVoiceCommand('aaj ka poora summary batao', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_SUMMARY'
  },
  {
    name: 'Calculator expression',
    run: () => parseHotelVoiceCommand('1500 + 350 kitna hota hai', { rooms, activeStays }),
    check: (r) => r.intent === 'HUMAN_TALK' && /1,?850/.test(r.entities?.text || '')
  },
  {
    name: 'Capabilities query',
    run: () => parseHotelVoiceCommand('is software me kya kya features hain', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_CAPABILITIES'
  },
  {
    name: 'Room maintenance mode',
    run: () => parseHotelVoiceCommand('room 12 maintenance me daal do ac kharab hai', { rooms, activeStays }),
    check: (r) => r.intent === 'ROOM_MAINTENANCE' && r.entities.roomNumber === '12'
  },
  {
    name: 'Confirm pending action',
    run: () => parseHotelVoiceCommand('haan confirm kardo', { rooms, activeStays, hasPendingAction: true }),
    check: (r) => r.intent === 'CONFIRM'
  },
  {
    name: 'Confirm pending action (okk / confirm karo)',
    run: () => [
      parseHotelVoiceCommand('okk', { rooms, activeStays, hasPendingAction: true }),
      parseHotelVoiceCommand('confirm karo', { rooms, activeStays, hasPendingAction: true })
    ],
    check: ([r1, r2]) => r1.intent === 'CONFIRM' && r2.intent === 'CONFIRM'
  },
  {
    name: 'Trap: 9-digit mobile on Step 2 NEVER becomes price/totalAmount',
    run: () => parseHotelVoiceCommand('987654321', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'mobileNumber' } }),
    check: (r) => r.entities.totalAmount === null && r.entities.paidAmount === null && r.entities.incompleteMobile === '987654321'
  },
  {
    name: 'Trap: 10-digit spaced mobile NEVER becomes price',
    run: () => parseHotelVoiceCommand('mobile number 98765 43210', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'mobileNumber' } }),
    check: (r) => r.entities.mobileNumber === '9876543210' && r.entities.totalAmount === null && r.entities.paidAmount === null
  },
  {
    name: 'Address dalna hai Indore',
    run: () => parseHotelVoiceCommand('address dalna hai Indore Vijay Nagar', { rooms, activeStays, agentMemory: { lastIntent: 'CHECK_IN', lastAskedSlot: 'address' } }),
    check: (r) => /Indore Vijay Nagar/i.test(r.entities.address || '') && !r.entities.guestName
  },
  {
    name: 'Owner Query: aaj kitna cash aaya',
    run: () => parseHotelVoiceCommand('aaj kitna cash aaya', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_COLLECTION'
  },
  {
    name: 'Owner Query: receptionist earnings',
    run: () => parseHotelVoiceCommand('mere harsh receptionist ne kitna earn kiya', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_STAFF_EARNINGS' && /harsh/i.test(r.entities?.staffName || '')
  },
  {
    name: 'Owner Query: today & yesterday guest count',
    run: () => parseHotelVoiceCommand('aaj total kitne guest aaye the kal kitne aaye', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_GUEST_COUNT'
  },
  {
    name: 'Owner Query: total revenue',
    run: () => parseHotelVoiceCommand('mera total revenue kya hai', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_REVENUE'
  },
  {
    name: 'Owner Query: Harsh ki detail batao',
    run: () => parseHotelVoiceCommand('Harsh ki detail batao', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_GUEST' && /Harsh/i.test(r.entities?.guestName || '')
  },
  {
    name: 'Owner Query: profit / munafa',
    run: () => parseHotelVoiceCommand('aaj ka profit munafa kitna hua', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_REVENUE'
  },
  {
    name: 'Owner Query: room rate / kiraya list',
    run: () => parseHotelVoiceCommand('room rate kya hai', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_VACANT'
  },
  {
    name: 'Hotel Module: GRC / invoice print',
    run: () => parseHotelVoiceCommand('bill print grc chahiye', { rooms, activeStays }),
    check: (r) => r.intent === 'NAVIGATE' && r.entities?.path === '/checkouts'
  },
  {
    name: 'Owner Query: mere receptionist ka naam batao',
    run: () => parseHotelVoiceCommand('mere receptionist ka naam batao', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_STAFF_LIST'
  },
  {
    name: 'Owner Query: kal kitna kamaya',
    run: () => parseHotelVoiceCommand('kal kitna kamaya', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_YESTERDAY_COLLECTION' || (r.intent === 'QUERY_ANALYTICS' && r.entities?.range === 'yesterday')
  },
  {
    name: 'Screenshot exact phrase: मुझे कल का रेवेन्यू जानना है',
    run: () => parseHotelVoiceCommand('मुझे कल का रेवेन्यू जानना है', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_ANALYTICS' && r.entities?.range === 'yesterday'
  },
  {
    name: 'Date filter: parso kitna cash aaya',
    run: () => parseHotelVoiceCommand('parso kitna cash aaya', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_ANALYTICS' && r.entities?.range === 'day_before_yesterday'
  },
  {
    name: 'Date filter: 1 month ka revenue batao',
    run: () => parseHotelVoiceCommand('1 month ka revenue batao', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_ANALYTICS' && r.entities?.range === 'last_30_days'
  },
  {
    name: 'Owner Query: working person cash & collection',
    run: () => parseHotelVoiceCommand('mere working person ne kitna collect kiya uske paas kitna cash hai', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_STAFF_EARNINGS'
  },
  {
    name: 'Owner Query: guest jo Abhishek hai uski detail do',
    run: () => parseHotelVoiceCommand('guest jo Abhishek hai uski detail do', {
      rooms,
      activeStays: [...activeStays, { _id: 's3', room: { roomNumber: '13' }, guest: { fullName: 'Abhishek Yadav' } }]
    }),
    check: (r) => r.intent === 'QUERY_GUEST' && /Abhishek/i.test(r.entities?.guestName || '')
  },
  {
    name: 'Guest History UI: mujhe history dekhna hai Harsh ki',
    run: () => parseHotelVoiceCommand('mujhe history dekhna hai Harsh ki', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_GUEST' && /Harsh/i.test(r.entities?.guestName || '') && r.entities?.openHistoryUi === true
  },
  {
    name: 'Guest Disambiguation follow-up: dusra wala dikhao',
    run: () => parseHotelVoiceCommand('dusra wala dikhao', {
      rooms,
      activeStays,
      agentMemory: {
        lastIntent: 'QUERY_GUEST_DISAMBIGUATE',
        guestCandidates: [{ _id: '1', fullName: 'Harsh Khandelwal' }, { _id: '2', fullName: 'Harsh Sharma' }]
      }
    }),
    check: (r) => r.intent === 'SELECT_GUEST_MATCH' && r.entities?.index === 1
  },
  {
    name: 'Screenshot exact: मुझे रजत की हिस्ट्री दिखाओ',
    run: () => parseHotelVoiceCommand('मुझे रजत की हिस्ट्री दिखाओ', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_GUEST' && /रजत/.test(r.entities?.guestName || '') && r.entities?.openHistoryUi === true
  },
  {
    name: 'Screenshot exact: फर्स्ट वाला disambiguation',
    run: () => parseHotelVoiceCommand('फर्स्ट वाला', {
      rooms,
      activeStays,
      agentMemory: {
        lastIntent: 'QUERY_GUEST_DISAMBIGUATE',
        guestCandidates: [{ _id: '1', fullName: 'Rajat' }, { _id: '2', fullName: 'Rajat Chaturvedi' }]
      }
    }),
    check: (r) => r.intent === 'SELECT_GUEST_MATCH' && r.entities?.index === 0
  },
  {
    name: 'Voice Staff: Ramesh ko aaj half day mark karo',
    run: () => parseHotelVoiceCommand('Ramesh ko aaj half day mark karo', { rooms, activeStays }),
    check: (r) => r.intent === 'STAFF_MARK_ATTENDANCE' && /Ramesh/i.test(r.entities?.staffName || '') && r.entities?.status === 'HD'
  },
  {
    name: 'Voice Staff: Ramesh ki salary kitni bani',
    run: () => parseHotelVoiceCommand('Ramesh ki salary kitni bani', { rooms, activeStays }),
    check: (r) => r.intent === 'QUERY_STAFF_SALARY' && /Ramesh/i.test(r.entities?.staffName || '')
  },
  {
    name: 'Devanagari->Hinglish: मुझे हर्ष की हिस्ट्री देखनी है',
    run: () => ({
      hinglish: devanagariToHinglish('मुझे हर्ष की हिस्ट्री देखनी है'),
      parsed: parseHotelVoiceCommand('मुझे हर्ष की हिस्ट्री देखनी है', { rooms, activeStays })
    }),
    check: ({ hinglish, parsed }) =>
      hinglish === 'mujhe harsh ki history dekhni hai' &&
      parsed.intent === 'QUERY_GUEST' &&
      devanagariToHinglish(parsed.entities?.guestName) === 'harsh' &&
      parsed.entities?.openHistoryUi === true
  },
  {
    name: 'Check-In 1-line Hinglish: 1 guest hai room 12 dena hai aur 100 rupees me',
    run: () => parseHotelVoiceCommand('1 guest hai room 12 dena hai aur 100 rupees me', { rooms, activeStays }),
    check: (r) => r.intent === 'CHECK_IN' && r.entities?.roomNumber === '12' && r.entities?.occupants === 1 && r.entities?.totalAmount === 100 && r.entities?.explicitTariff === true
  },
  {
    name: 'Check-In 1-line Hindi with ₹ symbol: एक गेस्ट है रूम 12 देना है और ₹100 में',
    run: () => parseHotelVoiceCommand('एक गेस्ट है रूम 12 देना है और ₹100 में', { rooms, activeStays }),
    check: (r) => r.intent === 'CHECK_IN' && r.entities?.roomNumber === '12' && r.entities?.occupants === 1 && r.entities?.totalAmount === 100 && r.entities?.explicitTariff === true
  },
  {
    name: 'Check-In 1-line Hindi word सौ: सौ रुपये में रूम 12 देना है एक गेस्ट है',
    run: () => parseHotelVoiceCommand('सौ रुपये में रूम 12 देना है एक गेस्ट है', { rooms, activeStays }),
    check: (r) => r.intent === 'CHECK_IN' && r.entities?.roomNumber === '12' && r.entities?.occupants === 1 && r.entities?.totalAmount === 100
  },
  {
    name: 'Nested Voice: restaurant menu me naya dish add karo',
    run: () => parseHotelVoiceCommand('restaurant menu me naya dish add karo', { rooms, activeStays }),
    check: (r) => r.intent === 'NAVIGATE' && r.entities?.path === '/pos?tab=menu&action=add'
  },
  {
    name: 'Nested Voice: menu upload karna hai',
    run: () => parseHotelVoiceCommand('menu upload karna hai', { rooms, activeStays }),
    check: (r) => r.intent === 'NAVIGATE' && r.entities?.path === '/pos?tab=menu'
  },
  {
    name: 'Nested Voice: running kot tables dikhao',
    run: () => parseHotelVoiceCommand('running kot tables dikhao', { rooms, activeStays }),
    check: (r) => r.intent === 'NAVIGATE' && r.entities?.path === '/pos?tab=tables'
  },
  {
    name: 'Nested Voice: foreign guests dikhao',
    run: () => parseHotelVoiceCommand('foreign guests dikhao', { rooms, activeStays }),
    check: (r) => r.intent === 'NAVIGATE' && r.entities?.path === '/guests'
  },
  {
    name: 'Nested Voice: whatsapp connect karna hai',
    run: () => parseHotelVoiceCommand('whatsapp connect karna hai', { rooms, activeStays }),
    check: (r) => r.intent === 'NAVIGATE' && r.entities?.path === '/admin/hostels'
  },
  {
    name: 'Nested Voice: payroll attendance sheet dikhao',
    run: () => parseHotelVoiceCommand('payroll attendance sheet dikhao', { rooms, activeStays }),
    check: (r) => r.intent === 'NAVIGATE' && r.entities?.path === '/admin/staff'
  },
  {
    name: 'Cancel / Reset flow',
    run: () => parseHotelVoiceCommand('cancel kardo', { rooms, activeStays, hasPendingAction: true }),
    check: (r) => r.intent === 'CANCEL'
  },
  {
    name: '2-Guest Follow-up: guest2Name Hinglish never wipes guestName',
    run: () => parseHotelVoiceCommand('Priya Verma', {
      rooms,
      activeStays,
      agentMemory: {
        lastIntent: 'CHECK_IN',
        lastAskedSlot: 'guest2Name',
        lastDraft: { roomNumber: '12', occupants: 2, guestName: 'Rahul Sharma', mobileNumber: '9876543210', totalAmount: 1000 }
      }
    }),
    check: (r) => r.intent === 'CHECK_IN' && r.entities?.guestName === 'Rahul Sharma' && r.entities?.guest2Name === 'Priya Verma'
  },
  {
    name: '2-Guest Follow-up Hindi: प्रिया वर्मा converts to English & sets guest2Name',
    run: () => parseHotelVoiceCommand('दूसरे गेस्ट का नाम प्रिया वर्मा है', {
      rooms,
      activeStays,
      agentMemory: {
        lastIntent: 'CHECK_IN',
        lastAskedSlot: 'guest2Name',
        lastDraft: { roomNumber: '12', occupants: 2, guestName: 'Rahul Sharma', mobileNumber: '9876543210', totalAmount: 1000 }
      }
    }),
    check: (r) =>
      r.intent === 'CHECK_IN' &&
      r.entities?.guestName === 'Rahul Sharma' &&
      r.entities?.guest2Name === 'Priya Verma' &&
      !/[\u0900-\u097F]/.test(r.entities?.guest2Name || '')
  },
  {
    name: 'Hindi Name Typing Fix: राहुल शर्मा saves in English Rahul Sharma',
    run: () => parseHotelVoiceCommand('राहुल शर्मा', {
      rooms,
      activeStays,
      agentMemory: {
        lastIntent: 'CHECK_IN',
        lastAskedSlot: 'guestName',
        lastDraft: { roomNumber: '12', occupants: 1, totalAmount: 1000 }
      }
    }),
    check: (r) => r.intent === 'CHECK_IN' && r.entities?.guestName === 'Rahul Sharma'
  },
  {
    name: 'Hindi Conjunct Name Fix: अभिषेक खंडेलवाल -> Abhishek Khandelwal',
    run: () => toEnglishNameCase('अभिषेक खंडेलवाल'),
    check: (res) => res === 'Abhishek Khandelwal'
  }
];

let failed = 0;
for (let i = 0; i < cases.length; i++) {
  const c = cases[i];
  const res = c.run();
  const ok = Boolean(c.check(res));
  console.log(`${ok ? 'PASS' : 'FAIL'} [${i + 1}/${cases.length}] ${c.name}`);
  if (!ok) {
    failed++;
    console.log('   Got:', JSON.stringify(res));
  }
}

console.log(`\nSummary: ${cases.length - failed}/${cases.length} passed`);
process.exit(failed > 0 ? 1 : 0);
