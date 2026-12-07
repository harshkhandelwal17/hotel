/**
 * NX Hostel / Hotel — Scalable Software Capability Registry
 * Single source of truth describing every authorized operation the AI Voice Operating System
 * can discover, authorize (RBAC), confirm, execute, and audit.
 *
 * Adding a new module or action here automatically exposes it via GET /api/voice-agent/capabilities.
 */

const VOICE_CAPABILITY_REGISTRY = [
  // 1. CHECK-IN & STAYS
  {
    id: 'checkin.create',
    module: 'Front Desk / Check-In',
    feature: 'Walk-In, Backdated & Returning Guest Check-In',
    intent: 'CHECK_IN',
    actionType: 'CREATE',
    requiredParams: ['roomNumber', 'guestName', 'mobileNumber', 'totalAmount'],
    optionalParams: ['durationDays', 'durationHours', 'isMorningCheckout', 'isBackdated', 'backdatedCheckInIso', 'paidAmount', 'paymentMethod', 'occupants'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/stays',
    dbModels: ['Guest', 'Stay', 'Room', 'Payment']
  },
  {
    id: 'stay.checkout',
    module: 'Active Stays & Checkouts',
    feature: 'Process Guest Check-Out & Final Settlement',
    intent: 'CHECK_OUT',
    actionType: 'UPDATE',
    requiredParams: ['roomNumber_or_guestName'],
    optionalParams: ['checkoutPayment', 'paymentMethod'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/stays/:id/checkout',
    dbModels: ['Stay', 'Room', 'Payment']
  },
  {
    id: 'stay.extend',
    module: 'Active Stays & Checkouts',
    feature: 'Extend Active Stay Duration',
    intent: 'EXTEND_STAY',
    actionType: 'UPDATE',
    requiredParams: ['roomNumber_or_guestName', 'durationDays'],
    optionalParams: ['extensionPayment', 'paymentMethod'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/stays/:id/extend',
    dbModels: ['Stay', 'Payment']
  },
  {
    id: 'stay.shift',
    module: 'Active Stays & Checkouts',
    feature: 'Shift / Transfer Active Guest to Another Vacant Room',
    intent: 'SHIFT_ROOM',
    actionType: 'UPDATE',
    requiredParams: ['fromRoomNumber', 'toRoomNumber'],
    optionalParams: ['reason'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/stays/:id/shift',
    dbModels: ['Stay', 'Room']
  },
  {
    id: 'stay.share_bill',
    module: 'Billing & WhatsApp',
    feature: 'Share Stay Bill / Invoice Summary via WhatsApp',
    intent: 'SHARE_BILL',
    actionType: 'WORKFLOW',
    requiredParams: ['roomNumber_or_guestName'],
    optionalParams: [],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'WhatsApp Bill Share + Audit Log',
    dbModels: ['Stay', 'Guest', 'VoiceAuditLog']
  },
  {
    id: 'restaurant.order_create',
    module: 'Restaurant POS',
    feature: 'Create Live Food / Room Service Order & KOT from Menu',
    intent: 'POS_ORDER',
    actionType: 'CREATE',
    requiredParams: ['items'],
    optionalParams: ['roomNumber', 'guestName', 'paymentMethod'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/restaurant/orders',
    dbModels: ['RestaurantOrder', 'MenuItem', 'Stay']
  },
  {
    id: 'laundry.dispatch',
    module: 'Laundry',
    feature: 'Dispatch New Laundry Batch to Vendor / Dhobi',
    intent: 'LAUNDRY_DISPATCH',
    actionType: 'CREATE',
    requiredParams: ['items'],
    optionalParams: ['vendorName'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/laundry',
    dbModels: ['LaundryOrder']
  },
  {
    id: 'reservation.action',
    module: 'Reservations',
    feature: 'Convert Reservation to Check-In or Cancel Booking',
    intent: 'RESERVATION_ACTION',
    actionType: 'UPDATE',
    requiredParams: ['guestName_or_roomNumber', 'subAction'],
    optionalParams: [],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'PUT /api/reservations/:id/status | /checkin?reservationId=...',
    dbModels: ['Reservation']
  },

  // 2. RESERVATIONS / BOOKINGS
  {
    id: 'reservation.create',
    module: 'Reservations',
    feature: 'Create New Advance Booking / Reservation',
    intent: 'CREATE_RESERVATION',
    actionType: 'CREATE',
    requiredParams: ['guestName', 'mobileNumber', 'roomNumber'],
    optionalParams: ['checkInDate', 'durationDays', 'advanceAmount', 'paymentMethod'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/reservations',
    dbModels: ['Reservation', 'Room']
  },
  {
    id: 'reservation.arrivals',
    module: 'Reservations',
    feature: 'Query Expected Arrivals & Upcoming Bookings',
    intent: 'QUERY_ARRIVALS',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: [],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/reservations?status=Active',
    dbModels: ['Reservation']
  },

  // 3. PAYMENTS & DUES & REMINDERS
  {
    id: 'payment.collect',
    module: 'Payments & Ledger',
    feature: 'Collect Part / Balance Payment on Active Stay',
    intent: 'COLLECT_PAYMENT',
    actionType: 'CREATE',
    requiredParams: ['roomNumber_or_guestName', 'amount'],
    optionalParams: ['paymentMethod'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/payments',
    dbModels: ['Payment', 'Stay']
  },
  {
    id: 'payment.dues',
    module: 'Payments & Ledger',
    feature: 'Query Pending Dues / Unpaid Balances',
    intent: 'QUERY_DUES',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: ['guestName', 'roomNumber'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/stays?status=Active',
    dbModels: ['Stay', 'Guest']
  },
  {
    id: 'notification.reminder',
    module: 'WhatsApp & Notifications',
    feature: 'Send Payment Reminder via WhatsApp (Single or Bulk Pending Dues)',
    intent: 'SEND_REMINDER',
    actionType: 'WORKFLOW',
    requiredParams: ['guestName_or_roomNumber_or_bulk'],
    optionalParams: ['amount'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'WhatsApp Deep-Link + Audit Log',
    dbModels: ['Stay', 'Guest', 'VoiceAuditLog']
  },

  // 4. EXPENSES & DAILY REGISTER
  {
    id: 'expense.create',
    module: 'Daily Register & Expenses',
    feature: 'Record New Hotel Expense (Cash / UPI / Card)',
    intent: 'ADD_EXPENSE',
    actionType: 'CREATE',
    requiredParams: ['title', 'amount'],
    optionalParams: ['category', 'paymentMethod'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/expenses',
    dbModels: ['Expense']
  },
  {
    id: 'expense.query',
    module: 'Daily Register & Expenses',
    feature: 'Query Daily or Date-Range Expenses',
    intent: 'QUERY_EXPENSES',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: ['range', 'days', 'months'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/voice-agent/snapshot | /analytics',
    dbModels: ['Expense']
  },

  // 5. ROOMS, HOUSEKEEPING & MAINTENANCE
  {
    id: 'room.maintenance_start',
    module: 'Rooms & Housekeeping',
    feature: 'Mark Room Under Maintenance / Repair',
    intent: 'ROOM_MAINTENANCE',
    actionType: 'UPDATE',
    requiredParams: ['roomNumber'],
    optionalParams: ['reason'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/rooms/:id/maintenance',
    dbModels: ['Room']
  },
  {
    id: 'room.maintenance_resolve',
    module: 'Rooms & Housekeeping',
    feature: 'Mark Room Active / Maintenance Complete',
    intent: 'ROOM_ACTIVATE',
    actionType: 'UPDATE',
    requiredParams: ['roomNumber'],
    optionalParams: [],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'POST /api/rooms/:id/maintenance/resolve',
    dbModels: ['Room']
  },
  {
    id: 'room.housekeeping',
    module: 'Rooms & Housekeeping',
    feature: 'Update Room Housekeeping Status (Clean / Dirty / Cleaning)',
    intent: 'ROOM_HOUSEKEEPING',
    actionType: 'UPDATE',
    requiredParams: ['roomNumber', 'housekeepingStatus'],
    optionalParams: [],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: true,
    apiEndpoint: 'PATCH /api/rooms/:id/housekeeping',
    dbModels: ['Room']
  },
  {
    id: 'room.queries',
    module: 'Rooms & Housekeeping',
    feature: 'Query Vacant, Occupied, Overdue, and Specific Room Status',
    intent: 'QUERY_VACANT | QUERY_OCCUPIED | QUERY_OVERDUE | QUERY_ROOM',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: ['roomNumber'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/rooms & /api/voice-agent/snapshot',
    dbModels: ['Room', 'Stay']
  },

  // 6. RESTAURANT POS, LAUNDRY, OTA, GUESTS & UNIVERSAL SEARCH
  {
    id: 'restaurant.query',
    module: 'Restaurant POS',
    feature: 'Query Today or Date-Range Food Sales & Kitchen Orders',
    intent: 'QUERY_RESTAURANT',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: ['range'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/voice-agent/snapshot | /analytics',
    dbModels: ['RestaurantOrder']
  },
  {
    id: 'laundry.query',
    module: 'Laundry',
    feature: 'Query Pending Laundry Batches & Pieces at Vendor',
    intent: 'QUERY_LAUNDRY',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: [],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/voice-agent/snapshot',
    dbModels: ['LaundryOrder']
  },
  {
    id: 'ota.query',
    module: 'OTA Channel Sync',
    feature: 'Query Active OTA Channels (MakeMyTrip, Goibibo, Booking.com)',
    intent: 'QUERY_OTA',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: [],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/voice-agent/snapshot',
    dbModels: ['OtaConfig']
  },
  {
    id: 'universal.search',
    module: 'Universal Search',
    feature: 'Cross-Module Search (Guests, Rooms, Stays, Bookings, Expenses, Laundry, POS, Staff)',
    intent: 'UNIVERSAL_SEARCH',
    actionType: 'READ',
    requiredParams: ['query'],
    optionalParams: [],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/voice-agent/search',
    dbModels: ['Guest', 'Room', 'Stay', 'Reservation', 'Expense', 'LaundryOrder', 'RestaurantOrder', 'User']
  },

  // 7. REPORTS, BUSINESS INTELLIGENCE & COMPARISON
  {
    id: 'bi.analytics',
    module: 'Reports & Business Intelligence',
    feature: 'Dynamic Date-Range Revenue, Profit, Expenses & Month-over-Month Comparison',
    intent: 'QUERY_ANALYTICS | QUERY_COMPARE | QUERY_SUMMARY',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: ['range', 'days', 'months', 'focus'],
    allowedRoles: ['admin', 'receptionist'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/voice-agent/analytics & /compare',
    dbModels: ['Payment', 'Expense', 'Stay', 'RestaurantOrder']
  },

  // 8. ADMIN-ONLY OPERATIONS (RBAC Enforced)
  {
    id: 'admin.reports_nav',
    module: 'Admin Financial Reports',
    feature: 'Open Admin Financial Reports, Manage Staff, Manage Properties',
    intent: 'NAVIGATE (Admin Routes)',
    actionType: 'READ',
    requiredParams: ['path'],
    optionalParams: [],
    allowedRoles: ['admin', 'superadmin'],
    requiresConfirmation: false,
    apiEndpoint: 'Frontend RBAC Protected Route',
    dbModels: []
  },
  {
    id: 'admin.audit_logs',
    module: 'Security & Audit Monitoring',
    feature: 'View Complete AI Voice Action Audit Trail',
    intent: 'QUERY_AUDIT_LOGS',
    actionType: 'READ',
    requiredParams: [],
    optionalParams: [],
    allowedRoles: ['admin', 'superadmin'],
    requiresConfirmation: false,
    apiEndpoint: 'GET /api/voice-agent/audit-logs',
    dbModels: ['VoiceAuditLog']
  }
];

function getCapabilitiesForRole(role) {
  if (!role) return [];
  if (role === 'superadmin') return VOICE_CAPABILITY_REGISTRY;
  return VOICE_CAPABILITY_REGISTRY.filter((cap) => cap.allowedRoles.includes(role));
}

module.exports = {
  VOICE_CAPABILITY_REGISTRY,
  getCapabilitiesForRole
};
