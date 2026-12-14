const router = require('express').Router();
const { body } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/projectController');

router.use(protect);
router.put(
  '/:taskId',
  [
    body('title').optional().trim().isLength({ min: 2, max: 160 }).withMessage('Task title must be 2–160 characters'),
    body('description').optional().isLength({ max: 5000 }).withMessage('Task description must be 5000 characters or fewer'),
    body('status').optional().isIn(['todo', 'in-progress', 'review', 'done']).withMessage('Invalid task status'),
    body('priority').optional().isIn(['low', 'medium', 'high', 'critical']).withMessage('Invalid task priority'),
    body('dueDate').optional({ nullable: true }).isISO8601().withMessage('Task due date must be valid'),
  ],
  validate,
  c.updateTask
);
router.delete('/:taskId', c.deleteTask);

module.exports = router;
