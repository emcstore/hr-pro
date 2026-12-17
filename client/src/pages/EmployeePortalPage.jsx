import React, { useEffect, useState } from 'react';
import { employeeApiFetch, getEmployeeToken } from '../api';
import { Icons } from '../components/Icons';
import { playNotificationChime, unlockNotificationAudio } from '../sound';

const REQUEST_TYPES = [
  { value: 'casual_leave', ar: 'إجازة عارضة', en: 'Casual Leave', kind: 'leave' },
  { value: 'annual_leave', ar: 'إجازة اعتيادي', en: 'Annual Leave', kind: 'leave' },
  { value: 'sick_leave', ar: 'إجازة مرضي', en: 'Sick Leave', kind: 'leave' },
  { value: 'unpaid_leave', ar: 'إجازة بدون مرتب', en: 'Unpaid Leave', kind: 'leave' },
  { value: 'maternity_leave', ar: 'إجازة وضع (للسيدات)', en: 'Maternity Leave (Ladies)', kind: 'leave', femaleOnly: true },
  { value: 'childcare_leave', ar: 'إجازة رعاية طفل (للسيدات)', en: 'Childcare Leave (Ladies)', kind: 'leave', femaleOnly: true },
  { value: 'work_mission', ar: 'مأمورية عمل', en: 'Work Mission', kind: 'leave' },
  { value: 'late_arrival_permission', ar: 'إذن تأخير صباحي', en: 'Late Arrival Permission', kind: 'permission' },
  { value: 'early_leave_permission', ar: 'إذن انصراف مبكر', en: 'Early Leave Permission', kind: 'permission' },
  { value: 'personal_hours_permission', ar: 'إذن ساعات شخصية', en: 'Personal Hours Permission', kind: 'permission' },
];

