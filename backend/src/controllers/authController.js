const User = require('../models/User');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

const generateToken = (user) => {
  const userId = user._id || user;
  const tokenVersion = typeof user === 'object' && user.tokenVersion !== undefined ? user.tokenVersion : 0;
  return jwt.sign({ 
    id: userId,
    tokenVersion: tokenVersion
  }, env.jwtSecret, {
    expiresIn: env.jwtExpire || '7d',
  });
};

exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Please provide an email and password' });
    }

    const cleanEmail = email.trim().toLowerCase();
    // Case-insensitive lookup ensures legacy mixed-case emails also match reliably
    const user = await User.findOne({
      $or: [
        { email: cleanEmail },
        { email: { $regex: new RegExp(`^${cleanEmail.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}$`, 'i') } }
      ]
    }).select('+password').populate('assignedHostel');

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    if (!user.isActive) {
      return res.status(401).json({ success: false, message: 'Account is deactivated' });
    }

    const isMatch = await user.matchPassword(password);

    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    res.status(200).json({
      success: true,
      message: 'Logged in successfully',
      data: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        assignedHostel: user.assignedHostel,
        policeProfile: user.policeProfile,
        token: generateToken(user)
      }
    });
  } catch (error) {
    next(error);
  }
};

exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).populate('assignedHostel');
    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update current user's password (Owner, Staff, Admin)
// @route   PUT /api/auth/update-password
// @access  Private
exports.updatePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword.trim()) {
      return res.status(400).json({ success: false, message: 'Please provide both current and new password' });
    }

    if (newPassword.trim().length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user.id).select('+password');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const isMatch = await user.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect' });
    }

    user.password = newPassword;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    const freshToken = generateToken(user);

    res.status(200).json({
      success: true,
      message: 'Your password has been changed successfully! Other sessions have been logged out.',
      token: freshToken
    });
  } catch (error) {
    next(error);
  }
};
