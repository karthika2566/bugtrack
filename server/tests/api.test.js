require('dotenv').config();
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../server');
const User = require('../models/User');

jest.setTimeout(30000);

const email = `tester${Date.now()}@mail.com`;
const testDbName = `bugtrack_test_${process.pid}_${Date.now()}`;
let token;
let issueId;

beforeAll(async () => {
  await mongoose.connect(process.env.MONGO_URI, { dbName: testDbName });
  await User.init();
});

afterAll(async () => {
  try {
    await mongoose.connection.dropDatabase();
  } catch (e) {
    // cleanup is best-effort
  }
  await mongoose.disconnect();
});

describe('Auth', () => {
  it('registers a user', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ name: 'Tester', email, password: '123456', role: 'developer' });
    expect(res.statusCode).toBe(201);
    expect(res.body.token).toBeDefined();
    token = res.body.token;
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
  it('creates an issue', async () => {
    const res = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Test bug', description: 'Details', priority: 'high' });
    expect(res.statusCode).toBe(201);
    issueId = res.body.issue._id;
  });
  it('requires a title', async () => {
    const res = await request(app).post('/api/issues')
      .set('Authorization', `Bearer ${token}`).send({ title: '' });
    expect(res.statusCode).toBe(400);
  });
  it('filters and searches issues', async () => {
    const res = await request(app).get('/api/issues?status=open&search=test')
      .set('Authorization', `Bearer ${token}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.issues.length).toBe(1);
  });
  it('lets the reporter edit issue details', async () => {
    const res = await request(app).put(`/api/issues/${issueId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Updated test bug', description: 'Revised details', priority: 'critical' });
    expect(res.statusCode).toBe(200);
    expect(res.body.issue.title).toBe('Updated test bug');
    expect(res.body.issue.description).toBe('Revised details');
    expect(res.body.issue.priority).toBe('critical');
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
    const res = await request(app).get('/api/issues/stats').set('Authorization', `Bearer ${token}`);
    expect(res.statusCode).toBe(200);
    expect(res.body.total).toBe(1);
  });
  it('deletes the issue, then returns 404', async () => {
    const del = await request(app).delete(`/api/issues/${issueId}`).set('Authorization', `Bearer ${token}`);
    expect(del.statusCode).toBe(200);
    const get = await request(app).get(`/api/issues/${issueId}`).set('Authorization', `Bearer ${token}`);
    expect(get.statusCode).toBe(404);
  });
});