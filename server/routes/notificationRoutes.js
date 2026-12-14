const router = require('express').Router();
const { param, query } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const controller = require('../controllers/notificationController');

router.use(protect);
router.get(
  '/',
  [
    query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
    query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50'),
  ],
  validate,
  controller.listOwnNotifications
);
router.patch(
  '/read-all',
  controller.markAllRead
);
router.patch(
  '/:id/read',
  param('id').isMongoId().withMessage('Notification ID must be valid'),
  validate,
  controller.markRead
);

module.exports = router;
