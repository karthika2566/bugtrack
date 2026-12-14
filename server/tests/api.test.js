require('dotenv').config({ quiet: true });
const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const app = require('../server');
const User = require('../models/User');
const Issue = require('../models/Issue');
const Task = require('../models/Task');
const Project = require('../models/Project');
const Notification = require('../models/Notification');
const { checkDueTaskNotifications } = require('../services/notificationService');

jest.setTimeout(30000);

const email = `tester${Date.now()}@mail.com`;
const testDbName = `bugtrack_test_${process.pid}_${Date.now()}`;
let token;
let userId;
let issueId;
let projectId;
let sprintId;
let taskId;
let subtaskId;
let memberId;
let memberToken;

beforeAll(async () => {
  await mongoose.connect(process.env.MONGO_URI, { dbName: testDbName });
  await Promise.all([User.init(), Notification.init()]);
});

afterAll(async () => {
  try {
    await Promise.all(
      Object.values(mongoose.connection.collections)
        .map((collection) => collection.deleteMany({}))
    );
  } finally {
    await mongoose.disconnect();
  }
});

describe('Auth', () => {
  it('registers a user', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ name: 'Tester', email, password: '123456', role: 'developer' });
    expect(res.statusCode).toBe(201);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.permissions).toMatchObject({
      assignIssues: false,
      changeIssueStatus: true,
    });
    token = res.body.token;
    userId = res.body.user.id;
  });
  it('does not allow self-registration to assign a privileged role', async () => {
    const admin = await request(app).post('/api/auth/register')
      .send({ name: 'Self-promoted', email: `admin-attempt${Date.now()}@mail.com`, password: '123456', role: 'admin' });
    const manager = await request(app).post('/api/auth/register')
      .send({ name: 'Manager attempt', email: `manager-attempt${Date.now()}@mail.com`, password: '123456', role: 'manager' });
    expect(admin.statusCode).toBe(201);
    expect(admin.body.user.role).toBe('reporter');
    expect(manager.statusCode).toBe(201);
    expect(manager.body.user.role).toBe('reporter');
  });
  it('rejects a duplicate email', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ name: 'Tester', email, password: '123456' });
    expect(res.statusCode).toBe(409);
  });
  it('rejects an invalid email', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ name: 'X', email: 'abc', password: '123456' });
    expect(res.statusCode).toBe(400);
  });
  it('logs in with correct credentials', async () => {
    const res = await request(app).post('/api/auth/login').send({ email, password: '123456' });
    expect(res.statusCode).toBe(200);
  });
  it('rejects a wrong password', async () => {
    const res = await request(app).post('/api/auth/login').send({ email, password: 'wrongpass' });
    expect(res.statusCode).toBe(401);
  });
});

