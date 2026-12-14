const router = require('express').Router();
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/issueController');
const Issue = require('../models/Issue');
const express = require('express');

const PRIORITIES = ['low', 'medium', 'high', 'critical'];
const CATEGORIES = ['general', 'reliability', 'data-integrity', 'payments', 'user-interface'];
const STATUSES = ['open', 'in-progress', 'in-review', 'resolved', 'closed', 'done'];
const allowReporterToDeleteOwnIssue = async (req) => {
  const issue = await Issue.findById(req.params.id).select('reporter');
  if (!issue) return true;
  req.authorizedIssue = issue;
  return issue.reporter.equals(req.user._id);
};

const authorizeIssueUpdate = async (req, res, next) => {
  const { status, assignee, resolutionNotes } = req.body;
  if (status === undefined && assignee === undefined && resolutionNotes === undefined) return next();

  const issue = await Issue.findById(req.params.id).select('status reporter assignee');
  if (!issue) return next();

  const isManager = ['admin', 'manager'].includes(req.user.role);
  const isAssignedDeveloper = req.user.role === 'developer'
    && issue.assignee?.equals(req.user._id);
  const canVerifyResolution = req.user.role === 'reporter'
    && issue.reporter.equals(req.user._id)
    && issue.status === 'resolved'
    && ['closed', 'open'].includes(status);

  if (assignee !== undefined && !isManager) {
    res.status(403);
    return next(new Error('Only managers or admins can assign issues'));
  }
  if (resolutionNotes !== undefined && !isManager && !isAssignedDeveloper) {
    res.status(403);
    return next(new Error('Only the assigned developer, a manager, or an admin can update resolution notes'));
  }
  if (status !== undefined && req.user.role === 'developer' && isAssignedDeveloper
    && ['resolved', 'closed'].includes(issue.status)) {
    res.status(403);
    return next(new Error('The issue reporter must verify or reopen a resolved issue'));
  }
  if (status !== undefined && !isManager && !isAssignedDeveloper && !canVerifyResolution) {
    res.status(403);
    return next(new Error('Only the assigned developer, a manager, an admin, or the issue reporter can change this status'));
  }
  next();
};

router.use(protect);

router.get('/stats', c.getStats); // must come before '/:id'

router
  .route('/')
  .get(c.getIssues)
  .post(
    [
      body('title').trim().notEmpty().withMessage('Title is required')
        .isLength({ max: 120 }).withMessage('Title must be 120 characters or fewer'),
      body('description').optional().isLength({ max: 10000 })
        .withMessage('Description must be 10000 characters or fewer'),
      body('priority').optional().isIn(PRIORITIES).withMessage('Invalid priority'),
      body('category').optional().isIn(CATEGORIES).withMessage('Invalid category'),
      body('dueDate').optional({ nullable: true }).isISO8601().withMessage('Due date must be a valid date'),
      body('projectName').optional().trim().isLength({ max: 80 })
        .withMessage('Project name must be 80 characters or fewer'),
    ],
    validate,
    c.createIssue
  );

router
  .route('/:id')
  .get(c.getIssue)
  .put(
    [
      body('title').optional().trim().notEmpty().isLength({ max: 120 })
        .withMessage('Title must be 120 characters or fewer'),
      body('description').optional().isLength({ max: 10000 })
        .withMessage('Description must be 10000 characters or fewer'),
      body('priority').optional().isIn(PRIORITIES).withMessage('Invalid priority'),
      body('category').optional().isIn(CATEGORIES).withMessage('Invalid category'),
      body('status').optional().isIn(STATUSES).withMessage('Invalid status'),
      body('assignee').optional({ values: 'falsy' }).isMongoId().withMessage('Assignee ID must be valid'),
      body('resolutionNotes').optional().isString().trim().isLength({ max: 5000 })
        .withMessage('Resolution notes must be 5000 characters or fewer'),
      body('dueDate').optional({ nullable: true }).isISO8601().withMessage('Due date must be a valid date'),
      body('projectName').optional().trim().isLength({ max: 80 })
        .withMessage('Project name must be 80 characters or fewer'),
    ],
    validate,
    authorizeIssueUpdate,
    c.updateIssue
  )
  .delete(authorize('deleteIssue', allowReporterToDeleteOwnIssue), c.deleteIssue);

router.post(
  '/:id/comments',
  [
    body('body').trim().notEmpty().withMessage('Comment cannot be empty')
      .isLength({ max: 2000 }).withMessage('Comment must be 2000 characters or fewer'),
  ],
  validate,
  c.addComment
);

router.post(
  '/:id/attachments',
  express.raw({ type: 'application/octet-stream', limit: '5mb' }),
  c.uploadAttachment
);
router.get('/:id/attachments/:attachmentId', c.downloadAttachment);

module.exports = router;