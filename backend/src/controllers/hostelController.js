const Hostel = require('../models/Hostel');
const User = require('../models/User');
const { assertHostelAccess } = require('../utils/hostelAccess');

exports.createHostel = async (req, res, next) => {
  try {
    const payload = { ...req.body };
    if (!payload.owner) {
      payload.owner = req.user.id;
    }
    if (!payload.email || payload.email.trim() === '') {
      delete payload.email;
    }
    if (!payload.contactNumber || payload.contactNumber.trim() === '') {
      payload.contactNumber = 'N/A';
    }
    if (!payload.address || payload.address.trim() === '') {
      payload.address = 'N/A';
    }
    if (typeof payload.upiId === 'string') {
      payload.upiId = payload.upiId.trim();
    }
    if (typeof payload.upiPayeeName === 'string') {
      payload.upiPayeeName = payload.upiPayeeName.trim();
    }
    if (req.user) {
      payload.onboardedBy = payload.onboardedBy || req.user._id;
      if (req.user.role === 'sales') {
        payload.assignedSalesAgent = req.user._id;
      }
      if (req.user.role !== 'superadmin') {
        delete payload.policeStation;
        delete payload.policeZone;
        delete payload.policeDistrict;
      }
    }
    if (payload.assignedSalesAgent === '' || payload.assignedSalesAgent === 'unassigned') {
      delete payload.assignedSalesAgent;
    }

    if (payload.planStartDate) {
      const s = new Date(payload.planStartDate);
      s.setHours(0, 0, 0, 0);
      payload.planStartDate = s;
    }
    if (payload.planEndDate) {
      const e = new Date(payload.planEndDate);
      e.setHours(23, 59, 59, 999);
      payload.planEndDate = e;
    }

    // 🧾 Initialize subscription history record for initial paid plan
    if (payload.plan && payload.plan !== 'demo' && Number(payload.planPrice) > 0) {
      if (!Array.isArray(payload.subscriptionHistory) || payload.subscriptionHistory.length === 0) {
        payload.subscriptionHistory = [{
          plan: payload.plan,
          billingCycle: payload.billingCycle || 'monthly',
          planPrice: Number(payload.planPrice) || 0,
          discountAmount: Number(payload.discountAmount) || 0,
          extraCharges: Number(payload.extraCharges) || 0,
          finalAmount: Number(payload.planPrice) || 0,
          paymentMethod: payload.paymentMethod || 'UPI',
          paymentReference: payload.paymentReference || 'Initial Plan',
          startDate: payload.planStartDate || new Date(),
          endDate: payload.planEndDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          durationDays: 30,
          actionType: 'initial',
          notes: payload.planNotes || 'Initial subscription assigned on property onboarding',
          recordedBy: req.user?._id,
          recordedByName: req.user?.name || (req.user?.role === 'sales' ? 'Sales Representative' : 'Super Admin'),
          createdAt: new Date()
        }];
      }
    }

    const hostel = await Hostel.create(payload);

    // If owner has no phone, sync property contactNumber to owner
    if (payload.contactNumber && payload.contactNumber !== 'N/A' && payload.owner) {
      await User.updateOne(
        { _id: payload.owner, $or: [{ phone: { $exists: false } }, { phone: '' }, { phone: null }] },
        { $set: { phone: payload.contactNumber } }
      );
    }

    // 🛏️ Automatically seed 6 starter rooms if requested
    if (payload.createStarterRooms !== false) {
      try {
        const Room = require('../models/Room');
        const starterRooms = [
          { roomNumber: '101', floor: '1st Floor', roomType: 'Deluxe', capacity: 2, price12h: 1200, price24h: 1800, hostel: hostel._id, status: 'Active', housekeepingStatus: 'clean' },
          { roomNumber: '102', floor: '1st Floor', roomType: 'Deluxe', capacity: 2, price12h: 1200, price24h: 1800, hostel: hostel._id, status: 'Active', housekeepingStatus: 'clean' },
          { roomNumber: '103', floor: '1st Floor', roomType: 'Standard Double', capacity: 2, price12h: 900, price24h: 1400, hostel: hostel._id, status: 'Active', housekeepingStatus: 'clean' },
          { roomNumber: '104', floor: '1st Floor', roomType: 'Standard Double', capacity: 2, price12h: 900, price24h: 1400, hostel: hostel._id, status: 'Active', housekeepingStatus: 'clean' },
          { roomNumber: '201', floor: '2nd Floor', roomType: 'Suite', capacity: 3, price12h: 1800, price24h: 2800, hostel: hostel._id, status: 'Active', housekeepingStatus: 'clean' },
          { roomNumber: '202', floor: '2nd Floor', roomType: 'Family Room', capacity: 4, price12h: 2200, price24h: 3500, hostel: hostel._id, status: 'Active', housekeepingStatus: 'clean' }
        ];
        await Room.insertMany(starterRooms);
      } catch (rErr) {
        console.error('Auto-seed starter rooms notice:', rErr.message);
      }
    }

    res.status(201).json({ success: true, data: hostel });
  } catch (error) {
    next(error);
  }
};

