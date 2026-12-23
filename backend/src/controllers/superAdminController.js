const User = require('../models/User');
const Hostel = require('../models/Hostel');
const Stay = require('../models/Stay');
const Payment = require('../models/Payment');
const Room = require('../models/Room');
const SalesLead = require('../models/SalesLead');
const PoliceStation = require('../models/PoliceStation');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

exports.getSystemStats = async (req, res, next) => {
  try {
    const totalUsers = await User.countDocuments();
    const totalOwners = await User.countDocuments({ role: 'admin' });
    const totalStaff = await User.countDocuments({ role: 'receptionist' });
    const totalSalesAgents = await User.countDocuments({ role: 'sales' });
    const totalHostels = await Hostel.countDocuments();
    const activeHostels = await Hostel.countDocuments({ isActive: true });
    const lockedHostels = await Hostel.countDocuments({ isActive: false });
    const totalStays = await Stay.countDocuments();
    const activeStays = await Stay.countDocuments({ status: 'Active' });
    const totalRooms = await Room.countDocuments();
    
    const today = new Date();
    today.setHours(0,0,0,0);
    const todayStays = await Stay.countDocuments({
      createdAt: { $gte: today }
    });

    // 🎟️ Calculate Real SaaS Platform Subscription Revenue & Plan Breakdown from Historical Ledger
    const allHostelsForSaas = await Hostel.find().select('name plan planStatus planPrice billingCycle planStartDate planEndDate subscriptionHistory createdAt').lean();
    let totalSaasRevenue = 0;
    let thisMonthSaasRevenue = 0;
    let todaySaasRevenue = 0;
    let totalSubscriptionTransactions = 0;
    let activeSubscriptions = 0;
    let trialSubscriptions = 0;
    let expiredSubscriptions = 0;
    let expiringSoonSubscriptions = 0;
    const now = new Date();
    const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    for (const h of allHostelsForSaas) {
      const history = Array.isArray(h.subscriptionHistory) ? h.subscriptionHistory : [];

      if (history.length > 0) {
        for (const s of history) {
          if (s.actionType === 'adjustment' && (!s.finalAmount || Number(s.finalAmount) === 0)) continue;
          const amt = Number(s.finalAmount !== undefined ? s.finalAmount : (s.actionType === 'adjustment' ? 0 : s.planPrice)) || 0;
          if (amt <= 0 && s.actionType === 'adjustment') continue;
          totalSaasRevenue += amt;
          totalSubscriptionTransactions++;
          const tDate = s.createdAt ? new Date(s.createdAt) : (s.startDate ? new Date(s.startDate) : null);
          if (tDate) {
            if (tDate >= startOfThisMonth) thisMonthSaasRevenue += amt;
            if (tDate >= startOfToday) todaySaasRevenue += amt;
          }
        }
      } else if (h.planPrice > 0 && h.plan !== 'demo') {
        // Fallback for legacy records created prior to subscription history array
        const amt = Number(h.planPrice) || 0;
        totalSaasRevenue += amt;
        totalSubscriptionTransactions++;
        const cDate = h.planStartDate ? new Date(h.planStartDate) : (h.createdAt ? new Date(h.createdAt) : null);
        if (cDate) {
          if (cDate >= startOfThisMonth) thisMonthSaasRevenue += amt;
          if (cDate >= startOfToday) todaySaasRevenue += amt;
        }
      }

      const endDate = h.planEndDate ? new Date(h.planEndDate) : null;
      const isExpired = h.planStatus === 'expired' || (endDate && endDate < now);

      if (isExpired) {
        expiredSubscriptions++;
      } else if (h.planStatus === 'trial' || h.plan === 'demo') {
        trialSubscriptions++;
      } else {
        activeSubscriptions++;
      }

      if (endDate && endDate >= now && endDate <= sevenDaysFromNow) {
        expiringSoonSubscriptions++;
      }
    }

    // Guest Room Bill Revenue (Hotel industry gross transaction volume)
    const revenue = await Payment.aggregate([
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ]);
    const totalGuestRevenue = revenue[0] ? revenue[0].total : 0;

    res.status(200).json({
      success: true,
      data: {
        totalUsers,
        totalOwners,
        totalStaff,
        totalSalesAgents,
        totalHostels,
        activeHostels,
        lockedHostels,
        totalStays,
        activeStays,
        todayStays,
        totalRooms,
        totalSaasRevenue,
        thisMonthSaasRevenue,
        todaySaasRevenue,
        totalSubscriptionTransactions,
        activeSubscriptions,
        trialSubscriptions,
        expiredSubscriptions,
        expiringSoonSubscriptions,
        totalRevenue: totalSaasRevenue, // Super Admin primary revenue = SaaS plan subscriptions
        totalGuestRevenue // Guest bills volume
      }
    });
  } catch (error) {
    next(error);
  }
};

