import { useEffect, useState, useCallback } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';

const STATUSES = ['open', 'in-progress', 'in-review', 'done'];
const PRIORITIES = ['low', 'medium', 'high', 'critical'];
const NEXT = {
  open: ['in-progress'],
  'in-progress': ['open', 'in-review'],
  'in-review': ['in-progress', 'done'],
  done: ['open'],
};

export default function Issues() {
  const { user, logout } = useAuth();
  const isStaff = ['admin', 'developer'].includes(user.role);

  const [issues, setIssues] = useState([]);
  const [stats, setStats] = useState(null);
  const [devs, setDevs] = useState([]);
  const [filters, setFilters] = useState({ status: '', priority: '', search: '' });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [form, setForm] = useState({ title: '', description: '', priority: 'medium' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const active = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      const [list, st] = await Promise.all([
        api.get('/issues', { params: { page, limit: 6, ...active } }),
        api.get('/issues/stats'),
      ]);
      setIssues(list.data.issues);
      setPages(list.data.pages || 1);
      setStats(st.data);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (isStaff) {
      api.get('/users/assignable').then((r) => setDevs(r.data.users)).catch(() => {});
    }
  }, [isStaff]);

  const act = async (fn) => {
    try { await fn(); await load(); setError(''); } catch (e) { setError(errMsg(e)); }
  };

  const create = (e) => {
    e.preventDefault();
    act(async () => {
      await api.post('/issues', form);
      setForm({ title: '', description: '', priority: 'medium' });
      setPage(1);
    });
  };

  const update = (id, body) => act(() => api.put(`/issues/${id}`, body));
  const remove = (id) => {
    if (window.confirm('Delete this issue?')) act(() => api.delete(`/issues/${id}`));
  };
  const setFilter = (e) => {
    setPage(1);
    setFilters({ ...filters, [e.target.name]: e.target.value });
  };

  return (
    <div className="container">
      <header>
        <h1>🐞 BugTrack</h1>
        <div>
          <span className="who">{user.name} <em>({user.role})</em></span>
          <button className="ghost" onClick={logout}>Logout</button>
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      {stats && (
        <section className="stats">
          <div className="stat"><b>{stats.total}</b><span>Total</span></div>
          {STATUSES.map((s) => (
            <div className="stat" key={s}><b>{stats.byStatus[s] || 0}</b><span>{s}</span></div>
          ))}
          <div className="stat crit"><b>{stats.byPriority.critical || 0}</b><span>critical</span></div>
        </section>
      )}

      <section className="card">
        <h3>Report a new issue</h3>
        <form onSubmit={create} className="issue-form">
          <input placeholder="Title" maxLength={120} value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <textarea placeholder="Describe the problem" value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
            {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
          </select>
          <button>Add issue</button>
        </form>
      </section>

      <section className="filters">
        <input name="search" placeholder="Search by title..." value={filters.search} onChange={setFilter} />
        <select name="status" value={filters.status} onChange={setFilter}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select name="priority" value={filters.priority} onChange={setFilter}>
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
        </select>
      </section>

      {loading && <p>Loading...</p>}
      {!loading && issues.length === 0 && <p className="empty">No issues found.</p>}

      <section className="list">
        {issues.map((i) => {
          const canDelete = i.reporter?._id === user.id || user.role === 'admin';
          return (
            <article className="card issue" key={i._id}>
              <div className="issue-top">
                <h4>{i.title}</h4>
                <span className={`badge p-${i.priority}`}>{i.priority}</span>
              </div>
              {i.description && <p className="desc">{i.description}</p>}
              <p className="meta">
                Reported by {i.reporter?.name || 'unknown'} · {new Date(i.createdAt).toLocaleDateString()}
              </p>
              <div className="actions">
                {isStaff ? (
                  <>
                    <label>Status
                      <select value={i.status} onChange={(e) => update(i._id, { status: e.target.value })}>
                        <option value={i.status}>{i.status}</option>
                        {NEXT[i.status].map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </label>
                    <label>Assignee
                      <select value={i.assignee?._id || ''} onChange={(e) => update(i._id, { assignee: e.target.value })}>
                        <option value="">Unassigned</option>
                        {devs.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                      </select>
                    </label>
                  </>
                ) : (
                  <>
                    <span className="badge">{i.status}</span>
                    <span className="meta">Assignee: {i.assignee?.name || 'none'}</span>
                  </>
                )}
                {canDelete && <button className="danger" onClick={() => remove(i._id)}>Delete</button>}
              </div>
            </article>
          );
        })}
      </section>

      {pages > 1 && (
        <div className="pager">
          <button className="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button>
          <span>Page {page} of {pages}</span>
          <button className="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}