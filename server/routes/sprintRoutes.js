const router = require('express').Router();
const { body } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/projectController');

router.use(protect);
router.put(
  '/:sprintId',
  [
    body('name').optional().trim().isLength({ min: 2, max: 100 }).withMessage('Sprint name must be 2–100 characters'),
    body('goal').optional().isLength({ max: 1000 }).withMessage('Sprint goal must be 1000 characters or fewer'),
    body('startDate').optional().isISO8601().withMessage('Sprint start date must be valid'),
    body('endDate').optional().isISO8601().withMessage('Sprint end date must be valid'),
    body('status').optional().isIn(['planned', 'active', 'completed']).withMessage('Invalid sprint status'),
  ],
  validate,
  c.updateSprint
);
router.delete('/:sprintId', c.deleteSprint);

module.exports = router;
