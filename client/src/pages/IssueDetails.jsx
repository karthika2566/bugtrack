import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { errMsg } from '../api';
import AppShell from '../components/AppShell';
import { useAuth } from '../context/AuthContext';

const PRIORITIES = ['critical', 'high', 'medium', 'low'];
const NEXT = {
  open: ['in-progress'],
  'in-progress': ['open', 'in-review', 'resolved'],
  'in-review': ['in-progress', 'resolved'],
  resolved: ['in-progress', 'closed', 'open'],
  closed: ['resolved'],
  done: ['open'],
};
const label = (value) => value === 'done' ? 'Resolved'
  : value?.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
const dateLabel = (value) => value ? new Date(value).toLocaleString() : 'Not set';
const toInputDate = (value) => value ? new Date(value).toISOString().slice(0, 10) : '';

function activityMessage(activity) {
  const actor = activity.actor?.name || 'Someone';
  if (activity.type === 'created') return `${actor} created this issue`;
  if (activity.type === 'status-changed' || activity.type === 'resolved') {
    return `${actor} changed status from ${label(activity.from)} to ${label(activity.to)}`;
  }
  if (activity.type === 'assigned') return `${actor} updated the assignee`;
  if (activity.type === 'commented') return `${actor} added a comment`;
  if (activity.type === 'attachment-added') return `${actor} attached ${activity.to || 'a file'}`;
  if (activity.type === 'due-date-changed') {
    return `${actor} changed the due date to ${activity.to ? dateLabel(activity.to) : 'no due date'}`;
  }
  return `${actor} updated ${activity.to || 'issue details'}`;
}

