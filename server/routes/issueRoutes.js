const router = require('express').Router();
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { protect } = require('../middleware/auth');
const c = require('../controllers/issueController');

const PRIORITIES = ['low', 'medium', 'high', 'critical'];

router.use(protect);

router.get('/stats', c.getStats); // must come before '/:id'

router
  .route('/')
  .get(c.getIssues)
  .post(
    [
      body('title').trim().notEmpty().withMessage('Title is required')
        .isLength({ max: 120 }).withMessage('Title must be 120 characters or fewer'),
      body('priority').optional().isIn(PRIORITIES).withMessage('Invalid priority'),
    ],
    validate,
    c.createIssue
  );

router
  .route('/:id')
  .get(c.getIssue)
  .put(
    [
      body('title').optional().trim().notEmpty().withMessage('Title cannot be empty'),
      body('priority').optional().isIn(PRIORITIES).withMessage('Invalid priority'),
    ],
    validate,
    c.updateIssue
  )
  .delete(c.deleteIssue);

router.post(
  '/:id/comments',
  [
    body('body').trim().notEmpty().withMessage('Comment cannot be empty')
      .isLength({ max: 2000 }).withMessage('Comment must be 2000 characters or fewer'),
  ],
  validate,
  c.addComment
);

module.exports = router;