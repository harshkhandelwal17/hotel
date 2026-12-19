const Hostel = require('../models/Hostel');
const Stay = require('../models/Stay');

function formatSeqInvoiceNumber(prefix, seq) {
  const cleanPrefix = String(prefix || '').trim().toUpperCase() || 'INV';
  const num = Math.max(1, Number(seq) || 1);
  return `${cleanPrefix}-${String(num).padStart(3, '0')}`;
}

/**
 * Atomically assigns a continuous, separate sequential invoice number on a Stay:
 *  - gstEnabled = true  -> uses Hostel.gstInvoiceSeq & Hostel.invoicePrefix (e.g. INV-001, INV-002...)
 *  - gstEnabled = false -> uses Hostel.nonGstInvoiceSeq & Hostel.nonGstInvoicePrefix (e.g. BIL-001, BIL-002...)
 * Idempotent: if this Stay already holds an invoice number in the requested mode, returns it cleanly without incrementing.
 */
async function ensureStayInvoiceNumber({ stayId, gstEnabled }) {
  const stay = await Stay.findById(stayId).select('hostel gstApplied gstInvoiceNumber nonGstInvoiceNumber');
  if (!stay) {
    const err = new Error('Stay not found');
    err.statusCode = 404;
    throw err;
  }

  const isGst = gstEnabled !== undefined ? Boolean(gstEnabled) : Boolean(stay.gstApplied);
  const targetField = isGst ? 'gstInvoiceNumber' : 'nonGstInvoiceNumber';
  const seqField = isGst ? 'gstInvoiceSeq' : 'nonGstInvoiceSeq';

  if (stay[targetField]) {
    return {
      invoiceNumber: stay[targetField],
      gstInvoiceNumber: stay.gstInvoiceNumber || '',
      nonGstInvoiceNumber: stay.nonGstInvoiceNumber || '',
      newlyAssigned: false
    };
  }

  // Atomically increment sequence counter on the Hostel
  const updatedHostel = await Hostel.findByIdAndUpdate(
    stay.hostel,
    { $inc: { [seqField]: 1 } },
    { new: true, select: `invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq` }
  );

  if (!updatedHostel) {
    const err = new Error('Property not found');
    err.statusCode = 404;
    throw err;
  }

  const prefix = isGst
    ? (updatedHostel.invoicePrefix || 'INV')
    : (updatedHostel.nonGstInvoicePrefix || 'BIL');
  const nextSeq = Number(updatedHostel[seqField]) || 1;
  const formatted = formatSeqInvoiceNumber(prefix, nextSeq);

  // Guard against parallel double-assignment on the same stay
  const updatedStay = await Stay.findOneAndUpdate(
    {
      _id: stay._id,
      $or: [
        { [targetField]: '' },
        { [targetField]: null },
        { [targetField]: { $exists: false } }
      ]
    },
    { $set: { [targetField]: formatted } },
    { new: true, select: 'gstInvoiceNumber nonGstInvoiceNumber' }
  );

  if (updatedStay) {
    return {
      invoiceNumber: updatedStay[targetField],
      gstInvoiceNumber: updatedStay.gstInvoiceNumber || '',
      nonGstInvoiceNumber: updatedStay.nonGstInvoiceNumber || '',
      [seqField]: nextSeq,
      newlyAssigned: true
    };
  }

  // Parallel caller already saved a number on this stay; reload & return existing
  const existing = await Stay.findById(stay._id).select('gstInvoiceNumber nonGstInvoiceNumber').lean();
  return {
    invoiceNumber: existing?.[targetField] || formatted,
    gstInvoiceNumber: existing?.gstInvoiceNumber || '',
    nonGstInvoiceNumber: existing?.nonGstInvoiceNumber || '',
    newlyAssigned: false
  };
}

/**
 * Atomically assigns a continuous, separate sequential invoice number for a merged multi-room corporate bill.
 */
async function ensureMergedInvoiceNumber({ stayIds = [], gstEnabled }) {
  if (!Array.isArray(stayIds) || stayIds.length === 0) {
    const err = new Error('At least one stay ID is required');
    err.statusCode = 400;
    throw err;
  }

  const stays = await Stay.find({ _id: { $in: stayIds } })
    .select('hostel gstApplied isGroupLeader mergedGstInvoiceNumber mergedNonGstInvoiceNumber')
    .sort({ isGroupLeader: -1, createdAt: 1 });

  if (stays.length === 0) {
    const err = new Error('No matching stays found');
    err.statusCode = 404;
    throw err;
  }

  const primaryStay = stays[0];
  const isGst = gstEnabled !== undefined ? Boolean(gstEnabled) : stays.some((s) => s.gstApplied);
  const targetField = isGst ? 'mergedGstInvoiceNumber' : 'mergedNonGstInvoiceNumber';
  const seqField = isGst ? 'gstInvoiceSeq' : 'nonGstInvoiceSeq';

  const existingStayWithNum = stays.find((s) => Boolean(s[targetField]));
  if (existingStayWithNum) {
    return {
      invoiceNumber: existingStayWithNum[targetField],
      mergedGstInvoiceNumber: existingStayWithNum.mergedGstInvoiceNumber || '',
      mergedNonGstInvoiceNumber: existingStayWithNum.mergedNonGstInvoiceNumber || '',
      newlyAssigned: false
    };
  }

  const updatedHostel = await Hostel.findByIdAndUpdate(
    primaryStay.hostel,
    { $inc: { [seqField]: 1 } },
    { new: true, select: 'invoicePrefix nonGstInvoicePrefix gstInvoiceSeq nonGstInvoiceSeq' }
  );

  if (!updatedHostel) {
    const err = new Error('Property not found');
    err.statusCode = 404;
    throw err;
  }

  const prefix = isGst
    ? (updatedHostel.invoicePrefix || 'INV')
    : (updatedHostel.nonGstInvoicePrefix || 'BIL');
  const nextSeq = Number(updatedHostel[seqField]) || 1;
  const formatted = formatSeqInvoiceNumber(prefix, nextSeq);

  await Stay.updateMany(
    { _id: { $in: stays.map((s) => s._id) } },
    { $set: { [targetField]: formatted } }
  );

  return {
    invoiceNumber: formatted,
    mergedGstInvoiceNumber: isGst ? formatted : (primaryStay.mergedGstInvoiceNumber || ''),
    mergedNonGstInvoiceNumber: !isGst ? formatted : (primaryStay.mergedNonGstInvoiceNumber || ''),
    [seqField]: nextSeq,
    newlyAssigned: true
  };
}

module.exports = {
  formatSeqInvoiceNumber,
  ensureStayInvoiceNumber,
  ensureMergedInvoiceNumber
};
