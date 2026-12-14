const router = require('express').Router();
const { protect } = require('../middleware/auth');
const { listAssignable } = require('../controllers/authController');

router.get('/assignable', protect, listAssignable);

module.exports = router;