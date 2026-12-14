const Issue = require('../models/Issue');
const Project = require('../models/Project');
const Task = require('../models/Task');
const User = require('../models/User');
const asyncHandler = require('../middleware/asyncHandler');

const RESOLVED_STATUSES = ['resolved', 'closed', 'done'];
const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const CSV_HEADERS = ['id', 'title', 'severity', 'status', 'assignee', 'project', 'createdAt', 'resolvedAt'];

const escapeCsvCell = (value) => {
  let cell = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(cell)) cell = `'${cell}`;
  if (/[",\r\n]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
};

exports.getSummary = asyncHandler(async (req, res) => {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29));
  const [issueSummary, projectCompletion] = await Promise.all([
    Issue.aggregate([
      {
        $facet: {
          averageResolution: [
            {
              $match: {
                status: { $in: RESOLVED_STATUSES },
                resolvedAt: { $type: 'date' },
                createdAt: { $type: 'date' },
                $expr: { $gte: ['$resolvedAt', '$createdAt'] },
              },
            },
            {
              $group: {
                _id: null,
                averageResolutionTimeMs: {
                  $avg: { $subtract: ['$resolvedAt', '$createdAt'] },
                },
              },
            },
          ],
          resolvedByDay: [
            {
              $match: {
                status: { $in: RESOLVED_STATUSES },
                resolvedAt: { $gte: start, $lte: now },
              },
            },
            {
              $group: {
                _id: {
                  $dateToString: {
                    format: '%Y-%m-%d',
                    date: '$resolvedAt',
                    timezone: 'UTC',
                  },
                },
                count: { $sum: 1 },
              },
            },
            { $sort: { _id: 1 } },
          ],
          countsBySeverity: [
            { $group: { _id: '$priority', count: { $sum: 1 } } },
          ],
        },
      },
    ]),
    Project.aggregate([
      {
        $lookup: {
          from: Task.collection.name,
          let: { projectId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$project', '$$projectId'] } } },
            {
              $group: {
                _id: null,
                totalTasks: { $sum: 1 },
                completedTasks: {
                  $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] },
                },
              },
            },
          ],
          as: 'taskCounts',
        },
      },
      {
        $addFields: {
          totalTasks: { $ifNull: [{ $arrayElemAt: ['$taskCounts.totalTasks', 0] }, 0] },
          completedTasks: { $ifNull: [{ $arrayElemAt: ['$taskCounts.completedTasks', 0] }, 0] },
        },
      },
      {
        $project: {
          _id: 0,
          projectId: '$_id',
          name: 1,
          totalTasks: 1,
          completedTasks: 1,
          completionPercent: {
            $cond: [
              { $eq: ['$totalTasks', 0] },
              0,
              { $round: [{ $multiply: [{ $divide: ['$completedTasks', '$totalTasks'] }, 100] }, 0] },
            ],
          },
        },
      },
      { $sort: { name: 1, projectId: 1 } },
    ]),
  ]);

  const issueData = issueSummary[0] || {};
  const resolvedCounts = new Map((issueData.resolvedByDay || []).map((row) => [row._id, row.count]));
  const resolvedIssuesPerDay = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    return { date: key, count: resolvedCounts.get(key) || 0 };
  });
  const countsBySeverity = Object.fromEntries(SEVERITIES.map((severity) => [severity, 0]));
  (issueData.countsBySeverity || []).forEach(({ _id, count }) => {
    if (Object.prototype.hasOwnProperty.call(countsBySeverity, _id)) countsBySeverity[_id] = count;
  });

  res.json({
    success: true,
    averageResolutionTimeMs: issueData.averageResolution[0]?.averageResolutionTimeMs ?? null,
    resolvedIssuesPerDay,
    projectCompletion,
    countsBySeverity,
  });
});

exports.exportIssuesCsv = asyncHandler(async (req, res) => {
  const issues = await Issue.find()
    .select('title priority status assignee projectName createdAt resolvedAt')
    .populate('assignee', 'name')
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  const rows = issues.map((issue) => [
    issue._id,
    issue.title,
    issue.priority,
    issue.status,
    issue.assignee?.name,
    issue.projectName,
    issue.createdAt?.toISOString(),
    issue.resolvedAt?.toISOString(),
  ]);
  const csv = [
    CSV_HEADERS.join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\r\n');

  res
    .type('text/csv')
    .set('Content-Disposition', 'attachment; filename="bugtrack-issues.csv"')
    .send(csv);
});