exports.getHostels = async (req, res, next) => {
  try {
    let query;
    if (req.user.role === 'admin') {
      // Find hostels owned by this admin
      query = Hostel.find({ owner: req.user.id });
    } else if (req.user.role === 'superadmin') {
      query = Hostel.find();
    } else if (req.user.role === 'sales') {
      query = Hostel.find({
        $or: [{ onboardedBy: req.user.id }, { assignedSalesAgent: req.user.id }]
      });
    } else {
      query = Hostel.find({ _id: req.user.assignedHostel });
    }
    if (req.query.includeHistory !== 'true') {
      query = query.select('-subscriptionHistory');
    }
    const hostels = await query
      .populate('owner', 'name email phone')
      .populate('assignedSalesAgent', 'name email phone')
      .populate('onboardedBy', 'name email phone')
      .lean();
    res.status(200).json({ success: true, data: hostels });
  } catch (error) {
    next(error);
  }
};

exports.getHostel = async (req, res, next) => {
  try {
    let query = { _id: req.params.id };
    if (req.user.role === 'admin') {
      query.owner = req.user.id;
    } else if (req.user.role === 'sales') {
      query.$or = [{ onboardedBy: req.user.id }, { assignedSalesAgent: req.user.id }];
    } else if (req.user.role !== 'superadmin') {
      // Receptionist can only access their assigned hostel
      if (req.user.assignedHostel?.toString() !== req.params.id) {
        return res.status(403).json({ success: false, message: 'Not authorized to access this hostel' });
      }
    }
    
    const hostel = await Hostel.findOne(query)
      .populate('owner', 'name email phone')
      .populate('assignedSalesAgent', 'name email phone')
      .populate('onboardedBy', 'name email phone');
    if (!hostel) {
      return res.status(404).json({ success: false, message: 'Hostel not found or not owned/managed by you' });
    }
    res.status(200).json({ success: true, data: hostel });
  } catch (error) {
    next(error);
  }
};

