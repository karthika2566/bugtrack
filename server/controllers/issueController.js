const Issue = require('../models/Issue');
const IssueCounter = require('../models/IssueCounter');
const User = require('../models/User');
const asyncHandler = require('../middleware/asyncHandler');
const {
  notifyCriticalIncident,
  notifyIssueAssigned,
  notifyIssueStatusChanged,
} = require('../services/notificationService');

const SLA_TARGET_HOURS = { critical: 4, high: 24, medium: 72, low: 168 };
const RESOLVED_STATUSES = ['done', 'resolved', 'closed'];
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const SLA_TARGET_MS = Object.fromEntries(
  Object.entries(SLA_TARGET_HOURS).map(([priority, hours]) => [priority, hours * 60 * 60 * 1000])
);
const FREQUENCY_PERIODS = {
  daily: { unit: 'day', count: 14 },
  weekly: { unit: 'week', count: 12 },
  monthly: { unit: 'month', count: 12 },
};

const getFrequencyStart = (period, now) => {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (period === 'daily') start.setUTCDate(start.getUTCDate() - 13);
  if (period === 'weekly') {
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7) - 77);
  }
  if (period === 'monthly') start.setUTCMonth(start.getUTCMonth() - 11, 1);
  return start;
};

const fillFrequencyBuckets = (rows, period, start) => {
  const config = FREQUENCY_PERIODS[period];
  const counts = new Map(rows.map((row) => [new Date(row._id).toISOString(), row.count]));
  const labelOptions = period === 'monthly'
    ? { month: 'short', year: '2-digit', timeZone: 'UTC' }
    : { month: 'short', day: 'numeric', timeZone: 'UTC' };
  const buckets = [];

  for (let index = 0; index < config.count; index += 1) {
    const date = new Date(start);
    if (period === 'daily') date.setUTCDate(date.getUTCDate() + index);
    if (period === 'weekly') date.setUTCDate(date.getUTCDate() + (index * 7));
    if (period === 'monthly') date.setUTCMonth(date.getUTCMonth() + index);
    const key = date.toISOString();
    buckets.push({
      date: key,
      label: new Intl.DateTimeFormat('en', labelOptions).format(date),
      count: counts.get(key) || 0,
    });
  }

  return buckets;
};

