import { useState } from 'react';

const PRIORITIES = ['critical', 'high', 'medium', 'low'];
const PRIORITY_COLORS = {
  critical: '#ff647c',
  high: '#ff9d67',
  medium: '#e9c866',
  low: '#4ad5a0',
};
const PERIODS = ['daily', 'weekly', 'monthly'];

const formatDuration = (milliseconds) => {
  if (milliseconds === null || milliseconds === undefined) return '—';
  const minutes = Math.max(1, Math.round(milliseconds / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

const formatAge = (milliseconds) => {
  if (milliseconds < 60000) return '<1m';
  const minutes = Math.max(0, Math.floor(milliseconds / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

const formatSlaTarget = (hours) => hours % 24 === 0 ? `${hours / 24}d` : `${hours}h`;

const relativeTime = (value) => {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const activityDescription = (activity) => {
  if (activity.type === 'created') return 'reported a new issue';
  if (activity.type === 'resolved') return 'resolved the issue';
  if (activity.type === 'commented') return 'added to the discussion';
  if (activity.type === 'assigned') return activity.to ? 'updated the issue assignment' : 'removed the issue assignment';
  if (activity.type === 'status-changed') return `moved the issue from ${activity.from} to ${activity.to}`;
  return 'updated the issue';
};

const buildDonutGradient = (counts, total) => {
  if (!total) return 'conic-gradient(#252b3c 0deg 360deg)';
  let currentAngle = 0;
  const segments = PRIORITIES.map((priority) => {
    const nextAngle = currentAngle + ((counts[priority] || 0) / total) * 360;
    const segment = `${PRIORITY_COLORS[priority]} ${currentAngle}deg ${nextAngle}deg`;
    currentAngle = nextAngle;
    return segment;
  });
  return `conic-gradient(${segments.join(', ')})`;
};

function Metric({ label, value, note, variant = '' }) {
  return (
    <article className={`dashboard-metric ${variant}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

function FrequencyChart({ buckets }) {
  const width = 720;
  const height = 220;
  const padding = { top: 16, right: 16, bottom: 30, left: 28 };
  const maxCount = Math.max(1, ...buckets.map((bucket) => bucket.count));
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const points = buckets.map((bucket, index) => ({
    ...bucket,
    x: padding.left + (index / Math.max(buckets.length - 1, 1)) * plotWidth,
    y: padding.top + plotHeight - (bucket.count / maxCount) * plotHeight,
  }));
  const linePath = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1]?.x || padding.left} ${height - padding.bottom} L ${padding.left} ${height - padding.bottom} Z`;
  const labelIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];

  return (
    <div className="frequency-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Incident frequency over time">
        <defs>
          <linearGradient id="frequency-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#956bff" stopOpacity=".3" />
            <stop offset="100%" stopColor="#4ea1ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3].map((line) => {
          const y = padding.top + (plotHeight / 3) * line;
          return <line key={line} className="chart-grid-line" x1={padding.left} x2={width - padding.right} y1={y} y2={y} />;
        })}
        <path d={areaPath} fill="url(#frequency-fill)" />
        <path d={linePath} className="frequency-line" />
        {points.map((point) => (
          <circle className="frequency-point" cx={point.x} cy={point.y} key={point.date} r="3.5">
            <title>{point.label}: {point.count} issues</title>
          </circle>
        ))}
        {labelIndexes.map((index) => (
          <text className="chart-axis-label" key={points[index]?.date} x={points[index]?.x} y={height - 7} textAnchor="middle">
            {points[index]?.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

export default function Dashboard({
  stats,
  selectedPriority,
  onPrioritySelect,
  frequencyPeriod,
  onFrequencyPeriodChange,
}) {
  const [teamMetric, setTeamMetric] = useState('resolved');
  const maxResolved = Math.max(1, ...stats.teamProductivity.map((member) => member.resolved));
  const maxActive = Math.max(1, ...stats.teamProductivity.map((member) => member.active));
  const priorityTotal = PRIORITIES.reduce((sum, priority) => sum + (stats.byPriority[priority] || 0), 0);
  const healthClass = `health-${stats.projectHealth.status}`;
  const compliance = stats.sla.compliancePercent;
  const donutStyle = { background: buildDonutGradient(stats.byPriority, priorityTotal) };

  return (
    <section className="dashboard" id="overview" aria-label="Engineering command center">
      <div className="dashboard-heading">
        <div>
          <span className="eyebrow">ENGINEERING COMMAND CENTER</span>
          <h1>Overview</h1>
          <p>Real-time visibility into incidents, delivery performance, and service health.</p>
        </div>
        <span className="dashboard-refresh"><span aria-hidden="true">●</span> Live · refreshes every 15s</span>
      </div>

      <div className="dashboard-metrics">
        <Metric label="Total issues" value={stats.total} note="Across all projects" />
        <Metric label="Active incidents" value={stats.activeIncidents} note="Open, in progress, or in review" />
        <Metric label="Resolved issues" value={stats.resolvedIssues} note="Completed issues" variant="metric-resolved" />
        <Metric
          label="Critical alerts"
          value={stats.projectHealth.criticalActive}
          note={stats.projectHealth.criticalActive ? 'Requires immediate attention' : 'No active critical issues'}
          variant="metric-critical"
        />
        <Metric
          label="Avg. resolution time"
          value={formatDuration(stats.averageResolutionMs)}
          note={`${stats.resolutionSampleCount} resolved issue(s) measured`}
          variant="metric-blue"
        />
        <Metric
          label="SLA compliance"
          value={compliance === null ? '—' : `${compliance}%`}
          note={compliance === null ? 'No resolved issues to measure' : `${stats.sla.onTimeCount} resolved within target`}
          variant="metric-purple"
        />
      </div>

      <section className="dashboard-panel frequency-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">INCIDENT FREQUENCY</span>
            <h2>Reported issues over time</h2>
            <p>Issue volume grouped by the selected time window.</p>
          </div>
          <div className="period-switch" role="group" aria-label="Incident frequency period">
            {PERIODS.map((period) => (
              <button
                className={frequencyPeriod === period ? 'period-selected' : ''}
                key={period}
                onClick={() => onFrequencyPeriodChange(period)}
                type="button"
                aria-pressed={frequencyPeriod === period}
              >
                {period}
              </button>
            ))}
          </div>
        </div>
        <div className="frequency-summary">
          <strong>{stats.incidentFrequency.buckets.reduce((sum, bucket) => sum + bucket.count, 0)}</strong>
          <span>reported in this period</span>
        </div>
        <FrequencyChart buckets={stats.incidentFrequency.buckets} />
      </section>

      <div className="dashboard-grid">
        <section className="dashboard-panel distribution-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">ISSUE DISTRIBUTION</span>
              <h2>Priority breakdown</h2>
              <p>Choose a priority to filter the issue queue.</p>
            </div>
          </div>
          <div className="distribution-content">
            <div className="donut-chart" style={donutStyle} role="img" aria-label={`Priority distribution across ${priorityTotal} issues`}>
              <div><strong>{priorityTotal}</strong><span>issues</span></div>
            </div>
            <div className="distribution-legend">
              {PRIORITIES.map((priority) => {
                const count = stats.byPriority[priority] || 0;
                const percent = priorityTotal ? Math.round((count / priorityTotal) * 100) : 0;
                return (
                  <button
                    className={`distribution-legend-item ${selectedPriority === priority ? 'legend-item-selected' : ''}`}
                    key={priority}
                    onClick={() => onPrioritySelect(priority)}
                    type="button"
                    aria-pressed={selectedPriority === priority}
                  >
                    <span className={`legend-dot dot-${priority}`} />
                    <span>{priority}</span>
                    <strong>{count}</strong>
                    <small>{percent}%</small>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <section className={`dashboard-panel health-panel ${healthClass}`}>
          <div className="panel-heading">
            <div>
              <span className="eyebrow">PROJECT HEALTH</span>
              <h2>Delivery progress</h2>
            </div>
            <span className="health-label">{stats.projectHealth.status.replace('-', ' ')}</span>
          </div>
          <div className="health-score">
            <strong>{stats.projectHealth.score}</strong><span>/100 health score</span>
          </div>
          <div className="health-track" role="progressbar" aria-label="Project health score"
            aria-valuemin="0" aria-valuemax="100" aria-valuenow={stats.projectHealth.score}>
            <span style={{ width: `${stats.projectHealth.score}%` }} />
          </div>
          <div className="progress-summary">
            <span>Project progress</span>
            <strong>{stats.projectHealth.progressPercent}%</strong>
          </div>
          <div className="health-track progress-track" role="progressbar" aria-label="Resolved project issues"
            aria-valuemin="0" aria-valuemax="100" aria-valuenow={stats.projectHealth.progressPercent}>
            <span style={{ width: `${stats.projectHealth.progressPercent}%` }} />
          </div>
          <div className="health-facts">
            <span><b>{stats.projectHealth.criticalActive}</b> active critical</span>
            <span><b>{stats.projectHealth.overdueCount}</b> overdue tasks</span>
          </div>
          <p className="panel-note">Health deducts 25 points per active critical and 10 per overdue issue.</p>
        </section>

        <section className="dashboard-panel sla-panel" id="sla-compliance">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">SERVICE LEVELS</span>
              <h2>SLA compliance</h2>
            </div>
            <strong className="sla-percent">{compliance === null ? '—' : `${compliance}%`}</strong>
          </div>
          <p className="panel-note">
            {compliance === null
              ? 'No resolved issues yet to calculate compliance.'
              : `${stats.sla.onTimeCount} of ${stats.sla.resolvedCount} resolved within target.`}
          </p>
          <div className="sla-track" role="progressbar" aria-label="Resolved issues within SLA"
            aria-valuemin="0" aria-valuemax="100" aria-valuenow={compliance ?? 0}>
            <span style={{ width: `${compliance ?? 0}%` }} />
          </div>
          <div className="sla-targets">
            {PRIORITIES.map((priority) => (
              <span key={priority}>{priority} · {formatSlaTarget(stats.sla.targetsHours[priority])}</span>
            ))}
          </div>
          {stats.sla.estimatedCount > 0 && (
            <p className="panel-note">
              {stats.sla.estimatedCount} legacy completion(s) use last-updated time as an estimate.
            </p>
          )}
        </section>

        <section className="dashboard-panel productivity-panel" id="team-productivity">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">TEAM PRODUCTIVITY</span>
              <h2>Developer delivery</h2>
              <p>Resolved issues, active assignments, and mean time to resolution.</p>
            </div>
            <div className="period-switch team-switch" role="group" aria-label="Team chart metric">
              <button className={teamMetric === 'resolved' ? 'period-selected' : ''}
                aria-pressed={teamMetric === 'resolved'} onClick={() => setTeamMetric('resolved')} type="button">
                Resolved
              </button>
              <button className={teamMetric === 'active' ? 'period-selected' : ''}
                aria-pressed={teamMetric === 'active'} onClick={() => setTeamMetric('active')} type="button">
                Active
              </button>
            </div>
          </div>
          {stats.teamProductivity.length ? (
            <div className="team-chart">
              {stats.teamProductivity.map((member) => {
                const count = teamMetric === 'resolved' ? member.resolved : member.active;
                const maxCount = teamMetric === 'resolved' ? maxResolved : maxActive;
                return (
                  <div className="team-row" key={member.userId}>
                    <div className="team-person">
                      <span className="team-avatar">{member.name.slice(0, 1).toUpperCase()}</span>
                      <strong>{member.name}</strong>
                    </div>
                    <div className="team-bar-track" role="img"
                      aria-label={`${member.name}: ${member.resolved} resolved, ${member.active} active`}>
                      <span className={teamMetric === 'resolved' ? 'team-bar-resolved' : 'team-bar-active'}
                        style={{ width: `${(count / maxCount) * 100}%` }} />
                    </div>
                    <strong className="team-count">{count}</strong>
                    <span className="team-detail">{member.active} active</span>
                    <span className="team-detail">Avg {formatDuration(member.averageResolutionMs)}</span>
                  </div>
                );
              })}
            </div>
          ) : <p className="empty-panel">Assign issues to developers to see team delivery metrics.</p>}
        </section>

        <section className="dashboard-panel incidents-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">LIVE QUEUE</span>
              <h2>Active incidents</h2>
              <p>Highest-severity active work, updated from the issue database.</p>
            </div>
            <span className="alert-count">{stats.activeIncidents}</span>
          </div>
          {stats.activeIncidentList.length ? (
            <div className="incident-table-wrap">
              <table className="incident-table">
                <thead>
                  <tr>
                    <th>Incident ID</th>
                    <th>Title</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Assigned developer</th>
                    <th>Reported</th>
                    <th>Project</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.activeIncidentList.map((incident) => (
                    <tr key={incident.incidentId}>
                      <td><span className="incident-id">#{incident.incidentId.slice(-8).toUpperCase()}</span></td>
                      <td className="incident-title">{incident.title}</td>
                      <td><span className={`badge p-${incident.priority}`}>{incident.priority}</span></td>
                      <td><span className={`badge status-${incident.status}`}>{incident.status}</span></td>
                      <td>{incident.assignee || 'Unassigned'}</td>
                      <td>{formatAge(incident.ageMs)} ago</td>
                      <td>{incident.projectName || 'No project'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="empty-panel">There are no active incidents right now.</p>}
          {stats.activeIncidents > stats.activeIncidentList.length && (
            <p className="panel-note">Showing the 12 highest-priority incidents.</p>
          )}
        </section>

        <section className="dashboard-panel activity-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">AUDIT TRAIL</span>
              <h2>Recent activity</h2>
              <p>Issue creation, status changes, assignments, and resolutions.</p>
            </div>
          </div>
          {stats.recentActivity.length ? (
            <ol className="activity-feed">
              {stats.recentActivity.map((activity) => (
                <li key={activity._id}>
                  <span className={`activity-marker activity-${activity.type}`} />
                  <div className="activity-copy">
                    <p><strong>{activity.actor}</strong> {activityDescription(activity)}</p>
                    <span>{activity.issueTitle}{activity.projectName ? ` · ${activity.projectName}` : ''}</span>
                  </div>
                  <time>{relativeTime(activity.createdAt)}</time>
                </li>
              ))}
            </ol>
          ) : <p className="empty-panel">Activity will appear here as your team works on issues.</p>}
        </section>
      </div>
    </section>
  );
}
