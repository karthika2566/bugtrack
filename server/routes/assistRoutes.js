const router = require('express').Router();
const { body, param } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const controller = require('../controllers/assistController');

router.use(protect);
router.post(
  '/suggest',
  [
    body('title').isString().trim().notEmpty().withMessage('Issue title is required')
      .isLength({ max: 120 }).withMessage('Issue title must be 120 characters or fewer'),
    body('description').optional().isString().isLength({ max: 10000 })
      .withMessage('Description must be 10000 characters or fewer'),
  ],
  validate,
  controller.suggest
);
router.post(
  '/summary/:issueId',
  param('issueId').isMongoId().withMessage('Issue ID must be valid'),
  validate,
  controller.summary
);
router.post(
  '/postmortem/:issueId',
  param('issueId').isMongoId().withMessage('Issue ID must be valid'),
  validate,
  controller.postmortem
);

module.exports = router;