exports.getAllUsers = async (req, res, next) => {
  try {
    const users = await User.find()
      .populate('assignedHostel', 'name contactNumber owner')
      .sort('-createdAt')
      .lean();

    // Auto-backfill phone & enrich admin owners with their linked properties
    const enrichedUsers = await Promise.all(users.map(async (u) => {
      let phone = u.phone || '';
      if (!phone || phone.trim() === '') {
        if (u.role === 'admin') {
          const hostel = await Hostel.findOne({ 
            owner: u._id, 
            contactNumber: { $exists: true, $nin: ['', 'N/A', null] } 
          }).select('contactNumber');
          if (hostel && hostel.contactNumber) {
            phone = hostel.contactNumber;
            await User.updateOne({ _id: u._id }, { $set: { phone: hostel.contactNumber } });
          }
        } else if (u.role === 'receptionist' && u.assignedHostel) {
          const hostelId = u.assignedHostel._id || u.assignedHostel;
          const hostel = await Hostel.findById(hostelId).select('contactNumber');
          if (hostel && hostel.contactNumber && hostel.contactNumber !== 'N/A') {
            phone = hostel.contactNumber;
            await User.updateOne({ _id: u._id }, { $set: { phone: hostel.contactNumber } });
          }
        }
      }

      if (u.role === 'admin') {
        const ownedHostels = await Hostel.find({ owner: u._id })
          .select('name city address contactNumber plan planStatus planPrice billingCycle planEndDate isActive maxRooms')
          .lean();
        return {
          ...u,
          phone,
          ownedHostels,
          ownedHostelsCount: ownedHostels.length
        };
      }

      return {
        ...u,
        phone
      };
    }));
      
    res.status(200).json({ success: true, data: enrichedUsers });
  } catch (error) {
    next(error);
  }
};

exports.impersonateUser = async (req, res, next) => {
  try {
    const { userId } = req.body;
    const user = await User.findById(userId).populate('assignedHostel', 'name');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    
    if (user.isActive === false) {
      return res.status(400).json({ success: false, message: 'Cannot login: User account is currently deactivated or locked.' });
    }

    const token = jwt.sign({
      id: user._id,
      tokenVersion: user.tokenVersion || 0
    }, env.jwtSecret, {
      expiresIn: env.jwtExpire || '7d'
    });
    
    res.status(200).json({
      success: true,
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        assignedHostel: user.assignedHostel ? user.assignedHostel._id : null,
        hostelName: user.assignedHostel ? user.assignedHostel.name : null,
        policeProfile: user.policeProfile || null
      }
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleUserStatus = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    if (user.role === 'superadmin' && user._id.toString() === req.user.id) {
      return res.status(400).json({ success: false, message: 'Cannot disable your own superadmin account' });
    }
    
    user.isActive = !user.isActive;
    user.tokenVersion = (user.tokenVersion || 0) + 1; // Invalidate all active sessions across all devices
    await user.save({ validateBeforeSave: false }); // skip password validation
    
    res.status(200).json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
};

exports.resetUserPassword = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const newPassword = req.body.password;
    if (!newPassword || typeof newPassword !== 'string' || newPassword.trim().length < 6) {
      return res.status(400).json({ success: false, message: 'Please provide a new password (minimum 6 characters).' });
    }
    user.password = newPassword.trim();
    user.tokenVersion = (user.tokenVersion || 0) + 1; // ⚡ Invalidate all active sessions across all devices immediately
    await user.save();
    
    res.status(200).json({ success: true, message: 'Password reset successfully. All active sessions logged out.' });
  } catch (error) {
    next(error);
  }
};


exports.getAllHostels = async (req, res, next) => {
  try {
    const hostels = await Hostel.find()
      .populate('owner', 'name email phone')
      .populate('assignedSalesAgent', 'name email phone role')
      .populate('onboardedBy', 'name email phone role')
      .sort('-createdAt')
      .lean();

    const now = new Date();

    // Enrich each property with rooms count, active stays count, assigned staff & plan metrics
    const enrichedHostels = await Promise.all(hostels.map(async (h) => {
      const [roomCount, activeStaysCount, staffMembers] = await Promise.all([
        Room.countDocuments({ hostel: h._id }),
        Stay.countDocuments({ hostel: h._id, status: 'Active' }),
        User.find({ assignedHostel: h._id, role: { $ne: 'superadmin' } })
          .select('name email phone role isActive lastLogin createdAt')
          .lean()
      ]);

      const endDate = h.planEndDate ? new Date(h.planEndDate) : null;
      const isExpired = h.planStatus === 'expired' || (endDate && endDate < now);
      const daysRemaining = endDate ? Math.ceil((endDate - now) / (1000 * 60 * 60 * 24)) : 0;

      return {
        ...h,
        roomCount,
        activeStaysCount,
        staffCount: staffMembers.length,
        staffMembers,
        isExpired: Boolean(isExpired),
        daysRemaining
      };
    }));

    res.status(200).json({ success: true, data: enrichedHostels });
  } catch (error) {
    next(error);
  }
};

