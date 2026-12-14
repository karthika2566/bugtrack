import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api, { errMsg } from '../api';

const icons = {
  bug: (
    <>
      <path d="M12 8a4 4 0 0 0-4 4v4a4 4 0 0 0 8 0v-4a4 4 0 0 0-4-4Z" />
      <path d="M9 8 7.5 5.5M15 8l1.5-2.5M7 11H4m16 0h-3M7 15H4m16 0h-3M9 19l-2 2m8-2 2 2M12 8V5" />
    </>
  ),
  overview: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="4" rx="1.5" />
      <rect x="13.5" y="9.5" width="7" height="11" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
    </>
  ),
  issues: <><path d="M8 6h12M8 12h12M8 18h12" /><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  team: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
  close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3h-6" /></>,
};

function Icon({ name, size = 18 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {icons[name]}
    </svg>
  );
}

const navigation = [
  { label: 'Overview', id: 'overview', icon: 'overview', section: 'WORKSPACE' },
  { label: 'Projects & sprints', id: 'projects', icon: 'team', path: '/projects' },
  { label: 'All issues', id: 'issue-list', icon: 'issues' },
  { label: 'Report an issue', id: 'report-issue', icon: 'plus' },
  { label: 'Team delivery', id: 'team-delivery', icon: 'team', path: '/team', permission: 'viewReports', section: 'INSIGHTS' },
  { label: 'Reports', id: 'reports', icon: 'overview', path: '/reports', permission: 'viewReports', alwaysVisible: true },
  { label: 'SLA compliance', id: 'sla-compliance', icon: 'clock' },
  { label: 'Overdue tasks', id: 'overdue-tasks', icon: 'clock' },
];

