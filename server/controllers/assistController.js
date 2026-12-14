const Issue = require('../models/Issue');
const asyncHandler = require('../middleware/asyncHandler');
const assistRules = require('../config/assistRules');

const plainText = (value, limit = 500) => String(value || '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, limit);

const markdownText = (value) => plainText(value, 500)
  .replace(/\\/g, '\\\\')
  .replace(/([`*_#])/g, '\\$1');

const statusLabel = (value) => String(value || 'unknown').replace(/-/g, ' ');

const activityDescription = (activity) => {
  const actor = activity.actor?.name || 'A team member';
  if (activity.type === 'created') return `${actor} reported the issue`;
  if (activity.type === 'status-changed' || activity.type === 'resolved') {
    return `${actor} changed status from ${statusLabel(activity.from)} to ${statusLabel(activity.to)}`;
  }
  if (activity.type === 'assigned') return `${actor} updated the assignee`;
  if (activity.type === 'commented') return `${actor} added a comment`;
  if (activity.type === 'due-date-changed') return 'The due date changed';
  if (activity.type === 'attachment-added') return `An attachment was added: ${plainText(activity.to, 120)}`;
  return `${actor} updated ${plainText(activity.to || 'issue details', 120)}`;
};

const getIssueOrFail = async (issueId, res) => {
  const issue = await Issue.findById(issueId)
    .populate('reporter', 'name')
    .populate('activity.actor', 'name')
    .populate('comments.author', 'name');
  if (!issue) {
    res.status(404);
    throw new Error('Issue not found');
  }
  return issue;
};

exports.suggest = asyncHandler(async (req, res) => {
  const text = `${req.body.title || ''} ${req.body.description || ''}`.toLowerCase();
  const rule = assistRules.find((candidate) => candidate.keywords.some((keyword) => text.includes(keyword)));
  res.json({
    severity: rule?.severity || 'medium',
    category: rule?.category || 'general',
    matchedKeywords: rule ? rule.keywords.filter((keyword) => text.includes(keyword)) : [],
    ruleBased: true,
  });
});

exports.summary = asyncHandler(async (req, res) => {
  const issue = await getIssueOrFail(req.params.issueId, res);
  const statusChanges = issue.activity
    .filter((entry) => ['status-changed', 'resolved'].includes(entry.type))
    .slice(-4)
    .map((entry) => `${statusLabel(entry.from)} to ${statusLabel(entry.to)}`);
  const recentComments = issue.comments.slice(-3).map((comment) => {
    const author = comment.author?.name || 'A team member';
    return `${author}: "${plainText(comment.body, 140)}"`;
  });
  const summary = [
    `${plainText(issue.title, 120)}.`,
    issue.description ? `Description: ${plainText(issue.description, 240)}.` : 'No description provided.',
    `Current status: ${statusLabel(issue.status)}.`,
    `Status history: ${statusChanges.length ? statusChanges.join('; ') : 'no changes recorded'}.`,
    `Recent comments: ${recentComments.length ? recentComments.join('; ') : 'none'}.`,
  ].join(' ');
  res.json({ summary, ruleBased: true });
});

exports.postmortem = asyncHandler(async (req, res) => {
  const issue = await getIssueOrFail(req.params.issueId, res);
  const events = issue.activity.length
    ? [...issue.activity].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    : [{ type: 'created', actor: issue.reporter, createdAt: issue.createdAt }];
  const maxTimelineEvents = 50;
  const timeline = events.slice(0, maxTimelineEvents).map((event) => (
    `- ${new Date(event.createdAt).toISOString()}: ${markdownText(activityDescription(event))}`
  ));
  if (events.length > maxTimelineEvents) {
    timeline.push(`- Earlier timeline entries omitted (${events.length - maxTimelineEvents} more).`);
  }

  const markdown = [
    `# Postmortem Draft: ${markdownText(issue.title)}`,
    '',
    '## Impact',
    `- Severity: ${markdownText(issue.priority)}`,
    `- Current status: ${markdownText(statusLabel(issue.status))}`,
    `- Project: ${markdownText(issue.projectName || 'Not specified')}`,
    `- Impact details: ${markdownText(issue.description || 'To be assessed')}`,
    '',
    '## Timeline',
    ...timeline,
    '',
    '## Root Cause',
    '- To be determined after investigation.',
    '',
    '## Action Items',
    '- [ ] Confirm the root cause and document evidence.',
    '- [ ] Define corrective and preventive actions.',
    '- [ ] Assign owners and due dates for follow-up work.',
  ].join('\n');

  res.json({ postmortem: markdown, ruleBased: true });
});
