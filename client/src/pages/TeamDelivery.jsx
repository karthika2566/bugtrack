import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import api, { errMsg } from '../api';

const ROLES = ['admin', 'manager', 'developer', 'reporter'];
const ACTIVITY_LIMIT = 10;

const roleLabel = (role) => role[0].toUpperCase() + role.slice(1);
const activityLabel = (item) => {
  if (item.type === 'created') return 'reported an issue';
  if (item.type === 'resolved') return `resolved ${item.issueKey || 'an issue'}`;
  if (item.type === 'status-changed') return `changed status from ${item.from} to ${item.to}`;
  if (item.type === 'assigned') return 'changed issue assignment';
  if (item.type === 'commented') return 'commented on an issue';
  return item.type.replaceAll('-', ' ');
};

export default function TeamDelivery() {
  const { user } = useAuth();
  const canViewReports = user.permissions?.viewReports ?? ['admin', 'manager'].includes(user.role);
  const canChangeRoles = user.permissions?.changeRoles ?? user.role === 'admin';
  const [search, setSearch] = useState('');
  const [developers, setDevelopers] = useState([]);
  const [members, setMembers] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [activity, setActivity] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(canViewReports);
  const [pendingMember, setPendingMember] = useState('');
  const [error, setError] = useState('');
  const [activityAttempt, setActivityAttempt] = useState(0);

  const requestTeam = useCallback(async () => {
    const [workloadResponse, membersResponse] = await Promise.all([
      api.get('/team/workload'),
      api.get('/team/members'),
    ]);
    return {
      developers: workloadResponse.data.developers,
      members: membersResponse.data.members,
    };
  }, []);

  const applyTeamData = useCallback(({ developers: nextDevelopers, members: nextMembers }) => {
    setDevelopers(nextDevelopers);
    setMembers(nextMembers);
    setSelectedUser((current) => current || nextMembers[0]?._id || '');
    setError('');
  }, []);

  useEffect(() => {
    if (!canViewReports) return undefined;
    let active = true;
    requestTeam()
      .then((data) => {
        if (active) applyTeamData(data);
      })
      .catch((requestError) => {
        if (active) setError(errMsg(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [applyTeamData, canViewReports, requestTeam]);

  const loadTeam = useCallback(async () => {
    if (!canViewReports) return;
    setLoading(true);
    try {
      applyTeamData(await requestTeam());
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setLoading(false);
    }
  }, [applyTeamData, canViewReports, requestTeam]);

  useEffect(() => {
    if (!canViewReports || !selectedUser) return undefined;
    let active = true;
    api.get('/team/activity', { params: { user: selectedUser, page, limit: ACTIVITY_LIMIT } })
      .then(({ data }) => {
        if (active) setActivity(data);
      })
      .catch((requestError) => {
        if (active) setError(errMsg(requestError));
      });
    return () => { active = false; };
  }, [activityAttempt, canViewReports, page, selectedUser]);

  const visibleDevelopers = useMemo(() => {
    const matcher = search.trim().toLowerCase();
    return developers.filter((developer) =>
      !matcher || `${developer.name} ${developer.email}`.toLowerCase().includes(matcher)
    );
  }, [developers, search]);
  const visibleMembers = useMemo(() => {
    const matcher = search.trim().toLowerCase();
    return members.filter((member) =>
      !matcher || `${member.name} ${member.email}`.toLowerCase().includes(matcher)
    );
  }, [members, search]);

  const changeRole = async (member, role) => {
    setPendingMember(member._id);
    try {
      const { data } = await api.patch(`/users/${member._id}/role`, { role });
      setMembers((current) => current.map((item) => item._id === member._id
        ? { ...item, role: data.user.role }
        : item));
      await loadTeam();
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setPendingMember('');
    }
  };

  const selectActivityUser = (event) => {
    setSelectedUser(event.target.value);
    setPage(1);
    setActivity(null);
    setError('');
  };
  const changeActivityPage = (nextPage) => {
    setPage(nextPage);
    setActivity(null);
    setError('');
  };
  const retry = () => {
    setError('');
    setActivity(null);
    setActivityAttempt((attempt) => attempt + 1);
    loadTeam();
  };
  const activityIsLoading = Boolean(selectedUser) && !activity && !error;

  return (
    <AppShell searchValue={search} onSearchChange={setSearch}>
      <div className="team-page">
        <header className="team-page-heading">
          <div>
            <span className="eyebrow">ENGINEERING INSIGHTS</span>
            <h1>Team delivery</h1>
            <p>Current issue and task workload, with a paginated activity trail for each team member.</p>
          </div>
          {canViewReports && <button className="button-secondary" onClick={loadTeam}>Refresh</button>}
        </header>

        {!canViewReports ? (
          <section className="empty-state" role="status">
            <strong>Team reports are restricted</strong>
            <span>Ask an administrator to grant access to team delivery reports.</span>
          </section>
        ) : (
          <>
            {error && <div className="notice notice-error" role="alert">
              <span>{error}</span><button className="button-secondary" onClick={retry}>Retry</button>
            </div>}

            <section className="team-panel">
              <div className="team-panel-heading">
                <div>
                  <span className="eyebrow">ACTIVE ASSIGNMENTS</span>
                  <h2>Developer workload</h2>
                </div>
                <span className="team-panel-note">Live totals from issues and tasks</span>
              </div>
              {loading ? (
                <div className="team-loading" aria-label="Loading team workload" aria-busy="true">
                  <span /><span /><span />
                </div>
              ) : visibleDevelopers.length ? (
                <div className="team-table-scroll">
                  <table className="team-table">
                    <thead>
                      <tr>
                        <th>Developer</th><th>Active issues</th><th>Active tasks</th><th>Overdue tasks</th><th>Resolved issues</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleDevelopers.map((developer) => (
                        <tr key={developer._id}>
                          <td><strong>{developer.name}</strong><small>{developer.email}</small></td>
                          <td>{developer.activeIssues}</td>
                          <td>{developer.activeTasks}</td>
                          <td><span className={developer.overdueTasks ? 'team-overdue' : ''}>{developer.overdueTasks}</span></td>
                          <td>{developer.resolvedIssues}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="team-empty">No developers match this search.</div>
              )}
            </section>

            <section className="team-panel">
              <div className="team-panel-heading">
                <div>
                  <span className="eyebrow">ACCESS CONTROL</span>
                  <h2>Team members</h2>
                </div>
                {!canChangeRoles && <span className="team-panel-note">Only admins can change roles</span>}
              </div>
              {loading ? (
                <div className="team-loading" aria-label="Loading team members" aria-busy="true"><span /><span /></div>
              ) : visibleMembers.length ? (
                <div className="team-table-scroll">
                  <table className="team-table team-members-table">
                    <thead><tr><th>Member</th><th>Email</th><th>Role</th></tr></thead>
                    <tbody>
                      {visibleMembers.map((member) => (
                        <tr key={member._id}>
                          <td><strong>{member.name}</strong></td>
                          <td>{member.email}</td>
                          <td>
                            {canChangeRoles ? (
                              <select aria-label={`Role for ${member.name}`} value={member.role}
                                disabled={pendingMember === member._id}
                                onChange={(event) => changeRole(member, event.target.value)}>
                                {ROLES.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                              </select>
                            ) : <span className="team-role-label">{roleLabel(member.role)}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="team-empty">No team members match this search.</div>}
            </section>

            <section className="team-panel">
              <div className="team-panel-heading">
                <div>
                  <span className="eyebrow">AUDIT TRAIL</span>
                  <h2>Recent activity</h2>
                </div>
                <label className="team-filter">
                  Member
                  <select value={selectedUser} onChange={selectActivityUser} disabled={!members.length}>
                    {members.map((member) => (
                      <option key={member._id} value={member._id}>{member.name}</option>
                    ))}
                  </select>
                </label>
              </div>
              {activityIsLoading ? <p className="team-empty">Loading activity…</p> : activity?.items.length ? (
                <>
                  <ol className="team-activity-list">
                    {activity.items.map((item) => (
                      <li key={`${item.issueId}-${item._id}`}>
                        <span className={`activity-marker activity-${item.type}`} />
                        <div>
                          <p><strong>{item.actor?.name || 'Unknown member'}</strong> {activityLabel(item)}</p>
                          <Link to={`/issues/${item.issueId}`}>{item.issueTitle}</Link>
                          <time>{new Date(item.createdAt).toLocaleString()}</time>
                        </div>
                      </li>
                    ))}
                  </ol>
                  <div className="team-pager">
                    <span>Page {activity.page} of {Math.max(activity.pages, 1)} · {activity.total} events</span>
                    <div>
                      <button className="button-secondary" disabled={page <= 1} onClick={() => changeActivityPage(page - 1)}>Previous</button>
                      <button className="button-secondary" disabled={page >= activity.pages} onClick={() => changeActivityPage(page + 1)}>Next</button>
                    </div>
                  </div>
                </>
              ) : <div className="team-empty">No activity for this member yet.</div>}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