// Allowed status moves (the workflow rule)
const TRANSITIONS = {
  open: ['in-progress'],
  'in-progress': ['open', 'in-review', 'resolved'],
  'in-review': ['in-progress', 'resolved'],
  resolved: ['in-progress', 'closed', 'open'],
  closed: ['resolved'],
  done: ['open'],
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const canEditIssue = (issue, user) =>
  issue.reporter.equals(user._id) || ['admin', 'manager', 'developer'].includes(user.role);
const issueDetails = (query) => query
  .populate('reporter', 'name')
  .populate('assignee', 'name')
  .populate('comments.author', 'name')
  .populate('activity.actor', 'name');

const getAttachmentType = (data) => {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return 'image/png';
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 6 && ['GIF87a', 'GIF89a'].includes(data.subarray(0, 6).toString('ascii'))) {
    return 'image/gif';
  }
  if (data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF'
    && data.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (data.length >= 5 && data.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return null;
};

exports.createIssue = asyncHandler(async (req, res) => {
  const { title, description, priority, category, projectName, dueDate } = req.body;
  const counter = await IssueCounter.findOneAndUpdate(
    { _id: 'issue' },
    { $inc: { sequence: 1 } },
    { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
  );
  const issue = await Issue.create({
    issueKey: `BUG-${String(counter.sequence).padStart(6, '0')}`,
    title,
    description,
    priority,
    category,
    projectName: projectName || undefined,
    dueDate: dueDate || null,
    reporter: req.user._id,
    activity: [{ type: 'created', actor: req.user._id }],
  });
  if (issue.priority === 'critical') await notifyCriticalIncident(issue);
  res.status(201).json({ success: true, issue });
});

exports.getIssues = asyncHandler(async (req, res) => {
  const {
    status, priority, search, project, assignee, sortBy = 'createdAt',
    sortOrder = 'desc', page = 1, limit = 10,
  } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (project) filter.projectName = { $regex: escapeRegex(project), $options: 'i' };
  if (assignee) filter.assignee = assignee === 'unassigned' ? null : assignee;
  if (search) {
    const matcher = { $regex: escapeRegex(search), $options: 'i' };
    filter.$or = [{ title: matcher }, { description: matcher }, { issueKey: matcher }];
  }

  const pageNum = Math.max(parseInt(page) || 1, 1);
  const lim = Math.min(Math.max(parseInt(limit) || 10, 1), 50);
  const sortableFields = ['createdAt', 'updatedAt', 'title', 'priority', 'status', 'dueDate', 'issueKey'];
  const sortField = sortableFields.includes(sortBy) ? sortBy : 'createdAt';
  const sortDirection = sortOrder === 'asc' ? 1 : -1;

  const [issues, total] = await Promise.all([
    issueDetails(Issue.find(filter))
      .sort({ [sortField]: sortDirection, _id: -1 })
      .skip((pageNum - 1) * lim)
      .limit(lim),
    Issue.countDocuments(filter),
  ]);

  res.json({ success: true, total, page: pageNum, pages: Math.ceil(total / lim), issues });
});

exports.getIssue = asyncHandler(async (req, res) => {
  const issue = await issueDetails(Issue.findById(req.params.id));
  if (!issue) {
    res.status(404);
    throw new Error('Issue not found');
  }
  res.json({ success: true, issue });
});

exports.addComment = asyncHandler(async (req, res) => {
  const issue = await Issue.findById(req.params.id);
  if (!issue) {
    res.status(404);
    throw new Error('Issue not found');
  }

  issue.comments.push({ body: req.body.body, author: req.user._id });
  issue.activity.push({ type: 'commented', actor: req.user._id });
  await issue.save();
  await issue.populate('comments.author', 'name');
  res.status(201).json({
    success: true,
    comment: issue.comments[issue.comments.length - 1],
  });
});

exports.updateIssue = asyncHandler(async (req, res) => {
  const issue = await Issue.findById(req.params.id);
  if (!issue) {
    res.status(404);
    throw new Error('Issue not found');
  }

  const canManageAssignments = ['admin', 'manager'].includes(req.user.role);
  const isAssignedDeveloper = req.user.role === 'developer'
    && issue.assignee?.equals(req.user._id);
  const isReporterVerification = req.user.role === 'reporter'
    && issue.reporter.equals(req.user._id)
    && issue.status === 'resolved'
    && ['closed', 'open'].includes(req.body.status);
  if (!canEditIssue(issue, req.user)) {
    res.status(403);
    throw new Error('Not allowed to edit this issue');
  }

  const {
    title,
    description,
    priority,
    category,
    projectName,
    status,
    assignee,
    resolutionNotes,
    dueDate,
  } = req.body;
  const previousPriority = issue.priority;
  const changedFields = [];
  let statusChanged = false;
  let assignedUserId = null;
  if (title !== undefined && title !== issue.title) changedFields.push('title');
  if (description !== undefined && description !== issue.description) changedFields.push('description');
  if (priority !== undefined && priority !== issue.priority) changedFields.push('priority');
  if (category !== undefined && category !== issue.category) changedFields.push('category');
  if (projectName !== undefined && (projectName || '') !== (issue.projectName || '')) changedFields.push('project');
  if (resolutionNotes !== undefined && resolutionNotes !== issue.resolutionNotes) {
    if (!canManageAssignments && !isAssignedDeveloper) {
      res.status(403);
      throw new Error('Only the assigned developer, a manager, or an admin can update resolution notes');
    }
    issue.resolutionNotes = resolutionNotes;
    changedFields.push('resolution notes');
  }
  if (title !== undefined) issue.title = title;
  if (description !== undefined) issue.description = description;
  if (priority !== undefined) issue.priority = priority;
  if (category !== undefined) issue.category = category;
  if (projectName !== undefined) issue.projectName = projectName || undefined;
  if (dueDate !== undefined) {
    const nextDueDate = dueDate || null;
    const previousDueDate = issue.dueDate ? issue.dueDate.toISOString() : null;
    const currentDueDate = nextDueDate ? new Date(nextDueDate).toISOString() : null;
    if (previousDueDate !== currentDueDate) {
      issue.dueDate = nextDueDate;
      issue.activity.push({
        type: 'due-date-changed',
        actor: req.user._id,
        from: previousDueDate,
        to: currentDueDate,
      });
    }
  }

  if (status !== undefined && status !== issue.status) {
    if (req.user.role === 'developer' && isAssignedDeveloper
      && ['resolved', 'closed'].includes(issue.status)) {
      res.status(403);
      throw new Error('The issue reporter must verify or reopen a resolved issue');
    }
    if (!['admin', 'manager'].includes(req.user.role) && !isAssignedDeveloper && !isReporterVerification) {
      res.status(403);
      throw new Error('Only the assigned developer, a manager, an admin, or the issue reporter can change this status');
    }
    if (!TRANSITIONS[issue.status]?.includes(status)) {
      res.status(400);
      throw new Error(`Cannot move issue from "${issue.status}" to "${status}"`);
    }
    const oldStatus = issue.status;
    issue.status = status;
    statusChanged = true;
    if (RESOLVED_STATUSES.includes(status)) {
      if (!RESOLVED_STATUSES.includes(oldStatus) || !issue.resolvedAt) issue.resolvedAt = new Date();
    } else {
      issue.resolvedAt = null;
    }
    issue.activity.push({
      type: RESOLVED_STATUSES.includes(status) ? 'resolved' : 'status-changed',
      actor: req.user._id,
      from: oldStatus,
      to: status,
    });
  }

  if (assignee !== undefined) {
    if (!canManageAssignments) {
      res.status(403);
      throw new Error('Only managers or admins can assign issues');
    }
    const previousAssignee = issue.assignee ? String(issue.assignee) : null;
    const nextAssignee = assignee || null;
    const nextAssigneeId = nextAssignee ? String(nextAssignee) : null;
    if (previousAssignee !== nextAssigneeId) {
      if (nextAssigneeId && !await User.exists({ _id: nextAssigneeId, role: 'developer' })) {
        res.status(400);
        throw new Error('Issues can only be assigned to developers');
      }
      issue.assignee = nextAssignee;
      assignedUserId = nextAssigneeId;
      issue.activity.push({
        type: 'assigned',
        actor: req.user._id,
        from: previousAssignee,
        to: nextAssigneeId,
      });
    }
  }

  if (changedFields.length) {
    issue.activity.push({
      type: 'updated',
      actor: req.user._id,
      from: null,
      to: changedFields.join(', '),
    });
  }

  await issue.save();
  const notifications = [];
  if (assignedUserId) notifications.push(notifyIssueAssigned(issue, assignedUserId));
  if (statusChanged) {
    notifications.push(notifyIssueStatusChanged(issue, [issue.reporter, issue.assignee]));
  }
  if (priority === 'critical' && previousPriority !== 'critical') {
    notifications.push(notifyCriticalIncident(issue));
  }
  await Promise.all(notifications);
  res.json({ success: true, issue });
});

exports.uploadAttachment = asyncHandler(async (req, res) => {
  const issue = await Issue.findById(req.params.id);
  if (!issue) {
    res.status(404);
    throw new Error('Issue not found');
  }
  if (!canEditIssue(issue, req.user)) {
    res.status(403);
    throw new Error('Not allowed to add attachments to this issue');
  }
  if (!req.body || !Buffer.isBuffer(req.body) || req.body.length === 0) {
    res.status(400);
    throw new Error('Attachment content is required');
  }
  if (req.body.length > MAX_ATTACHMENT_BYTES) {
    res.status(413);
    throw new Error('Attachments must be 5 MB or smaller');
  }
  const contentType = getAttachmentType(req.body);
  if (!contentType) {
    res.status(400);
    throw new Error('Only JPEG, PNG, GIF, WebP, or PDF attachments are supported');
  }
  const filename = String(req.query.filename || 'attachment')
    .replace(/[\\/\u0000-\u001f\u007f]/g, '_')
    .trim()
    .slice(0, 180) || 'attachment';
  const attachment = {
    filename,
    contentType,
    size: req.body.length,
    data: req.body,
    uploadedBy: req.user._id,
  };
  const updatedIssue = await Issue.findOneAndUpdate(
    {
      _id: issue._id,
      $expr: {
        $and: [
          { $lt: [{ $size: { $ifNull: ['$attachments', []] } }, 5] },
          {
            $lte: [
              {
                $add: [
                  {
                    $sum: {
                      $map: {
                        input: { $ifNull: ['$attachments', []] },
                        as: 'attachment',
                        in: '$$attachment.size',
                      },
                    },
                  },
                  req.body.length,
                ],
              },
              MAX_TOTAL_ATTACHMENT_BYTES,
            ],
          },
        ],
      },
    },
    {
      $push: {
        attachments: attachment,
        activity: { type: 'attachment-added', actor: req.user._id, to: filename },
      },
    },
    { returnDocument: 'after', runValidators: true }
  );
  if (!updatedIssue) {
    const stillExists = await Issue.exists({ _id: issue._id });
    if (!stillExists) {
      res.status(404);
      throw new Error('Issue not found');
    }
    res.status(413);
    throw new Error('An issue can have at most 5 attachments and 10 MB of attachment data');
  }
  const savedAttachment = updatedIssue.attachments[updatedIssue.attachments.length - 1];
  res.status(201).json({
    success: true,
    attachment: {
      _id: savedAttachment._id,
      filename: savedAttachment.filename,
      contentType: savedAttachment.contentType,
      size: savedAttachment.size,
      uploadedBy: savedAttachment.uploadedBy,
      createdAt: savedAttachment.createdAt,
    },
  });
});

exports.downloadAttachment = asyncHandler(async (req, res) => {
  const issue = await Issue.findById(req.params.id).select('+attachments.data');
  if (!issue) {
    res.status(404);
    throw new Error('Issue not found');
  }
  const attachment = issue.attachments.id(req.params.attachmentId);
  if (!attachment) {
    res.status(404);
    throw new Error('Attachment not found');
  }
  res.set('X-Content-Type-Options', 'nosniff');
  res.type(attachment.contentType);
  res.attachment(attachment.filename);
  res.send(attachment.data);
});

exports.deleteIssue = asyncHandler(async (req, res) => {
  const issue = req.authorizedIssue || await Issue.findById(req.params.id);
  if (!issue) {
    res.status(404);
    throw new Error('Issue not found');
  }
  if (!issue.reporter.equals(req.user._id) && !['admin', 'manager'].includes(req.user.role)) {
    res.status(403);
    throw new Error('Only the reporter, a manager, or an admin can delete this issue');
  }
  await issue.deleteOne();
  res.json({ success: true, message: 'Issue deleted' });
});

exports.getStats = asyncHandler(async (req, res) => {
  const now = new Date();
  const period = req.query.period || 'daily';
  if (!Object.prototype.hasOwnProperty.call(FREQUENCY_PERIODS, period)) {
    res.status(400);
    throw new Error('Period must be daily, weekly, or monthly');
  }

  const periodConfig = FREQUENCY_PERIODS[period];
  const frequencyStart = getFrequencyStart(period, now);
  const truncatedDate = { date: '$createdAt', unit: periodConfig.unit };
  if (period === 'weekly') truncatedDate.startOfWeek = 'monday';
  const slaTargetExpression = {
    $switch: {
      branches: Object.entries(SLA_TARGET_MS).map(([priority, duration]) => ({
        case: { $eq: ['$priority', priority] },
        then: duration,
      })),
      default: SLA_TARGET_MS.medium,
    },
  };
  const overdueFilter = {
    status: { $nin: RESOLVED_STATUSES },
    $expr: { $lt: ['$slaDueAt', now] },
  };

  const [facetResults, frequencyRows, recentActivity] = await Promise.all([
    Issue.aggregate([
    {
      $addFields: {
        slaDueAt: { $add: ['$createdAt', slaTargetExpression] },
        effectiveResolvedAt: { $ifNull: ['$resolvedAt', '$updatedAt'] },
      },
    },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        byPriority: [{ $group: { _id: '$priority', count: { $sum: 1 } } }],
        total: [{ $count: 'count' }],
        active: [{ $match: { status: { $nin: RESOLVED_STATUSES } } }, { $count: 'count' }],
        criticalActive: [
          { $match: { priority: 'critical', status: { $nin: RESOLVED_STATUSES } } },
          { $count: 'count' },
        ],
        resolutionSummary: [
          { $match: { status: { $in: RESOLVED_STATUSES }, resolvedAt: { $type: 'date' } } },
          {
            $group: {
              _id: null,
              resolvedCount: { $sum: 1 },
              averageResolutionMs: {
                $avg: { $subtract: ['$resolvedAt', '$createdAt'] },
              },
            },
          },
        ],
        slaSummary: [
          { $match: { status: { $in: RESOLVED_STATUSES } } },
          {
            $group: {
              _id: null,
              resolvedCount: { $sum: 1 },
              onTimeCount: {
                $sum: { $cond: [{ $lte: ['$effectiveResolvedAt', '$slaDueAt'] }, 1, 0] },
              },
              estimatedCount: {
                $sum: {
                  $cond: [{ $eq: [{ $ifNull: ['$resolvedAt', null] }, null] }, 1, 0],
                },
              },
            },
          },
        ],
        overdueCount: [{ $match: overdueFilter }, { $count: 'count' }],
        overdueTasks: [
          { $match: overdueFilter },
          { $sort: { slaDueAt: 1 } },
          { $limit: 8 },
          {
            $lookup: {
              from: 'users',
              localField: 'assignee',
              foreignField: '_id',
              as: 'assigneeInfo',
            },
          },
          { $unwind: { path: '$assigneeInfo', preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 1,
              title: 1,
              priority: 1,
              status: 1,
              slaDueAt: 1,
              assignee: { $ifNull: ['$assigneeInfo.name', null] },
            },
          },
        ],
        criticalAlerts: [
          { $match: { priority: 'critical', status: { $nin: RESOLVED_STATUSES } } },
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: 'users',
              localField: 'assignee',
              foreignField: '_id',
              as: 'assigneeInfo',
            },
          },
          { $unwind: { path: '$assigneeInfo', preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 1,
              title: 1,
              status: 1,
              createdAt: 1,
              assignee: { $ifNull: ['$assigneeInfo.name', null] },
            },
          },
        ],
        activeIncidentList: [
          { $match: { status: { $nin: RESOLVED_STATUSES } } },
          {
            $addFields: {
              severityRank: {
                $switch: {
                  branches: [
                    { case: { $eq: ['$priority', 'critical'] }, then: 4 },
                    { case: { $eq: ['$priority', 'high'] }, then: 3 },
                    { case: { $eq: ['$priority', 'medium'] }, then: 2 },
                    { case: { $eq: ['$priority', 'low'] }, then: 1 },
                  ],
                  default: 0,
                },
              },
              ageMs: { $subtract: [now, '$createdAt'] },
            },
          },
          { $sort: { severityRank: -1, createdAt: 1 } },
          { $limit: 12 },
          {
            $lookup: {
              from: 'users',
              localField: 'assignee',
              foreignField: '_id',
              as: 'assigneeInfo',
            },
          },
          { $unwind: { path: '$assigneeInfo', preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 0,
              incidentId: { $toString: '$_id' },
              title: 1,
              priority: 1,
              status: 1,
              assignee: { $ifNull: ['$assigneeInfo.name', null] },
              ageMs: 1,
              projectName: { $ifNull: ['$projectName', null] },
            },
          },
        ],
        teamProductivity: [
          { $match: { assignee: { $ne: null } } },
          {
            $group: {
              _id: '$assignee',
              assigned: { $sum: 1 },
              active: { $sum: { $cond: [{ $not: [{ $in: ['$status', RESOLVED_STATUSES] }] }, 1, 0] } },
              resolved: { $sum: { $cond: [{ $in: ['$status', RESOLVED_STATUSES] }, 1, 0] } },
              averageResolutionMs: {
                $avg: {
                  $cond: [
                    {
                      $and: [
                        { $in: ['$status', RESOLVED_STATUSES] },
                        { $ne: ['$resolvedAt', null] },
                      ],
                    },
                    { $subtract: ['$resolvedAt', '$createdAt'] },
                    null,
                  ],
                },
              },
            },
          },
          {
            $lookup: {
              from: 'users',
              localField: '_id',
              foreignField: '_id',
              as: 'user',
            },
          },
          { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 0,
              userId: '$_id',
              name: { $ifNull: ['$user.name', 'Former teammate'] },
              assigned: 1,
              active: 1,
              resolved: 1,
              averageResolutionMs: 1,
            },
          },
          { $sort: { resolved: -1, active: 1, name: 1 } },
        ],
      },
    },
    ]),
    Issue.aggregate([
      { $match: { createdAt: { $gte: frequencyStart, $lte: now } } },
      {
        $group: {
          _id: { $dateTrunc: truncatedDate },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Issue.aggregate([
      { $unwind: '$activity' },
      { $sort: { 'activity.createdAt': -1 } },
      { $limit: 12 },
      {
        $lookup: {
          from: 'users',
          localField: 'activity.actor',
          foreignField: '_id',
          as: 'actorInfo',
        },
      },
      { $unwind: { path: '$actorInfo', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: '$activity._id',
          issueId: { $toString: '$_id' },
          issueTitle: '$title',
          projectName: { $ifNull: ['$projectName', null] },
          type: '$activity.type',
          actor: { $ifNull: ['$actorInfo.name', 'Unknown user'] },
          from: '$activity.from',
          to: '$activity.to',
          createdAt: '$activity.createdAt',
        },
      },
    ]),
  ]);
  const [result] = facetResults;

  const toObj = (arr) => arr.reduce((acc, i) => ({ ...acc, [i._id]: i.count }), {});
  const byStatus = toObj(result.byStatus);
  const total = result.total[0]?.count || 0;
  const activeIncidents = result.active[0]?.count || 0;
  const resolvedIssues = RESOLVED_STATUSES.reduce((count, status) => count + (byStatus[status] || 0), 0);
  const criticalActive = result.criticalActive[0]?.count || 0;
  const overdueCount = result.overdueCount[0]?.count || 0;
  const slaSummary = result.slaSummary[0] || {
    resolvedCount: 0,
    onTimeCount: 0,
    estimatedCount: 0,
  };
  const resolutionSummary = result.resolutionSummary[0] || {
    resolvedCount: 0,
    averageResolutionMs: null,
  };
  const healthScore = Math.max(0, 100 - (criticalActive * 25) - (overdueCount * 10));

  res.json({
    success: true,
    total,
    activeIncidents,
    resolvedIssues,
    averageResolutionMs: resolutionSummary.averageResolutionMs,
    resolutionSampleCount: resolutionSummary.resolvedCount,
    byStatus,
    byPriority: toObj(result.byPriority),
    criticalAlerts: result.criticalAlerts,
    activeIncidentList: result.activeIncidentList,
    incidentFrequency: {
      period,
      buckets: fillFrequencyBuckets(frequencyRows, period, frequencyStart),
    },
    recentActivity,
    projectHealth: {
      score: healthScore,
      status: healthScore >= 80 ? 'healthy' : healthScore >= 50 ? 'at-risk' : 'critical',
      criticalActive,
      overdueCount,
      progressPercent: total ? Math.round((resolvedIssues / total) * 100) : 0,
    },
    sla: {
      targetsHours: SLA_TARGET_HOURS,
      resolvedCount: slaSummary.resolvedCount,
      onTimeCount: slaSummary.onTimeCount,
      estimatedCount: slaSummary.estimatedCount,
      compliancePercent: slaSummary.resolvedCount
        ? Math.round((slaSummary.onTimeCount / slaSummary.resolvedCount) * 100)
        : null,
      overdueCount,
      overdueTasks: result.overdueTasks,
    },
    teamProductivity: result.teamProductivity.map((member) => ({
      ...member,
      averageResolutionMs: member.averageResolutionMs ?? null,
    })),
  });
});