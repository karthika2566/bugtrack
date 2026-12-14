const router = require('express').Router();
const { query } = require('express-validator');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const controller = require('../controllers/teamController');

router.use(protect, authorize('viewReports'));
router.get('/workload', controller.getWorkload);
router.get(
  '/activity',
  [
    query('user').isMongoId().withMessage('User must be a valid ID'),
    query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
  ],
  validate,
  controller.getActivity
);
router.get('/members', controller.listMembers);

module.exports = router;
