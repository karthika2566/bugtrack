const jwt = require('jsonwebtoken');
const User = require('../models/User');
const asyncHandler = require('../middleware/asyncHandler');

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '7d' });

const userPayload = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role });

exports.register = asyncHandler(async (req, res) => {
  const { name, email, password, role } = req.body;
  // Self-registration can never create an admin
  const safeRole = role === 'developer' ? 'developer' : 'reporter';
  const user = await User.create({ name, email, password, role: safeRole });
  res.status(201).json({ success: true, token: signToken(user._id), user: userPayload(user) });
});

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.matchPassword(password))) {
    res.status(401);
    throw new Error('Invalid email or password');
  }
  res.json({ success: true, token: signToken(user._id), user: userPayload(user) });
});

exports.me = (req, res) => {
  res.json({ success: true, user: userPayload(req.user) });
};

exports.listAssignable = asyncHandler(async (req, res) => {
  const users = await User.find({ role: { $in: ['developer', 'admin'] } }).select('name email role');
  res.json({ success: true, users });
});