export default function IssueDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isStaff = ['admin', 'manager', 'developer'].includes(user.role);
  const canAssignIssues = ['admin', 'manager'].includes(user.role);
  const [issue, setIssue] = useState(null);
  const [loadedId, setLoadedId] = useState(null);
  const [developers, setDevelopers] = useState([]);
  const [editForm, setEditForm] = useState(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [postmortemDraft, setPostmortemDraft] = useState('');
  const [postmortemIssueId, setPostmortemIssueId] = useState(null);
  const [generatingPostmortem, setGeneratingPostmortem] = useState(false);
  const [resolutionNotesDraft, setResolutionNotesDraft] = useState('');
  const loading = loadedId !== id;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/issues/${id}`);
      setIssue(data.issue);
      setLoadedId(id);
      setError('');
    } catch (e) {
      setIssue(null);
      setLoadedId(id);
      setError(errMsg(e));
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    api.get(`/issues/${id}`)
      .then(({ data }) => {
        if (!active) return;
        setIssue(data.issue);
        setLoadedId(id);
        setError('');
      })
      .catch((e) => {
        if (!active) return;
        setIssue(null);
        setLoadedId(id);
        setError(errMsg(e));
      });
    return () => { active = false; };
  }, [id]);
  useEffect(() => {
    if (!canAssignIssues) return;
    api.get('/users/assignable')
      .then(({ data }) => setDevelopers(data.users))
      .catch((e) => setError(errMsg(e)));
  }, [canAssignIssues]);

  const canEdit = issue && (issue.reporter?._id === user.id || isStaff);
  const canDelete = issue && (issue.reporter?._id === user.id || ['admin', 'manager'].includes(user.role));
  const isAssignedDeveloper = user.role === 'developer' && issue?.assignee?._id === user.id;
  const canChangeStatus = canAssignIssues || isAssignedDeveloper;
  const canVerifyResolution = user.role === 'reporter'
    && issue?.reporter?._id === user.id
    && issue.status === 'resolved';
  const canAddResolutionNotes = isAssignedDeveloper
    && ['in-progress', 'in-review'].includes(issue?.status);
  const activities = useMemo(
    () => [...(issue?.activity || [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    [issue]
  );

  const beginEdit = () => setEditForm({
    title: issue.title,
    description: issue.description || '',
    projectName: issue.projectName || '',
    priority: issue.priority,
    dueDate: toInputDate(issue.dueDate),
  });

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api.put(`/issues/${id}`, { ...editForm, dueDate: editForm.dueDate || null });
      setEditForm(null);
      await load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const update = async (body) => {
    setSaving(true);
    try {
      await api.put(`/issues/${id}`, body);
      await load();
      return true;
    } catch (e) {
      setError(errMsg(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const submitResolution = async (event) => {
    event.preventDefault();
    if (!resolutionNotesDraft.trim()) {
      setError('Add resolution notes describing the fix before resolving this issue.');
      return;
    }
    if (await update({ status: 'resolved', resolutionNotes: resolutionNotesDraft.trim() })) {
      setResolutionNotesDraft('');
    }
  };

  const addComment = async (event) => {
    event.preventDefault();
    if (!comment.trim()) return;
    setSaving(true);
    try {
      await api.post(`/issues/${id}/comments`, { body: comment.trim() });
      setComment('');
      await load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const upload = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if ((issue.attachments?.length || 0) + files.length > 5) {
      setError('An issue can have at most 5 attachments.');
      return;
    }
    if (files.some((file) => file.size > 5 * 1024 * 1024)) {
      setError('Each attachment must be 5 MB or smaller.');
      return;
    }
    setSaving(true);
    try {
      for (const file of files) {
        await api.post(`/issues/${id}/attachments`, file, {
          headers: { 'Content-Type': 'application/octet-stream' },
          params: { filename: file.name },
        });
      }
      await load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const download = async (attachment) => {
    try {
      const { data } = await api.get(`/issues/${id}/attachments/${attachment._id}`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = attachment.filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this issue? This cannot be undone.')) return;
    try {
      await api.delete(`/issues/${id}`);
      navigate('/');
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const generatePostmortem = async () => {
    setGeneratingPostmortem(true);
    try {
      const { data } = await api.post(`/assist/postmortem/${id}`);
      setPostmortemDraft(data.postmortem);
      setPostmortemIssueId(id);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setGeneratingPostmortem(false);
    }
  };

  return (
    <AppShell searchValue="" onSearchChange={() => {}}>
      <div className="detail-page">
        <Link className="detail-back" to="/">← Back to all issues</Link>
        {error && <div className="notice notice-error" role="alert">
          <span>{error}</span><button className="button-secondary" onClick={load}>Retry</button>
        </div>}
        {loading && <section className="dashboard-loading" aria-label="Loading issue" aria-busy="true">
          <div className="skeleton skeleton-heading" /><div className="skeleton" />
        </section>}
        {!loading && !issue && <section className="empty-state"><strong>Issue unavailable</strong>
          <span>It may have been deleted, or you may not have access.</span>
        </section>}
        {issue && (
          <>
            <header className="detail-hero">
              <div>
                <span className="eyebrow">{issue.issueKey || `ISSUE-${issue._id.slice(-6)}`} · {issue.projectName || 'No project'}</span>
                {editForm ? (
                  <form className="detail-edit-form" onSubmit={save}>
                    <label>Title<input maxLength={120} required value={editForm.title}
                      onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} /></label>
                    <label>Description<textarea value={editForm.description}
                      onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} /></label>
                    <div className="detail-edit-grid">
                      <label>Project<input maxLength={80} value={editForm.projectName}
                        onChange={(e) => setEditForm({ ...editForm, projectName: e.target.value })} /></label>
                      <label>Priority<select value={editForm.priority}
                        onChange={(e) => setEditForm({ ...editForm, priority: e.target.value })}>
                        {PRIORITIES.map((priority) => <option key={priority} value={priority}>{label(priority)}</option>)}
                      </select></label>
                      <label>Due date<input type="date" value={editForm.dueDate}
                        onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })} /></label>
                    </div>
                    <div className="actions">
                      <button className="button-primary" disabled={saving}>Save changes</button>
                      <button className="button-secondary" type="button" onClick={() => setEditForm(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <h1>{issue.title}</h1>
                    <p className="detail-description">{issue.description || 'No description provided.'}</p>
                  </>
                )}
              </div>
              <div className="detail-header-actions">
                <span className={`badge p-${issue.priority}`}>{label(issue.priority)}</span>
                <button className="button-secondary" disabled={generatingPostmortem} onClick={generatePostmortem}>
                  {generatingPostmortem ? 'Generating...' : 'Generate postmortem'}
                </button>
                {canEdit && !editForm && <button className="button-secondary" onClick={beginEdit}>Edit issue</button>}
                {canDelete && <button className="button-danger" onClick={remove}>Delete</button>}
              </div>
            </header>

            {postmortemIssueId === issue._id && (
              <section className="detail-panel postmortem-panel">
                <div className="detail-section-heading">
                  <div><span className="eyebrow">RULE-BASED DRAFT</span><h2>Postmortem</h2></div>
                </div>
                <p className="detail-muted">Generated from issue details and the audit trail; review before sharing.</p>
                <pre className="postmortem-draft">{postmortemDraft}</pre>
              </section>
            )}

            <div className="detail-layout">
              <div className="detail-main">
                <section className="detail-panel">
                  <div className="detail-section-heading"><div><span className="eyebrow">COLLABORATION</span>
                    <h2>Discussion <span>{issue.comments.length}</span></h2></div></div>
                  <div className="detail-comments">
                    {issue.comments.length ? issue.comments.map((item) => (
                      <article className="detail-comment" key={item._id}>
                        <div className="detail-comment-heading"><strong>{item.author?.name || 'Unknown user'}</strong>
                          <time>{dateLabel(item.createdAt)}</time></div>
                        <p>{item.body}</p>
                      </article>
                    )) : <p className="detail-muted">No comments yet. Start the conversation.</p>}
                  </div>
                  <form className="detail-comment-form" onSubmit={addComment}>
                    <textarea aria-label="Write a comment" placeholder="Share an update or ask a question..."
                      maxLength={2000} required value={comment} onChange={(e) => setComment(e.target.value)} />
                    <button className="button-primary" disabled={saving}>Post comment</button>
                  </form>
                </section>

                <section className="detail-panel">
                  <div className="detail-section-heading"><div><span className="eyebrow">FILES</span>
                    <h2>Attachments <span>{issue.attachments.length}/5</span></h2></div>
                    {issue.attachments.length < 5 && <label className="button-secondary detail-upload">
                      Add file<input type="file" accept="image/jpeg,image/png,image/gif,image/webp,application/pdf"
                        multiple hidden disabled={saving} onChange={upload} />
                    </label>}
                  </div>
                  <p className="detail-muted">Screenshots, images, and PDFs up to 5 MB each.</p>
                  {issue.attachments.length > 0 && <ul className="attachment-list">
                    {issue.attachments.map((file) => <li key={file._id}>
                      <span className="attachment-icon">{file.contentType === 'application/pdf' ? 'PDF' : 'IMG'}</span>
                      <span className="attachment-copy"><strong>{file.filename}</strong>
                        <small>{(file.size / 1024).toFixed(0)} KB · {dateLabel(file.createdAt)}</small></span>
                      <button className="button-secondary" onClick={() => download(file)}>Download</button>
                    </li>)}
                  </ul>}
                </section>

                <section className="detail-panel">
                  <div className="detail-section-heading"><div><span className="eyebrow">WORKFLOW AUDIT</span>
                    <h2>Status history & assignments</h2></div></div>
                  <ol className="detail-timeline">
                    {activities.map((item) => <li key={item._id}>
                      <span className={`activity-marker activity-${item.type}`} />
                      <div><p>{activityMessage(item)}</p><time>{dateLabel(item.createdAt)}</time></div>
                    </li>)}
                  </ol>
                </section>
              </div>

              <aside className="detail-sidebar">
                <section className="detail-panel">
                  <div className="detail-section-heading"><div><span className="eyebrow">TRACKING</span>
                    <h2>Issue details</h2></div></div>
                  <dl className="detail-metadata">
                    <div><dt>Status</dt><dd>                    {canChangeStatus ? (
                      <select value={issue.status} disabled={saving}
                        onChange={(e) => update({ status: e.target.value })}>
                        {[issue.status, ...(NEXT[issue.status] || []).filter((status) =>
                          user.role !== 'developer' || status !== 'resolved'
                        )].map((status) =>
                          <option key={status} value={status}>{label(status)}</option>)}
                      </select>
                    ) : <span className={`badge status-${issue.status}`}>{label(issue.status)}</span>}</dd></div>
                    <div><dt>Priority</dt><dd><span className={`badge p-${issue.priority}`}>{label(issue.priority)}</span></dd></div>
                    <div><dt>Category</dt><dd>{label(issue.category || 'general')}</dd></div>
                    <div><dt>Assignee</dt><dd>{canAssignIssues ? (
                      <select value={issue.assignee?._id || ''} disabled={saving}
                        onChange={(e) => update({ assignee: e.target.value })}>
                        <option value="">Unassigned</option>
                        {developers.map((developer) => <option key={developer._id} value={developer._id}>{developer.name}</option>)}
                      </select>
                    ) : issue.assignee?.name || 'Unassigned'}</dd></div>
                    <div><dt>Reporter</dt><dd>{issue.reporter?.name || 'Unknown user'}</dd></div>
                    <div><dt>Project</dt><dd>{issue.projectName || 'No project'}</dd></div>
                    <div><dt>Due date</dt><dd>{issue.dueDate ? new Date(issue.dueDate).toLocaleDateString() : 'No due date'}</dd></div>
                    <div><dt>Created</dt><dd>{dateLabel(issue.createdAt)}</dd></div>
                    <div><dt>Updated</dt><dd>{dateLabel(issue.updatedAt)}</dd></div>
                  </dl>
                  {canVerifyResolution && (
                    <div className="resolution-review-actions">
                      <p>Has the fix resolved the problem?</p>
                      <button className="button-primary" disabled={saving}
                        onClick={() => update({ status: 'closed' })}>Verify resolution</button>
                      <button className="button-secondary" disabled={saving}
                        onClick={() => update({ status: 'open' })}>Problem persists - reopen</button>
                    </div>
                  )}
                </section>
              </aside>
            </div>

            {(issue.resolutionNotes || canAddResolutionNotes) && (
              <section className="detail-panel resolution-notes-panel">
                <div className="detail-section-heading">
                  <div><span className="eyebrow">FIX DETAILS</span><h2>Resolution notes</h2></div>
                </div>
                {issue.resolutionNotes
                  ? <p className="resolution-notes-copy">{issue.resolutionNotes}</p>
                  : <p className="detail-muted">No resolution notes have been added yet.</p>}
                {canAddResolutionNotes && (
                  <form className="resolution-notes-form" onSubmit={submitResolution}>
                    <label htmlFor="resolution-notes-draft">Describe the fix before resolving this issue</label>
                    <textarea id="resolution-notes-draft" maxLength={5000} required
                      placeholder="What changed, and how was the issue fixed?"
                      value={resolutionNotesDraft}
                      onChange={(event) => setResolutionNotesDraft(event.target.value)} />
                    <button className="button-primary" disabled={saving}>Resolve issue</button>
                  </form>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
