const router = require('express').Router();
const { body, param } = require('express-validator');
const { protect, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { listAssignable, updateRole } = require('../controllers/authController');

router.get('/assignable', protect, listAssignable);
router.patch(
  '/:id/role',
  protect,
  authorize('changeRoles'),
  [
    param('id').isMongoId().withMessage('User ID must be valid'),
    body('role').isIn(['admin', 'manager', 'developer', 'reporter'])
      .withMessage('Role must be admin, manager, developer, or reporter'),
  ],
  validate,
  updateRole
);

module.exports = router;