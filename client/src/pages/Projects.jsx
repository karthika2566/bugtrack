import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import AppShell from '../components/AppShell';

const COLUMNS = [
  { id: 'todo', label: 'To Do' },
  { id: 'in-progress', label: 'In Progress' },
  { id: 'review', label: 'Review' },
  { id: 'done', label: 'Done' },
];
const PRIORITIES = ['low', 'medium', 'high', 'critical'];
const EMPTY_PROJECT = { name: '', description: '' };
const EMPTY_SPRINT = { name: '', goal: '', startDate: '', endDate: '' };
const EMPTY_TASK = { title: '', priority: 'medium', assignee: '', dueDate: '' };

const dateLabel = (value) => new Date(value).toLocaleDateString(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

function TaskCard({ task, canDelete, onMove, onDelete, onAddSubtask, subtaskDraft, onSubtaskDraftChange }) {
  const [addingSubtask, setAddingSubtask] = useState(false);
  return (
    <article
      className="task-card"
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', task._id);
        event.dataTransfer.effectAllowed = 'move';
      }}
    >
      <div className="task-card-heading">
        <span className={`priority-dot priority-dot-${task.priority}`} />
        <span className="task-priority">{task.priority}</span>
        {canDelete && <button className="task-delete" aria-label={`Delete ${task.title}`} onClick={() => onDelete(task._id)}>×</button>}
      </div>
      <h3>{task.title}</h3>
      {task.description && <p className="task-description">{task.description}</p>}
      {task.dueDate && <span className="task-due">Due {dateLabel(task.dueDate)}</span>}
      <div className="task-card-footer">
        <span className="task-assignee">
          <i>{task.assignee?.name?.slice(0, 1).toUpperCase() || 'U'}</i>
          {task.assignee?.name || 'Unassigned'}
        </span>
        <select aria-label={`Move ${task.title}`} value={task.status} onChange={(event) => onMove(task._id, event.target.value)}>
          {COLUMNS.map((column) => <option key={column.id} value={column.id}>{column.label}</option>)}
        </select>
      </div>
      {task.subtasks?.length > 0 && (
        <div className="subtask-list">
          <span className="subtask-heading">{task.subtasks.filter((subtask) => subtask.status === 'done').length}/{task.subtasks.length} subtasks</span>
          {task.subtasks.map((subtask) => (
            <div className="subtask-row" key={subtask._id}>
              <span className={subtask.status === 'done' ? 'subtask-check subtask-done' : 'subtask-check'} />
              <span>{subtask.title}</span>
              <select aria-label={`Move subtask ${subtask.title}`} value={subtask.status}
                onChange={(event) => onMove(subtask._id, event.target.value)}>
                {COLUMNS.map((column) => <option key={column.id} value={column.id}>{column.label}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}
      {addingSubtask ? (
        <form className="subtask-form" onSubmit={(event) => {
          event.preventDefault();
          if (subtaskDraft.trim()) {
            onAddSubtask(task);
            setAddingSubtask(false);
          }
        }}>
          <input autoFocus aria-label={`Subtask for ${task.title}`} maxLength={160}
            placeholder="Subtask title" value={subtaskDraft}
            onChange={(event) => onSubtaskDraftChange(task._id, event.target.value)} required />
          <button className="project-button project-button-primary" type="submit">Add</button>
          <button className="project-button project-button-quiet" type="button" onClick={() => setAddingSubtask(false)}>Cancel</button>
        </form>
      ) : (
        <button className="add-subtask-button" onClick={() => setAddingSubtask(true)}>＋ Add subtask</button>
      )}
    </article>
  );
}

export default function Projects() {
  const { user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedSprintId, setSelectedSprintId] = useState('all');
  const [sprints, setSprints] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [projectForm, setProjectForm] = useState(EMPTY_PROJECT);
  const [sprintForm, setSprintForm] = useState(EMPTY_SPRINT);
  const [taskForm, setTaskForm] = useState(EMPTY_TASK);
  const [memberEmail, setMemberEmail] = useState('');
  const [subtaskDrafts, setSubtaskDrafts] = useState({});
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [creatingSprint, setCreatingSprint] = useState(false);

  const selectedProject = projects.find((project) => project._id === selectedProjectId) || null;
  const canManageProject = selectedProject
    && (selectedProject.owner?._id === user.id || ['admin', 'manager'].includes(user.role));

  const loadProjects = useCallback(async () => {
    try {
      const response = await api.get('/projects');
      setProjects(response.data.projects);
      setSelectedProjectId((current) =>
        response.data.projects.some((project) => project._id === current)
          ? current
          : response.data.projects[0]?._id || ''
      );
      setError('');
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  useEffect(() => { loadProjects(); }, [loadProjects]);

  const loadBoard = useCallback(async (projectId, sprintId = selectedSprintId, showLoading = false) => {
    if (!projectId) return;
    if (showLoading) setLoadingBoard(true);
    try {
      const params = sprintId && sprintId !== 'all' ? { sprintId } : {};
      const [sprintResponse, taskResponse] = await Promise.all([
        api.get(`/projects/${projectId}/sprints`),
        api.get(`/projects/${projectId}/tasks`, { params }),
      ]);
      setSprints(sprintResponse.data.sprints);
      setTasks(taskResponse.data.tasks);
      setError('');
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setLoadingBoard(false);
    }
  }, [selectedSprintId]);

  useEffect(() => {
    if (selectedProjectId) loadBoard(selectedProjectId);
  }, [selectedProjectId, selectedSprintId, loadBoard]);

  const replaceProject = (project) => {
    setProjects((current) => current.map((item) => item._id === project._id ? project : item));
  };

  const createProject = async (event) => {
    event.preventDefault();
    setCreatingProject(true);
    try {
      const response = await api.post('/projects', projectForm);
      setProjects((current) => [response.data.project, ...current]);
      setSelectedProjectId(response.data.project._id);
      setSelectedSprintId('all');
      setProjectForm(EMPTY_PROJECT);
      setNotice('Project created.');
      setError('');
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setCreatingProject(false);
    }
  };

  const addMember = async (event) => {
    event.preventDefault();
    try {
      const response = await api.post(`/projects/${selectedProjectId}/members`, { email: memberEmail });
      replaceProject(response.data.project);
      setMemberEmail('');
      setNotice('Team member added.');
      setError('');
    } catch (requestError) {
      setError(errMsg(requestError));
    }
  };

  const removeMember = async (memberId) => {
    try {
      const response = await api.delete(`/projects/${selectedProjectId}/members/${memberId}`);
      replaceProject(response.data.project);
      setNotice('Team member removed.');
      await loadBoard(selectedProjectId, selectedSprintId, true);
    } catch (requestError) {
      setError(errMsg(requestError));
    }
  };

  const createSprint = async (event) => {
    event.preventDefault();
    setCreatingSprint(true);
    try {
      const response = await api.post(`/projects/${selectedProjectId}/sprints`, sprintForm);
      setSprintForm(EMPTY_SPRINT);
      setSelectedSprintId(response.data.sprint._id);
      setNotice('Sprint created.');
      setError('');
      await loadBoard(selectedProjectId, response.data.sprint._id, true);
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setCreatingSprint(false);
    }
  };

  const updateSprint = async (sprintId, updates) => {
    try {
      await api.put(`/sprints/${sprintId}`, updates);
      setNotice('Sprint updated.');
      await loadBoard(selectedProjectId, selectedSprintId, true);
    } catch (requestError) {
      setError(errMsg(requestError));
    }
  };

  const createTask = async (event) => {
    event.preventDefault();
    try {
      const body = {
        ...taskForm,
        sprintId: selectedSprintId === 'all' || selectedSprintId === 'backlog'
          ? null
          : selectedSprintId,
        assignee: taskForm.assignee || null,
        dueDate: taskForm.dueDate || null,
      };
      await api.post(`/projects/${selectedProjectId}/tasks`, body);
      setTaskForm(EMPTY_TASK);
      setNotice('Task added to the board.');
      await loadBoard(selectedProjectId, selectedSprintId, true);
    } catch (requestError) {
      setError(errMsg(requestError));
    }
  };

  const createSubtask = async (parentTask) => {
    try {
      await api.post(`/projects/${selectedProjectId}/tasks`, {
        title: subtaskDrafts[parentTask._id],
        sprintId: parentTask.sprint || null,
        parentTaskId: parentTask._id,
        priority: parentTask.priority,
      });
      setSubtaskDrafts((current) => ({ ...current, [parentTask._id]: '' }));
      setNotice('Subtask added.');
      await loadBoard(selectedProjectId, selectedSprintId, true);
    } catch (requestError) {
      setError(errMsg(requestError));
    }
  };

  const moveTask = async (taskId, status) => {
    try {
      await api.put(`/tasks/${taskId}`, { status });
      await loadBoard(selectedProjectId, selectedSprintId, true);
    } catch (requestError) {
      setError(errMsg(requestError));
    }
  };

  const deleteTask = async (taskId) => {
    if (!window.confirm('Delete this task and its subtasks?')) return;
    try {
      await api.delete(`/tasks/${taskId}`);
      setNotice('Task deleted.');
      await loadBoard(selectedProjectId, selectedSprintId, true);
    } catch (requestError) {
      setError(errMsg(requestError));
    }
  };

  const filteredTasks = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return tasks;
    return tasks.map((task) => ({
      ...task,
      subtasks: task.subtasks.filter((subtask) => subtask.title.toLowerCase().includes(needle)),
    })).filter((task) =>
      task.title.toLowerCase().includes(needle)
      || task.description.toLowerCase().includes(needle)
      || task.subtasks.length > 0
    );
  }, [search, tasks]);

  const totalSprintTasks = sprints.find((sprint) => sprint._id === selectedSprintId)?.totalTasks
    ?? tasks.reduce((total, task) => total + 1 + (task.subtasks?.length || 0), 0);
  const doneSprintTasks = sprints.find((sprint) => sprint._id === selectedSprintId)?.completedTasks
    ?? tasks.reduce((total, task) =>
      total + (task.status === 'done' ? 1 : 0)
      + (task.subtasks || []).filter((subtask) => subtask.status === 'done').length, 0);
  const sprintProgress = totalSprintTasks
    ? Math.round((doneSprintTasks / totalSprintTasks) * 100)
    : 0;

  return (
    <AppShell searchValue={search} onSearchChange={setSearch}>
      <div className="project-page">
        <div className="project-page-heading">
          <div>
            <span className="eyebrow">DELIVERY WORKSPACE</span>
            <h1>Projects &amp; sprints</h1>
            <p>Plan iterations, organize work, and keep delivery moving.</p>
          </div>
          {projects.length > 0 && (
            <label className="project-picker">
              <span>Current project</span>
              <select value={selectedProjectId} onChange={(event) => {
                setLoadingBoard(true);
                setSelectedProjectId(event.target.value);
                setSelectedSprintId('all');
              }}>
                {projects.map((project) => <option key={project._id} value={project._id}>{project.name}</option>)}
              </select>
            </label>
          )}
        </div>

        {error && <div className="notice notice-error" role="alert"><span>{error}</span><button className="project-button" onClick={() => {
          if (selectedProjectId) loadBoard(selectedProjectId, selectedSprintId, true);
          else { setLoadingProjects(true); loadProjects(); }
        }}>Retry</button></div>}
        {notice && <div className="project-notice" role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice('')}>×</button></div>}

        {loadingProjects ? (
          <div className="project-loading" aria-label="Loading projects" aria-busy="true">
            <span /><span /><span />
          </div>
        ) : (
          <>
            <section className="project-create-panel">
              <div className="project-section-heading">
                <div><span className="eyebrow">PROJECT SETUP</span><h2>Create a project</h2></div>
              </div>
              <form className="project-create-form" onSubmit={createProject}>
                <label>Project name
                  <input minLength={2} maxLength={100} placeholder="e.g. Payments platform"
                    value={projectForm.name} onChange={(event) => setProjectForm({ ...projectForm, name: event.target.value })} required />
                </label>
                <label>Description
                  <input maxLength={2000} placeholder="What is this project building?"
                    value={projectForm.description}
                    onChange={(event) => setProjectForm({ ...projectForm, description: event.target.value })} />
                </label>
                <button className="project-button project-button-primary" disabled={creatingProject}>
                  {creatingProject ? 'Creating…' : '＋ Create project'}
                </button>
              </form>
            </section>

            {projects.length === 0 ? (
              <section className="project-empty">
                <span className="project-empty-icon">◇</span>
                <h2>Start with your first project</h2>
                <p>Create a project above to invite your team, plan a sprint, and organize tasks.</p>
              </section>
            ) : selectedProject && (
              <>
                <section className="project-overview-panel">
                  <div className="project-overview-main">
                    <span className="project-avatar">{selectedProject.name.slice(0, 1).toUpperCase()}</span>
                    <div>
                      <span className="eyebrow">PROJECT OVERVIEW</span>
                      <h2>{selectedProject.name}</h2>
                      <p>{selectedProject.description || 'No project description yet.'}</p>
                    </div>
                  </div>
                  <div className="project-overview-metrics">
                    <span><strong>{selectedProject.members.length}</strong> team members</span>
                    <span><strong>{sprints.length}</strong> sprints</span>
                    <span><strong>{tasks.length}</strong> tasks in view</span>
                  </div>
                </section>

                <div className="project-management-grid">
                  <section className="project-panel team-panel">
                    <div className="project-section-heading">
                      <div><span className="eyebrow">COLLABORATION</span><h2>Team members</h2></div>
                      <span className="member-count">{selectedProject.members.length}</span>
                    </div>
                    {canManageProject && (
                      <form className="member-add-form" onSubmit={addMember}>
                        <input aria-label="Member email" type="email" placeholder="Add by email address"
                          value={memberEmail} onChange={(event) => setMemberEmail(event.target.value)} required />
                        <button className="project-button project-button-secondary">Add member</button>
                      </form>
                    )}
                    <div className="member-list">
                      {selectedProject.members.map((member) => (
                        <div className="member-row" key={member._id}>
                          <span className="member-avatar">{member.name.slice(0, 1).toUpperCase()}</span>
                          <span className="member-info"><strong>{member.name}</strong><small>{member.email}</small></span>
                          <span className="member-role">{member._id === selectedProject.owner?._id ? 'Owner' : member.role}</span>
                          {canManageProject && member._id !== selectedProject.owner?._id && (
                            <button className="member-remove" aria-label={`Remove ${member.name}`}
                              onClick={() => removeMember(member._id)}>×</button>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="project-panel sprint-panel">
                    <div className="project-section-heading">
                      <div><span className="eyebrow">ITERATION PLANNING</span><h2>Sprints &amp; deadlines</h2></div>
                    </div>
                    <label className="sprint-selector">Sprint board
                      <select value={selectedSprintId} onChange={(event) => {
                        setLoadingBoard(true);
                        setSelectedSprintId(event.target.value);
                      }}>
                        <option value="all">All project tasks</option>
                        <option value="backlog">Backlog</option>
                        {sprints.map((sprint) => <option key={sprint._id} value={sprint._id}>{sprint.name} · {sprint.status}</option>)}
                      </select>
                    </label>
                    {selectedSprintId !== 'all' && selectedSprintId !== 'backlog'
                      && sprints.find((sprint) => sprint._id === selectedSprintId) && (
                        <div className="sprint-progress">
                          <div className="sprint-progress-heading">
                            <span>{doneSprintTasks} of {totalSprintTasks} tasks complete</span>
                            <strong>{sprintProgress}%</strong>
                          </div>
                          <div className="sprint-progress-track"><span style={{ width: `${sprintProgress}%` }} /></div>
                          <span className="sprint-deadline">
                            {dateLabel(sprints.find((sprint) => sprint._id === selectedSprintId).startDate)}
                            {' — '}
                            {dateLabel(sprints.find((sprint) => sprint._id === selectedSprintId).endDate)}
                          </span>
                        </div>
                      )}
                    {canManageProject && (
                      <form className="sprint-create-form" onSubmit={createSprint}>
                        <h3>Plan a sprint</h3>
                        <input aria-label="Sprint name" minLength={2} maxLength={100} placeholder="Sprint name"
                          value={sprintForm.name} onChange={(event) => setSprintForm({ ...sprintForm, name: event.target.value })} required />
                        <input aria-label="Sprint goal" maxLength={1000} placeholder="Sprint goal (optional)"
                          value={sprintForm.goal} onChange={(event) => setSprintForm({ ...sprintForm, goal: event.target.value })} />
                        <div className="sprint-date-row">
                          <label>Start date<input type="date" value={sprintForm.startDate}
                            onChange={(event) => setSprintForm({ ...sprintForm, startDate: event.target.value })} required /></label>
                          <label>Deadline<input type="date" value={sprintForm.endDate}
                            onChange={(event) => setSprintForm({ ...sprintForm, endDate: event.target.value })} required /></label>
                        </div>
                        <button className="project-button project-button-secondary" disabled={creatingSprint}>
                          {creatingSprint ? 'Saving…' : '＋ Create sprint'}
                        </button>
                      </form>
                    )}
                    {sprints.length > 0 && (
                      <div className="sprint-list">
                        {sprints.map((sprint) => (
                          <div className="sprint-row" key={sprint._id}>
                            <button className="sprint-row-select" onClick={() => setSelectedSprintId(sprint._id)}>
                              <strong>{sprint.name}</strong>
                              <span>{dateLabel(sprint.startDate)} – {dateLabel(sprint.endDate)} · {sprint.progressPercent}% complete</span>
                            </button>
                            {canManageProject && (
                              <select aria-label={`Update ${sprint.name} status`} value={sprint.status}
                                onChange={(event) => updateSprint(sprint._id, { status: event.target.value })}>
                                <option value="planned">Planned</option>
                                <option value="active">Active</option>
                                <option value="completed">Completed</option>
                              </select>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>

                <section className="kanban-section">
                  <div className="kanban-heading">
                    <div><span className="eyebrow">WORK MANAGEMENT</span><h2>Kanban board</h2>
                      <p>Drag tasks between columns or update their status from a task card.</p></div>
                    {loadingBoard && <span className="refresh-indicator"><i /> Updating board</span>}
                  </div>
                  <form className="task-create-form" onSubmit={createTask}>
                    <input aria-label="Task title" minLength={2} maxLength={160}
                      placeholder="What needs to get done?" value={taskForm.title}
                      onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} required />
                    <select aria-label="Task priority" value={taskForm.priority}
                      onChange={(event) => setTaskForm({ ...taskForm, priority: event.target.value })}>
                      {PRIORITIES.map((priority) => <option key={priority} value={priority}>{priority} priority</option>)}
                    </select>
                    <select aria-label="Assign task" value={taskForm.assignee}
                      onChange={(event) => setTaskForm({ ...taskForm, assignee: event.target.value })}>
                      <option value="">Unassigned</option>
                      {selectedProject.members.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}
                    </select>
                    <input aria-label="Task due date" type="date" value={taskForm.dueDate}
                      onChange={(event) => setTaskForm({ ...taskForm, dueDate: event.target.value })} />
                    <button className="project-button project-button-primary">＋ Add task</button>
                  </form>
                  {loadingBoard && tasks.length === 0 ? (
                    <div className="kanban-loading"><span /><span /><span /><span /></div>
                  ) : (
                    <div className="kanban-board">
                      {COLUMNS.map((column) => {
                        const columnTasks = filteredTasks.filter((task) => task.status === column.id);
                        return (
                          <section className="kanban-column" key={column.id}
                            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }}
                            onDrop={(event) => {
                              event.preventDefault();
                              const taskId = event.dataTransfer.getData('text/plain');
                              if (taskId) moveTask(taskId, column.id);
                            }}>
                            <div className="kanban-column-heading">
                              <span className={`column-dot column-${column.id}`} />
                              <h3>{column.label}</h3>
                              <span className="column-count">{columnTasks.length}</span>
                            </div>
                            <div className="kanban-cards">
                              {columnTasks.map((task) => (
                                <TaskCard
                                  key={task._id}
                                  task={task}
                                  canDelete={canManageProject}
                                  onMove={moveTask}
                                  onDelete={deleteTask}
                                  onAddSubtask={createSubtask}
                                  subtaskDraft={subtaskDrafts[task._id] || ''}
                                  onSubtaskDraftChange={(taskId, value) =>
                                    setSubtaskDrafts((current) => ({ ...current, [taskId]: value }))}
                                />
                              ))}
                              {columnTasks.length === 0 && <p className="column-empty">Drop a task here</p>}
                            </div>
                          </section>
                        );
                      })}
                    </div>
                  )}
                  {!loadingBoard && tasks.length === 0 && (
                    <div className="kanban-empty">No tasks yet. Add a task above to start the board.</div>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