describe('Issues', () => {
  it('blocks requests without a token', async () => {
    const res = await request(app).get('/api/issues');
    expect(res.statusCode).toBe(401);
  });

  describe('Notifications', () => {
    let reporter;
    let reporterToken;
    let otherUser;
    let otherToken;
    let developer;
    let developerToken;
    let manager;
    let managerToken;
    let adminToken;
    let notificationProject;
    let ownedNotification;
    const eventIssueIds = [];

    beforeAll(async () => {
      const suffix = `notifications_${process.pid}_${Date.now()}`;
      [reporter, otherUser, developer, manager] = await Promise.all([
        User.create({ name: 'Notification reporter', email: `reporter_${suffix}@mail.com`, password: '123456', role: 'reporter' }),
        User.create({ name: 'Notification other', email: `other_${suffix}@mail.com`, password: '123456', role: 'reporter' }),
        User.create({ name: 'Notification developer', email: `developer_${suffix}@mail.com`, password: '123456', role: 'developer' }),
        User.create({ name: 'Notification manager', email: `manager_${suffix}@mail.com`, password: '123456', role: 'manager' }),
      ]);
      const admin = await User.create({
        name: 'Notification admin',
        email: `admin_${suffix}@mail.com`,
        password: '123456',
        role: 'admin',
      });
      reporterToken = jwt.sign({ id: reporter._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
      otherToken = jwt.sign({ id: otherUser._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
      developerToken = jwt.sign({ id: developer._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
      managerToken = jwt.sign({ id: manager._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
      adminToken = jwt.sign({ id: admin._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
      notificationProject = await Project.create({
        name: 'Notification fixtures',
        owner: manager._id,
        members: [manager._id, developer._id],
      });
    });

    describe('Smart assistance', () => {
      let assistIssue;
      const createdIssueIds = [];

      beforeAll(async () => {
        const now = new Date();
        assistIssue = await Issue.create({
          title: 'Checkout outage blocks payment',
          description: 'Customers cannot complete payment after the checkout service outage.',
          priority: 'critical',
          category: 'reliability',
          status: 'in-progress',
          reporter: userId,
          activity: [
            { type: 'created', actor: userId, createdAt: new Date(now.getTime() - 60000) },
            {
              type: 'status-changed',
              actor: userId,
              from: 'open',
              to: 'in-progress',
              createdAt: now,
            },
          ],
          comments: [{ body: 'Checkout is still unavailable for customers.', author: userId }],
        });
      });

      afterAll(async () => {
        await Issue.deleteMany({ _id: { $in: [assistIssue._id, ...createdIssueIds] } });
      });

      it('requires authentication and validates assist requests', async () => {
        const [unauthorized, invalidSuggestion, invalidIssueId] = await Promise.all([
          request(app).post('/api/assist/suggest').send({ title: 'Checkout crash' }),
          request(app).post('/api/assist/suggest').set('Authorization', `Bearer ${token}`).send({ title: ' ' }),
          request(app).post('/api/assist/summary/invalid-id').set('Authorization', `Bearer ${token}`),
        ]);
        expect(unauthorized.statusCode).toBe(401);
        expect(invalidSuggestion.statusCode).toBe(400);
        expect(invalidIssueId.statusCode).toBe(400);
      });

      it('maps rule keywords to severity and category, including critical-over-low precedence', async () => {
        const cases = [
          { title: 'Checkout crash', severity: 'critical', category: 'reliability' },
          { title: 'Regional outage', severity: 'critical', category: 'reliability' },
          { title: 'Unexpected data loss', severity: 'critical', category: 'data-integrity' },
          { title: 'Payment does not complete', severity: 'critical', category: 'payments' },
          { title: 'Typo in settings label', severity: 'low', category: 'user-interface' },
          { title: 'Header alignment is off', severity: 'low', category: 'user-interface' },
          { title: 'Typo during checkout crash', severity: 'critical', category: 'reliability' },
          { title: 'Question about the workflow', severity: 'medium', category: 'general' },
        ];
        const responses = await Promise.all(cases.map((testCase) => request(app)
          .post('/api/assist/suggest')
          .set('Authorization', `Bearer ${token}`)
          .send({ title: testCase.title })));

        responses.forEach((response, index) => {
          expect(response.statusCode).toBe(200);
          expect(response.body).toMatchObject({
            severity: cases[index].severity,
            category: cases[index].category,
            ruleBased: true,
          });
        });
      });

      it('builds a short summary from issue content, status history, and comments', async () => {
        const response = await request(app).post(`/api/assist/summary/${assistIssue._id}`)
          .set('Authorization', `Bearer ${token}`);
        expect(response.statusCode).toBe(200);
        expect(response.body.ruleBased).toBe(true);
        expect(response.body.summary).toContain(assistIssue.title);
        expect(response.body.summary).toContain('Customers cannot complete payment');
        expect(response.body.summary).toContain('in progress');
        expect(response.body.summary).toContain('open to in progress');
        expect(response.body.summary).toContain('Checkout is still unavailable');
      });

      it('creates a markdown postmortem draft with an audit-trail timeline', async () => {
        const response = await request(app).post(`/api/assist/postmortem/${assistIssue._id}`)
          .set('Authorization', `Bearer ${token}`);
        expect(response.statusCode).toBe(200);
        expect(response.body.ruleBased).toBe(true);
        expect(response.body.postmortem).toContain('# Postmortem Draft:');
        expect(response.body.postmortem).toContain('## Impact');
        expect(response.body.postmortem).toContain('## Timeline');
        expect(response.body.postmortem).toContain('changed status from open to in progress');
        expect(response.body.postmortem).toContain('## Root Cause');
        expect(response.body.postmortem).toContain('## Action Items');
      });

      it('stores the suggested category on a newly reported issue', async () => {
        const response = await request(app).post('/api/issues')
          .set('Authorization', `Bearer ${token}`)
          .send({ title: 'Customer data loss', category: 'data-integrity' });
        expect(response.statusCode).toBe(201);
        expect(response.body.issue.category).toBe('data-integrity');
        createdIssueIds.push(response.body.issue._id);
      });
    });

    afterAll(async () => {
      const users = [reporter, otherUser, developer, manager].filter(Boolean).map((user) => user._id);
      if (ownedNotification) users.push(ownedNotification.user);
      const issueLinks = eventIssueIds.map((id) => `/issues/${id}`);
      await Promise.all([
        Issue.deleteMany({ reporter: reporter._id }),
        Notification.deleteMany({
          $or: [{ user: { $in: users } }, { link: { $in: issueLinks } }],
        }),
        Task.deleteMany({ project: notificationProject._id }),
        Project.deleteOne({ _id: notificationProject._id }),
        User.deleteMany({ _id: { $in: users } }),
      ]);
    });

    it('requires authentication and lists only the signed-in user notifications', async () => {
      ownedNotification = await Notification.create({
        user: reporter._id,
        type: 'issue-assigned',
        message: 'A private notification for the owner.',
        link: '/issues/private-fixture',
      });
      await Notification.create({
        user: otherUser._id,
        type: 'issue-assigned',
        message: 'A notification for another user.',
        link: '/issues/other-private-fixture',
      });

      const [unauthorized, ownerList, otherList, invalidPage] = await Promise.all([
        request(app).get('/api/notifications'),
        request(app).get('/api/notifications?page=1&limit=1').set('Authorization', `Bearer ${reporterToken}`),
        request(app).get('/api/notifications').set('Authorization', `Bearer ${otherToken}`),
        request(app).get('/api/notifications?page=0').set('Authorization', `Bearer ${reporterToken}`),
      ]);
      expect(unauthorized.statusCode).toBe(401);
      expect(ownerList.statusCode).toBe(200);
      expect(ownerList.body).toMatchObject({
        success: true,
        page: 1,
        unreadCount: expect.any(Number),
        total: expect.any(Number),
      });
      expect(ownerList.body.notifications).toHaveLength(1);
      expect(otherList.statusCode).toBe(200);
      expect(otherList.body.notifications.some((item) => item._id === String(ownedNotification._id))).toBe(false);
      expect(invalidPage.statusCode).toBe(400);
    });

    it('prevents users from reading or changing another user notifications', async () => {
      const [foreignRead, foreignReadAll] = await Promise.all([
        request(app).patch(`/api/notifications/${ownedNotification._id}/read`).set('Authorization', `Bearer ${otherToken}`),
        request(app).patch('/api/notifications/read-all').set('Authorization', `Bearer ${otherToken}`),
      ]);
      expect(foreignRead.statusCode).toBe(404);
      expect(foreignReadAll.statusCode).toBe(200);
      expect((await Notification.findById(ownedNotification._id)).read).toBe(false);
      expect((await Notification.findOne({ user: otherUser._id, link: '/issues/other-private-fixture' })).read).toBe(true);

      const ownerRead = await request(app).patch(`/api/notifications/${ownedNotification._id}/read`)
        .set('Authorization', `Bearer ${reporterToken}`);
      expect(ownerRead.statusCode).toBe(200);
      expect((await Notification.findById(ownedNotification._id)).read).toBe(true);
    });

    it('notifies assignees and reporters about issue changes and managers about critical incidents', async () => {
      const critical = await request(app).post('/api/issues')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ title: 'Critical notification fixture', priority: 'critical' });
      expect(critical.statusCode).toBe(201);
      eventIssueIds.push(critical.body.issue._id);

      const [adminNotifications, managerNotifications] = await Promise.all([
        request(app).get('/api/notifications').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/notifications').set('Authorization', `Bearer ${managerToken}`),
      ]);
      expect(adminNotifications.body.notifications).toContainEqual(expect.objectContaining({
        type: 'critical-incident',
        link: `/issues/${critical.body.issue._id}`,
      }));
      expect(managerNotifications.body.notifications).toContainEqual(expect.objectContaining({
        type: 'critical-incident',
        link: `/issues/${critical.body.issue._id}`,
      }));

      const issue = await request(app).post('/api/issues')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ title: 'Assignment and status fixture' });
      expect(issue.statusCode).toBe(201);
      eventIssueIds.push(issue.body.issue._id);
      const updated = await request(app).put(`/api/issues/${issue.body.issue._id}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ status: 'in-progress', assignee: developer._id });
      expect(updated.statusCode).toBe(200);

      const [reporterNotifications, developerNotifications] = await Promise.all([
        request(app).get('/api/notifications').set('Authorization', `Bearer ${reporterToken}`),
        request(app).get('/api/notifications').set('Authorization', `Bearer ${developerToken}`),
      ]);
      expect(reporterNotifications.body.notifications).toContainEqual(expect.objectContaining({
        type: 'issue-status-changed',
        link: `/issues/${issue.body.issue._id}`,
      }));
      expect(developerNotifications.body.notifications).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'issue-assigned', link: `/issues/${issue.body.issue._id}` }),
        expect.objectContaining({ type: 'issue-status-changed', link: `/issues/${issue.body.issue._id}` }),
      ]));
    });

    it('creates one due-task notification even when the reminder scan repeats', async () => {
      const now = new Date();
      const linkTask = await Task.create({
        project: notificationProject._id,
        title: 'Due task notification fixture',
        assignee: developer._id,
        createdBy: manager._id,
        dueDate: new Date(now.getTime() + 60 * 60 * 1000),
      });
      await Task.create({
        project: notificationProject._id,
        title: 'Completed task should not notify',
        assignee: developer._id,
        createdBy: manager._id,
        dueDate: new Date(now.getTime() + 60 * 60 * 1000),
        status: 'done',
      });

      await checkDueTaskNotifications(now);
      await checkDueTaskNotifications(now);
      const dueNotifications = await Notification.find({
        user: developer._id,
        type: 'task-due-soon',
        link: `/projects?taskId=${linkTask._id}`,
      });
      expect(dueNotifications).toHaveLength(1);
      expect(dueNotifications[0].message).toContain('Due task notification fixture');
    });
  });

  describe('Project and sprint management', () => {
    it('requires authentication for project APIs', async () => {
      const projects = await request(app).get('/api/projects');
      const tasks = await request(app).get('/api/projects/507f1f77bcf86cd799439011/tasks');
      const sprint = await request(app).put('/api/sprints/507f1f77bcf86cd799439011')
        .send({ status: 'active' });
      expect(projects.statusCode).toBe(401);
      expect(tasks.statusCode).toBe(401);
      expect(sprint.statusCode).toBe(401);
    });

    it('creates projects, manages members, and validates project access', async () => {
      const created = await request(app).post('/api/projects')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Platform project', description: 'Core services' });
      expect(created.statusCode).toBe(201);
      projectId = created.body.project._id;
      expect(created.body.project.owner._id).toBe(userId);
      expect(created.body.project.members).toHaveLength(1);

      const member = await request(app).post('/api/auth/register')
        .send({ name: 'Project member', email: `member${Date.now()}@mail.com`, password: '123456' });
      expect(member.statusCode).toBe(201);
      memberId = member.body.user.id;
      memberToken = member.body.token;

      const added = await request(app).post(`/api/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${token}`).send({ email: member.body.user.email });
      expect(added.statusCode).toBe(201);
      expect(added.body.project.members).toHaveLength(2);

      const duplicate = await request(app).post(`/api/projects/${projectId}/members`)
        .set('Authorization', `Bearer ${token}`).send({ userId: memberId });
      expect(duplicate.statusCode).toBe(409);

      const forbiddenUpdate = await request(app).patch(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${memberToken}`).send({ name: 'Not allowed' });
      expect(forbiddenUpdate.statusCode).toBe(403);

      const memberList = await request(app).get('/api/projects')
        .set('Authorization', `Bearer ${memberToken}`);
      expect(memberList.body.projects.map((project) => project._id)).toContain(projectId);

      const invalidName = await request(app).post('/api/projects')
        .set('Authorization', `Bearer ${token}`).send({ name: 'x' });
      expect(invalidName.statusCode).toBe(400);

      const ownerRemoval = await request(app).delete(`/api/projects/${projectId}/members/${userId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(ownerRemoval.statusCode).toBe(400);
    });

    it('creates sprints and tasks, supports subtasks, and calculates progress', async () => {
      const startDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const endDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
      const invalidSprint = await request(app).post(`/api/projects/${projectId}/sprints`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Invalid sprint', startDate: endDate, endDate: startDate });
      expect(invalidSprint.statusCode).toBe(400);

      const sprint = await request(app).post(`/api/projects/${projectId}/sprints`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Sprint Alpha', goal: 'Ship core workflow', startDate, endDate, status: 'active' });
      expect(sprint.statusCode).toBe(201);
      sprintId = sprint.body.sprint._id;

      const task = await request(app).post(`/api/projects/${projectId}/tasks`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Build task board',
          sprintId,
          assignee: memberId,
        });
      expect(task.statusCode).toBe(201);
      taskId = task.body.task._id;
      expect(task.body.task.assignee._id).toBe(memberId);

      const subtask = await request(app).post(`/api/projects/${projectId}/tasks`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Add task cards', sprintId, parentTaskId: taskId });
      expect(subtask.statusCode).toBe(201);
      subtaskId = subtask.body.task._id;

      const nestedSubtask = await request(app).post(`/api/projects/${projectId}/tasks`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Invalid nesting', sprintId, parentTaskId: subtaskId });
      expect(nestedSubtask.statusCode).toBe(400);

      const listed = await request(app).get(`/api/projects/${projectId}/tasks?sprintId=${sprintId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(listed.statusCode).toBe(200);
      expect(listed.body.tasks).toHaveLength(1);
      expect(listed.body.tasks[0].subtasks).toHaveLength(1);

      const backlogTask = await request(app).post(`/api/projects/${projectId}/tasks`)
        .set('Authorization', `Bearer ${token}`).send({ title: 'Backlog item' });
      expect(backlogTask.statusCode).toBe(201);
      const backlog = await request(app).get(`/api/projects/${projectId}/tasks?sprintId=backlog`)
        .set('Authorization', `Bearer ${token}`);
      expect(backlog.body.tasks.map((item) => item._id)).toContain(backlogTask.body.task._id);
      const removeBacklogTask = await request(app).delete(`/api/tasks/${backlogTask.body.task._id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(removeBacklogTask.statusCode).toBe(200);

      const done = await request(app).put(`/api/tasks/${taskId}`)
        .set('Authorization', `Bearer ${token}`).send({ status: 'done' });
      expect(done.statusCode).toBe(200);
      const invalidStatus = await request(app).put(`/api/tasks/${subtaskId}`)
        .set('Authorization', `Bearer ${token}`).send({ status: 'blocked' });
      expect(invalidStatus.statusCode).toBe(400);

      const sprints = await request(app).get(`/api/projects/${projectId}/sprints`)
        .set('Authorization', `Bearer ${token}`);
      expect(sprints.statusCode).toBe(200);
      expect(sprints.body.sprints[0]).toMatchObject({
        totalTasks: 2,
        completedTasks: 1,
        progressPercent: 50,
      });

      const blockedDelete = await request(app).delete(`/api/sprints/${sprintId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(blockedDelete.statusCode).toBe(409);
    }, 60000);

    it('removes project members and clears their task assignments', async () => {
      const removed = await request(app).delete(`/api/projects/${projectId}/members/${memberId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(removed.statusCode).toBe(200);
      expect(removed.body.project.members).toHaveLength(1);

      const task = await Task.findById(taskId);
      expect(task.assignee).toBeNull();

      const forbiddenTaskUpdate = await request(app).put(`/api/tasks/${subtaskId}`)
        .set('Authorization', `Bearer ${memberToken}`).send({ status: 'review' });
      expect(forbiddenTaskUpdate.statusCode).toBe(403);
    });
  });
  it('creates an issue', async () => {
    const res = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Test bug', description: 'Details', priority: 'high', projectName: 'Payments' });
    expect(res.statusCode).toBe(201);
    issueId = res.body.issue._id;
    expect(res.body.issue.projectName).toBe('Payments');
    expect(res.body.issue.issueKey).toMatch(/^BUG-\d{6}$/);

    const another = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Second test issue' });
    expect(another.statusCode).toBe(201);
    expect(another.body.issue.issueKey).not.toBe(res.body.issue.issueKey);
    await request(app).delete(`/api/issues/${another.body.issue._id}`)
      .set('Authorization', `Bearer ${token}`);
  });
  it('requires a title', async () => {
    const res = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${token}`).send({ title: '' });
    expect(res.statusCode).toBe(400);

    const oversized = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'x'.repeat(121), description: 'Details' });
    expect(oversized.statusCode).toBe(400);

    const oversizedDescription = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Valid title', description: 'x'.repeat(10001) });
    expect(oversizedDescription.statusCode).toBe(400);
  });
  it('filters and searches issues', async () => {
    const res = await request(app).get('/api/issues?status=open&search=test')
      .set('Authorization', `Bearer ${token}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.issues.length).toBe(1);
    expect(res.body.issues[0].issueKey).toMatch(/^BUG-\d{6}$/);

    const project = await request(app).get('/api/issues?project=pay&sortBy=title&sortOrder=asc')
      .set('Authorization', `Bearer ${token}`);
    expect(project.statusCode).toBe(200);
    expect(project.body.issues).toHaveLength(1);
  });
  it('updates due dates and handles protected file attachments', async () => {
    const dueDate = '2027-01-15T00:00:00.000Z';
    const update = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`).send({ dueDate });
    expect(update.statusCode).toBe(200);
    expect(new Date(update.body.issue.dueDate).toISOString()).toBe(dueDate);

    const reporter = await request(app).post('/api/auth/register')
      .send({ name: 'Other reporter', email: `reporter${Date.now()}@mail.com`, password: '123456' });
    const forbiddenUpload = await request(app).post(`/api/issues/${issueId}/attachments`)
      .set('Authorization', `Bearer ${reporter.body.token}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('%PDF-1.7'));
    expect(forbiddenUpload.statusCode).toBe(403);

    const unauthorized = await request(app).post(`/api/issues/${issueId}/attachments`)
      .set('Content-Type', 'application/octet-stream').send(Buffer.from('%PDF-1.7'));
    expect(unauthorized.statusCode).toBe(401);

    const invalid = await request(app).post(`/api/issues/${issueId}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .query({ filename: 'bad.exe' })
      .send(Buffer.from('not a supported file'));
    expect(invalid.statusCode).toBe(400);

    const spoofedPdf = await request(app).post(`/api/issues/${issueId}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .query({ filename: 'report.pdf' })
      .send(Buffer.from('not actually a PDF'));
    expect(spoofedPdf.statusCode).toBe(400);

    const content = Buffer.from('%PDF-1.7 attachment');
    const uploaded = await request(app).post(`/api/issues/${issueId}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .query({ filename: 'report.pdf' })
      .send(content);
    expect(uploaded.statusCode).toBe(201);
    expect(uploaded.body.attachment).toMatchObject({
      filename: 'report.pdf',
      contentType: 'application/pdf',
      size: content.length,
    });

    const downloaded = await request(app)
      .get(`/api/issues/${issueId}/attachments/${uploaded.body.attachment._id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(downloaded.statusCode).toBe(200);
    expect(downloaded.body).toEqual(content);
    const privateDownload = await request(app)
      .get(`/api/issues/${issueId}/attachments/${uploaded.body.attachment._id}`);
    expect(privateDownload.statusCode).toBe(401);

    const largeImage = Buffer.alloc(5 * 1024 * 1024);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(largeImage);
    const concurrentUploads = await Promise.all(['screenshot.png', 'second-screenshot.png'].map((filename) =>
      request(app).post(`/api/issues/${issueId}/attachments`)
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .query({ filename })
        .send(largeImage)
    ));
    expect(concurrentUploads.map((response) => response.statusCode).sort()).toEqual([201, 413]);

    const overLimitFile = Buffer.alloc((5 * 1024 * 1024) + 1);
    const exceedsFileLimit = await request(app).post(`/api/issues/${issueId}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .send(overLimitFile);
    expect(exceedsFileLimit.statusCode).toBe(413);
    for (let index = 0; index < 3; index += 1) {
      const additional = await request(app).post(`/api/issues/${issueId}/attachments`)
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .query({ filename: `small-${index}.pdf` })
        .send(Buffer.from('%PDF-1.7'));
      expect(additional.statusCode).toBe(201);
    }
    const exceedsCountLimit = await request(app).post(`/api/issues/${issueId}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('%PDF-1.7'));
    expect(exceedsCountLimit.statusCode).toBe(413);

    const detail = await request(app).get(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detail.body.issue.attachments[0].filename).toBe('report.pdf');
    expect(detail.body.issue.attachments[0].data).toBeUndefined();
  });
  it('lets staff edit issue details and assign work', async () => {
    const manager = await User.create({
      name: 'Issue assignment manager',
      email: `issue-manager${Date.now()}@mail.com`,
      password: '123456',
      role: 'manager',
    });
    const managerToken = jwt.sign({ id: manager._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    const res = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        title: 'Updated test bug',
        description: 'Revised details',
        priority: 'critical',
        assignee: userId,
      });
    expect(res.statusCode).toBe(200);
    expect(res.body.issue.title).toBe('Updated test bug');
    expect(res.body.issue.description).toBe('Revised details');
    expect(res.body.issue.priority).toBe('critical');
    expect(res.body.issue.assignee).toBe(userId);

    const oversized = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'x'.repeat(121), description: 'x'.repeat(10001) });
    expect(oversized.statusCode).toBe(400);
  });
  it('adds comments and rejects empty comments', async () => {
    const empty = await request(app).post(`/api/issues/${issueId}/comments`)
      .set('Authorization', `Bearer ${token}`).send({ body: '  ' });
    expect(empty.statusCode).toBe(400);

    const tooLong = await request(app).post(`/api/issues/${issueId}/comments`)
      .set('Authorization', `Bearer ${token}`).send({ body: 'x'.repeat(2001) });
    expect(tooLong.statusCode).toBe(400);

    const res = await request(app).post(`/api/issues/${issueId}/comments`)
      .set('Authorization', `Bearer ${token}`).send({ body: 'I can reproduce this.' });
    expect(res.statusCode).toBe(201);
    expect(res.body.comment.body).toBe('I can reproduce this.');
    expect(res.body.comment.author.name).toBe('Tester');

    const issue = await request(app).get(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(issue.body.issue.comments).toHaveLength(1);
    expect(issue.body.issue.comments[0].author.name).toBe('Tester');
    expect(issue.body.issue.comments[0].author.email).toBeUndefined();
    expect(issue.body.issue.reporter.email).toBeUndefined();
  });
  it('allows open -> in-progress', async () => {
    const res = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'in-progress' });
    expect(res.statusCode).toBe(200);
    expect(res.body.issue.status).toBe('in-progress');
  });
  it('blocks in-progress -> done', async () => {
    const res = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'done' });
    expect(res.statusCode).toBe(400);
  });
  it('returns dashboard stats', async () => {
    await Issue.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(issueId) },
      { $set: { createdAt: new Date(Date.now() - 5 * 60 * 60 * 1000) } }
    );
    const res = await request(app).get('/api/issues/stats?period=daily').set('Authorization', `Bearer ${token}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.activeIncidents).toBe(1);
    expect(res.body.resolvedIssues).toBe(0);
    expect(res.body.projectHealth.score).toBe(65);
    expect(res.body.criticalAlerts).toHaveLength(1);
    expect(res.body.sla.compliancePercent).toBeNull();
    expect(res.body.sla.overdueCount).toBe(1);
    expect(res.body.averageResolutionMs).toBeNull();
    expect(res.body.projectHealth.progressPercent).toBe(0);
    expect(res.body.incidentFrequency).toMatchObject({ period: 'daily' });
    expect(res.body.incidentFrequency.buckets).toHaveLength(14);
    expect(res.body.activeIncidentList[0]).toMatchObject({
      incidentId: issueId,
      title: 'Updated test bug',
      priority: 'critical',
      status: 'in-progress',
      assignee: 'Tester',
      projectName: 'Payments',
    });
    expect(res.body.teamProductivity[0]).toMatchObject({
      name: 'Tester',
      assigned: 1,
      active: 1,
      resolved: 0,
    });
    expect(res.body.recentActivity.some((activity) => activity.type === 'assigned')).toBe(true);
  });
  it('returns frequency buckets for each supported period and rejects invalid periods', async () => {
    const weekly = await request(app).get('/api/issues/stats?period=weekly')
      .set('Authorization', `Bearer ${token}`);
    expect(weekly.statusCode).toBe(200);
    expect(weekly.body.incidentFrequency.buckets).toHaveLength(12);

    const monthly = await request(app).get('/api/issues/stats?period=monthly')
      .set('Authorization', `Bearer ${token}`);
    expect(monthly.statusCode).toBe(200);
    expect(monthly.body.incidentFrequency.buckets).toHaveLength(12);

    const invalid = await request(app).get('/api/issues/stats?period=yearly')
      .set('Authorization', `Bearer ${token}`);
    expect(invalid.statusCode).toBe(400);
  });
  it('records resolution time and recalculates SLA compliance', async () => {
    const review = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'in-review' });
    expect(review.statusCode).toBe(200);

    const resolved = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`).send({ status: 'resolved' });
    expect(resolved.statusCode).toBe(200);
    expect(resolved.body.issue.status).toBe('resolved');
    expect(resolved.body.issue.resolvedAt).toBeDefined();
    const manager = await User.create({
      name: 'Resolution verification manager',
      email: `resolution-manager${Date.now()}@mail.com`,
      password: '123456',
      role: 'manager',
    });
    const managerToken = jwt.sign({ id: manager._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    const closed = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${managerToken}`).send({ status: 'closed' });
    expect(closed.statusCode).toBe(200);
    expect(closed.body.issue.status).toBe('closed');

    const res = await request(app).get('/api/issues/stats').set('Authorization', `Bearer ${token}`);
    expect(res.body.activeIncidents).toBe(0);
    expect(res.body.resolvedIssues).toBe(1);
    expect(res.body.criticalAlerts).toHaveLength(0);
    expect(res.body.sla.compliancePercent).toBe(0);
    expect(res.body.averageResolutionMs).toBeGreaterThan(0);
    expect(res.body.teamProductivity[0].averageResolutionMs).toBeGreaterThan(0);
    expect(res.body.recentActivity.some((activity) => activity.type === 'resolved')).toBe(true);
  });
  it('deletes the issue, then returns 404', async () => {
    const del = await request(app).delete(`/api/issues/${issueId}`).set('Authorization', `Bearer ${token}`);
    expect(del.statusCode).toBe(200);
    const get = await request(app).get(`/api/issues/${issueId}`).set('Authorization', `Bearer ${token}`);
    expect(get.statusCode).toBe(404);

    const stats = await request(app).get('/api/issues/stats').set('Authorization', `Bearer ${token}`);
    expect(stats.statusCode).toBe(200);
    expect(stats.body.total).toBe(0);
    expect(stats.body.projectHealth.score).toBe(100);
    expect(stats.body.sla.compliancePercent).toBeNull();
  });
});

describe('Team management', () => {
  let manager;
  let reporter;
  let admin;
  let managerToken;
  let reporterToken;
  let adminToken;
  let workloadIssueId;

  beforeAll(async () => {
    const suffix = `${process.pid}_${Date.now()}`;
    [manager, reporter, admin] = await Promise.all([
      User.create({ name: 'Team manager', email: `manager_${suffix}@mail.com`, password: '123456', role: 'manager' }),
      User.create({ name: 'Team reporter', email: `reporter_${suffix}@mail.com`, password: '123456', role: 'reporter' }),
      User.create({ name: 'Team admin', email: `admin_${suffix}@mail.com`, password: '123456', role: 'admin' }),
    ]);
    managerToken = jwt.sign({ id: manager._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    reporterToken = jwt.sign({ id: reporter._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    adminToken = jwt.sign({ id: admin._id }, process.env.JWT_SECRET, { expiresIn: '7d' });

    const project = await Project.create({
      name: `Team workload ${suffix}`,
      owner: userId,
      members: [userId],
    });
    const [activeIssue, resolvedIssue] = await Promise.all([
      Issue.create({
        title: 'Active assigned issue',
        reporter: userId,
        assignee: userId,
        status: 'open',
      }),
      Issue.create({
        title: 'Resolved assigned issue',
        reporter: userId,
        assignee: userId,
        status: 'resolved',
        resolvedAt: new Date(),
      }),
    ]);
    workloadIssueId = activeIssue._id;
    await Issue.create({
      title: 'Audit trail sample',
      reporter: manager._id,
      activity: [
        { type: 'created', actor: userId },
        { type: 'status-changed', actor: manager._id, from: 'open', to: 'in-progress' },
      ],
    });
    await Task.create([
      {
        project: project._id,
        title: 'Overdue active task',
        assignee: userId,
        createdBy: userId,
        dueDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
      },
      {
        project: project._id,
        title: 'Future active task',
        assignee: userId,
        createdBy: userId,
        dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
      {
        project: project._id,
        title: 'Completed task',
        assignee: userId,
        createdBy: userId,
        status: 'done',
        dueDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
      },
    ]);
    expect(resolvedIssue.status).toBe('resolved');
  });

  it('requires authentication for every team-management endpoint', async () => {
    const responses = await Promise.all([
      request(app).get('/api/team/workload'),
      request(app).get(`/api/team/activity?user=${userId}`),
      request(app).get('/api/team/members'),
      request(app).patch(`/api/users/${userId}/role`).send({ role: 'manager' }),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual([401, 401, 401, 401]);
  });

  it('denies reporters access to team APIs and protected issue actions', async () => {
    const responses = await Promise.all([
      request(app).get('/api/team/workload').set('Authorization', `Bearer ${reporterToken}`),
      request(app).get(`/api/team/activity?user=${userId}`).set('Authorization', `Bearer ${reporterToken}`),
      request(app).get('/api/team/members').set('Authorization', `Bearer ${reporterToken}`),
      request(app).patch(`/api/users/${manager._id}/role`)
        .set('Authorization', `Bearer ${reporterToken}`).send({ role: 'developer' }),
      request(app).put(`/api/issues/${workloadIssueId}`)
        .set('Authorization', `Bearer ${reporterToken}`).send({ status: 'in-progress' }),
      request(app).put(`/api/issues/${workloadIssueId}`)
        .set('Authorization', `Bearer ${reporterToken}`).send({ assignee: manager._id }),
      request(app).delete(`/api/issues/${workloadIssueId}`)
        .set('Authorization', `Bearer ${reporterToken}`),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual([403, 403, 403, 403, 403, 403, 403]);
  });

  it('still lets a reporter delete their own issue', async () => {
    const ownIssue = await Issue.create({
      title: 'Reporter-owned issue',
      reporter: reporter._id,
    });
    const deleted = await request(app).delete(`/api/issues/${ownIssue._id}`)
      .set('Authorization', `Bearer ${reporterToken}`);
    expect(deleted.statusCode).toBe(200);
  });

  it('allows managers to view member workload and paginated activity, but not change roles', async () => {
    const [workload, activity, members, roleUpdate] = await Promise.all([
      request(app).get('/api/team/workload').set('Authorization', `Bearer ${managerToken}`),
      request(app).get(`/api/team/activity?user=${userId}&page=1&limit=1`)
        .set('Authorization', `Bearer ${managerToken}`),
      request(app).get('/api/team/members').set('Authorization', `Bearer ${managerToken}`),
      request(app).patch(`/api/users/${reporter._id}/role`)
        .set('Authorization', `Bearer ${managerToken}`).send({ role: 'developer' }),
    ]);

    expect(workload.statusCode).toBe(200);
    expect(workload.body.developers).toContainEqual(expect.objectContaining({
      name: 'Tester',
      activeIssues: 1,
      resolvedIssues: 1,
      activeTasks: 2,
      overdueTasks: 1,
    }));
    expect(activity.statusCode).toBe(200);
    expect(activity.body).toMatchObject({ page: 1, limit: 1, total: 1, pages: 1 });
    expect(activity.body.items[0]).toMatchObject({
      type: 'created',
      issueTitle: 'Audit trail sample',
      actor: { _id: userId, name: 'Tester' },
    });
    expect(members.statusCode).toBe(200);
    expect(members.body.members.some((member) => member.role === 'manager')).toBe(true);
    expect(roleUpdate.statusCode).toBe(403);
  });

  it('validates activity filters and allows only admins to update a role', async () => {
    const invalidUser = await request(app).get('/api/team/activity?user=invalid')
      .set('Authorization', `Bearer ${managerToken}`);
    const invalidPage = await request(app).get(`/api/team/activity?user=${userId}&page=0`)
      .set('Authorization', `Bearer ${managerToken}`);
    const [updated, promoted] = await Promise.all([
      request(app).patch(`/api/users/${reporter._id}/role`)
        .set('Authorization', `Bearer ${adminToken}`).send({ role: 'manager' }),
      request(app).patch(`/api/users/${userId}/role`)
        .set('Authorization', `Bearer ${adminToken}`).send({ role: 'admin' }),
    ]);

    expect(invalidUser.statusCode).toBe(400);
    expect(invalidPage.statusCode).toBe(400);
    expect(updated.statusCode).toBe(200);
    expect(updated.body.user).toMatchObject({
      id: String(reporter._id),
      role: 'manager',
      permissions: expect.objectContaining({ viewReports: true, changeRoles: false }),
    });
    expect(promoted.statusCode).toBe(200);
    expect(promoted.body.user).toMatchObject({
      id: userId,
      role: 'admin',
      permissions: expect.objectContaining({ viewReports: true, changeRoles: true }),
    });
  });

  describe('Reports', () => {
    let managerToken;
    let reporterToken;
    let adminToken;
    let reporter;
    let reportProject;

    beforeAll(async () => {
      const suffix = `reports_${process.pid}_${Date.now()}`;
      const [manager, createdReporter, admin] = await Promise.all([
        User.create({ name: 'Reports manager', email: `manager_${suffix}@mail.com`, password: '123456', role: 'manager' }),
        User.create({ name: '@Formula User', email: `reporter_${suffix}@mail.com`, password: '123456', role: 'reporter' }),
        User.create({ name: 'Reports admin', email: `admin_${suffix}@mail.com`, password: '123456', role: 'admin' }),
      ]);
      reporter = createdReporter;
      managerToken = jwt.sign({ id: manager._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
      reporterToken = jwt.sign({ id: reporter._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
      adminToken = jwt.sign({ id: admin._id }, process.env.JWT_SECRET, { expiresIn: '7d' });

      reportProject = await Project.create({
        name: 'Reports fixture project',
        owner: reporter._id,
        members: [reporter._id],
      });
      await Task.create([
        { project: reportProject._id, title: 'Completed report task', createdBy: reporter._id, status: 'done' },
        { project: reportProject._id, title: 'Active report task', createdBy: reporter._id, status: 'todo' },
      ]);
      const resolved = await Issue.create({
        title: 'Resolved report fixture',
        reporter: reporter._id,
        priority: 'critical',
        status: 'resolved',
        resolvedAt: new Date(),
      });
      await Issue.collection.updateOne(
        { _id: resolved._id },
        { $set: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } }
      );
      await Issue.create([
        {
          title: '=1+1, "safe"\nline',
          reporter: reporter._id,
          assignee: reporter._id,
          projectName: 'Ops, "East"\nregion',
        },
        { title: '+SUM(1)', reporter: reporter._id },
        { title: '-SUM(1)', reporter: reporter._id },
        { title: '@SUM(1)', reporter: reporter._id },
      ]);
    });

    it('requires authentication and denies reporters on both report endpoints', async () => {
      const [summaryUnauthenticated, csvUnauthenticated, summaryReporter, csvReporter] = await Promise.all([
        request(app).get('/api/reports/summary'),
        request(app).get('/api/reports/issues.csv'),
        request(app).get('/api/reports/summary').set('Authorization', `Bearer ${reporterToken}`),
        request(app).get('/api/reports/issues.csv').set('Authorization', `Bearer ${reporterToken}`),
      ]);
      expect([
        summaryUnauthenticated.statusCode,
        csvUnauthenticated.statusCode,
        summaryReporter.statusCode,
        csvReporter.statusCode,
      ]).toEqual([401, 401, 403, 403]);
    });

    it('returns the 30-day resolution summary, severity counts, and project completion', async () => {
      const [managerSummary, adminSummary] = await Promise.all([
        request(app).get('/api/reports/summary').set('Authorization', `Bearer ${managerToken}`),
        request(app).get('/api/reports/summary').set('Authorization', `Bearer ${adminToken}`),
      ]);
      expect(managerSummary.statusCode).toBe(200);
      expect(adminSummary.statusCode).toBe(200);
      expect(managerSummary.body.averageResolutionTimeMs).toBeGreaterThan(0);
      expect(managerSummary.body.resolvedIssuesPerDay).toHaveLength(30);
      expect(managerSummary.body.resolvedIssuesPerDay.find((item) =>
        item.date === new Date().toISOString().slice(0, 10)
      ).count).toBeGreaterThanOrEqual(1);
      expect(managerSummary.body.countsBySeverity).toEqual(expect.objectContaining({
        critical: expect.any(Number),
        high: expect.any(Number),
        medium: expect.any(Number),
        low: expect.any(Number),
      }));
      expect(managerSummary.body.projectCompletion).toContainEqual(expect.objectContaining({
        projectId: String(reportProject._id),
        name: 'Reports fixture project',
        totalTasks: 2,
        completedTasks: 1,
        completionPercent: 50,
      }));
    });

    it('exports the requested CSV columns with formula escaping and quoted special cells', async () => {
      const [managerCsv, adminCsv] = await Promise.all([
        request(app).get('/api/reports/issues.csv').set('Authorization', `Bearer ${managerToken}`),
        request(app).get('/api/reports/issues.csv').set('Authorization', `Bearer ${adminToken}`),
      ]);
      const expectedHeader = 'id,title,severity,status,assignee,project,createdAt,resolvedAt';
      expect(managerCsv.statusCode).toBe(200);
      expect(adminCsv.statusCode).toBe(200);
      expect(managerCsv.headers['content-type']).toContain('text/csv');
      expect(managerCsv.headers['content-disposition']).toContain('bugtrack-issues.csv');
      expect(managerCsv.text.split(/\r?\n/, 1)[0]).toBe(expectedHeader);
      expect(managerCsv.text).toContain("\"'=1+1, \"\"safe\"\"\nline\"");
      expect(managerCsv.text).toContain("\"Ops, \"\"East\"\"\nregion\"");
      expect(managerCsv.text).toContain("'@Formula User");
      expect(managerCsv.text).toContain("'+SUM(1)");
      expect(managerCsv.text).toContain("'-SUM(1)");
      expect(managerCsv.text).toContain("'@SUM(1)");
    });
  });
});

describe('Issue resolution workflow', () => {
  let reporter;
  let otherReporter;
  let manager;
  let admin;
  let firstDeveloper;
  let secondDeveloper;
  let unassignedDeveloper;
  let reporterToken;
  let otherReporterToken;
  let managerToken;
  let adminToken;
  let firstDeveloperToken;
  let secondDeveloperToken;
  let unassignedDeveloperToken;
  let firstIssueId;
  let reopenedIssueId;
  const createdIssueIds = [];

  beforeAll(async () => {
    const suffix = `workflow_${process.pid}_${Date.now()}`;
    [reporter, otherReporter, manager, admin, firstDeveloper, secondDeveloper, unassignedDeveloper] =
      await Promise.all([
        User.create({ name: 'Workflow reporter', email: `reporter_${suffix}@mail.com`, password: '123456', role: 'reporter' }),
        User.create({ name: 'Other workflow reporter', email: `other_${suffix}@mail.com`, password: '123456', role: 'reporter' }),
        User.create({ name: 'Workflow manager', email: `manager_${suffix}@mail.com`, password: '123456', role: 'manager' }),
        User.create({ name: 'Workflow admin', email: `admin_${suffix}@mail.com`, password: '123456', role: 'admin' }),
        User.create({ name: 'First workflow developer', email: `developer1_${suffix}@mail.com`, password: '123456', role: 'developer' }),
        User.create({ name: 'Second workflow developer', email: `developer2_${suffix}@mail.com`, password: '123456', role: 'developer' }),
        User.create({ name: 'Unassigned workflow developer', email: `developer3_${suffix}@mail.com`, password: '123456', role: 'developer' }),
      ]);
    reporterToken = jwt.sign({ id: reporter._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    otherReporterToken = jwt.sign({ id: otherReporter._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    managerToken = jwt.sign({ id: manager._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    adminToken = jwt.sign({ id: admin._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    firstDeveloperToken = jwt.sign({ id: firstDeveloper._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    secondDeveloperToken = jwt.sign({ id: secondDeveloper._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    unassignedDeveloperToken = jwt.sign({ id: unassignedDeveloper._id }, process.env.JWT_SECRET, { expiresIn: '7d' });

    const created = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({ title: 'Workflow primary issue', description: 'Primary workflow test issue.' });
    expect(created.statusCode).toBe(201);
    firstIssueId = created.body.issue._id;
    createdIssueIds.push(firstIssueId);
  });

  afterAll(async () => {
    const users = [
      reporter,
      otherReporter,
      manager,
      admin,
      firstDeveloper,
      secondDeveloper,
      unassignedDeveloper,
    ].filter(Boolean).map((user) => user._id);
    const links = createdIssueIds.map((id) => `/issues/${id}`);
    await Promise.all([
      Issue.deleteMany({ _id: { $in: createdIssueIds } }),
      Notification.deleteMany({ $or: [{ user: { $in: users } }, { link: { $in: links } }] }),
      User.deleteMany({ _id: { $in: users } }),
    ]);
  });

  it('restricts assignments to managers and admins and notifies the assigned developer', async () => {
    const [unauthorized, reporterAssignment, developerAssignment, managerAssignment] = await Promise.all([
      request(app).put(`/api/issues/${firstIssueId}`).send({ assignee: firstDeveloper._id }),
      request(app).put(`/api/issues/${firstIssueId}`).set('Authorization', `Bearer ${reporterToken}`)
        .send({ assignee: firstDeveloper._id }),
      request(app).put(`/api/issues/${firstIssueId}`).set('Authorization', `Bearer ${firstDeveloperToken}`)
        .send({ assignee: firstDeveloper._id }),
      request(app).put(`/api/issues/${firstIssueId}`).set('Authorization', `Bearer ${managerToken}`)
        .send({ assignee: firstDeveloper._id }),
    ]);
    expect(unauthorized.statusCode).toBe(401);
    expect(reporterAssignment.statusCode).toBe(403);
    expect(developerAssignment.statusCode).toBe(403);
    expect(managerAssignment.statusCode).toBe(200);
    expect(managerAssignment.body.issue.assignee).toBe(String(firstDeveloper._id));

    const developerNotifications = await request(app).get('/api/notifications')
      .set('Authorization', `Bearer ${firstDeveloperToken}`);
    expect(developerNotifications.body.notifications).toContainEqual(expect.objectContaining({
      type: 'issue-assigned',
      link: `/issues/${firstIssueId}`,
    }));

    const reassigned = await request(app).put(`/api/issues/${firstIssueId}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ assignee: secondDeveloper._id });
    const wrongTarget = await request(app).put(`/api/issues/${firstIssueId}`)
      .set('Authorization', `Bearer ${managerToken}`).send({ assignee: reporter._id });
    expect(reassigned.statusCode).toBe(200);
    expect(reassigned.body.issue.assignee).toBe(String(secondDeveloper._id));
    expect(wrongTarget.statusCode).toBe(400);

    const auditIssue = await Issue.findById(firstIssueId);
    expect(auditIssue.activity.filter((entry) => entry.type === 'assigned')).toHaveLength(2);
    const reassignmentNotification = await request(app).get('/api/notifications')
      .set('Authorization', `Bearer ${secondDeveloperToken}`);
    expect(reassignmentNotification.body.notifications).toContainEqual(expect.objectContaining({
      type: 'issue-assigned',
      link: `/issues/${firstIssueId}`,
    }));
  });

  it('allows only the assigned developer to progress and resolve with fix notes', async () => {
    const [unassigned, previousAssignee, reporterNotes] = await Promise.all([
      request(app).put(`/api/issues/${firstIssueId}`).set('Authorization', `Bearer ${unassignedDeveloperToken}`)
        .send({ status: 'in-progress' }),
      request(app).put(`/api/issues/${firstIssueId}`).set('Authorization', `Bearer ${firstDeveloperToken}`)
        .send({ status: 'in-progress' }),
      request(app).put(`/api/issues/${firstIssueId}`).set('Authorization', `Bearer ${reporterToken}`)
        .send({ resolutionNotes: 'Reporter cannot author developer notes.' }),
    ]);
    expect(unassigned.statusCode).toBe(403);
    expect(previousAssignee.statusCode).toBe(403);
    expect(reporterNotes.statusCode).toBe(403);

    const started = await request(app).put(`/api/issues/${firstIssueId}`)
      .set('Authorization', `Bearer ${secondDeveloperToken}`).send({ status: 'in-progress' });
    expect(started.statusCode).toBe(200);
    const resolved = await request(app).put(`/api/issues/${firstIssueId}`)
      .set('Authorization', `Bearer ${secondDeveloperToken}`)
      .send({ status: 'resolved', resolutionNotes: 'Fixed the payment timeout and added regression coverage.' });
    expect(resolved.statusCode).toBe(200);
    expect(resolved.body.issue).toMatchObject({
      status: 'resolved',
      resolutionNotes: 'Fixed the payment timeout and added regression coverage.',
    });

    const details = await request(app).get(`/api/issues/${firstIssueId}`)
      .set('Authorization', `Bearer ${reporterToken}`);
    expect(details.body.issue.assignee).toMatchObject({
      _id: String(secondDeveloper._id),
      name: secondDeveloper.name,
    });
    expect(details.body.issue.resolutionNotes).toBe(resolved.body.issue.resolutionNotes);
    expect(details.body.issue.activity).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'assigned', from: null, to: String(firstDeveloper._id) }),
      expect.objectContaining({ type: 'assigned', to: String(secondDeveloper._id) }),
      expect.objectContaining({ type: 'status-changed', from: 'open', to: 'in-progress' }),
      expect.objectContaining({ type: 'resolved', from: 'in-progress', to: 'resolved' }),
    ]));

    const dashboard = await request(app).get('/api/issues/stats')
      .set('Authorization', `Bearer ${reporterToken}`);
    const developerMetrics = dashboard.body.teamProductivity.find((item) =>
      item.userId === String(secondDeveloper._id)
    );
    expect(developerMetrics).toMatchObject({ assigned: 1, resolved: 1, active: 0 });
  });

  it('lets the issue reporter verify a fix or reopen a resolved issue', async () => {
    const developerCannotVerify = await request(app).put(`/api/issues/${firstIssueId}`)
      .set('Authorization', `Bearer ${secondDeveloperToken}`).send({ status: 'closed' });
    const otherReporterCannotVerify = await request(app).put(`/api/issues/${firstIssueId}`)
      .set('Authorization', `Bearer ${otherReporterToken}`).send({ status: 'closed' });
    expect(developerCannotVerify.statusCode).toBe(403);
    expect(otherReporterCannotVerify.statusCode).toBe(403);

    const verified = await request(app).put(`/api/issues/${firstIssueId}`)
      .set('Authorization', `Bearer ${reporterToken}`).send({ status: 'closed' });
    expect(verified.statusCode).toBe(200);
    expect(verified.body.issue.status).toBe('closed');

    const created = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${reporterToken}`)
      .send({ title: 'Workflow reopen issue' });
    expect(created.statusCode).toBe(201);
    reopenedIssueId = created.body.issue._id;
    createdIssueIds.push(reopenedIssueId);

    const assigned = await request(app).put(`/api/issues/${reopenedIssueId}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ assignee: firstDeveloper._id });
    const started = await request(app).put(`/api/issues/${reopenedIssueId}`)
      .set('Authorization', `Bearer ${firstDeveloperToken}`).send({ status: 'in-progress' });
    const resolved = await request(app).put(`/api/issues/${reopenedIssueId}`)
      .set('Authorization', `Bearer ${firstDeveloperToken}`)
      .send({ status: 'resolved', resolutionNotes: 'Restarted the worker and fixed its retry handling.' });
    expect([assigned.statusCode, started.statusCode, resolved.statusCode]).toEqual([200, 200, 200]);

    const reopened = await request(app).put(`/api/issues/${reopenedIssueId}`)
      .set('Authorization', `Bearer ${reporterToken}`).send({ status: 'open' });
    expect(reopened.statusCode).toBe(200);
    expect(reopened.body.issue).toMatchObject({ status: 'open', resolvedAt: null });
    expect(reopened.body.issue.activity).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'status-changed', from: 'resolved', to: 'open' }),
    ]));

    const dashboard = await request(app).get('/api/issues/stats')
      .set('Authorization', `Bearer ${reporterToken}`);
    const developerMetrics = dashboard.body.teamProductivity.find((item) =>
      item.userId === String(firstDeveloper._id)
    );
    expect(developerMetrics).toMatchObject({ assigned: 1, resolved: 0, active: 1 });
  });
});

describe('Security middleware', () => {
  it('sets security headers and only allows the configured client origin', async () => {
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const allowed = await request(app).get('/api/health').set('Origin', clientUrl);
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers['x-content-type-options']).toBe('nosniff');
    expect(allowed.headers['access-control-allow-origin']).toBe(clientUrl);

    const denied = await request(app).get('/api/health').set('Origin', 'https://untrusted.example');
    expect(denied.statusCode).toBe(200);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('limits login and registration to 20 requests per 15 minutes', async () => {
    for (let index = 0; index < 18; index += 1) {
      const login = await request(app).post('/api/auth/login')
        .send({ email: `rate-limit-missing-${index}@mail.com`, password: '123456' });
      expect(login.statusCode).toBe(401);
    }
    const blockedLogin = await request(app).post('/api/auth/login')
      .send({ email: 'rate-limit-blocked@mail.com', password: '123456' });
    expect(blockedLogin.statusCode).toBe(429);

    for (let index = 0; index < 13; index += 1) {
      const registration = await request(app).post('/api/auth/register')
        .send({
          name: 'Rate limit test',
          email: `rate-limit-${Date.now()}-${index}@mail.com`,
          password: '123456',
        });
      expect(registration.statusCode).toBe(201);
    }
    const blockedRegistration = await request(app).post('/api/auth/register')
      .send({
        name: 'Rate limit blocked',
        email: `rate-limit-blocked-${Date.now()}@mail.com`,
        password: '123456',
      });
    expect(blockedRegistration.statusCode).toBe(429);
  });
});