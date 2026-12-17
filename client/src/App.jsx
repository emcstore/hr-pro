import React, { useEffect, useRef, useState } from 'react';
import { apiFetch, API_BASE, getToken, setToken, employeeApiFetch, getEmployeeToken, setEmployeeToken } from './api';
import { translations } from './i18n';
import { Icons } from './components/Icons';
import { playNotificationChime, unlockNotificationAudio } from './sound';
import LoginPage from './pages/LoginPage';
import EmployeeLoginPage from './pages/EmployeeLoginPage';
import EmployeePortalPage from './pages/EmployeePortalPage';
import DashboardPage from './pages/DashboardPage';
import EmployeesPage from './pages/EmployeesPage';
import BiometricPage from './pages/BiometricPage';
import WorkMissionsPage from './pages/WorkMissionsPage';
import PermissionsPage from './pages/PermissionsPage';
import PayrollPage from './pages/PayrollPage';
import CommunicationsPage from './pages/CommunicationsPage';
import UsersRolesPage from './pages/UsersRolesPage';
import SettingsPage from './pages/SettingsPage';
import PerformancePage from './pages/PerformancePage';
import IdCardPage from './pages/IdCardPage';
import SearchPage from './pages/SearchPage';
import ReportsPage from './pages/ReportsPage';
import JobsPage from './pages/JobsPage';
import PublicJobsPortalPage from './pages/PublicJobsPortalPage';
import AuditArchivePage from './pages/AuditArchivePage';
import InsurancePage from './pages/InsurancePage';
import AttachmentsPage from './pages/AttachmentsPage';
import PayrollReportsPage from './pages/PayrollReportsPage';
import PaymentDuesPage from './pages/PaymentDuesPage';
import BankSheetPage from './pages/BankSheetPage';
import LoansPage from './pages/LoansPage';
import PenaltiesPage from './pages/PenaltiesPage';

function checkIsEmployeeRoute() {
  return (
    window.location.hash === '#employee' ||
    window.location.pathname === '/employee' ||
    window.location.pathname.startsWith('/employee/')
  );
}

function checkIsJobsRoute() {
  return (
    window.location.hash === '#jobs' ||
    window.location.pathname === '/jobs' ||
    window.location.pathname.startsWith('/jobs/')
  );
}

