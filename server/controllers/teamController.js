const mongoose = require('mongoose');
const Issue = require('../models/Issue');
const Task = require('../models/Task');
const User = require('../models/User');
const asyncHandler = require('../middleware/asyncHandler');

const RESOLVED_ISSUE_STATUSES = ['resolved', 'closed', 'done'];
const ACTIVE_TASK_STATUSES = ['todo', 'in-progress', 'review'];

exports.getWorkload = asyncHandler(async (req, res) => {
  const now = new Date();
  const developers = await User.aggregate([
    { $match: { role: 'developer' } },
    {
      $lookup: {
        from: Issue.collection.name,
        let: { developerId: '$_id' },
        pipeline: [
          { $match: { $expr: { $eq: ['$assignee', '$$developerId'] } } },
          {
            $group: {
              _id: null,
              activeIssues: {
                $sum: { $cond: [{ $in: ['$status', RESOLVED_ISSUE_STATUSES] }, 0, 1] },
              },
              resolvedIssues: {
                $sum: { $cond: [{ $in: ['$status', RESOLVED_ISSUE_STATUSES] }, 1, 0] },
              },
            },
          },
        ],
        as: 'issueWorkload',
      },
    },
    {
      $lookup: {
        from: Task.collection.name,
        let: { developerId: '$_id' },
        pipeline: [
          { $match: { $expr: { $eq: ['$assignee', '$$developerId'] } } },
          {
            $group: {
              _id: null,
              activeTasks: {
                $sum: { $cond: [{ $in: ['$status', ACTIVE_TASK_STATUSES] }, 1, 0] },
              },
              overdueTasks: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $in: ['$status', ACTIVE_TASK_STATUSES] },
                        { $ne: ['$dueDate', null] },
                        { $lt: ['$dueDate', now] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ],
        as: 'taskWorkload',
      },
    },
    {
      $project: {
        name: 1,
        email: 1,
        role: 1,
        activeIssues: { $ifNull: [{ $arrayElemAt: ['$issueWorkload.activeIssues', 0] }, 0] },
        resolvedIssues: { $ifNull: [{ $arrayElemAt: ['$issueWorkload.resolvedIssues', 0] }, 0] },
        activeTasks: { $ifNull: [{ $arrayElemAt: ['$taskWorkload.activeTasks', 0] }, 0] },
        overdueTasks: { $ifNull: [{ $arrayElemAt: ['$taskWorkload.overdueTasks', 0] }, 0] },
      },
    },
    { $sort: { name: 1, _id: 1 } },
  ]);
  res.json({ success: true, developers });
});

exports.getActivity = asyncHandler(async (req, res) => {
  const userId = new mongoose.Types.ObjectId(req.query.user);
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 100);
  const [result] = await Issue.aggregate([
    { $unwind: '$activity' },
    { $match: { 'activity.actor': userId } },
    { $sort: { 'activity.createdAt': -1, 'activity._id': -1 } },
    {
      $facet: {
        items: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $lookup: {
              from: User.collection.name,
              localField: 'activity.actor',
              foreignField: '_id',
              as: 'activityActor',
            },
          },
          {
            $project: {
              _id: '$activity._id',
              issueId: '$_id',
              issueKey: '$issueKey',
              issueTitle: '$title',
              type: '$activity.type',
              from: '$activity.from',
              to: '$activity.to',
              createdAt: '$activity.createdAt',
              actor: {
                _id: '$activity.actor',
                name: { $arrayElemAt: ['$activityActor.name', 0] },
              },
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ]);
  const total = result?.total[0]?.count || 0;
  res.json({
    success: true,
    items: result?.items || [],
    page,
    limit,
    total,
    pages: Math.ceil(total / limit),
  });
});

exports.listMembers = asyncHandler(async (req, res) => {
  const members = await User.find().select('name email role createdAt').sort({ name: 1, _id: 1 });
  res.json({ success: true, members });
});