exports.createUser = async (req, res, next) => {
  try {
    const { name, email, password, phone, role, assignedHostel, policeProfile } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide name, email, and password' });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'A user with this email already exists' });
    }

    const userPayload = {
      name,
      email,
      password,
      phone: phone || '',
      role: role || 'admin',
      assignedHostel: assignedHostel || null
    };

    if ((role || 'admin') === 'police') {
      const pp = policeProfile || {};
      let stationDoc = null;
      if (pp.policeStationId) {
        stationDoc = await PoliceStation.findById(pp.policeStationId).lean();
      }
      userPayload.policeProfile = {
        policeStationId: stationDoc ? stationDoc._id : null,
        rank: String(pp.rank || '').trim(),
        badgeNumber: String(pp.badgeNumber || '').trim(),
        policeStation: stationDoc ? stationDoc.stationName : String(pp.policeStation || '').trim(),
        policeZone: stationDoc ? stationDoc.zone : String(pp.policeZone || '').trim(),
        district: stationDoc ? stationDoc.district : String(pp.district || '').trim(),
        assignedHostels: Array.isArray(pp.assignedHostels) ? pp.assignedHostels.filter(Boolean) : []
      };
    }

    const user = await User.create(userPayload);

    const roleTitle = user.role === 'admin'
      ? 'Hotel Owner (Admin)'
      : user.role === 'police'
      ? 'Police Department Officer'
      : 'User';

    res.status(201).json({
      success: true,
      message: `${roleTitle} created successfully`,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

exports.deleteUser = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (user.role === 'superadmin' && user._id.toString() === req.user.id) {
      return res.status(400).json({ success: false, message: 'Cannot delete your own superadmin account' });
    }

    if (user.role === 'admin') {
      const ownedHostels = await Hostel.find({ owner: user._id }).select('_id name').lean();
      if (ownedHostels.length > 0 && req.query.cascade !== 'true') {
        return res.status(400).json({
          success: false,
          code: 'OWNER_HAS_PROPERTIES',
          ownedCount: ownedHostels.length,
          message: `This owner still has ${ownedHostels.length} property(s). Confirm cascade delete or reassign them first.`
        });
      }
      if (ownedHostels.length > 0 && req.query.cascade === 'true') {
        const { cascadeDeleteHostelData } = require('./hostelController');
        for (const h of ownedHostels) {
          await cascadeDeleteHostelData(h._id);
          await Hostel.deleteOne({ _id: h._id });
        }
      }
    }

    await User.findByIdAndDelete(req.params.id);
    res.status(200).json({ success: true, message: 'User deleted successfully' });
  } catch (error) {
    next(error);
  }
};

exports.updateUser = async (req, res, next) => {
  try {
    const { name, email, phone, role, assignedHostel, policeProfile } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (typeof name === 'string' && name.trim()) user.name = name.trim();
    if (typeof email === 'string' && email.trim()) user.email = email.trim();
    if (phone !== undefined) user.phone = typeof phone === 'string' ? phone.trim() : String(phone || '');

    let privilegeChanged = false;
    if (role && role !== user.role) {
      user.role = role;
      privilegeChanged = true;
    }
    if (assignedHostel !== undefined) {
      const nextHostel = assignedHostel || null;
      if (String(nextHostel || '') !== String(user.assignedHostel || '')) {
        user.assignedHostel = nextHostel;
        privilegeChanged = true;
      }
    }
    if (policeProfile && (user.role === 'police' || role === 'police')) {
      let stationDoc = null;
      if (policeProfile.policeStationId) {
        stationDoc = await PoliceStation.findById(policeProfile.policeStationId).lean();
      }
      const nextStationId = policeProfile.policeStationId === null || policeProfile.policeStationId === ''
        ? null
        : (stationDoc ? stationDoc._id : (user.policeProfile?.policeStationId || null));
      user.policeProfile = {
        policeStationId: nextStationId,
        rank: String(policeProfile.rank ?? user.policeProfile?.rank ?? '').trim(),
        badgeNumber: String(policeProfile.badgeNumber ?? user.policeProfile?.badgeNumber ?? '').trim(),
        policeStation: stationDoc ? stationDoc.stationName : String(policeProfile.policeStation ?? user.policeProfile?.policeStation ?? '').trim(),
        policeZone: stationDoc ? stationDoc.zone : String(policeProfile.policeZone ?? user.policeProfile?.policeZone ?? '').trim(),
        district: stationDoc ? stationDoc.district : String(policeProfile.district ?? user.policeProfile?.district ?? '').trim(),
        assignedHostels: Array.isArray(policeProfile.assignedHostels)
          ? policeProfile.assignedHostels.filter(Boolean)
          : (user.policeProfile?.assignedHostels || [])
      };
      privilegeChanged = true;
    }
    if (privilegeChanged) {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }

    await user.save({ validateBeforeSave: false });
    await user.populate('assignedHostel', 'name contactNumber');

    res.status(200).json({
      success: true,
      message: 'User details updated successfully',
      data: user
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelAiOcr = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.aiOcrEnabled = !hostel.aiOcrEnabled;
    await hostel.save();

    res.status(200).json({ 
      success: true, 
      message: `AI Scanner ${hostel.aiOcrEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel 
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelWhatsAppSync = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.whatsappSyncEnabled = !hostel.whatsappSyncEnabled;
    if (!hostel.whatsappSyncEnabled) {
      hostel.whatsappStatus = 'disconnected';
      hostel.whatsappAutoSendEnabled = false;
    }
    await hostel.save();

    res.status(200).json({ 
      success: true, 
      message: `WhatsApp Sync ${hostel.whatsappSyncEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel 
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelWhatsAppAutoSend = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.whatsappAutoSendEnabled = !hostel.whatsappAutoSendEnabled;
    if (hostel.whatsappAutoSendEnabled && !hostel.whatsappSyncEnabled) {
      hostel.whatsappSyncEnabled = true;
    }
    await hostel.save();

    res.status(200).json({
      success: true,
      message: `Auto WhatsApp Guest Messaging ${hostel.whatsappAutoSendEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelLaundry = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.laundryEnabled = !hostel.laundryEnabled;
    await hostel.save();

    res.status(200).json({ 
      success: true, 
      message: `Laundry Management ${hostel.laundryEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel 
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelDailyRegister = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.dailyRegisterEnabled = !hostel.dailyRegisterEnabled;
    await hostel.save();

    res.status(200).json({ 
      success: true, 
      message: `Daily Register (रोकड़ बही) ${hostel.dailyRegisterEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel 
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelRestaurantPos = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.restaurantPosEnabled = !hostel.restaurantPosEnabled;
    await hostel.save();

    res.status(200).json({ 
      success: true, 
      message: `Restaurant & Food POS ${hostel.restaurantPosEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel 
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelDigitalAadhaar = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.digitalAadhaarEnabled = !hostel.digitalAadhaarEnabled;
    await hostel.save();

    res.status(200).json({ 
      success: true, 
      message: `Digital E-Aadhaar Reconstructor ${hostel.digitalAadhaarEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel 
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelOtaSync = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.otaSyncEnabled = !hostel.otaSyncEnabled;
    await hostel.save();

    // Also sync to OtaConfig
    const OtaConfig = require('../models/OtaConfig');
    await OtaConfig.findOneAndUpdate(
      { hostel: hostel._id },
      { enabled: hostel.otaSyncEnabled },
      { upsert: true }
    );

    res.status(200).json({ 
      success: true, 
      message: `OTA Channel & iCal Sync ${hostel.otaSyncEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel 
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelAiVoice = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.aiVoiceEnabled = !hostel.aiVoiceEnabled;
    await hostel.save();

    res.status(200).json({
      success: true,
      message: `NX AI Assistant ${hostel.aiVoiceEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelBanquet = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.banquetEnabled = !hostel.banquetEnabled;
    await hostel.save();

    res.status(200).json({
      success: true,
      message: `Banquet & Conference Hall ${hostel.banquetEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelWebsite = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.websiteEnabled = hostel.websiteEnabled === false ? true : false;
    await hostel.save();

    res.status(200).json({
      success: true,
      message: `Hotel Website & Booking Engine ${hostel.websiteEnabled ? 'enabled' : 'disabled'} for ${hostel.name}`,
      data: hostel
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleHostelStatus = async (req, res, next) => {
  try {
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    hostel.isActive = !hostel.isActive;
    await hostel.save();

    res.status(200).json({
      success: true,
      message: `Property ${hostel.isActive ? 'activated' : 'deactivated'} successfully`,
      data: hostel
    });
  } catch (error) {
    next(error);
  }
};
exports.updateHostelPlan = async (req, res, next) => {
  try {
    const { 
      plan, 
      planStatus, 
      planStartDate, 
      planEndDate, 
      planPrice, 
      billingCycle, 
      maxRooms, 
      planNotes, 
      discountAmount, 
      extraCharges,
      finalAmount,
      paymentMethod = 'UPI',
      paymentReference = '',
      actionType = 'renewal'
    } = req.body;
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    if (!Array.isArray(hostel.subscriptionHistory)) {
      hostel.subscriptionHistory = [];
    }

    // 🛡️ Preserve existing prior plan in history before overwriting if no history was logged yet
    if (hostel.subscriptionHistory.length === 0 && hostel.planPrice > 0 && hostel.plan !== 'demo') {
      hostel.subscriptionHistory.push({
        plan: hostel.plan || 'monthly',
        billingCycle: hostel.billingCycle || 'monthly',
        planPrice: hostel.planPrice,
        discountAmount: hostel.discountAmount || 0,
        extraCharges: hostel.extraCharges || 0,
        finalAmount: Math.max(0, Number(hostel.planPrice) || 0),
        paymentMethod: 'UPI',
        paymentReference: 'Initial Onboarding Plan',
        startDate: hostel.planStartDate || hostel.createdAt,
        endDate: hostel.planEndDate || hostel.planStartDate,
        durationDays: 30,
        actionType: 'initial',
        notes: hostel.planNotes || 'Initial plan on property onboarding',
        recordedByName: 'Super Admin',
        createdAt: hostel.planStartDate || hostel.createdAt
      });
    }

    if (plan !== undefined) hostel.plan = plan;
    if (planStatus !== undefined) {
      hostel.planStatus = planStatus;
    } else if (actionType === 'renewal' || actionType === 'upgrade') {
      hostel.planStatus = 'active';
    }

    if (planStartDate) {
      const s = new Date(planStartDate);
      if (!isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        hostel.planStartDate = s;
      }
    }
    if (planEndDate) {
      const e = new Date(planEndDate);
      // Set to 23:59:59 so the plan remains active until the very end of the expiry day
      if (!isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        hostel.planEndDate = e;
      }
    }

    if (planPrice !== undefined) hostel.planPrice = Number(planPrice) || 0;
    if (discountAmount !== undefined) hostel.discountAmount = Number(discountAmount) || 0;
    if (extraCharges !== undefined) hostel.extraCharges = Number(extraCharges) || 0;
    if (billingCycle !== undefined) hostel.billingCycle = billingCycle;
    if (maxRooms !== undefined) hostel.maxRooms = Number(maxRooms) || 20;
    if (planNotes !== undefined) hostel.planNotes = planNotes;

    const startObj = new Date(hostel.planStartDate || Date.now());
    const endObj = new Date(hostel.planEndDate || Date.now());
    const durationDays = Math.max(1, Math.ceil((endObj - startObj) / (1000 * 60 * 60 * 24)));

    const isAdjustment = actionType === 'adjustment' || actionType === 'edit';
    const resolvedFinalAmount = finalAmount !== undefined 
      ? Number(finalAmount) 
      : (isAdjustment ? 0 : Math.max(0, (Number(hostel.planPrice) || 0) - (Number(hostel.discountAmount) || 0) + (Number(hostel.extraCharges) || 0)));

    // 🧾 Only record real plan purchases/renewals/non-zero charges in subscription ledger; skip zero-rupee config/typo adjustments
    if (!isAdjustment || resolvedFinalAmount > 0) {
      hostel.subscriptionHistory.push({
        plan: hostel.plan,
        billingCycle: hostel.billingCycle,
        planPrice: hostel.planPrice,
        discountAmount: hostel.discountAmount || 0,
        extraCharges: hostel.extraCharges || 0,
        finalAmount: resolvedFinalAmount,
        paymentMethod: paymentMethod || 'UPI',
        paymentReference: paymentReference || '',
        startDate: hostel.planStartDate,
        endDate: hostel.planEndDate,
        durationDays,
        actionType: actionType || 'renewal',
        notes: planNotes || '',
        recordedBy: req.user?._id,
        recordedByName: req.user?.name || 'Super Admin',
        createdAt: new Date()
      });
    }

    await hostel.save();

    res.status(200).json({
      success: true,
      message: `✅ Plan updated successfully for ${hostel.name}`,
      data: hostel
    });
  } catch (error) {
    next(error);
  }
};

/**
 * 🔄 Helper to void/delete a subscription history record from a hostel
 * and roll back active plan fields (plan, price, dates, status) logically.
 */
function rollbackHostelSubscriptionHistory(hostel, historyId) {
  let history = Array.isArray(hostel.subscriptionHistory) ? [...hostel.subscriptionHistory] : [];
  const hIdStr = String(historyId).trim();

  let deletedIndex = -1;

  // 1. Direct MongoDB _id match
  deletedIndex = history.findIndex(item => item._id && item._id.toString() === hIdStr);

  // 2. Synthetic legacy / initial ID matching
  if (deletedIndex === -1) {
    if (hIdStr.includes('initial') || hIdStr.includes('legacy') || hIdStr === 'init-1') {
      // Find initial entry if present
      deletedIndex = history.findIndex(item => item.actionType === 'initial');
      if (deletedIndex === -1 && history.length > 0) {
        deletedIndex = 0; // Earliest entry
      }
    } else {
      // Check index suffix like -tx-2 or -2
      const match = hIdStr.match(/(?:-tx-|-)(\d+)$/);
      if (match && match[1] !== undefined) {
        const idx = parseInt(match[1], 10);
        if (idx >= 0 && idx < history.length) {
          deletedIndex = idx;
        }
      }
    }
  }

  if (deletedIndex !== -1) {
    history.splice(deletedIndex, 1);
    hostel.subscriptionHistory = history;
  } else {
    // If not in history array, but the ID represents an initial or legacy plan
    if (hIdStr.includes('initial') || hIdStr.includes('legacy') || hIdStr === 'init-1') {
      hostel.subscriptionHistory = [];
    } else {
      return false; // Not found
    }
  }

  // 3. Roll back active plan based on remaining records in history
  if (hostel.subscriptionHistory && hostel.subscriptionHistory.length > 0) {
    // Sort chronologically by createdAt / startDate to find the latest valid active subscription
    const sorted = [...hostel.subscriptionHistory].sort((a, b) => {
      const timeA = new Date(a.createdAt || a.startDate || 0).getTime();
      const timeB = new Date(b.createdAt || b.startDate || 0).getTime();
      return timeA - timeB;
    });
    const latest = sorted[sorted.length - 1];

    hostel.plan = latest.plan || 'monthly';
    hostel.billingCycle = latest.billingCycle || 'monthly';
    hostel.planPrice = Number(latest.planPrice !== undefined ? latest.planPrice : latest.finalAmount) || 0;
    hostel.discountAmount = Number(latest.discountAmount) || 0;
    hostel.extraCharges = Number(latest.extraCharges) || 0;
    hostel.planStartDate = latest.startDate ? new Date(latest.startDate) : (hostel.planStartDate || new Date());
    hostel.planEndDate = latest.endDate ? new Date(latest.endDate) : hostel.planEndDate;
    hostel.planNotes = latest.notes || '';

    const now = new Date();
    if (hostel.plan === 'demo') {
      hostel.planStatus = 'trial';
    } else if (hostel.planEndDate && new Date(hostel.planEndDate) < now) {
      hostel.planStatus = 'expired';
    } else {
      hostel.planStatus = 'active';
    }
  } else {
    // 🆓 No remaining subscription records -> reset to Free Demo / Trial with ₹0 planPrice
    const now = new Date();
    hostel.plan = 'demo';
    hostel.planStatus = 'trial';
    hostel.billingCycle = 'trial';
    hostel.planPrice = 0;
    hostel.discountAmount = 0;
    hostel.extraCharges = 0;
    hostel.planStartDate = hostel.createdAt || now;
    hostel.planEndDate = new Date(new Date(hostel.planStartDate).getTime() + 7 * 24 * 60 * 60 * 1000);
    hostel.planNotes = 'Reset to 7-Day Demo after subscription history record was voided/deleted';
  }

  hostel.markModified('subscriptionHistory');
  return true;
}

/**
 * 🗑️ Void / Delete an Accidental Subscription History Transaction Record and Roll Back Plan
 */
exports.deleteHostelSubscriptionHistory = async (req, res, next) => {
  try {
    const { id, historyId } = req.params;
    const hostel = await Hostel.findById(id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    const success = rollbackHostelSubscriptionHistory(hostel, historyId);
    if (!success) {
      return res.status(404).json({
        success: false,
        message: 'Subscription history record not found or already deleted'
      });
    }

    await hostel.save();

    res.status(200).json({
      success: true,
      message: `✅ Subscription transaction record voided / deleted successfully. Property "${hostel.name}" plan has been rolled back and platform revenue updated.`,
      data: hostel
    });
  } catch (error) {
    next(error);
  }
};

/**
 * 🧾 Super Admin Full Platform Subscription & Renewal Transactions Ledger
 */
exports.getSubscriptionTransactions = async (req, res, next) => {
  try {
    const hostels = await Hostel.find()
      .populate('owner', 'name email phone')
      .populate('assignedSalesAgent', 'name email phone role')
      .populate('onboardedBy', 'name email phone role')
      .select('name city address contactNumber owner assignedSalesAgent onboardedBy plan planStatus planPrice planStartDate planEndDate billingCycle subscriptionHistory planNotes createdAt')
      .lean();

    const transactions = [];

    hostels.forEach(h => {
      const history = Array.isArray(h.subscriptionHistory) ? h.subscriptionHistory : [];

      if (history.length > 0) {
        history.forEach((sub, idx) => {
          transactions.push({
            _id: sub._id ? sub._id.toString() : `${h._id}-${idx}`,
            hostelId: h._id,
            hostelName: h.name,
            city: h.city || '',
            ownerName: h.owner?.name || 'Owner',
            ownerPhone: h.owner?.phone || h.contactNumber || '',
            ownerEmail: h.owner?.email || '',
            assignedAgentName: h.assignedSalesAgent?.name || h.onboardedBy?.name || '',
            plan: sub.plan || h.plan || 'monthly',
            billingCycle: sub.billingCycle || h.billingCycle || 'monthly',
            actionType: sub.actionType || (idx === 0 ? 'initial' : 'renewal'),
            planPrice: Number(sub.planPrice) || 0,
            discountAmount: Number(sub.discountAmount) || 0,
            extraCharges: Number(sub.extraCharges) || 0,
            finalAmount: Number(sub.finalAmount !== undefined ? sub.finalAmount : sub.planPrice) || 0,
            paymentMethod: sub.paymentMethod || 'UPI',
            paymentReference: sub.paymentReference || '',
            startDate: sub.startDate || h.planStartDate,
            endDate: sub.endDate || h.planEndDate,
            durationDays: sub.durationDays || 30,
            notes: sub.notes || '',
            recordedByName: sub.recordedByName || 'Super Admin',
            createdAt: sub.createdAt || h.createdAt
          });
        });
      } else if (h.planPrice > 0 && h.plan !== 'demo') {
        // Synthesize the initial subscription record for legacy properties
        transactions.push({
          _id: `${h._id}-initial`,
          hostelId: h._id,
          hostelName: h.name,
          city: h.city || '',
          ownerName: h.owner?.name || 'Owner',
          ownerPhone: h.owner?.phone || h.contactNumber || '',
          ownerEmail: h.owner?.email || '',
          assignedAgentName: h.assignedSalesAgent?.name || h.onboardedBy?.name || '',
          plan: h.plan || 'monthly',
          billingCycle: h.billingCycle || 'monthly',
          actionType: 'initial',
          planPrice: Number(h.planPrice) || 0,
          discountAmount: Number(h.discountAmount) || 0,
          extraCharges: Number(h.extraCharges) || 0,
          finalAmount: Number(h.planPrice) || 0,
          paymentMethod: 'UPI',
          paymentReference: 'Initial Onboarding Plan',
          startDate: h.planStartDate,
          endDate: h.planEndDate,
          durationDays: 30,
          notes: h.planNotes || 'Initial subscription assigned on property onboarding',
          recordedByName: 'Super Admin',
          createdAt: h.planStartDate || h.createdAt
        });
      }
    });

    // Sort newest transactions first
    transactions.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    // Summary aggregates
    const now = new Date();
    const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const totalRevenue = transactions.reduce((sum, t) => sum + (t.finalAmount || 0), 0);
    const thisMonthRevenue = transactions
      .filter(t => new Date(t.createdAt) >= startOfThisMonth)
      .reduce((sum, t) => sum + (t.finalAmount || 0), 0);
    const todayRevenue = transactions
      .filter(t => new Date(t.createdAt) >= startOfToday)
      .reduce((sum, t) => sum + (t.finalAmount || 0), 0);

    res.status(200).json({
      success: true,
      data: {
        transactions,
        totalRevenue,
        thisMonthRevenue,
        todayRevenue,
        totalTransactionsCount: transactions.length
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * 💼 Super Admin Sales Team Leaderboard & Performance Overview
 */
exports.getSalesTeamPerformance = async (req, res, next) => {
  try {
    const salesAgents = await User.find({ role: 'sales' })
      .select('name email phone isActive createdAt monthlyTargetHotels commissionRate')
      .sort('-createdAt')
      .lean();

    const teamPerformance = await Promise.all(
      salesAgents.map(async (agent) => {
        const [hotels, totalLeads, wonLeads] = await Promise.all([
          Hostel.find({ $or: [{ onboardedBy: agent._id }, { assignedSalesAgent: agent._id }] })
            .select('name address plan planStatus planPrice createdAt contactNumber onboardedBy assignedSalesAgent subscriptionHistory')
            .lean(),
          SalesLead.countDocuments({ salesAgent: agent._id }),
          SalesLead.countDocuments({ salesAgent: agent._id, status: 'won' })
        ]);

        const enrichedHotels = hotels.map(h => ({
          ...h,
          isOnboardedByAgent: (h.onboardedBy?._id || h.onboardedBy)?.toString() === agent._id.toString(),
          isAssignedByAdmin: (h.assignedSalesAgent?._id || h.assignedSalesAgent)?.toString() === agent._id.toString() &&
                             (h.onboardedBy?._id || h.onboardedBy)?.toString() !== agent._id.toString()
        }));

        // Calculate total revenue attributed to this agent from historical subscription payments (skip adjustments)
        const calcHostelRevenue = (h) => {
          const history = Array.isArray(h.subscriptionHistory) ? h.subscriptionHistory : [];
          if (history.length > 0) {
            return history.reduce((subSum, s) => {
              if (s.actionType === 'adjustment' && (!s.finalAmount || Number(s.finalAmount) === 0)) return subSum;
              return subSum + (Number(s.finalAmount !== undefined ? s.finalAmount : (s.actionType === 'adjustment' ? 0 : s.planPrice)) || 0);
            }, 0);
          } else if (h.planPrice > 0 && h.plan !== 'demo') {
            return Number(h.planPrice) || 0;
          }
          return 0;
        };

        // Attribute primary revenue/commission to assignedSalesAgent (or onboardedBy if unassigned) so two agents don't earn double commission on the same hotel
        const primaryHotels = enrichedHotels.filter(h => {
          const assignedStr = (h.assignedSalesAgent?._id || h.assignedSalesAgent)?.toString();
          if (assignedStr) return assignedStr === agent._id.toString();
          return h.isOnboardedByAgent;
        });

        const totalRevenue = primaryHotels.reduce((sum, h) => sum + calcHostelRevenue(h), 0);

        const activeHotels = enrichedHotels.filter(h => h.planStatus === 'active').length;
        const trialHotels = enrichedHotels.filter(h => h.planStatus === 'trial' || h.plan === 'demo').length;
        const commissionRate = agent.commissionRate || 15;
        const monthlyTarget = agent.monthlyTargetHotels || 10;
        const commissionEarned = Math.round((totalRevenue * commissionRate) / 100);

        return {
          agent,
          monthlyTarget,
          commissionRate,
          commissionEarned,
          hotelsCount: enrichedHotels.length,
          activeHotelsCount: activeHotels,
          trialHotelsCount: trialHotels,
          onboardedCount: enrichedHotels.filter(h => h.isOnboardedByAgent).length,
          assignedCount: enrichedHotels.filter(h => h.isAssignedByAdmin).length,
          totalRevenueGenerated: totalRevenue,
          leadsCount: totalLeads,
          wonLeadsCount: wonLeads,
          conversionRate: totalLeads > 0 ? Math.round((wonLeads / totalLeads) * 100) : 0,
          hotels: enrichedHotels
        };
      })
    );

    // Sort leaderboard by highest revenue generated first
    teamPerformance.sort((a, b) => b.totalRevenueGenerated - a.totalRevenueGenerated);

    // Deduplicate hotel count across agents
    const uniqueHotelIds = new Set();
    teamPerformance.forEach(p => (p.hotels || []).forEach(h => uniqueHotelIds.add(String(h._id))));

    const totalSalesRevenue = teamPerformance.reduce((sum, p) => sum + p.totalRevenueGenerated, 0);
    const totalHotelsBySales = uniqueHotelIds.size;
    const totalCommissionPayout = teamPerformance.reduce((sum, p) => sum + p.commissionEarned, 0);
    const totalTeamLeads = teamPerformance.reduce((sum, p) => sum + p.leadsCount, 0);
    const totalTeamWon = teamPerformance.reduce((sum, p) => sum + p.wonLeadsCount, 0);
    const overallConversion = totalTeamLeads > 0 ? Math.round((totalTeamWon / totalTeamLeads) * 100) : 0;

    const allLeads = await SalesLead.find()
      .populate('salesAgent', 'name email phone')
      .sort('-updatedAt')
      .lean();

    res.status(200).json({
      success: true,
      data: {
        totalAgents: salesAgents.length,
        totalSalesRevenue,
        totalHotelsBySales,
        totalCommissionPayout,
        pipeline: {
          totalTeamLeads,
          totalTeamWon,
          overallConversion
        },
        leaderboard: teamPerformance,
        allLeads
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * ⚙️ Update Sales Agent Target, Commission, or Status
 */
exports.updateSalesAgentSettings = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { monthlyTargetHotels, commissionRate, isActive } = req.body;

    const agent = await User.findById(id);
    if (!agent || agent.role !== 'sales') {
      return res.status(404).json({ success: false, message: 'Sales executive not found' });
    }

    if (monthlyTargetHotels !== undefined) agent.monthlyTargetHotels = Number(monthlyTargetHotels);
    if (commissionRate !== undefined) agent.commissionRate = Number(commissionRate);
    if (isActive !== undefined) agent.isActive = Boolean(isActive);

    await agent.save();

    res.status(200).json({
      success: true,
      message: `✅ Settings updated for ${agent.name}`,
      data: agent
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 💼 Super Admin Assign or Reassign Sales Representative to a Hotel
 */
exports.assignHostelSalesAgent = async (req, res, next) => {
  try {
    const { salesAgentId } = req.body;
    const hostel = await Hostel.findById(req.params.id);
    if (!hostel) return res.status(404).json({ success: false, message: 'Property not found' });

    if (salesAgentId && salesAgentId !== 'unassigned') {
      const salesUser = await User.findById(salesAgentId);
      if (!salesUser) {
        return res.status(404).json({ success: false, message: 'Sales agent not found' });
      }
      hostel.assignedSalesAgent = salesUser._id;
    } else {
      hostel.assignedSalesAgent = null;
    }

    await hostel.save();
    await hostel.populate('assignedSalesAgent', 'name email phone role');
    await hostel.populate('onboardedBy', 'name email phone role');
    await hostel.populate('owner', 'name email phone');

    res.status(200).json({
      success: true,
      message: hostel.assignedSalesAgent ? `Property assigned to ${hostel.assignedSalesAgent.name}` : 'Sales assignment cleared (Direct/No Sales Rep)',
      data: hostel
    });
  } catch (err) {
    next(err);
  }
};

// =========================================================================
// 🛡️ SUPERADMIN POLICE STATION REGISTRATION & HOTEL ACCESS CONTROL
// =========================================================================

exports.getPoliceStations = async (req, res, next) => {
  try {
    const stations = await PoliceStation.find()
      .populate('assignedHostels', 'name address city contactNumber policeStation policeZone isActive')
      .sort('-createdAt')
      .lean();

    const officers = await User.find({ role: 'police' })
      .select('name email phone isActive policeProfile')
      .lean();

    const enriched = stations.map((st) => {
      const linkedOfficers = officers.filter(
        (o) => String(o.policeProfile?.policeStationId || '') === String(st._id)
      );
      return {
        ...st,
        assignedHostels: (st.assignedHostels || []).filter(Boolean),
        officersCount: linkedOfficers.length,
        officers: linkedOfficers
      };
    });

    res.status(200).json({ success: true, data: enriched });
  } catch (err) {
    next(err);
  }
};

exports.createPoliceStation = async (req, res, next) => {
  try {
    const {
      stationName,
      stationCode = '',
      zone = '',
      district = '',
      state = '',
      address = '',
      contactNumber = '',
      shoName = '',
      assignedHostels = []
    } = req.body;

    if (!stationName || !String(stationName).trim()) {
      return res.status(400).json({ success: false, message: 'Police Station name is required' });
    }

    const cleanIds = Array.isArray(assignedHostels) ? Array.from(new Set(assignedHostels.filter(Boolean))) : [];
    const station = await PoliceStation.create({
      stationName: String(stationName).trim(),
      stationCode: String(stationCode).trim().toUpperCase(),
      zone: String(zone).trim(),
      district: String(district).trim(),
      state: String(state).trim(),
      address: String(address).trim(),
      contactNumber: String(contactNumber).trim(),
      shoName: String(shoName).trim(),
      assignedHostels: cleanIds,
      createdBy: req.user._id
    });

    if (cleanIds.length > 0) {
      await Hostel.updateMany(
        { _id: { $in: cleanIds } },
        {
          $set: {
            policeStation: station.stationName,
            policeZone: station.zone,
            policeDistrict: station.district
          }
        }
      );
    }

    await station.populate('assignedHostels', 'name address city contactNumber policeStation policeZone isActive');
    res.status(201).json({
      success: true,
      message: `Police Station "${station.stationName}" registered with ${cleanIds.length} hotel(s)`,
      data: { ...station.toObject(), officersCount: 0, officers: [] }
    });
  } catch (err) {
    next(err);
  }
};

exports.updatePoliceStation = async (req, res, next) => {
  try {
    const station = await PoliceStation.findById(req.params.id);
    if (!station) {
      return res.status(404).json({ success: false, message: 'Police Station not found' });
    }

    const prevName = station.stationName;
    const prevHostelIds = (station.assignedHostels || []).map((id) => String(id));

    const {
      stationName,
      stationCode,
      zone,
      district,
      state,
      address,
      contactNumber,
      shoName,
      isActive,
      assignedHostels
    } = req.body;

    if (typeof stationName === 'string' && stationName.trim()) station.stationName = stationName.trim();
    if (stationCode !== undefined) station.stationCode = String(stationCode).trim().toUpperCase();
    if (zone !== undefined) station.zone = String(zone).trim();
    if (district !== undefined) station.district = String(district).trim();
    if (state !== undefined) station.state = String(state).trim();
    if (address !== undefined) station.address = String(address).trim();
    if (contactNumber !== undefined) station.contactNumber = String(contactNumber).trim();
    if (shoName !== undefined) station.shoName = String(shoName).trim();
    if (isActive !== undefined) station.isActive = Boolean(isActive);

    if (Array.isArray(assignedHostels)) {
      station.assignedHostels = Array.from(new Set(assignedHostels.filter(Boolean)));
    }

    await station.save();

    const nextIds = (station.assignedHostels || []).map((id) => String(id));
    const removedIds = prevHostelIds.filter((id) => !nextIds.includes(id));

    if (removedIds.length > 0) {
      await Hostel.updateMany(
        { _id: { $in: removedIds }, policeStation: prevName },
        { $set: { policeStation: '', policeZone: '', policeDistrict: '' } }
      );
    }
    if (nextIds.length > 0) {
      await Hostel.updateMany(
        { _id: { $in: nextIds } },
        {
          $set: {
            policeStation: station.stationName,
            policeZone: station.zone,
            policeDistrict: station.district
          }
        }
      );
    }

    // Keep linked officer profiles synced
    await User.updateMany(
      { role: 'police', 'policeProfile.policeStationId': station._id },
      {
        $set: {
          'policeProfile.policeStation': station.stationName,
          'policeProfile.policeZone': station.zone,
          'policeProfile.district': station.district
        }
      }
    );

    await station.populate('assignedHostels', 'name address city contactNumber policeStation policeZone isActive');
    res.status(200).json({
      success: true,
      message: `Updated "${station.stationName}" (${nextIds.length} hotel access granted)`,
      data: station
    });
  } catch (err) {
    next(err);
  }
};

exports.deletePoliceStation = async (req, res, next) => {
  try {
    const station = await PoliceStation.findById(req.params.id);
    if (!station) {
      return res.status(404).json({ success: false, message: 'Police Station not found' });
    }

    await User.updateMany(
      { role: 'police', 'policeProfile.policeStationId': station._id },
      { $set: { 'policeProfile.policeStationId': null } }
    );

    if (station.assignedHostels && station.assignedHostels.length > 0) {
      await Hostel.updateMany(
        { _id: { $in: station.assignedHostels }, policeStation: station.stationName },
        { $set: { policeStation: '', policeZone: '', policeDistrict: '' } }
      );
    }

    await PoliceStation.findByIdAndDelete(station._id);
    res.status(200).json({ success: true, message: `Police Station "${station.stationName}" deleted` });
  } catch (err) {
    next(err);
  }
};
