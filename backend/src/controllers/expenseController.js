const Expense = require('../models/Expense');
const Hostel = require('../models/Hostel');
const { assertHostelAccess, getHostelFilter } = require('../utils/hostelAccess');
const mongoose = require('mongoose');

// @desc    Get all expenses with filters (hostel, date range, paymentMethod, category)
// @route   GET /api/expenses
// @access  Private
exports.getExpenses = async (req, res, next) => {
  try {
    const filter = await getHostelFilter(req.user, req.query.hostel);

    if (req.query.paymentMethod && req.query.paymentMethod !== 'all') {
      filter.paymentMethod = req.query.paymentMethod;
    }

    if (req.query.category && req.query.category !== 'all') {
      filter.category = req.query.category;
    }

    if (req.query.startDate || req.query.endDate) {
      filter.expenseDate = {};
      if (req.query.startDate) {
        const s = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.startDate))
          ? new Date(`${req.query.startDate}T00:00:00.000+05:30`)
          : new Date(req.query.startDate);
        if (!isNaN(s.getTime())) filter.expenseDate.$gte = s;
      }
      if (req.query.endDate) {
        const e = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.endDate))
          ? new Date(`${req.query.endDate}T23:59:59.999+05:30`)
          : new Date(req.query.endDate);
        if (!isNaN(e.getTime())) filter.expenseDate.$lte = e;
      }
      if (Object.keys(filter.expenseDate).length === 0) delete filter.expenseDate;
    }

    const expenses = await Expense.find(filter)
      .populate('hostel', 'name')
      .populate('createdBy', 'name role')
      .sort({ expenseDate: -1 })
      .limit(1500)
      .lean();

    res.status(200).json({
      success: true,
      count: expenses.length,
      data: expenses
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Create new expense
// @route   POST /api/expenses
// @access  Private
exports.createExpense = async (req, res, next) => {
  try {
    const { title, amount, category, paymentMethod, expenseDate, notes, receiptUrl, hostel } = req.body;

    let targetHostel = hostel || req.user.assignedHostel;
    if (!targetHostel) {
      return res.status(400).json({ success: false, message: 'Hostel/Property is required' });
    }

    await assertHostelAccess(req.user, targetHostel, true);

    const expense = await Expense.create({
      hostel: targetHostel,
      title: (title || '').trim(),
      amount: Number(amount) || 0,
      category: category || 'Miscellaneous',
      paymentMethod: paymentMethod || 'Cash',
      expenseDate: expenseDate ? new Date(expenseDate) : new Date(),
      notes: (notes || '').trim(),
      receiptUrl: receiptUrl || '',
      createdBy: req.user.id
    });

    const populated = await Expense.findById(expense._id)
      .populate('hostel', 'name')
      .populate('createdBy', 'name role');

    res.status(201).json({
      success: true,
      data: populated
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update expense
// @route   PUT /api/expenses/:id
// @access  Private
exports.updateExpense = async (req, res, next) => {
  try {
    let expense = await Expense.findById(req.params.id);
    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }

    await assertHostelAccess(req.user, expense.hostel, true);

    const { title, amount, category, paymentMethod, expenseDate, notes, receiptUrl } = req.body;

    if (typeof title === 'string') expense.title = title.trim();
    if (amount !== undefined) expense.amount = Number(amount) || 0;
    if (category !== undefined) expense.category = category;
    if (paymentMethod !== undefined) expense.paymentMethod = paymentMethod;
    if (expenseDate !== undefined) expense.expenseDate = new Date(expenseDate);
    if (notes !== undefined) expense.notes = notes;
    if (receiptUrl !== undefined) expense.receiptUrl = receiptUrl;

    await expense.save();

    const populated = await Expense.findById(expense._id)
      .populate('hostel', 'name')
      .populate('createdBy', 'name role');

    res.status(200).json({
      success: true,
      data: populated
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Delete expense
// @route   DELETE /api/expenses/:id
// @access  Private
exports.deleteExpense = async (req, res, next) => {
  try {
    const expense = await Expense.findById(req.params.id);
    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }

    await assertHostelAccess(req.user, expense.hostel, true);

    // Safety Net: Archive deleted expense record before wiping
    try {
      const { archiveDeletedRecord } = require('../utils/archiveHelper');
      await archiveDeletedRecord({
        modelName: 'Expense',
        originalDoc: expense,
        user: req.user,
        reason: 'Expense delete API'
      });
    } catch (archiveErr) {
      console.warn('[deleteExpense] Archive safety net warning:', archiveErr.message);
    }

    await expense.deleteOne();

    res.status(200).json({
      success: true,
      data: {}
    });
  } catch (err) {
    next(err);
  }
};
