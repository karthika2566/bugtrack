const { isValidObjectId } = require('mongoose');
const Project = require('../models/Project');
const Sprint = require('../models/Sprint');
const Task = require('../models/Task');
const User = require('../models/User');
const asyncHandler = require('../middleware/asyncHandler');

const canManage = (project, user) =>
  project.owner.equals(user._id) || ['admin', 'manager'].includes(user.role);
const canAccess = (project, user) =>
  canManage(project, user)
  || project.members.some((member) => member.equals(user._id))
  || user.role === 'developer';

const getProjectOrFail = async (projectId, res) => {
  const project = await Project.findById(projectId);
  if (!project) {
    res.status(404);
    throw new Error('Project not found');
  }
  return project;
};

const requireManager = (project, user, res) => {
  if (!canManage(project, user)) {
    res.status(403);
    throw new Error('Only the project owner, a manager, or an admin can manage this project');
  }
};

const projectDetails = (query) => query
  .populate('owner', 'name email role')
  .populate('members', 'name email role');

const findAssignee = async (assigneeId, project, res) => {
  if (!assigneeId) return null;
  if (!isValidObjectId(assigneeId)) {
    res.status(400);
    throw new Error('Invalid assignee ID');
  }
  if (!project.members.some((member) => member.equals(assigneeId))) {
    res.status(400);
    throw new Error('Assignee must be a member of this project');
  }
  const user = await User.findById(assigneeId);
  if (!user) {
    res.status(400);
    throw new Error('Assignee not found');
  }
  return user._id;
};

exports.listProjects = asyncHandler(async (req, res) => {
  const filter = ['admin', 'manager', 'developer'].includes(req.user.role)
    ? {}
    : { members: req.user._id };
  const projects = await projectDetails(Project.find(filter).sort({ updatedAt: -1 }));
  res.json({ success: true, projects });
});

exports.createProject = asyncHandler(async (req, res) => {
  const project = await Project.create({
    name: req.body.name,
    description: req.body.description || '',
    owner: req.user._id,
    members: [req.user._id],
  });
  const populated = await projectDetails(Project.findById(project._id));
  res.status(201).json({ success: true, project: populated });
});