export default function AppShell({
  children,
  searchValue,
  onSearchChange,
  overdueCount = 0,
}) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState(() => {
    if (location.hash) return location.hash.slice(1);
    return location.pathname === '/projects' ? 'projects' : 'overview';
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [notificationError, setNotificationError] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const searchRef = useRef(null);
  const initials = user.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const hasPermission = (permission) => user.permissions?.[permission]
    ?? (permission === 'viewReports' && ['admin', 'manager'].includes(user.role));
  const requestNotifications = useCallback(async () => {
    const { data } = await api.get('/notifications', { params: { page: 1, limit: 10 } });
    return data;
  }, []);
  const applyNotifications = useCallback((data) => {
    setNotifications(data.notifications);
    setUnreadCount(data.unreadCount);
    setNotificationError('');
  }, []);

  useEffect(() => {
    const focusSearch = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      requestNotifications()
        .then((data) => {
          if (active) applyNotifications(data);
        })
        .catch((error) => {
          if (active) setNotificationError(errMsg(error));
        })
        .finally(() => {
          if (active) setNotificationsLoading(false);
        });
    };
    refresh();
    const interval = window.setInterval(refresh, 30000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [applyNotifications, requestNotifications]);

  useEffect(() => {
    if (location.pathname !== '/' || !location.hash) return;
    const sectionId = location.hash.slice(1);
    requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    });
  }, [location.hash, location.pathname]);

  const navigateTo = (id, event) => {
    if (event) event.preventDefault();
    setActiveSection(id);
    setSidebarOpen(false);
    setNotificationsOpen(false);
    if (location.pathname !== '/') {
      navigate(`/#${id}`);
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const retryNotifications = async () => {
    setNotificationsLoading(true);
    try {
      applyNotifications(await requestNotifications());
    } catch (error) {
      setNotificationError(errMsg(error));
    } finally {
      setNotificationsLoading(false);
    }
  };

  const markAllNotificationsRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications((current) => current.map((notification) => ({ ...notification, read: true })));
      setUnreadCount(0);
      setNotificationError('');
    } catch (error) {
      setNotificationError(errMsg(error));
    }
  };

  const openNotification = async (notification) => {
    setNotificationsOpen(false);
    if (!notification.read) {
      try {
        await api.patch(`/notifications/${notification._id}/read`);
        setNotifications((current) => current.map((item) =>
          item._id === notification._id ? { ...item, read: true } : item
        ));
        setUnreadCount((count) => Math.max(count - 1, 0));
        setNotificationError('');
      } catch (error) {
        setNotificationError(errMsg(error));
      }
    }
    if (notification.link?.startsWith('/') && !notification.link.startsWith('//')) {
      navigate(notification.link);
    }
  };

  return (
    <div className="app-shell">
      {sidebarOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <a className="brand" href="#overview" onClick={(event) => navigateTo('overview', event)}>
          <span className="brand-mark"><Icon name="bug" size={20} /></span>
          <span className="brand-copy"><strong>bugtrack</strong><small>ENGINEERING OPS</small></span>
        </a>

        <div className="workspace-switcher">
          <span className="workspace-icon">B</span>
          <span><strong>BugTrack workspace</strong><small>Engineering team</small></span>
          <span className="workspace-chevron">⌄</span>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {navigation.filter((item) => !item.permission || item.alwaysVisible || hasPermission(item.permission)).map((item) => (
            <div key={item.id}>
              {item.section && <p className="nav-section">{item.section}</p>}
              {item.path ? (
                <Link
                  to={item.path}
                  className={`sidebar-link ${location.pathname === item.path ? 'sidebar-link-active' : ''}`}
                  onClick={() => {
                    setActiveSection(item.id);
                    setSidebarOpen(false);
                    setNotificationsOpen(false);
                  }}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                  {item.alwaysVisible && !hasPermission(item.permission) && (
                    <span className="nav-restriction" title="Available to admins and managers">Admin/Manager</span>
                  )}
                </Link>
              ) : (
                <a
                  href={`#${item.id}`}
                  className={`sidebar-link ${location.pathname === '/' && activeSection === item.id ? 'sidebar-link-active' : ''}`}
                  onClick={(event) => navigateTo(item.id, event)}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                  {item.id === 'overdue-tasks' && overdueCount > 0 && (
                    <span className="nav-count">{overdueCount}</span>
                  )}
                </a>
              )}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-bottom-label">SIGNED IN AS</div>
          <div className="sidebar-user">
            <span className="avatar avatar-small">{initials}</span>
            <span className="sidebar-user-copy"><strong>{user.name}</strong><small>{user.role}</small></span>
          </div>
          <div className="sidebar-version"><span /> Live issue monitoring</div>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <button className="mobile-menu icon-button" aria-label="Open navigation"
            aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)}>
            <Icon name={sidebarOpen ? 'close' : 'menu'} />
          </button>
          <div className="topbar-heading">
            <span>WORKSPACE <i>/</i> ENGINEERING</span>
            <strong>Issue command center</strong>
          </div>
          <label className="global-search">
            <Icon name="search" size={17} />
            <input ref={searchRef} aria-label="Search all issues" placeholder="Search issues..."
              value={searchValue} onChange={(event) => onSearchChange(event.target.value)} />
            <kbd>Ctrl K</kbd>
          </label>
          <div className="topbar-actions">
            <div className="popover-anchor">
              <button className={`icon-button notification-button ${notificationsOpen ? 'button-active' : ''}`}
                aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
                aria-expanded={notificationsOpen}
                onClick={() => { setNotificationsOpen(!notificationsOpen); setProfileOpen(false); }}>
                <Icon name="bell" />
                {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
              </button>
              {notificationsOpen && (
                <div className="popover notification-popover">
                  <div className="popover-heading">
                    <div className="notification-heading-copy">
                      <strong>Notifications</strong>
                      <span>{unreadCount} unread</span>
                    </div>
                    <button className="notification-close" aria-label="Close notifications"
                      onClick={() => setNotificationsOpen(false)}>
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                  {notificationError && (
                    <div className="notification-error" role="alert">
                      <span>{notificationError}</span>
                      <button onClick={retryNotifications}>Retry</button>
                    </div>
                  )}
                  {unreadCount > 0 && (
                    <button className="popover-footer" onClick={markAllNotificationsRead}>Mark all as read</button>
                  )}
                  {notificationsLoading ? <p className="notification-empty">Loading notifications...</p>
                    : notifications.length ? notifications.map((notification) => (
                      <button
                        type="button"
                        className={`notification-item ${notification.read ? 'notification-read' : 'notification-unread'}`}
                        key={notification._id}
                        onClick={() => openNotification(notification)}
                      >
                        <span className="notification-icon">{notification.read ? '·' : '!'}</span>
                        <span>
                          <strong>{notification.message}</strong>
                          <small>{new Date(notification.createdAt).toLocaleString()}</small>
                        </span>
                      </button>
                    )) : <p className="notification-empty">You’re all caught up. No notifications yet.</p>}
                </div>
              )}
            </div>
            <div className="popover-anchor">
              <button className={`profile-trigger ${profileOpen ? 'button-active' : ''}`}
                aria-expanded={profileOpen} onClick={() => { setProfileOpen(!profileOpen); setNotificationsOpen(false); }}>
                <span className="avatar">{initials}</span>
                <span className="profile-copy"><strong>{user.name}</strong><small>{user.role}</small></span>
                <span className="profile-chevron">⌄</span>
              </button>
              {profileOpen && (
                <div className="popover profile-popover">
                  <div className="profile-menu-heading"><span className="avatar">{initials}</span>
                    <span><strong>{user.name}</strong><small>{user.role}</small></span></div>
                  <button className="logout-action" onClick={logout}><Icon name="logout" size={16} /> Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
