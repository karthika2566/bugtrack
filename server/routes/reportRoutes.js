const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const controller = require('../controllers/reportController');

router.use(protect, authorize('viewReports'));
router.get('/summary', controller.getSummary);
router.get('/issues.csv', controller.exportIssuesCsv);

module.exports = router;