exports.getProject = asyncHandler(async (req, res) => {
  const project = await getProjectOrFail(req.params.projectId, res);
  if (!canAccess(project, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this project');
  }
  const populated = await projectDetails(Project.findById(project._id));
  res.json({ success: true, project: populated });
});

exports.updateProject = asyncHandler(async (req, res) => {
  const project = await getProjectOrFail(req.params.projectId, res);
  requireManager(project, req.user, res);
  if (req.body.name !== undefined) project.name = req.body.name;
  if (req.body.description !== undefined) project.description = req.body.description;
  await project.save();
  const populated = await projectDetails(Project.findById(project._id));
  res.json({ success: true, project: populated });
});

exports.addMember = asyncHandler(async (req, res) => {
  const project = await getProjectOrFail(req.params.projectId, res);
  requireManager(project, req.user, res);
  const selector = req.body.email
    ? { email: req.body.email.trim().toLowerCase() }
    : { _id: req.body.userId };
  const member = await User.findOne(selector).select('name email role');
  if (!member) {
    res.status(404);
    throw new Error('Team member not found');
  }
  if (project.members.some((entry) => entry.equals(member._id))) {
    res.status(409);
    throw new Error('This user is already a project member');
  }
  project.members.push(member._id);
  await project.save();
  const populated = await projectDetails(Project.findById(project._id));
  res.status(201).json({ success: true, project: populated });
});

exports.removeMember = asyncHandler(async (req, res) => {
  const project = await getProjectOrFail(req.params.projectId, res);
  requireManager(project, req.user, res);
  if (project.owner.equals(req.params.userId)) {
    res.status(400);
    throw new Error('The project owner cannot be removed');
  }
  const originalCount = project.members.length;
  project.members = project.members.filter((member) => !member.equals(req.params.userId));
  if (project.members.length === originalCount) {
    res.status(404);
    throw new Error('Project member not found');
  }
  await project.save();
  await Task.updateMany(
    { project: project._id, assignee: req.params.userId },
    { $set: { assignee: null } }
  );
  const populated = await projectDetails(Project.findById(project._id));
  res.json({ success: true, project: populated });
});

exports.listSprints = asyncHandler(async (req, res) => {
  const project = await getProjectOrFail(req.params.projectId, res);
  if (!canAccess(project, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this project');
  }
  const [sprints, counts] = await Promise.all([
    Sprint.find({ project: project._id }).sort({ startDate: -1 }),
    Task.aggregate([
      { $match: { project: project._id, sprint: { $ne: null } } },
      {
        $group: {
          _id: { sprint: '$sprint', status: '$status' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);
  const countsBySprint = new Map();
  counts.forEach((entry) => {
    const sprintId = String(entry._id.sprint);
    const current = countsBySprint.get(sprintId) || { totalTasks: 0, completedTasks: 0 };
    current.totalTasks += entry.count;
    if (entry._id.status === 'done') current.completedTasks += entry.count;
    countsBySprint.set(sprintId, current);
  });
  res.json({
    success: true,
    sprints: sprints.map((sprint) => {
      const progress = countsBySprint.get(String(sprint._id)) || { totalTasks: 0, completedTasks: 0 };
      return {
        ...sprint.toObject(),
        ...progress,
        progressPercent: progress.totalTasks
          ? Math.round((progress.completedTasks / progress.totalTasks) * 100)
          : 0,
      };
    }),
  });
});

exports.createSprint = asyncHandler(async (req, res) => {
  const project = await getProjectOrFail(req.params.projectId, res);
  requireManager(project, req.user, res);
  const startDate = new Date(req.body.startDate);
  const endDate = new Date(req.body.endDate);
  if (endDate <= startDate) {
    res.status(400);
    throw new Error('Sprint end date must be after its start date');
  }
  const sprint = await Sprint.create({
    project: project._id,
    name: req.body.name,
    goal: req.body.goal || '',
    startDate,
    endDate,
    status: req.body.status || 'planned',
  });
  res.status(201).json({ success: true, sprint });
});

exports.updateSprint = asyncHandler(async (req, res) => {
  const sprint = await Sprint.findById(req.params.sprintId);
  if (!sprint) {
    res.status(404);
    throw new Error('Sprint not found');
  }
  const project = await getProjectOrFail(sprint.project, res);
  requireManager(project, req.user, res);
  const startDate = req.body.startDate === undefined ? sprint.startDate : new Date(req.body.startDate);
  const endDate = req.body.endDate === undefined ? sprint.endDate : new Date(req.body.endDate);
  if (endDate <= startDate) {
    res.status(400);
    throw new Error('Sprint end date must be after its start date');
  }
  ['name', 'goal', 'status'].forEach((field) => {
    if (req.body[field] !== undefined) sprint[field] = req.body[field];
  });
  sprint.startDate = startDate;
  sprint.endDate = endDate;
  await sprint.save();
  res.json({ success: true, sprint });
});

exports.deleteSprint = asyncHandler(async (req, res) => {
  const sprint = await Sprint.findById(req.params.sprintId);
  if (!sprint) {
    res.status(404);
    throw new Error('Sprint not found');
  }
  const project = await getProjectOrFail(sprint.project, res);
  requireManager(project, req.user, res);
  if (await Task.exists({ sprint: sprint._id })) {
    res.status(409);
    throw new Error('Move or delete this sprint’s tasks before deleting the sprint');
  }
  await sprint.deleteOne();
  res.json({ success: true, message: 'Sprint deleted' });
});

exports.listTasks = asyncHandler(async (req, res) => {
  const project = await getProjectOrFail(req.params.projectId, res);
  if (!canAccess(project, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this project');
  }
  const filter = { project: project._id };
  if (req.query.sprintId === 'backlog') filter.sprint = null;
  else if (req.query.sprintId) filter.sprint = req.query.sprintId;
  const tasks = await Task.find(filter)
    .populate('assignee', 'name email role')
    .populate('createdBy', 'name')
    .sort({ createdAt: 1 });
  const tasksById = new Map(tasks.map((task) => [String(task._id), {
    ...task.toObject(),
    subtasks: [],
  }]));
  const roots = [];
  tasksById.forEach((task) => {
    const parent = task.parentTask ? tasksById.get(String(task.parentTask)) : null;
    if (parent) parent.subtasks.push(task);
    else roots.push(task);
  });
  res.json({ success: true, tasks: roots });
});

exports.createTask = asyncHandler(async (req, res) => {
  const project = await getProjectOrFail(req.params.projectId, res);
  if (!canAccess(project, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this project');
  }
  if (req.body.sprintId) {
    const sprint = await Sprint.findOne({ _id: req.body.sprintId, project: project._id });
    if (!sprint) {
      res.status(400);
      throw new Error('Sprint must belong to this project');
    }
  }
  if (req.body.parentTaskId) {
    const parent = await Task.findOne({ _id: req.body.parentTaskId, project: project._id });
    if (!parent || parent.parentTask) {
      res.status(400);
      throw new Error('Subtasks must reference a top-level task in this project');
    }
    if (String(parent.sprint || '') !== String(req.body.sprintId || '')) {
      res.status(400);
      throw new Error('Subtasks must belong to the same sprint as their parent task');
    }
  }
  const assignee = await findAssignee(req.body.assignee, project, res);
  const task = await Task.create({
    project: project._id,
    sprint: req.body.sprintId || null,
    parentTask: req.body.parentTaskId || null,
    title: req.body.title,
    description: req.body.description || '',
    status: req.body.status || 'todo',
    priority: req.body.priority || 'medium',
    assignee,
    createdBy: req.user._id,
    dueDate: req.body.dueDate || null,
  });
  await task.populate([
    { path: 'assignee', select: 'name email role' },
    { path: 'createdBy', select: 'name' },
  ]);
  res.status(201).json({ success: true, task });
});

exports.updateTask = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.taskId);
  if (!task) {
    res.status(404);
    throw new Error('Task not found');
  }
  const project = await getProjectOrFail(task.project, res);
  if (!canAccess(project, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this project');
  }
  if (req.body.sprintId !== undefined) {
    if (req.body.sprintId) {
      const sprint = await Sprint.findOne({ _id: req.body.sprintId, project: project._id });
      if (!sprint) {
        res.status(400);
        throw new Error('Sprint must belong to this project');
      }
    }
    task.sprint = req.body.sprintId || null;
  }
  if (req.body.assignee !== undefined) {
    task.assignee = await findAssignee(req.body.assignee, project, res);
  }
  ['title', 'description', 'status', 'priority', 'dueDate'].forEach((field) => {
    if (req.body[field] !== undefined) task[field] = req.body[field] || (field === 'dueDate' ? null : req.body[field]);
  });
  await task.save();
  await task.populate([
    { path: 'assignee', select: 'name email role' },
    { path: 'createdBy', select: 'name' },
  ]);
  res.json({ success: true, task });
});

exports.deleteTask = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.taskId);
  if (!task) {
    res.status(404);
    throw new Error('Task not found');
  }
  const project = await getProjectOrFail(task.project, res);
  requireManager(project, req.user, res);
  await Task.deleteMany({ $or: [{ _id: task._id }, { parentTask: task._id }] });
  res.json({ success: true, message: 'Task and its subtasks deleted' });
});
