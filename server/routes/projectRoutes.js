const router = require('express').Router();
const { body } = require('express-validator');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/projectController');

router.use(protect);

router.route('/')
  .get(c.listProjects)
  .post(
    [
      body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Project name must be 2–100 characters'),
      body('description').optional().isLength({ max: 2000 }).withMessage('Description must be 2000 characters or fewer'),
    ],
    authorize('createProject'),
    validate,
    c.createProject
  );

router.route('/:projectId')
  .get(c.getProject)
  .patch(
    [
      body('name').optional().trim().isLength({ min: 2, max: 100 }).withMessage('Project name must be 2–100 characters'),
      body('description').optional().isLength({ max: 2000 }).withMessage('Description must be 2000 characters or fewer'),
    ],
    authorize('manageMembers'),
    validate,
    c.updateProject
  );

router.post(
  '/:projectId/members',
  [
    body().custom((value) => Boolean(value?.userId || value?.email))
      .withMessage('Provide a member email or user ID'),
    body('email').optional().isEmail().withMessage('Member email must be valid'),
  ],
  authorize('manageMembers'),
  validate,
  c.addMember
);
router.delete('/:projectId/members/:userId', authorize('manageMembers'), c.removeMember);

router.get('/:projectId/sprints', c.listSprints);
router.post(
  '/:projectId/sprints',
  [
    body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Sprint name must be 2–100 characters'),
    body('goal').optional().isLength({ max: 1000 }).withMessage('Sprint goal must be 1000 characters or fewer'),
    body('startDate').isISO8601().withMessage('Sprint start date must be valid'),
    body('endDate').isISO8601().withMessage('Sprint end date must be valid'),
    body('status').optional().isIn(['planned', 'active', 'completed']).withMessage('Invalid sprint status'),
  ],
  validate,
  c.createSprint
);

router.get('/:projectId/tasks', c.listTasks);
router.post(
  '/:projectId/tasks',
  [
    body('title').trim().isLength({ min: 2, max: 160 }).withMessage('Task title must be 2–160 characters'),
    body('description').optional().isLength({ max: 5000 }).withMessage('Task description must be 5000 characters or fewer'),
    body('status').optional().isIn(['todo', 'in-progress', 'review', 'done']).withMessage('Invalid task status'),
    body('priority').optional().isIn(['low', 'medium', 'high', 'critical']).withMessage('Invalid task priority'),
    body('dueDate').optional({ nullable: true }).isISO8601().withMessage('Task due date must be valid'),
  ],
  validate,
  c.createTask
);

module.exports = router;