export default function EmployeePortalPage({ employee, lang, onToggleLang, onLogout, notify }) {
  const [requests, setRequests] = useState([]);
  const [missions, setMissions] = useState([]);
  const [historyTab, setHistoryTab] = useState('leaves');
  const [balances, setBalances] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [quotaPopup, setQuotaPopup] = useState(null);
  const [empNotifs, setEmpNotifs] = useState([]);
  const [empUnread, setEmpUnread] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [form, setForm] = useState({
    type: 'casual_leave',
    date: new Date().toISOString().slice(0, 10),
    end_date: new Date().toISOString().slice(0, 10),
    from_time: '09:00',
    to_time: '14:00',
    hours: 2,
    destination: '',
    reason: '',
  });

  const isAr = lang === 'ar';
  const isFemale = employee?.gender === 'female';
  const availableTypes = REQUEST_TYPES.filter((rt) => !rt.femaleOnly || isFemale);
  const isWorkMission = form.type === 'work_mission';
  const selectedMeta = REQUEST_TYPES.find((r) => r.value === form.type);
  const isLeave = selectedMeta?.kind === 'leave';
  const isDateRangeLeave = ['unpaid_leave', 'maternity_leave', 'childcare_leave'].includes(form.type);
  const daysCount =
    form.date && form.end_date && form.end_date >= form.date
      ? Math.floor((new Date(form.end_date) - new Date(form.date)) / 86400000) + 1
      : 0;

  const loadData = async (targetDate = form.date) => {
    try {
      const [reqData, bal] = await Promise.all([
        employeeApiFetch('/api/employee-portal/requests'),
        employeeApiFetch(`/api/employee-portal/balances?date=${encodeURIComponent(targetDate)}`),
      ]);
      setRequests(Array.isArray(reqData) ? reqData : (reqData.leaves || []));
      setMissions(Array.isArray(reqData) ? [] : (reqData.missions || []));
      setBalances(bal);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(form.date);
  }, [form.date]);

  useEffect(() => {
    const unlock = () => unlockNotificationAudio();
    window.addEventListener('pointerdown', unlock, { once: true });

    let active = true;
    employeeApiFetch('/api/employee-portal/photo')
      .then((d) => {
        if (active && d?.has_photo && d?.data_url) setPhotoUrl(d.data_url);
        else if (active) setPhotoUrl('');
      })
      .catch(() => {});

    const loadEmpNotifs = async () => {
      try {
        const d = await employeeApiFetch('/api/employee-portal/notifications');
        if (!active) return;
        setEmpNotifs(d.notifications || []);
        setEmpUnread(d.unreadCount || 0);
      } catch {}
    };
    loadEmpNotifs();

    const token = getEmployeeToken();
    const es = token
      ? new EventSource(`/api/employee-portal/notifications/stream?token=${encodeURIComponent(token)}`)
      : null;
    if (es) {
      es.onmessage = (ev) => {
        try {
          const n = JSON.parse(ev.data);
          setEmpNotifs((prev) => [n, ...prev.filter((x) => x.id !== n.id)].slice(0, 30));
          setEmpUnread((c) => c + 1);
          playNotificationChime();
          notify(`${n.title}: ${n.message}`, 'info');
          loadData(form.date);
        } catch {}
      };
    }

    const timer = setInterval(loadEmpNotifs, 20000);
    return () => {
      active = false;
      clearInterval(timer);
      if (es) es.close();
      window.removeEventListener('pointerdown', unlock);
    };
  }, []);

  const markEmpNotifRead = async (n) => {
    try {
      if (!n.is_read) {
        await employeeApiFetch(`/api/employee-portal/notifications/${n.id}/read`, { method: 'PATCH' });
        setEmpNotifs((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: 1 } : x)));
        setEmpUnread((c) => Math.max(0, c - 1));
      }
      setNotifOpen(false);
    } catch {}
  };

  const markAllEmpNotifsRead = async () => {
    try {
      await employeeApiFetch('/api/employee-portal/notifications/read-all', { method: 'POST' });
      setEmpNotifs((prev) => prev.map((x) => ({ ...x, is_read: 1 })));
      setEmpUnread(0);
    } catch {}
  };

  const calcHours = (from, to) => {
    if (!from || !to) return 0;
    const [fh, fm] = from.split(':').map(Number);
    const [th, tm] = to.split(':').map(Number);
    if (Number.isNaN(fh) || Number.isNaN(th)) return 0;
    return Math.max(0, Math.round((((th * 60 + tm) - (fh * 60 + fm)) / 60) * 100) / 100);
  };

  const getQuotaStatusForType = (typeVal) => {
    if (!balances) return { allowed: true, label: '' };
    if (typeVal === 'sick_leave') {
      return {
        allowed: true,
        unlimited: true,
        label: isAr ? `الإجازة المرضية بدون رصيد محدد (المسجل: ${balances.sick_leave?.used || 0})` : 'Sick leave has no balance limit',
      };
    }
    if (typeVal === 'unpaid_leave') {
      return {
        allowed: true,
        unlimited: true,
        label: isAr ? 'إجازة بدون مرتب — متاحة بدون حد رصيد وتُخصم من الراتب' : 'Unpaid leave — no quota limit (deducted from salary)',
      };
    }
    if (typeVal === 'maternity_leave') {
      return {
        allowed: isFemale,
        unlimited: true,
        label: isAr ? 'إجازة وضع مدفوعة الأجر (مخصصة للسيدات)' : 'Paid maternity leave (female employees only)',
      };
    }
    if (typeVal === 'childcare_leave') {
      return {
        allowed: isFemale,
        unlimited: true,
        label: isAr ? 'إجازة رعاية طفل بدون مرتب (مخصصة للسيدات)' : 'Childcare leave (female employees only)',
      };
    }
    if (typeVal === 'work_mission') {
      return {
        allowed: true,
        unlimited: true,
        label: isAr ? 'مأمورية عمل مدفوعة الأجر — لا تخصم من رصيد الإجازات أو الراتب' : 'Paid work mission — no leave quota deduction',
      };
    }
    if (typeVal === 'casual_leave') {
      const b = balances.casual_leave;
      return {
        allowed: b.remaining > 0,
        quota: b.quota,
        used: b.used,
        remaining: b.remaining,
        label: isAr
          ? `رصيد العارضة (${balances.academicYear.start} إلى ${balances.academicYear.end}): المسموح ${b.quota} | المستخدم ${b.used} | المتبقي ${b.remaining}`
          : `Casual Leave: Allowed ${b.quota} | Used ${b.used} | Remaining ${b.remaining}`,
      };
    }
    if (typeVal === 'annual_leave') {
      const b = balances.annual_leave;
      return {
        allowed: b.remaining > 0,
        quota: b.quota,
        used: b.used,
        remaining: b.remaining,
        label: isAr
          ? `رصيد الاعتيادي (${balances.academicYear.start} إلى ${balances.academicYear.end}): المسموح ${b.quota} | المستخدم ${b.used} | المتبقي ${b.remaining}`
          : `Annual Leave: Allowed ${b.quota} | Used ${b.used} | Remaining ${b.remaining}`,
      };
    }
    const p = balances.permissions;
    return {
      allowed: p.remaining > 0,
      quota: p.quota,
      used: p.used,
      remaining: p.remaining,
      label: isAr
        ? `رصيد الأذونات لشهر (${balances.month}): الحد الشهري ${p.quota} | المستخدم ${p.used} | المتبقي ${p.remaining}`
        : `Monthly Permissions (${balances.month}): Allowed ${p.quota} | Used ${p.used} | Remaining ${p.remaining}`,
    };
  };

  const currentEligibility = getQuotaStatusForType(form.type);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!currentEligibility.allowed) {
      const typeName = isAr ? selectedMeta?.ar : selectedMeta?.en;
      setQuotaPopup({
        title: isAr ? `تجاوز رصيد ${typeName}` : `${typeName} Quota Exceeded`,
        message: isAr
          ? `عفواً، لا يمكن إرسال طلب (${typeName}) لأنك تعدّيت الرصيد المسموح لك.`
          : `Sorry, you cannot submit (${typeName}) because your quota is exhausted.`,
        details: currentEligibility.label,
        balances,
      });
      return;
    }

    setSubmitting(true);
    try {
      if (isWorkMission) {
        await employeeApiFetch('/api/employee-portal/work-missions', {
          method: 'POST',
          body: {
            date: form.date,
            from_time: form.from_time,
            to_time: form.to_time,
            destination: form.destination,
            reason: form.reason,
          },
        });
        notify(isAr ? 'تم إرسال مأمورية العمل بنجاح ووصل تنبيه للإدارة' : 'Work mission submitted');
        setForm((prev) => ({ ...prev, destination: '', reason: '' }));
        setHistoryTab('missions');
      } else {
        await employeeApiFetch('/api/employee-portal/requests', {
          method: 'POST',
          body: {
            ...form,
            end_date: isDateRangeLeave ? form.end_date : form.date,
            hours: isLeave ? 0 : form.hours,
          },
        });
        notify(isAr ? 'تم إرسال الطلب بنجاح وظهر فوراً لدى إدارة الموارد البشرية' : 'Request submitted and synced to HR');
        setForm((prev) => ({ ...prev, reason: '' }));
        setHistoryTab('leaves');
      }
      loadData(form.date);
    } catch (err) {
      if (err.data?.code === 'QUOTA_EXCEEDED') {
        const typeName = isAr ? selectedMeta?.ar : selectedMeta?.en;
        setQuotaPopup({
          title: isAr ? `تجاوز رصيد ${typeName}` : `${typeName} Quota Exceeded`,
          message: err.message,
          details: currentEligibility.label,
          balances: err.data.balances || balances,
        });
      } else {
        notify(err.message, 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const getTypeLabel = (val) => {
    const found = REQUEST_TYPES.find((x) => x.value === val);
    return found ? (isAr ? found.ar : found.en) : val;
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedCount = requests.filter((r) => r.status === 'approved').length;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      {/* Top Navbar */}
      <header className="topbar" style={{ background: '#0f172a', color: '#fff', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <div className="flex items-center gap-3">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={employee.full_name}
              style={{
                width: 42,
                height: 42,
                borderRadius: '50%',
                objectFit: 'cover',
                border: '2px solid rgba(255,255,255,0.35)',
                flexShrink: 0,
              }}
            />
          ) : (
            <div className="brand-logo">HR</div>
          )}
          <div>
            <div className="brand-title">{isAr ? 'بوابة الخدمة الذاتية للموظف' : 'Employee Self-Service Portal'}</div>
            <div className="brand-sub">
              {employee.full_name} ({employee.emp_code}) • {isAr ? employee.department_name_ar : employee.department_name_en}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
          {/* Logged-in Employee Name Pill */}
          <div
            className="flex items-center gap-2"
            style={{
              background: 'rgba(255,255,255,0.1)',
              border: '1px solid rgba(255,255,255,0.18)',
              borderRadius: 10,
              padding: '5px 12px',
              color: '#fff',
            }}
          >
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={employee.full_name}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '1.5px solid rgba(255,255,255,0.45)',
                  flexShrink: 0,
                }}
              />
            ) : (
              <Icons.Users size={15} />
            )}
            <span style={{ fontSize: 13.5, fontWeight: 700 }}>{employee.full_name}</span>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>({employee.emp_code})</span>
          </div>

          {/* Employee Notifications Bell */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{
                position: 'relative',
                padding: '7px 10px',
                background: 'rgba(255,255,255,0.1)',
                color: '#fff',
                borderColor: 'rgba(255,255,255,0.22)',
              }}
              onClick={() => setNotifOpen((o) => !o)}
              title={isAr ? 'التنبيهات' : 'Notifications'}
            >
              <Icons.Bell size={17} />
              {empUnread > 0 && (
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
                  {empUnread}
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
                  width: 340,
                  maxWidth: '90vw',
                  zIndex: 90,
                  boxShadow: 'var(--shadow-lg)',
                  color: 'var(--text)',
                }}
              >
                <div className="card-header" style={{ padding: '12px 14px' }}>
                  <span className="font-bold text-sm">
                    {isAr ? `تنبيهاتي (${empUnread} غير مقروء)` : `My Alerts (${empUnread})`}
                  </span>
                  {empUnread > 0 && (
                    <button type="button" className="btn btn-ghost btn-sm" style={{ fontSize: 11.5 }} onClick={markAllEmpNotifsRead}>
                      {isAr ? 'تحديد الكل كمقروء' : 'Mark all read'}
                    </button>
                  )}
                </div>
                <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                  {empNotifs.length === 0 ? (
                    <div style={{ padding: 22, textAlign: 'center' }} className="text-xs text-muted">
                      {isAr ? 'لا توجد تنبيهات حالياً' : 'No notifications yet'}
                    </div>
                  ) : (
                    empNotifs.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => markEmpNotifRead(n)}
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
                          {!n.is_read && <span className="badge badge-rose" style={{ fontSize: 10 }}>{isAr ? 'جديد' : 'New'}</span>}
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

          <button
            className="btn btn-outline btn-sm"
            style={{ background: 'rgba(255,255,255,0.08)', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }}
            onClick={onToggleLang}
          >
            <Icons.Globe size={15} /> {isAr ? 'English' : 'العربية'}
          </button>
          <button
            className="btn btn-outline btn-sm"
            style={{ background: 'rgba(225,29,72,0.2)', color: '#fecdd3', borderColor: 'rgba(244,63,94,0.35)' }}
            onClick={onLogout}
          >
            <Icons.LogOut size={15} /> {isAr ? 'خروج' : 'Sign Out'}
          </button>
        </div>
      </header>

      <main className="page-content" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Leave & Permission Balances Cards */}
        <div className="grid-kpi">
          <div className="kpi-card">
            <div>
              <div className="kpi-label">{isAr ? 'رصيد الإجازة العارضة (العام الدراسي)' : 'Casual Leave (Academic Year)'}</div>
              <div className="kpi-value" style={{ color: (balances?.casual_leave.remaining ?? 1) > 0 ? 'var(--emerald)' : 'var(--rose)' }}>
                {balances ? balances.casual_leave.remaining : '—'} <span style={{ fontSize: 13, fontWeight: 600 }}>{isAr ? 'متبقي' : 'left'}</span>
              </div>
              <div className="kpi-sub">
                {balances ? `${isAr ? 'المسموح:' : 'Quota:'} ${balances.casual_leave.quota} • ${isAr ? 'المستخدم:' : 'Used:'} ${balances.casual_leave.used}` : '...'}
              </div>
            </div>
            <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}><Icons.Clock size={20} /></div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">{isAr ? 'رصيد الإجازة الاعتيادي (العام الدراسي)' : 'Annual Leave (Academic Year)'}</div>
              <div className="kpi-value" style={{ color: (balances?.annual_leave.remaining ?? 1) > 0 ? 'var(--primary)' : 'var(--rose)' }}>
                {balances ? balances.annual_leave.remaining : '—'} <span style={{ fontSize: 13, fontWeight: 600 }}>{isAr ? 'متبقي' : 'left'}</span>
              </div>
              <div className="kpi-sub">
                {balances ? `${isAr ? 'المسموح:' : 'Quota:'} ${balances.annual_leave.quota} • ${isAr ? 'المستخدم:' : 'Used:'} ${balances.annual_leave.used}` : '...'}
              </div>
            </div>
            <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}><Icons.Users size={20} /></div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">{isAr ? `الأذونات الشهرية (${balances?.month || ''})` : `Monthly Permissions`}</div>
              <div className="kpi-value" style={{ color: (balances?.permissions.remaining ?? 1) > 0 ? 'var(--amber)' : 'var(--rose)' }}>
                {balances ? balances.permissions.remaining : '—'} <span style={{ fontSize: 13, fontWeight: 600 }}>{isAr ? 'متبقي' : 'left'}</span>
              </div>
              <div className="kpi-sub">
                {balances ? `${isAr ? 'الحد الشهري:' : 'Limit:'} ${balances.permissions.quota} • ${isAr ? 'المستخدم:' : 'Used:'} ${balances.permissions.used}` : '...'}
              </div>
            </div>
            <div className="kpi-icon" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}><Icons.Clock size={20} /></div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">{isAr ? 'الإجازة المرضية' : 'Sick Leave'}</div>
              <div className="kpi-value" style={{ fontSize: 20, color: 'var(--sky)' }}>{isAr ? 'بدون حد رصيد' : 'Unlimited'}</div>
              <div className="kpi-sub">
                {isAr ? `المسجل: ${balances?.sick_leave?.used || 0} • قيد المراجعة: ${pendingCount} • معتمد: ${approvedCount}` : `Used: ${balances?.sick_leave?.used || 0}`}
              </div>
            </div>
            <div className="kpi-icon" style={{ background: 'var(--sky-soft)', color: 'var(--sky)' }}><Icons.Check size={20} /></div>
          </div>
        </div>

        <div className="grid-2" style={{ alignItems: 'start' }}>
          {/* Submit New Leave / Permission Form */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">{isAr ? 'تقديم طلب إجازة أو إذن جديد' : 'Submit Leave or Permission Request'}</h3>
                <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                  {isAr ? 'يراجع النظام رصيدك المتاح تلقائياً قبل إرسال الطلب' : 'System automatically checks your available balance before submitting'}
                </div>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group">
                <label className="form-label">{isAr ? 'نوع الطلب' : 'Request Type'}</label>
                <div className="grid-2" style={{ gap: 8 }}>
                  {availableTypes.map((rt) => (
                    <button
                      type="button"
                      key={rt.value}
                      onClick={() => setForm((f) => ({ ...f, type: rt.value }))}
                      className={`btn btn-sm ${form.type === rt.value ? 'btn-primary' : 'btn-outline'}`}
                      style={{ justifyContent: 'flex-start', padding: '10px 12px' }}
                    >
                      {isAr ? rt.ar : rt.en}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Eligibility & Balance Banner */}
              {balances && (
                <div
                  style={{
                    padding: '11px 14px',
                    borderRadius: 10,
                    fontSize: 13,
                    fontWeight: 700,
                    background: currentEligibility.allowed ? 'var(--emerald-soft)' : 'var(--rose-soft)',
                    color: currentEligibility.allowed ? 'var(--emerald)' : 'var(--rose)',
                    border: `1px solid ${currentEligibility.allowed ? '#a7f3d0' : '#fecdd3'}`,
                  }}
                >
                  <div>{currentEligibility.allowed ? (isAr ? '✓ مسموح بتقديم الطلب' : '✓ Eligible to submit') : (isAr ? '✕ تم استنفاد الرصيد المسموح' : '✕ Quota exceeded')}</div>
                  <div style={{ fontSize: 12, fontWeight: 600, marginTop: 3 }}>{currentEligibility.label}</div>
                </div>
              )}

              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">{isDateRangeLeave ? (isAr ? 'من تاريخ' : 'From Date') : (isAr ? 'التاريخ' : 'Date')}</label>
                  <input
                    type="date"
                    required
                    className="form-control"
                    value={form.date}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setForm((f) => ({
                        ...f,
                        date: nextDate,
                        end_date: f.end_date < nextDate ? nextDate : f.end_date,
                      }));
                    }}
                  />
                </div>
                {isDateRangeLeave && (
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'إلى تاريخ' : 'To Date'}</label>
                    <input
                      type="date"
                      required
                      min={form.date}
                      className="form-control"
                      value={form.end_date}
                      onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                    />
                  </div>
                )}
                {(!isLeave || isWorkMission) && (
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'عدد الساعات' : 'Hours'}</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="16"
                      readOnly={isWorkMission}
                      required
                      className="form-control"
                      value={isWorkMission ? calcHours(form.from_time, form.to_time) : form.hours}
                      onChange={(e) => setForm({ ...form, hours: e.target.value })}
                    />
                  </div>
                )}
              </div>

              {isDateRangeLeave && (
                <div className="badge badge-indigo" style={{ padding: '8px 12px', borderRadius: 9, justifyContent: 'flex-start' }}>
                  {isAr ? `إجمالي مدة الإجازة: ${daysCount} يوم` : `Total Leave Duration: ${daysCount} day(s)`}
                </div>
              )}

              {(!isLeave || isWorkMission) && (
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'من الساعة' : 'From Time'}</label>
                    <input
                      type="time"
                      required={isWorkMission}
                      className="form-control"
                      value={form.from_time}
                      onChange={(e) => {
                        const from = e.target.value;
                        setForm((f) => ({ ...f, from_time: from, hours: calcHours(from, f.to_time) || f.hours }));
                      }}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'إلى الساعة' : 'To Time'}</label>
                    <input
                      type="time"
                      required={isWorkMission}
                      className="form-control"
                      value={form.to_time}
                      onChange={(e) => {
                        const to = e.target.value;
                        setForm((f) => ({ ...f, to_time: to, hours: calcHours(f.from_time, to) || f.hours }));
                      }}
                    />
                  </div>
                </div>
              )}

              {isWorkMission && (
                <div className="form-group">
                  <label className="form-label">{isAr ? 'جهة المأمورية *' : 'Mission Destination *'}</label>
                  <input
                    required
                    className="form-control"
                    placeholder={isAr ? 'مثال: البنك / العميل / مصلحة الضرائب...' : 'e.g. Client site / Bank...'}
                    value={form.destination}
                    onChange={(e) => setForm({ ...form, destination: e.target.value })}
                  />
                </div>
              )}

              <div className="form-group">
                <label className="form-label">{isWorkMission ? (isAr ? 'سبب المأمورية *' : 'Mission Reason *') : (isAr ? 'السبب / الملاحظات' : 'Reason / Notes')}</label>
                <textarea
                  rows={3}
                  required={isWorkMission}
                  className="form-control"
                  placeholder={isWorkMission ? (isAr ? 'اكتب سبب مأمورية العمل...' : 'Enter mission reason...') : (isAr ? 'اكتب سبب الإجازة أو الإذن...' : 'Enter reason...')}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                />
              </div>

              <button type="submit" className="btn btn-primary" disabled={submitting} style={{ padding: '11px 16px' }}>
                <Icons.Send size={16} /> {submitting ? '...' : (isAr ? 'إرسال الطلب للسيستم' : 'Submit Request')}
              </button>
            </form>
          </div>

          {/* Employee Requests & Work Missions History */}
          <div className="card">
            <div className="card-header">
              <div className="tabs">
                <button className={`tab-btn ${historyTab === 'leaves' ? 'active' : ''}`} onClick={() => setHistoryTab('leaves')}>
                  {isAr ? `الإجازات والأذونات (${requests.length})` : `Leaves (${requests.length})`}
                </button>
                <button className={`tab-btn ${historyTab === 'missions' ? 'active' : ''}`} onClick={() => setHistoryTab('missions')}>
                  {isAr ? `مأموريات العمل (${missions.length})` : `Missions (${missions.length})`}
                </button>
              </div>
              <button className="btn btn-outline btn-sm" onClick={() => loadData(form.date)}>
                <Icons.Refresh size={14} /> {isAr ? 'تحديث' : 'Refresh'}
              </button>
            </div>
            <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
              {historyTab === 'leaves' ? (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'النوع' : 'Type'}</th>
                      <th>{isAr ? 'التاريخ' : 'Date'}</th>
                      <th>{isAr ? 'المدة' : 'Duration'}</th>
                      <th>{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24 }}>...</td></tr>
                    ) : requests.length === 0 ? (
                      <tr><td colSpan={4} style={{ textAlign: 'center', padding: 28 }} className="text-muted">{isAr ? 'لم تقم بتسجيل أي إجازات أو أذونات بعد' : 'No requests submitted yet'}</td></tr>
                    ) : (
                      requests.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <div className="font-bold">{getTypeLabel(r.type)}</div>
                            {r.reason && <div className="text-xs text-muted">{r.reason}</div>}
                          </td>
                          <td>
                            {r.end_date && r.end_date !== r.date ? `${r.date} ← ${r.end_date}` : r.date}
                          </td>
                          <td>
                            {r.hours > 0
                              ? `${r.hours} ${isAr ? 'ساعة' : 'h'} (${r.from_time}-${r.to_time})`
                              : (r.days_count > 1 ? `${r.days_count} ${isAr ? 'يوم' : 'days'}` : (isAr ? 'يوم كامل' : 'Full Day'))}
                          </td>
                          <td>
                            <span className={`badge ${r.status === 'approved' ? 'badge-emerald' : r.status === 'rejected' ? 'badge-rose' : 'badge-amber'}`}>
                              {r.status === 'approved' ? (isAr ? 'معتمد' : 'Approved') : r.status === 'rejected' ? (isAr ? 'مرفوض' : 'Rejected') : (isAr ? 'قيد المراجعة' : 'Pending')}
                            </span>
                            {r.approved_by_name && <div className="text-xs text-muted" style={{ marginTop: 2 }}>{r.approved_by_name}</div>}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'جهة المأمورية والسبب' : 'Destination & Reason'}</th>
                      <th>{isAr ? 'التاريخ' : 'Date'}</th>
                      <th>{isAr ? 'الوقت' : 'Time'}</th>
                      <th>{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24 }}>...</td></tr>
                    ) : missions.length === 0 ? (
                      <tr><td colSpan={4} style={{ textAlign: 'center', padding: 28 }} className="text-muted">{isAr ? 'لا توجد مأموريات عمل مسجلة بعد' : 'No work missions yet'}</td></tr>
                    ) : (
                      missions.map((m) => (
                        <tr key={m.id}>
                          <td>
                            <div className="font-bold">{m.destination}</div>
                            <div className="text-xs text-muted">{m.reason}</div>
                          </td>
                          <td>{m.date}</td>
                          <td>
                            <span className="badge badge-indigo">{m.from_time} ← {m.to_time}</span>
                            <div className="text-xs text-muted" style={{ marginTop: 2 }}>{m.hours} {isAr ? 'ساعة' : 'h'}</div>
                          </td>
                          <td>
                            <span className={`badge ${m.status === 'approved' ? 'badge-emerald' : m.status === 'rejected' ? 'badge-rose' : 'badge-amber'}`}>
                              {m.status === 'approved' ? (isAr ? 'معتمد' : 'Approved') : m.status === 'rejected' ? (isAr ? 'مرفوض' : 'Rejected') : (isAr ? 'قيد المراجعة' : 'Pending')}
                            </span>
                            {m.approved_by_name && <div className="text-xs text-muted" style={{ marginTop: 2 }}>{m.approved_by_name}</div>}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Quota Exceeded Pop-up Dialog */}
      {quotaPopup && (
        <div className="modal-backdrop" style={{ zIndex: 160 }}>
          <div className="modal-box" style={{ maxWidth: 480, border: '2px solid var(--rose)' }}>
            <div className="modal-header" style={{ background: 'var(--rose)', color: '#fff', borderBottom: 'none' }}>
              <div className="flex items-center gap-2">
                <Icons.X size={20} />
                <span className="font-bold">{quotaPopup.title}</span>
              </div>
              <button className="btn btn-ghost btn-sm" style={{ color: '#fff' }} onClick={() => setQuotaPopup(null)}>
                <Icons.X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--rose-soft)', color: '#9f1239', fontWeight: 700, lineHeight: 1.7 }}>
                {quotaPopup.message}
              </div>
              {quotaPopup.balances && (
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: 13 }}>
                  <div className="font-bold mb-2">{isAr ? 'ملخص رصيدك الحالي:' : 'Your Current Balances:'}</div>
                  <div>• {isAr ? 'الإجازة العارضة (العام الدراسي):' : 'Casual:'} <b>{quotaPopup.balances.casual_leave.remaining}</b> / {quotaPopup.balances.casual_leave.quota}</div>
                  <div>• {isAr ? 'الإجازة الاعتيادية (العام الدراسي):' : 'Annual:'} <b>{quotaPopup.balances.annual_leave.remaining}</b> / {quotaPopup.balances.annual_leave.quota}</div>
                  <div>• {isAr ? `الأذونات (${quotaPopup.balances.month}):` : 'Monthly Permissions:'} <b>{quotaPopup.balances.permissions.remaining}</b> / {quotaPopup.balances.permissions.quota}</div>
                  <div>• {isAr ? 'الإجازة المرضية:' : 'Sick Leave:'} <b>{isAr ? 'بدون رصيد محدد' : 'Unlimited'}</b></div>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary" onClick={() => setQuotaPopup(null)}>{isAr ? 'فهمت' : 'OK'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
