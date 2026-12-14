const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { permissions } = require('../config/permissions');

const protect = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401);
      throw new Error('Not authorized, no token');
    }
    const decoded = jwt.verify(header.split(' ')[1], process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) {
      res.status(401);
      throw new Error('User no longer exists');
    }
    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      res.status(401);
    }
    next(err);
  }
};

const authorize = (permission, allowIf) => async (req, res, next) => {
  if (permissions[req.user.role]?.[permission]) return next();
  if (allowIf && await allowIf(req)) return next();
  res.status(403);
  return next(new Error('Forbidden: insufficient permission'));
};

module.exports = { protect, authorize };