import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import api, { errMsg } from '../api';

const SEVERITIES = ['critical', 'high', 'medium', 'low'];

const formatDuration = (milliseconds) => {
  if (milliseconds === null || milliseconds === undefined) return '—';
  const totalMinutes = Math.round(milliseconds / 60000);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  if (hours < 24) return `${hours}h ${totalMinutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

function ResolutionTrend({ points }) {
  const width = 760;
  const height = 220;
  const padding = { top: 16, right: 16, bottom: 30, left: 28 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const maxCount = Math.max(1, ...points.map((point) => point.count));
  const coordinates = points.map((point, index) => ({
    ...point,
    x: padding.left + (index / Math.max(points.length - 1, 1)) * plotWidth,
    y: padding.top + plotHeight - (point.count / maxCount) * plotHeight,
  }));
  const line = coordinates.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
  const area = `${line} L ${coordinates.at(-1)?.x || padding.left} ${height - padding.bottom} L ${padding.left} ${height - padding.bottom} Z`;
  const labelIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];

  return (
    <div className="reports-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Resolved issues per day for the last 30 days">
        <defs>
          <linearGradient id="reports-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#956bff" stopOpacity=".32" />
            <stop offset="100%" stopColor="#4ea1ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3].map((lineIndex) => {
          const y = padding.top + (plotHeight / 3) * lineIndex;
          return <line key={lineIndex} className="chart-grid-line" x1={padding.left} x2={width - padding.right} y1={y} y2={y} />;
        })}
        <path d={area} fill="url(#reports-fill)" />
        <path d={line} className="frequency-line" />
        {coordinates.map((point) => (
          <circle className="frequency-point" cx={point.x} cy={point.y} key={point.date} r="3.5">
            <title>{point.date}: {point.count} resolved issues</title>
          </circle>
        ))}
        {labelIndexes.map((index) => (
          <text className="chart-axis-label" key={points[index]?.date} x={coordinates[index]?.x} y={height - 7} textAnchor="middle">
            {points[index]?.date}
          </text>
        ))}
      </svg>
    </div>
  );
}

export default function Reports() {
  const { user } = useAuth();
  const canViewReports = user.permissions?.viewReports ?? ['admin', 'manager'].includes(user.role);
  const [summary, setSummary] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(canViewReports);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const requestSummary = useCallback(async () => {
    const { data } = await api.get('/reports/summary');
    return data;
  }, []);

  const applySummary = useCallback((data) => {
    setSummary(data);
    setError('');
  }, []);

  useEffect(() => {
    if (!canViewReports) return undefined;
    let active = true;
    requestSummary()
      .then((data) => {
        if (active) applySummary(data);
      })
      .catch((requestError) => {
        if (active) setError(errMsg(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [applySummary, canViewReports, requestSummary]);

  const loadSummary = useCallback(async () => {
    if (!canViewReports) return;
    setLoading(true);
    try {
      applySummary(await requestSummary());
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setLoading(false);
    }
  }, [applySummary, canViewReports, requestSummary]);

  const visibleProjects = useMemo(() => {
    const matcher = search.trim().toLowerCase();
    return (summary?.projectCompletion || []).filter((project) =>
      !matcher || project.name.toLowerCase().includes(matcher)
    );
  }, [search, summary]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data } = await api.get('/reports/issues.csv', { responseType: 'blob' });
      const downloadUrl = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = 'bugtrack-issues.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
      setError('');
    } catch (requestError) {
      setError(errMsg(requestError));
    } finally {
      setExporting(false);
    }
  };

  return (
    <AppShell searchValue={search} onSearchChange={setSearch}>
      <div className="reports-page">
        <header className="reports-heading">
          <div>
            <span className="eyebrow">ENGINEERING INSIGHTS</span>
            <h1>Reports & analytics</h1>
            <p>Resolution trends, project progress, and issue severity across the workspace.</p>
          </div>
          {canViewReports && <div className="reports-actions">
            <button className="button-secondary" disabled={loading} onClick={loadSummary}>Refresh</button>
            <button className="button-primary" disabled={exporting} onClick={exportCsv}>
              {exporting ? 'Preparing CSV…' : 'Export CSV'}
            </button>
          </div>}
        </header>

        {!canViewReports ? (
          <section className="empty-state" role="status">
            <strong>Reports are restricted</strong>
            <span>Your current role is {user.role}. An admin or manager account is required to view report data and export issues.</span>
          </section>
        ) : (
          <>
            {error && <div className="notice notice-error" role="alert">
              <span>{error}</span><button className="button-secondary" onClick={loadSummary}>Retry</button>
            </div>}
            {loading && !summary ? (
              <section className="dashboard-loading" aria-label="Loading reports" aria-busy="true">
                <div className="skeleton skeleton-heading" />
                <div className="skeleton-metrics">{[1, 2, 3, 4].map((item) => <div className="skeleton" key={item} />)}</div>
                <div className="skeleton-panels"><div className="skeleton" /><div className="skeleton" /></div>
              </section>
            ) : summary ? (
              <>
                <section className="reports-metrics" aria-label="Issue counts by severity">
                  {SEVERITIES.map((severity) => (
                    <article className={`reports-severity reports-severity-${severity}`} key={severity}>
                      <span>{severity} issues</span>
                      <strong>{summary.countsBySeverity[severity]}</strong>
                    </article>
                  ))}
                </section>

                <section className="reports-panel">
                  <div className="reports-panel-heading">
                    <div>
                      <span className="eyebrow">RESOLUTION PERFORMANCE</span>
                      <h2>Resolved issues per day</h2>
                      <p>Daily totals for the last 30 days.</p>
                    </div>
                    <div className="reports-average">
                      <span>Average resolution time</span>
                      <strong>{formatDuration(summary.averageResolutionTimeMs)}</strong>
                    </div>
                  </div>
                  {summary.resolvedIssuesPerDay.length ? (
                    <ResolutionTrend points={summary.resolvedIssuesPerDay} />
                  ) : <div className="reports-empty">No resolution data is available yet.</div>}
                </section>

                <section className="reports-panel">
                  <div className="reports-panel-heading">
                    <div>
                      <span className="eyebrow">PROJECT DELIVERY</span>
                      <h2>Completion by project</h2>
                      <p>Completed tasks as a percentage of all project tasks.</p>
                    </div>
                  </div>
                  {visibleProjects.length ? (
                    <div className="project-completion-list">
                      {visibleProjects.map((project) => (
                        <article className="project-completion-row" key={project.projectId}>
                          <div className="project-completion-heading">
                            <strong>{project.name}</strong>
                            <span>{project.completionPercent}% <small>{project.completedTasks}/{project.totalTasks} tasks</small></span>
                          </div>
                          <div className="project-completion-track" role="progressbar"
                            aria-label={`${project.name} completion`}
                            aria-valuemin="0" aria-valuemax="100" aria-valuenow={project.completionPercent}>
                            <span style={{ width: `${project.completionPercent}%` }} />
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="reports-empty">
                      {summary.projectCompletion.length ? 'No projects match this search.' : 'No projects have been created yet.'}
                    </div>
                  )}
                </section>
              </>
            ) : (
              <section className="empty-state">
                <strong>Reports unavailable</strong>
                <span>We couldn’t load analytics. Try again in a moment.</span>
                <button className="button-secondary" onClick={loadSummary}>Retry reports</button>
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
