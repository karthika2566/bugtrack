const Issue = require('../models/Issue');
const asyncHandler = require('../middleware/asyncHandler');

// Allowed status moves (the workflow rule)
const TRANSITIONS = {
  open: ['in-progress'],
  'in-progress': ['open', 'in-review'],
  'in-review': ['in-progress', 'done'],
  done: ['open'],
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

exports.createIssue = asyncHandler(async (req, res) => {
  const { title, description, priority } = req.body;
  const issue = await Issue.create({
    title, description, priority, reporter: req.user._id,
  });
  res.status(201).json({ success: true, issue });
});

exports.getIssues = asyncHandler(async (req, res) => {
  const { status, priority, search, page = 1, limit = 10 } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (search) filter.title = { $regex: escapeRegex(search), $options: 'i' };

  const pageNum = Math.max(parseInt(page) || 1, 1);
  const lim = Math.min(Math.max(parseInt(limit) || 10, 1), 50);

  const [issues, total] = await Promise.all([
    Issue.find(filter)
      .populate('reporter', 'name email')
      .populate('assignee', 'name email')
      .populate('comments.author', 'name email')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * lim)
      .limit(lim),
    Issue.countDocuments(filter),
  ]);

  res.json({ success: true, total, page: pageNum, pages: Math.ceil(total / lim), issues });
});

exports.getIssue = asyncHandler(async (req, res) => {
  const issue = await Issue.findById(req.params.id)
    .populate('reporter', 'name email')
    .populate('assignee', 'name email')
    .populate('comments.author', 'name email');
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
  await issue.save();
  await issue.populate('comments.author', 'name email');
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

  const isOwner = issue.reporter.equals(req.user._id);
  const isStaff = ['admin', 'developer'].includes(req.user.role);
  if (!isOwner && !isStaff) {
    res.status(403);
    throw new Error('Not allowed to edit this issue');
  }

  const { title, description, priority, status, assignee } = req.body;
  if (title !== undefined) issue.title = title;
  if (description !== undefined) issue.description = description;
  if (priority !== undefined) issue.priority = priority;

  if (status !== undefined && status !== issue.status) {
    if (!isStaff) {
      res.status(403);
      throw new Error('Only developers or admins can change status');
    }
    if (!TRANSITIONS[issue.status].includes(status)) {
      res.status(400);
      throw new Error(`Cannot move issue from "${issue.status}" to "${status}"`);
    }
    issue.status = status;
  }

  if (assignee !== undefined) {
    if (!isStaff) {
      res.status(403);
      throw new Error('Only developers or admins can assign issues');
    }
    issue.assignee = assignee || null;
  }

  await issue.save();
  res.json({ success: true, issue });
});

exports.deleteIssue = asyncHandler(async (req, res) => {
  const issue = await Issue.findById(req.params.id);
  if (!issue) {
    res.status(404);
    throw new Error('Issue not found');
  }
  if (!issue.reporter.equals(req.user._id) && req.user.role !== 'admin') {
    res.status(403);
    throw new Error('Only the reporter or an admin can delete this issue');
  }
  await issue.deleteOne();
  res.json({ success: true, message: 'Issue deleted' });
});

// Dashboard: one aggregation with $facet
exports.getStats = asyncHandler(async (req, res) => {
  const [result] = await Issue.aggregate([
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        byPriority: [{ $group: { _id: '$priority', count: { $sum: 1 } } }],
        total: [{ $count: 'count' }],
      },
    },
  ]);
  const toObj = (arr) => arr.reduce((acc, i) => ({ ...acc, [i._id]: i.count }), {});
  res.json({
    success: true,
    total: result.total[0]?.count || 0,
    byStatus: toObj(result.byStatus),
    byPriority: toObj(result.byPriority),
  });
});