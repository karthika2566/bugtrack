const Notification = require('../models/Notification');
const Task = require('../models/Task');
const User = require('../models/User');

const DUE_TASK_INTERVAL_MS = 10 * 60 * 1000;

const createNotifications = async (recipients, { type, message, link }) => {
  const userIds = [...new Set(recipients.filter(Boolean).map(String))];
  if (!userIds.length) return;
  await Notification.insertMany(userIds.map((user) => ({ user, type, message, link })));
};

exports.notifyIssueAssigned = (issue, assigneeId) => createNotifications(
  [assigneeId],
  {
    type: 'issue-assigned',
    message: `Issue "${issue.title}" was assigned to you.`,
    link: `/issues/${issue._id}`,
  }
);

exports.notifyIssueStatusChanged = (issue, recipients) => createNotifications(
  recipients,
  {
    type: 'issue-status-changed',
    message: `Issue "${issue.title}" status changed to ${issue.status}.`,
    link: `/issues/${issue._id}`,
  }
);

exports.notifyCriticalIncident = async (issue) => {
  const managers = await User.find({ role: { $in: ['admin', 'manager'] } }).select('_id').lean();
  await createNotifications(
    managers.map((manager) => manager._id),
    {
      type: 'critical-incident',
      message: `Critical incident reported: "${issue.title}".`,
      link: `/issues/${issue._id}`,
    }
  );
};

exports.checkDueTaskNotifications = async (now = new Date()) => {
  const dueBy = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const tasks = await Task.find({
    status: { $ne: 'done' },
    assignee: { $ne: null },
    dueDate: { $gte: now, $lte: dueBy },
  }).select('_id title assignee').lean();

  if (!tasks.length) return 0;
  const operations = tasks.map((task) => {
    const link = `/projects?taskId=${task._id}`;
    return {
      updateOne: {
        filter: { user: task.assignee, type: 'task-due-soon', link },
        update: {
          $setOnInsert: {
            user: task.assignee,
            type: 'task-due-soon',
            message: `Task "${task.title}" is due within 24 hours.`,
            link,
            read: false,
            createdAt: now,
          },
        },
        upsert: true,
      },
    };
  });
  const result = await Notification.bulkWrite(operations, { ordered: false });
  return result.upsertedCount;
};

exports.startDueTaskNotificationScheduler = () => {
  const runCheck = () => {
    exports.checkDueTaskNotifications().catch((error) => {
      console.error('Due-task notification check failed:', error);
    });
  };
  runCheck();
  return setInterval(runCheck, DUE_TASK_INTERVAL_MS);
};
