const Hostel = require('../models/Hostel');

const userId = (user) => user.id || user._id;

/**
 * Whether the logged-in user may access the given hostel.
 */
const userCanAccessHostel = async (user, hostelId) => {
  if (!user || !hostelId) return false;
  const id = typeof hostelId === 'object' && hostelId !== null
    ? (hostelId._id ? hostelId._id.toString() : hostelId.toString())
    : hostelId.toString();

  if (user.role === 'superadmin') return true;

  if (user.role === 'admin') {
    return !!(await Hostel.exists({ _id: id, owner: userId(user) }));
  }

  if (user.role === 'sales') {
    // Sales reps manage onboarding/billing via /api/sales endpoints, not direct hotel PMS data unless impersonating
    return false;
  }

  if (user.assignedHostel) {
    const assignedId = typeof user.assignedHostel === 'object' && user.assignedHostel !== null
      ? (user.assignedHostel._id ? user.assignedHostel._id.toString() : user.assignedHostel.toString())
      : user.assignedHostel.toString();
    return assignedId === id;
  }

  return false;
};

/**
 * Throw 403 if user cannot access hostel.
 */
const assertHostelAccess = async (user, hostelId, requireActive = false) => {
  const ok = await userCanAccessHostel(user, hostelId);
  if (!ok) {
    const err = new Error('Not authorized for this property');
    err.statusCode = 403;
    throw err;
  }
  if (requireActive && user.role !== 'superadmin') {
    const rawId = typeof hostelId === 'object' && hostelId !== null
      ? (hostelId._id ? hostelId._id : hostelId)
      : hostelId;
    const hostel = await Hostel.findById(rawId);
    if (hostel) {
      if (hostel.isActive === false) {
        const err = new Error('This property is currently locked or inactive. Please contact Super Admin to activate subscription.');
        err.statusCode = 403;
        throw err;
      }
      if (hostel.planStatus === 'expired' || (hostel.planEndDate && new Date(hostel.planEndDate) < new Date())) {
        const err = new Error('Subscription plan has expired for this property. Please contact Super Admin to renew.');
        err.statusCode = 403;
        throw err;
      }
    }
  }
};

/**
 * Build a Stay/Guest/Payment hostel filter for list endpoints.
 * Optional queryHostel (string | 'all') narrows further for admin/superadmin.
 */
const getHostelFilter = async (user, queryHostel) => {
  if (user.role === 'superadmin') {
    if (queryHostel && queryHostel !== 'all') {
      return { hostel: queryHostel };
    }
    return {};
  }

  if (user.role === 'admin') {
    const myHostels = await Hostel.find({ owner: userId(user) }).select('_id');
    const hostelIds = myHostels.map((h) => h._id);

    if (queryHostel && queryHostel !== 'all') {
      if (!hostelIds.some((id) => id.toString() === queryHostel.toString())) {
        const err = new Error('Not authorized');
        err.statusCode = 403;
        throw err;
      }
      return { hostel: queryHostel };
    }

    return { hostel: { $in: hostelIds } };
  }

  if (user.role === 'sales') {
    const err = new Error('Sales accounts cannot access property PMS operational records directly');
    err.statusCode = 403;
    throw err;
  }

  const staffHostel = typeof user.assignedHostel === 'object' && user.assignedHostel !== null
    ? (user.assignedHostel._id || user.assignedHostel)
    : user.assignedHostel;
  if (!staffHostel) {
    const err = new Error('No property assigned to your account');
    err.statusCode = 403;
    throw err;
  }
  return { hostel: staffHostel };
};

module.exports = {
  userCanAccessHostel,
  assertHostelAccess,
  getHostelFilter,
  userId
};