exports.updateHostel = async (req, res, next) => {
  try {
    let query = { _id: req.params.id };
    let updateData = {};

    if (req.user.role === 'receptionist') {
      // Receptionists may ONLY update operational POS/UPI counter fields for their assigned active property
      await assertHostelAccess(req.user, req.params.id, true);
      if (req.body.upiId !== undefined) updateData.upiId = String(req.body.upiId).trim();
      if (req.body.upiPayeeName !== undefined) updateData.upiPayeeName = String(req.body.upiPayeeName).trim();
      if (req.body.fssaiNumber !== undefined) updateData.fssaiNumber = String(req.body.fssaiNumber).trim();
      if (req.body.restaurantGstRate !== undefined) {
        const rate = Number(req.body.restaurantGstRate);
        if (Number.isFinite(rate) && rate >= 0 && rate <= 28) {
          updateData.restaurantGstRate = rate;
        }
      }

      if (Object.keys(updateData).length === 0) {
        return res.status(403).json({
          success: false,
          message: 'Receptionists can only update UPI ID, Payee Name, or FSSAI License Number.'
        });
      }
    } else {
      if (req.user.role === 'admin') {
        query.owner = req.user.id;
      } else if (req.user.role === 'sales') {
        query.$or = [{ onboardedBy: req.user.id }, { assignedSalesAgent: req.user.id }];
      }

      updateData = { ...req.body };

      if (req.user.role !== 'superadmin') {
        // Block privilege escalation: non-superadmins cannot alter lock status, plan, ownership, or paid module toggles
        const protectedFields = [
          'isActive',
          'plan',
          'planStatus',
          'planStartDate',
          'planEndDate',
          'planPrice',
          'discountAmount',
          'extraCharges',
          'billingCycle',
          'maxRooms',
          'planNotes',
          'subscriptionHistory',
          'owner',
          'assignedSalesAgent',
          'onboardedBy',
          'aiOcrEnabled',
          'digitalAadhaarEnabled',
          'laundryEnabled',
          'dailyRegisterEnabled',
          'restaurantPosEnabled',
          'otaSyncEnabled',
          'whatsappSyncEnabled',
          'aiVoiceEnabled',
          'banquetEnabled',
          'websiteEnabled',
          'policeStation',
          'policeZone',
          'policeDistrict'
        ];
        protectedFields.forEach(field => delete updateData[field]);
      } else {
        if (updateData.assignedSalesAgent === '' || updateData.assignedSalesAgent === 'unassigned' || updateData.assignedSalesAgent === null) {
          updateData.assignedSalesAgent = null;
        }
      }
    }

    if (updateData.email === '' || updateData.email === null) {
      delete updateData.email;
    }

    if (!updateData.owner) {
      delete updateData.owner;
    }

    if (typeof updateData.upiId === 'string') {
      updateData.upiId = updateData.upiId.trim();
    }
    if (typeof updateData.upiPayeeName === 'string') {
      updateData.upiPayeeName = updateData.upiPayeeName.trim();
    }
    if (updateData.gstInvoiceSeq !== undefined) {
      updateData.gstInvoiceSeq = Math.max(0, Math.floor(Number(updateData.gstInvoiceSeq) || 0));
    }
    if (updateData.nonGstInvoiceSeq !== undefined) {
      updateData.nonGstInvoiceSeq = Math.max(0, Math.floor(Number(updateData.nonGstInvoiceSeq) || 0));
    }
    if (updateData.maxRooms !== undefined) {
      updateData.maxRooms = Math.max(1, Number(updateData.maxRooms) || 20);
    }

    const hostel = await Hostel.findOneAndUpdate(query, updateData, {
      new: true,
      runValidators: true
    })
      .populate('owner', 'name email phone')
      .populate('assignedSalesAgent', 'name email phone role')
      .populate('onboardedBy', 'name email phone role');
    if (!hostel) {
      return res.status(404).json({ success: false, message: 'Hostel not found or not owned by you' });
    }

    if (updateData.contactNumber && updateData.contactNumber !== 'N/A' && hostel.owner) {
      await User.updateOne(
        { _id: hostel.owner, $or: [{ phone: { $exists: false } }, { phone: '' }, { phone: null }] },
        { $set: { phone: updateData.contactNumber } }
      );
    }

    res.status(200).json({ success: true, data: hostel });
  } catch (error) {
    next(error);
  }
};

const TENANT_MODELS_FOR_CLEANUP = [
  'Room', 'Bed', 'Stay', 'Guest', 'GuestLedger', 'Payment', 'Expense',
  'Reservation', 'DailyRegister', 'MenuItem', 'RestaurantOrder',
  'BanquetHall', 'BanquetPackage', 'BanquetBooking', 'LaundryOrder',
  'StaffEmployee', 'StaffAttendance', 'StaffPayroll', 'OtaConfig',
  'Notification', 'VoiceAgentMemory', 'VoiceAuditLog', 'WhatsAppMedia', 'DeletedArchive',
  'HotelWebsite'
];

/** Cleanly remove all tenant data & front-desk staff belonging to a deleted property */
const cascadeDeleteHostelData = async (hostelId) => {
  await Promise.all([
    ...TENANT_MODELS_FOR_CLEANUP.map((modelName) => {
      const Model = require(`../models/${modelName}`);
      return Model.deleteMany({ hostel: hostelId });
    }),
    User.deleteMany({ role: 'receptionist', assignedHostel: hostelId })
  ]);
};

exports.cascadeDeleteHostelData = cascadeDeleteHostelData;

exports.deleteHostel = async (req, res, next) => {
  try {
    let query = { _id: req.params.id };
    if (req.user.role === 'admin') {
      query.owner = req.user.id;
    }
    const hostel = await Hostel.findOne(query);
    if (!hostel) {
      return res.status(404).json({ success: false, message: 'Hostel not found or not owned by you' });
    }
    await cascadeDeleteHostelData(hostel._id);
    await Hostel.deleteOne({ _id: hostel._id });
    res.status(200).json({ success: true, message: `Property "${hostel.name}" and all its data deleted.`, data: {} });
  } catch (error) {
    next(error);
  }
};
