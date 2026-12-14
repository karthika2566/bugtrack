import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import Dashboard from './Dashboard';
import AppShell from '../components/AppShell';

const STATUSES = ['open', 'in-progress', 'in-review', 'resolved', 'closed'];
const PRIORITIES = ['low', 'medium', 'high', 'critical'];
const CATEGORIES = ['general', 'reliability', 'data-integrity', 'payments', 'user-interface'];
const categoryLabel = (category) => category.split('-').map((part) =>
  part[0].toUpperCase() + part.slice(1)
).join(' ');
const REFRESH_INTERVAL = 15000;
const NEXT = {
  open: ['in-progress'],
  'in-progress': ['open', 'in-review', 'resolved'],
  'in-review': ['in-progress', 'resolved'],
  resolved: ['in-progress', 'closed', 'open'],
  closed: ['resolved'],
  done: ['open'],
};
const statusLabel = (status) => status === 'done' ? 'Resolved'
  : status.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');

export default function Issues() {
  const { user } = useAuth();
  const isStaff = ['admin', 'manager', 'developer'].includes(user.role);
  const canAssignIssues = ['admin', 'manager'].includes(user.role);

  const [issues, setIssues] = useState([]);
  const [stats, setStats] = useState(null);
  const [devs, setDevs] = useState([]);
  const [filters, setFilters] = useState({
    status: '', priority: '', search: '', project: '', assignee: '', sortBy: 'createdAt', sortOrder: 'desc',
  });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [frequencyPeriod, setFrequencyPeriod] = useState('daily');
  const [form, setForm] = useState({
    title: '', description: '', priority: 'medium', category: 'general', projectName: '', dueDate: '',
  });
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionNote, setSuggestionNote] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({ title: '', description: '', priority: 'medium', projectName: '' });
  const [commentDrafts, setCommentDrafts] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    try {
      const active = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      const [list, st] = await Promise.all([
        api.get('/issues', { params: { page, limit: 6, ...active } }),
        api.get('/issues/stats', { params: { period: frequencyPeriod } }),
      ]);
      setIssues(list.data.issues);
      setPages(list.data.pages || 1);
      setStats(st.data);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      if (!background) setLoading(false);
    }
  }, [filters, frequencyPeriod, page]);

  useEffect(() => {
    load();
    const interval = setInterval(() => load(true), REFRESH_INTERVAL);
    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (canAssignIssues) {
      api.get('/users/assignable').then((r) => setDevs(r.data.users)).catch(() => {});
    }
  }, [canAssignIssues]);

  const act = async (fn) => {
    try {
      await fn();
      setError('');
      await load();
      return true;
    } catch (e) {
      setError(errMsg(e));
      return false;
    }
  };

  const create = (e) => {
    e.preventDefault();
    act(async () => {
      await api.post('/issues', { ...form, dueDate: form.dueDate || null });
      setForm({ title: '', description: '', priority: 'medium', category: 'general', projectName: '', dueDate: '' });
      setSuggestionNote('');
      setPage(1);
    });
  };

  const suggestIssue = async () => {
    setSuggesting(true);
    setSuggestionNote('');
    try {
      const { data } = await api.post('/assist/suggest', {
        title: form.title,
        description: form.description,
      });
      setForm((current) => ({ ...current, priority: data.severity, category: data.category }));
      setSuggestionNote(`Rule-based suggestion applied: ${data.severity} · ${categoryLabel(data.category)}.`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSuggesting(false);
    }
  };

  const update = (id, body) => act(() => api.put(`/issues/${id}`, body));
  const startEdit = (issue) => {
    setEditingId(issue._id);
    setEditForm({
      title: issue.title,
      description: issue.description || '',
      priority: issue.priority,
      projectName: issue.projectName || '',
      dueDate: issue.dueDate || '',
    });
  };
  const saveEdit = async (e, id) => {
    e.preventDefault();
    if (await act(() => api.put(`/issues/${id}`, editForm))) setEditingId(null);
  };
  const addComment = (e, id) => {
    e.preventDefault();
    const body = (commentDrafts[id] || '').trim();
    if (!body) return;
    act(async () => {
      await api.post(`/issues/${id}/comments`, { body });
      setCommentDrafts((drafts) => ({ ...drafts, [id]: '' }));
    });
  };
  const remove = (id) => {
    if (window.confirm('Delete this issue?')) act(() => api.delete(`/issues/${id}`));
  };
  const setFilter = (e) => {
    setPage(1);
    setFilters({ ...filters, [e.target.name]: e.target.value });
  };
  const setSearch = (search) => {
    setPage(1);
    setFilters((current) => ({ ...current, search }));
  };
  const selectPriority = (priority) => {
    setPage(1);
    setFilters((current) => ({
      ...current,
      priority: current.priority === priority ? '' : priority,
    }));
    document.getElementById('issue-list')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <AppShell
      searchValue={filters.search}
      onSearchChange={setSearch}
      overdueCount={stats?.sla.overdueCount || 0}
    >
      <div className="page-stack">
        {error && (
          <div className="notice notice-error" role="alert">
            <span>{error}</span>
            <button className="button-secondary" onClick={() => load()}>Retry</button>
          </div>
        )}

        {stats ? (
          <Dashboard
            stats={stats}
            selectedPriority={filters.priority}
            onPrioritySelect={selectPriority}
            frequencyPeriod={frequencyPeriod}
            onFrequencyPeriodChange={setFrequencyPeriod}
          />
        ) : loading ? (
          <section className="dashboard-loading" aria-label="Loading dashboard" aria-busy="true">
            <div className="skeleton skeleton-heading" />
            <div className="skeleton-metrics">{[1, 2, 3, 4].map((item) => <div className="skeleton" key={item} />)}</div>
            <div className="skeleton-panels"><div className="skeleton" /><div className="skeleton" /></div>
          </section>
        ) : (
          <section className="empty-state">
            <strong>Dashboard unavailable</strong>
            <span>We couldn’t load your project metrics. Try again in a moment.</span>
            <button className="button-secondary" onClick={() => load()}>Retry dashboard</button>
          </section>
        )}

        <section className="create-issue-panel" id="report-issue">
          <div className="section-heading">
            <div>
              <span className="eyebrow">ISSUE INTAKE</span>
              <h2>Report an issue</h2>
              <p>Give the team the details they need to investigate.</p>
            </div>
            <span className="section-icon">＋</span>
          </div>
          <form onSubmit={create} className="issue-form">
            <label>
              Issue title
              <input placeholder="e.g. Checkout returns a 500 error" maxLength={120} value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            </label>
            <label>
              Project
              <input placeholder="Project name (optional)" maxLength={80} value={form.projectName}
                onChange={(e) => setForm({ ...form, projectName: e.target.value })} />
            </label>
            <label>
              Description
              <textarea placeholder="What happened? Include steps to reproduce if possible."
                value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>
            <div className="assist-suggest-row">
              <span>Rule-based suggestions only · no external AI</span>
              <button className="button-secondary" type="button" disabled={!form.title.trim() || suggesting}
                onClick={suggestIssue}>
                {suggesting ? 'Suggesting...' : 'Suggest priority & category'}
              </button>
            </div>
            {suggestionNote && <p className="assist-suggestion-note" role="status">{suggestionNote}</p>}
            <div className="form-footer">
              <label>
                Due date
                <input type="date" value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
              </label>
              <label>
                Priority
                <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                  {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                </select>
              </label>
              <label>
                Category
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>{categoryLabel(category)}</option>
                  ))}
                </select>
              </label>
              <button className="button-primary" type="submit">Create issue <span>↗</span></button>
            </div>
          </form>
        </section>

        <section className="issue-section" id="issue-list">
          <div className="issue-list-heading">
            <div>
              <span className="eyebrow">TRIAGE QUEUE</span>
              <h2>Issues</h2>
              <p>Filter, assign, and track work across your team.</p>
            </div>
            {loading && <span className="refresh-indicator"><i /> Refreshing</span>}
          </div>
          <div className="filters">
            <label>
              Status
              <select name="status" value={filters.status} onChange={setFilter}>
                <option value="">All statuses</option>
                {STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label>
              Priority
              <select name="priority" value={filters.priority} onChange={setFilter}>
                <option value="">All priorities</option>
                {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
            <label>
              Project
              <input name="project" placeholder="Any project" value={filters.project} onChange={setFilter} />
            </label>
            {canAssignIssues && (
              <label>
                Assignee
                <select name="assignee" value={filters.assignee} onChange={setFilter}>
                  <option value="">Anyone</option>
                  <option value="unassigned">Unassigned</option>
                  {devs.map((dev) => <option key={dev._id} value={dev._id}>{dev.name}</option>)}
                </select>
              </label>
            )}
            <label>
              Sort by
              <select name="sortBy" value={filters.sortBy} onChange={setFilter}>
                <option value="createdAt">Created date</option>
                <option value="updatedAt">Recently updated</option>
                <option value="title">Title</option>
                <option value="priority">Priority</option>
                <option value="status">Status</option>
                <option value="dueDate">Due date</option>
              </select>
            </label>
            <label>
              Order
              <select name="sortOrder" value={filters.sortOrder} onChange={setFilter}>
                <option value="desc">Newest first</option>
                <option value="asc">Oldest first</option>
              </select>
            </label>
          </div>

          {!loading && issues.length === 0 && (
            <div className="empty-state">
              <span className="empty-state-icon">⌕</span>
              <strong>{filters.search || filters.status || filters.priority ? 'No matching issues' : 'Your queue is clear'}</strong>
              <span>{filters.search || filters.status || filters.priority
                ? 'Try adjusting your search or filters.'
                : 'Newly reported issues will appear here.'}</span>
            </div>
          )}

          <section className="issue-list">
            {issues.map((i) => {
              const canDelete = i.reporter?._id === user.id || ['admin', 'manager'].includes(user.role);
              const canEdit = i.reporter?._id === user.id || isStaff;
              const canChangeStatus = canAssignIssues
                || (user.role === 'developer' && i.assignee?._id === user.id);
              const statusTransitions = (NEXT[i.status] || []).filter((status) =>
                user.role !== 'developer' || status !== 'resolved'
              );
              const isEditing = editingId === i._id;
              return (
                <article className="issue-card" key={i._id}>
                  <div className="issue-top">
                    <div className="issue-title-group">
                      <span className={`priority-dot priority-dot-${i.priority}`} />
                      <h3><Link to={`/issues/${i._id}`}>{i.title}</Link></h3>
                    </div>
                    <span className={`badge p-${i.priority}`}>{i.priority}</span>
                  </div>
                  <p className="issue-key">{i.issueKey || i._id}</p>
                  {isEditing ? (
                    <form className="edit-form" onSubmit={(e) => saveEdit(e, i._id)}>
                      <input aria-label="Issue title" maxLength={120} required value={editForm.title}
                        onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} />
                      <input aria-label="Project name" maxLength={80} placeholder="Project name"
                        value={editForm.projectName}
                        onChange={(e) => setEditForm({ ...editForm, projectName: e.target.value })} />
                      <textarea aria-label="Issue description" value={editForm.description}
                        onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
                      <input aria-label="Due date" type="date"
                        value={editForm.dueDate ? editForm.dueDate.slice(0, 10) : ''}
                        onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value || null })} />
                      <select aria-label="Issue priority" value={editForm.priority}
                        onChange={(e) => setEditForm({ ...editForm, priority: e.target.value })}>
                        {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                      </select>
                      <div className="actions">
                        <button className="button-primary" type="submit">Save changes</button>
                        <button className="button-secondary" type="button" onClick={() => setEditingId(null)}>Cancel</button>
                      </div>
                    </form>
                  ) : i.description ? <p className="desc">{i.description}</p> : null}
                  <p className="issue-meta">
                    <span>Reported by {i.reporter?.name || 'unknown'}</span>
                    <span>{i.projectName || 'No project'}</span>
                    <span>{new Date(i.createdAt).toLocaleDateString()}</span>
                  </p>
                  <div className="actions">
                    {canChangeStatus ? (
                      <label>Status
                        <select value={i.status} onChange={(e) => update(i._id, { status: e.target.value })}>
                          <option value={i.status}>{statusLabel(i.status)}</option>
                          {statusTransitions.map((status) => (
                            <option key={status} value={status}>{statusLabel(status)}</option>
                          ))}
                        </select>
                      </label>
                    ) : <span className={`badge status-${i.status}`}>{statusLabel(i.status)}</span>}
                    {canAssignIssues ? (
                      <label>Assignee
                        <select value={i.assignee?._id || ''} onChange={(e) => update(i._id, { assignee: e.target.value })}>
                          <option value="">Unassigned</option>
                          {devs.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                        </select>
                      </label>
                    ) : <span className="issue-assignee">Assignee: {i.assignee?.name || 'none'}</span>}
                    {canEdit && !isEditing && <button className="button-secondary" onClick={() => startEdit(i)}>Edit</button>}
                    {canDelete && <button className="button-danger" onClick={() => remove(i._id)}>Delete</button>}
                  </div>
                  <details className="comments">
                    <summary>Discussion <span>{i.comments?.length || 0}</span></summary>
                    <div className="comment-list">
                      {(i.comments || []).map((comment) => (
                        <div className="comment" key={comment._id}>
                          <p>{comment.body}</p>
                          <span className="meta">
                            {comment.author?.name || 'unknown'} · {new Date(comment.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                    <form className="comment-form" onSubmit={(e) => addComment(e, i._id)}>
                      <textarea aria-label="Add a comment" placeholder="Add to the discussion..."
                        maxLength={2000} required value={commentDrafts[i._id] || ''}
                        onChange={(e) => setCommentDrafts({ ...commentDrafts, [i._id]: e.target.value })} />
                      <button className="button-secondary" type="submit">Comment</button>
                    </form>
                  </details>
                </article>
              );
            })}
          </section>

          {pages > 1 && (
            <div className="pager">
              <button className="button-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page} of {pages}</span>
              <button className="button-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}