export default function App() {
  const [isEmployeeRoute, setIsEmployeeRoute] = useState(checkIsEmployeeRoute);
  const [isJobsRoute, setIsJobsRoute] = useState(checkIsJobsRoute);
  const [user, setUser] = useState(null);
  const [portalEmployee, setPortalEmployee] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [lang, setLang] = useState(() => localStorage.getItem('hr_pro_lang') || 'ar');
  const [page, setPage] = useState('dashboard');
  const [openGroups, setOpenGroups] = useState({ core: true });
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [preselectedEmployee, setPreselectedEmployee] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [popupAlert, setPopupAlert] = useState(null);
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('hr_pro_sound') !== 'off');
  const soundEnabledRef = useRef(soundEnabled);
  const latestSeenNotifIdRef = useRef(0);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    localStorage.setItem('hr_pro_sound', soundEnabled ? 'on' : 'off');
  }, [soundEnabled]);

  useEffect(() => {
    const unlock = () => unlockNotificationAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const t = translations[lang] || translations.ar;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('hr_pro_lang', lang);
  }, [lang]);

  useEffect(() => {
    const syncRoute = () => {
      setIsEmployeeRoute(checkIsEmployeeRoute());
      setIsJobsRoute(checkIsJobsRoute());
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);

    const onUnauth = () => setUser(null);
    const onEmpUnauth = () => setPortalEmployee(null);
    window.addEventListener('hr-unauthorized', onUnauth);
    window.addEventListener('hr-emp-unauthorized', onEmpUnauth);

    const check = async () => {
      try {
        if (checkIsJobsRoute()) {
          // Public careers application portal needs no auth check
        } else if (checkIsEmployeeRoute()) {
          if (getEmployeeToken()) {
            const d = await employeeApiFetch('/api/employee-portal/me');
            setPortalEmployee(d.employee);
          }
        } else if (getToken()) {
          const d = await apiFetch('/api/auth/me');
          setUser(d.user);
        }
      } catch {
        setToken('');
        setEmployeeToken('');
      } finally {
        setCheckingAuth(false);
      }
    };
    check();

    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hr-unauthorized', onUnauth);
      window.removeEventListener('hr-emp-unauthorized', onEmpUnauth);
    };
  }, []);

  // Real-time system alerts with sound + pop-up for employee leave & permission requests
  useEffect(() => {
    if (!user) return;
    let active = true;
    let initialLoad = true;

    const triggerPopupWithSound = (notif) => {
      if (notif.id <= latestSeenNotifIdRef.current) return;
      latestSeenNotifIdRef.current = notif.id;
      setPopupAlert(notif);
      if (soundEnabledRef.current) {
        playNotificationChime();
      }
    };

    const loadNotifications = async () => {
      try {
        const d = await apiFetch('/api/notifications');
        if (!active) return;
        const list = d.notifications || [];
        setNotifications(list);
        setUnreadCount(d.unreadCount || 0);

        if (initialLoad) {
          initialLoad = false;
          if (list.length > 0) {
            latestSeenNotifIdRef.current = list[0].id;
            const latestUnread = list.find((n) => !n.is_read);
            if (latestUnread) {
              setPopupAlert(latestUnread);
            }
          }
        } else if (list.length > 0 && !list[0].is_read && list[0].id > latestSeenNotifIdRef.current) {
          triggerPopupWithSound(list[0]);
        }
      } catch {}
    };

    loadNotifications();

    const token = getToken();
    const es = token ? new EventSource(`/api/notifications/stream?token=${encodeURIComponent(token)}`) : null;
    if (es) {
      es.onmessage = (ev) => {
        try {
          const notif = JSON.parse(ev.data);
          setNotifications((prev) => [notif, ...prev.filter((x) => x.id !== notif.id)].slice(0, 40));
          setUnreadCount((c) => c + 1);
          triggerPopupWithSound(notif);
        } catch {}
      };
    }

    const timer = setInterval(loadNotifications, 15000);
    return () => {
      active = false;
      clearInterval(timer);
      if (es) es.close();
    };
  }, [user]);

  const markNotificationRead = async (notif) => {
    try {
      if (!notif.is_read) {
        await apiFetch(`/api/notifications/${notif.id}/read`, { method: 'PATCH' });
        setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, is_read: 1 } : n)));
        setUnreadCount((c) => Math.max(0, c - 1));
      }
      setNotifOpen(false);
      setPopupAlert(null);
      setPage(notif.type === 'work_mission' ? 'missions' : notif.type === 'job_application' ? 'jobs' : 'permissions');
    } catch {}
  };

  const markAllNotificationsRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      setUnreadCount(0);
    } catch {}
  };

  const notify = (text, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 4500);
  };

  const hasPerm = (perm) => {
    if (!user) return false;
    return user.role === 'admin' || user.permissions?.includes(perm);
  };

  const toggleLang = () => setLang((l) => (l === 'ar' ? 'en' : 'ar'));

  const navGroups = [
    {
      id: 'core',
      label: t.groupCore,
      icon: Icons.Dashboard,
      items: [
        { id: 'dashboard', label: t.dashboard, icon: Icons.Dashboard, perm: 'dashboard.view' },
        { id: 'jobs', label: t.jobs, icon: Icons.Briefcase, perm: 'recruitment.view' },
      ],
    },
    {
      id: 'employees-group',
      label: t.employees,
      icon: Icons.Users,
      items: [
        { id: 'employees', label: t.employees, icon: Icons.Users, perm: 'employees.view' },
      ],
    },
    {
      id: 'attachments',
      label: t.groupAttachments,
      icon: Icons.Folder,
      items: [
        { id: 'attachments', label: t.attachmentsManage, icon: Icons.Folder, perm: 'employees.view' },
        { id: 'attachments-report', label: t.attachmentsReport, icon: Icons.FileText, perm: 'employees.view' },
      ],
    },
    {
      id: 'attendance',
      label: t.groupAttendance,
      icon: Icons.Fingerprint,
      items: [
        { id: 'biometric', label: t.biometric, icon: Icons.Fingerprint, perm: 'attendance.view' },
        { id: 'missions', label: t.missions, icon: Icons.Briefcase, perm: 'attendance.view' },
        { id: 'permissions', label: t.permissions, icon: Icons.Clock, perm: 'permissions.view' },
      ],
    },
    {
      id: 'finance',
      label: t.groupFinance,
      icon: Icons.Wallet,
      items: [
        { id: 'payroll', label: t.payroll, icon: Icons.Wallet, perm: 'payroll.view' },
        { id: 'payroll-reports', label: t.payrollReports, icon: Icons.FileText, perm: 'payroll.view' },
        { id: 'bank-sheet', label: t.bankSheet, icon: Icons.CreditCard, perm: 'payroll.view' },
        { id: 'search-settlements', label: t.searchSettlements, icon: Icons.Search, perm: 'payroll.view' },
        { id: 'report-settlements', label: t.reportSettlements, icon: Icons.FileText, perm: 'payroll.view' },
      ],
    },
    {
      id: 'loans_penalties',
      label: t.groupLoansPenalties,
      icon: Icons.Coins,
      items: [
        { id: 'loans', label: t.loans, icon: Icons.Coins, perm: 'payroll.view' },
        { id: 'loans-report', label: t.loansReport, icon: Icons.FileText, perm: 'payroll.view' },
        { id: 'penalties', label: t.penalties, icon: Icons.AlertTriangle, perm: 'payroll.view' },
        { id: 'penalties-report', label: t.penaltiesReport, icon: Icons.FileText, perm: 'payroll.view' },
      ],
    },
    {
      id: 'insurance',
      label: t.groupInsurance,
      icon: Icons.Shield,
      items: [
        { id: 'insurance-monthly', label: t.insuranceMonthly, icon: Icons.Shield, perm: 'payroll.view' },
        { id: 'insurance-employee', label: t.insuranceEmployee, icon: Icons.Users, perm: 'payroll.view' },
        { id: 'insurance-reports', label: t.insuranceReports, icon: Icons.FileText, perm: 'payroll.view' },
      ],
    },
    {
      id: 'search',
      label: t.groupSearch,
      icon: Icons.Search,
      items: [
        { id: 'search-employees', label: t.searchEmployees, icon: Icons.Search, perm: 'employees.view' },
        { id: 'search-attendance', label: t.searchAttendance, icon: Icons.Search, perm: 'attendance.view' },
        { id: 'search-permissions', label: t.searchPermissions, icon: Icons.Search, perm: 'permissions.view' },
        { id: 'search-payroll', label: t.searchPayroll, icon: Icons.Search, perm: 'payroll.view' },
        { id: 'search-communications', label: t.searchCommunications, icon: Icons.Search, perm: 'communications.send' },
      ],
    },
    {
      id: 'reports',
      label: t.groupReports,
      icon: Icons.FileText,
      items: [
        { id: 'report-employees', label: t.reportEmployees, icon: Icons.FileText, perm: 'employees.view' },
        { id: 'report-attendance', label: t.reportAttendance, icon: Icons.FileText, perm: 'attendance.view' },
        { id: 'report-permissions', label: t.reportPermissions, icon: Icons.FileText, perm: 'permissions.view' },
        { id: 'report-communications', label: t.reportCommunications, icon: Icons.FileText, perm: 'communications.send' },
      ],
    },
    {
      id: 'communications-group',
      label: t.communications,
      icon: Icons.Mail,
      items: [
        { id: 'communications', label: t.communications, icon: Icons.Mail, perm: 'communications.send' },
      ],
    },
    {
      id: 'payment-dues-group',
      label: t.paymentDues,
      icon: Icons.Banknote,
      items: [
        { id: 'payment-dues', label: t.paymentDues, icon: Icons.Banknote, perm: 'payroll.view' },
        { id: 'payment-dues-reports', label: lang === 'ar' ? 'تقارير المستحقات' : 'Dues Reports', icon: Icons.FileText, perm: 'payroll.view' },
      ],
    },
    {
      id: 'performance-group',
      label: lang === 'ar' ? 'تقييم الأداء' : 'Performance',
      icon: Icons.Award || Icons.FileText,
      items: [
        { id: 'performance', label: lang === 'ar' ? 'تقييم الأداء' : 'Performance Evaluation', icon: Icons.Award || Icons.FileText, perm: 'employees.view' },
        { id: 'performance-reports', label: lang === 'ar' ? 'تقارير الأداء' : 'Performance Reports', icon: Icons.FileText, perm: 'employees.view' },
      ],
    },
    {
      id: 'id-card-group',
      label: lang === 'ar' ? 'طباعة الهوية' : 'ID Card Printing',
      icon: Icons.CreditCard || Icons.FileText,
      items: [
        { id: 'id-card-print', label: lang === 'ar' ? 'طباعة الهوية' : 'Print ID Card', icon: Icons.CreditCard || Icons.FileText, perm: 'employees.view' },
        { id: 'id-card-reports', label: lang === 'ar' ? 'تقارير طباعة' : 'Printing Reports', icon: Icons.FileText, perm: 'employees.view' },
      ],
    },
    {
      id: 'admin',
      label: t.groupAdmin,
      icon: Icons.Settings,
      items: [
        { id: 'operations-log', label: t.operationsLog, icon: Icons.FileText, perm: 'audit.view' },
        { id: 'errors-log', label: t.errorsLog, icon: Icons.Shield, perm: 'audit.view' },
        { id: 'users', label: t.users, icon: Icons.Shield, perm: 'users.manage' },
        { id: 'settings', label: t.settings, icon: Icons.Settings, perm: 'settings.manage' },
        { id: 'backup', label: lang === 'ar' ? 'نسخة احتياطية' : 'Backup', icon: Icons.Download || Icons.FileText, perm: 'settings.manage' },
      ],
    },
  ];

  const toggleGroup = (groupId) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  useEffect(() => {
    const owner = navGroups.find((g) => g.items.some((it) => it.id === page));
    if (owner) {
      setOpenGroups((prev) => (prev[owner.id] ? prev : { ...prev, [owner.id]: true }));
    }
  }, [page]);

  const handleLogout = () => {
    setToken('');
    setUser(null);
  };

  const handleEmployeeLogout = () => {
    setEmployeeToken('');
    setPortalEmployee(null);
  };

  if (checkingAuth) {
    return <div style={{ padding: 48, textAlign: 'center' }}>...</div>;
  }

  if (isJobsRoute) {
    return <PublicJobsPortalPage lang={lang} onToggleLang={toggleLang} />;
  }

  if (isEmployeeRoute) {
    if (portalEmployee) {
      return (
        <>
          <EmployeePortalPage
            employee={portalEmployee}
            lang={lang}
            onToggleLang={toggleLang}
            onLogout={handleEmployeeLogout}
            notify={notify}
          />
          <div className="toast-stack">
            {toasts.map((toast) => (
              <div key={toast.id} className={`toast toast-${toast.type}`}>
                <span>{toast.text}</span>
              </div>
            ))}
          </div>
        </>
      );
    }
    return (
      <EmployeeLoginPage
        onEmployeeLogin={setPortalEmployee}
        lang={lang}
        onToggleLang={toggleLang}
      />
    );
  }

  if (!user) {
    return (
      <LoginPage
        onLogin={setUser}
        lang={lang}
        onToggleLang={toggleLang}
      />
    );
  }

  const activeTitle =
    navGroups.flatMap((g) => g.items).find((i) => i.id === page)?.label || t.dashboard;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-logo">HR</div>
          <div style={{ minWidth: 0 }}>
            <div className="brand-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>{t.appName}</span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  padding: '2px 6px',
                  borderRadius: 6,
                  background: 'rgba(56, 189, 248, 0.18)',
                  color: '#7dd3fc',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  letterSpacing: '0.04em',
                }}
              >
                EMC
              </span>
            </div>
            <div className="brand-sub">{t.appSub}</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {navGroups.map((group) => {
            const visibleItems = group.items.filter((it) => hasPerm(it.perm));
            if (visibleItems.length === 0) return null;
            const hasActive = visibleItems.some((it) => it.id === page);
            const isOpen = Boolean(openGroups[group.id]);
            const GroupIcon = group.icon || Icons.Folder;

            return (
              <div key={group.id} className={`nav-group ${isOpen ? 'open' : ''} ${hasActive ? 'has-active' : ''}`}>
                <button
                  type="button"
                  className="nav-group-btn"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isOpen}
                >
                  <span className="nav-group-left">
                    <span className="nav-group-icon">
                      <GroupIcon size={15} />
                    </span>
                    <span className="nav-group-title">{group.label}</span>
                  </span>
                  <span className="nav-group-meta">
                    <span className="nav-group-count">{visibleItems.length}</span>
                    <span className="nav-group-chevron">
                      <Icons.ChevronDown size={15} />
                    </span>
                  </span>
                </button>

                <div className="nav-group-collapse">
                  <div className="nav-group-items">
                    {visibleItems.map((item) => {
                      const IconComp = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`nav-item ${page === item.id ? 'active' : ''}`}
                          onClick={() => { setPage(item.id); setSidebarOpen(false); }}
                        >
                          <IconComp size={16} />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="flex items-center gap-3">
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #6366f1 0%, #0ea5e9 100%)',
                color: '#fff',
                fontWeight: 800,
                fontSize: 14,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                boxShadow: '0 4px 12px rgba(79, 70, 229, 0.35)',
              }}
            >
              {(user.full_name || user.username || 'U').trim().charAt(0)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user.full_name}
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>{user.role} • {user.username}</div>
            </div>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="flex items-center gap-3">
            <button className="btn btn-outline btn-sm mobile-menu-btn" onClick={() => setSidebarOpen((s) => !s)}>
              <Icons.Menu size={18} />
            </button>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{activeTitle}</h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-muted">{t.month}:</span>
              <input
                type="month"
                className="form-control"
                style={{ width: 155, padding: '6px 10px' }}
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </div>

            {/* Sound Toggle / Test */}
            <button
              className="btn btn-outline btn-sm"
              style={{ padding: '7px 10px', color: soundEnabled ? 'var(--primary)' : 'var(--text-muted)' }}
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) {
                  unlockNotificationAudio();
                  playNotificationChime();
                  notify(lang === 'ar' ? 'تم تفعيل صوت التنبيهات واختباره' : 'Alert sound enabled & tested');
                } else {
                  notify(lang === 'ar' ? 'تم كتم صوت التنبيهات' : 'Alert sound muted', 'info');
                }
              }}
              title={soundEnabled ? (lang === 'ar' ? 'صوت التنبيه مفعّل (اضغط للكتم)' : 'Sound On') : (lang === 'ar' ? 'صوت التنبيه مكتوم (اضغط للتفعيل)' : 'Sound Muted')}
            >
              {soundEnabled ? <Icons.VolumeOn size={17} /> : <Icons.VolumeOff size={17} />}
            </button>

            {/* Notifications Bell */}
            <div style={{ position: 'relative' }}>
              <button
                className="btn btn-outline btn-sm"
                style={{ position: 'relative', padding: '7px 10px' }}
                onClick={() => setNotifOpen((o) => !o)}
                title={lang === 'ar' ? 'تنبيهات الطلبات' : 'Notifications'}
              >
                <Icons.Bell size={17} />
                {unreadCount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -6,
                      insetInlineEnd: -6,
                      background: 'var(--rose)',
                      color: '#fff',
                      fontSize: 11,
                      fontWeight: 800,
                      minWidth: 19,
                      height: 19,
                      borderRadius: 999,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 5px',
                    }}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  className="card"
                  style={{
                    position: 'absolute',
                    top: 44,
                    insetInlineEnd: 0,
                    width: 360,
                    maxWidth: '90vw',
                    zIndex: 80,
                    boxShadow: 'var(--shadow-lg)',
                  }}
                >
                  <div className="card-header" style={{ padding: '12px 14px' }}>
                    <span className="font-bold text-sm">
                      {lang === 'ar' ? `التنبيهات (${unreadCount} غير مقروء)` : `Alerts (${unreadCount} unread)`}
                    </span>
                    {unreadCount > 0 && (
                      <button className="btn btn-ghost btn-sm" style={{ fontSize: 11.5 }} onClick={markAllNotificationsRead}>
                        {lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}
                      </button>
                    )}
                  </div>
                  <div style={{ maxHeight: 340, overflowY: 'auto' }}>
                    {notifications.length === 0 ? (
                      <div style={{ padding: 22, textAlign: 'center' }} className="text-xs text-muted">
                        {lang === 'ar' ? 'لا توجد تنبيهات حالياً' : 'No alerts yet'}
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => markNotificationRead(n)}
                          style={{
                            padding: '11px 14px',
                            borderBottom: '1px solid var(--border)',
                            cursor: 'pointer',
                            background: n.is_read ? '#fff' : 'var(--primary-soft)',
                          }}
                        >
                          <div className="flex justify-between items-center">
                            <span className="font-bold text-sm" style={{ color: n.is_read ? 'var(--text)' : 'var(--primary)' }}>
                              {n.title}
                            </span>
                            {!n.is_read && <span className="badge badge-rose" style={{ fontSize: 10 }}>{lang === 'ar' ? 'جديد' : 'New'}</span>}
                          </div>
                          <div className="text-xs" style={{ marginTop: 4, lineHeight: 1.5 }}>{n.message}</div>
                          <div className="text-xs text-muted" style={{ marginTop: 4 }}>{n.created_at}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button className="btn btn-outline btn-sm" onClick={toggleLang}>
              <Icons.Globe size={15} /> {lang === 'ar' ? 'English' : 'العربية'}
            </button>

            <button
              className="btn btn-outline btn-sm"
              style={{ color: 'var(--rose)', borderColor: 'rgba(225, 29, 72, 0.35)' }}
              onClick={handleLogout}
              title={t.logout}
            >
              <Icons.LogOut size={15} /> {t.logout}
            </button>
          </div>
        </header>

        <main className="page-content">
          {page === 'dashboard' && <DashboardPage month={month} lang={lang} onNavigate={setPage} />}
          {page.startsWith('search-') && (
            <SearchPage section={page.replace('search-', '')} lang={lang} onNavigate={setPage} />
          )}
          {page.startsWith('report-') && (
            <ReportsPage reportType={page.replace('report-', '')} month={month} lang={lang} notify={notify} />
          )}
          {page === 'settlements-view' && (
            <ReportsPage
              reportType="settlements"
              titleOverride={t.settlementsView}
              month={month}
              lang={lang}
              notify={notify}
            />
          )}
          {page === 'employees' && (
            <EmployeesPage
              lang={lang}
              t={t}
              user={user}
              notify={notify}
              onQuickMessage={(emp) => {
                setPreselectedEmployee(emp);
                setPage('communications');
              }}
            />
          )}
          {page === 'attachments' && (
            <AttachmentsPage view="manage" lang={lang} user={user} notify={notify} onNavigate={setPage} />
          )}
          {page === 'attachments-report' && (
            <AttachmentsPage view="report" lang={lang} user={user} notify={notify} onNavigate={setPage} />
          )}
          {page === 'jobs' && <JobsPage lang={lang} user={user} notify={notify} />}
          {page === 'biometric' && <BiometricPage month={month} lang={lang} user={user} notify={notify} />}
          {page === 'missions' && <WorkMissionsPage month={month} lang={lang} user={user} notify={notify} />}
          {page === 'permissions' && <PermissionsPage month={month} lang={lang} user={user} notify={notify} />}
          {page === 'payroll' && <PayrollPage month={month} lang={lang} user={user} notify={notify} onNavigate={setPage} />}
          {page === 'payroll-reports' && <PayrollReportsPage month={month} lang={lang} notify={notify} />}
          {(page === 'payment-dues' || page === 'payment-dues-reports') && (
            <PaymentDuesPage month={month} lang={lang} user={user} notify={notify} reportMode={page === 'payment-dues-reports'} />
          )}
          {page === 'bank-sheet' && <BankSheetPage month={month} lang={lang} user={user} notify={notify} />}
          {page === 'loans' && <LoansPage view="manage" month={month} lang={lang} user={user} notify={notify} />}
          {page === 'loans-report' && <LoansPage view="report" month={month} lang={lang} user={user} notify={notify} />}
          {page === 'penalties' && <PenaltiesPage view="manage" month={month} lang={lang} user={user} notify={notify} />}
          {page === 'penalties-report' && <PenaltiesPage view="report" month={month} lang={lang} user={user} notify={notify} />}
          {page.startsWith('insurance-') && (
            <InsurancePage view={page.replace('insurance-', '')} month={month} lang={lang} notify={notify} />
          )}
          {page === 'communications' && <CommunicationsPage lang={lang} notify={notify} preselectedEmployee={preselectedEmployee} />}
          {page === 'operations-log' && <AuditArchivePage mode="operations" lang={lang} notify={notify} />}
          {page === 'errors-log' && <AuditArchivePage mode="errors" lang={lang} notify={notify} />}
          {page === 'users' && <UsersRolesPage lang={lang} notify={notify} />}
          {(page === 'id-card-print' || page === 'id-card-reports') && (
            <IdCardPage lang={lang} notify={notify} reportMode={page === 'id-card-reports'} />
          )}
          {page === 'settings' && <SettingsPage lang={lang} notify={notify} />}
          {(page === 'performance' || page === 'performance-reports') && (
            <PerformancePage lang={lang} month={month} notify={notify} reportMode={page === 'performance-reports'} />
          )}
          {page === 'backup' && (
            <div className="card" style={{ maxWidth: 560, margin: '24px auto', padding: 24 }}>
              <h3 style={{ marginTop: 0, marginBottom: 8 }}>
                {lang === 'ar' ? 'نسخة احتياطية لقاعدة البيانات' : 'Database Backup'}
              </h3>
              <p className="text-muted" style={{ marginBottom: 20, fontSize: 14 }}>
                {lang === 'ar'
                  ? 'قم بتحميل نسخة احتياطية كاملة من قاعدة بيانات النظام (الموظفين، الرواتب، الحضور، الإعدادات) بصيغة SQLite.'
                  : 'Download a full SQLite backup of the system database.'}
              </p>
              <button
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    const res = await fetch(`${API_BASE}/api/backup/download`, {
                      headers: { Authorization: `Bearer ${getToken()}` },
                    });
                    if (!res.ok) throw new Error('Backup download failed');
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `hr-backup-${new Date().toISOString().slice(0, 10)}.db`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                    notify(lang === 'ar' ? 'تم تحميل النسخة الاحتياطية بنجاح' : 'Backup downloaded', 'success');
                  } catch (err) {
                    notify(err.message || 'Error', 'error');
                  }
                }}
              >
                {lang === 'ar' ? 'تحميل نسخة احتياطية الآن' : 'Download Backup Now'}
              </button>
            </div>
          )}
        </main>
      </div>

      {/* Real-time Pop-up Notification Modal */}
      {popupAlert && (
        <div className="modal-backdrop" style={{ zIndex: 150 }}>
          <div className="modal-box" style={{ maxWidth: 480, border: '2px solid var(--primary)' }}>
            <div
              className="modal-header"
              style={{
                background: 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)',
                color: '#fff',
                borderBottom: 'none',
              }}
            >
              <div className="flex items-center gap-3">
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.2)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icons.Bell size={20} />
                </div>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>
                    {lang === 'ar' ? 'تنبيه جديد وارد' : 'New HR Alert'}
                  </div>
                  <div style={{ fontSize: 12, opacity: 0.9 }}>
                    {popupAlert.title}
                  </div>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-sm"
                style={{ color: '#fff' }}
                onClick={() => setPopupAlert(null)}
              >
                <Icons.X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ padding: 24 }}>
              <div
                style={{
                  padding: 16,
                  borderRadius: 12,
                  background: 'var(--primary-soft)',
                  border: '1px solid #c7d2fe',
                  fontSize: 15,
                  fontWeight: 600,
                  lineHeight: 1.7,
                  color: 'var(--text)',
                }}
              >
                {popupAlert.message}
              </div>
              <div className="text-xs text-muted mt-3">
                {lang === 'ar' ? 'توقيت الطلب:' : 'Submitted at:'} {popupAlert.created_at}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setPopupAlert(null)}>
                {lang === 'ar' ? 'إغلاق' : 'Dismiss'}
              </button>
              <button className="btn btn-primary" onClick={() => markNotificationRead(popupAlert)}>
                <Icons.Check size={16} /> {lang === 'ar' ? 'مراجعة الطلب واعتماده' : 'Review & Approve'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div className="toast-stack">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.type}`}>
            <span>{toast.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
