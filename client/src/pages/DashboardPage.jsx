import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { Icons } from '../components/Icons';

export default function DashboardPage({ month, lang, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const isAr = lang === 'ar';

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch(`/api/dashboard?month=${month}`)
      .then((d) => { if (active) setData(d); })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month]);

  if (loading || !data) {
    return <div className="card card-body">{isAr ? 'جاري تحميل الإحصائيات...' : 'Loading dashboard...'}</div>;
  }

  const { kpis, latestRun, deptDistribution, recentLogs } = data;
  const chequeCount = Number(kpis.chequeCount || 0);
  const totalPaySplit = (kpis.visaCount + kpis.cashCount + chequeCount) || 1;
  const visaPct = Math.round((kpis.visaCount / totalPaySplit) * 100);
  const chequePct = Math.round((chequeCount / totalPaySplit) * 100);
  const cashPct = Math.max(0, 100 - visaPct - chequePct);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Top KPI Grid */}
      <div className="grid-kpi">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي الموظفين النشطين' : 'Active Employees'}</div>
            <div className="kpi-value">{kpis.totalEmployees}</div>
            <div className="kpi-sub">
              <span className="badge badge-indigo">{kpis.visaCount} {isAr ? 'فيزا' : 'Visa'}</span>{' '}
              <span className="badge badge-amber">{kpis.cashCount} {isAr ? 'كاش' : 'Cash'}</span>
              {chequeCount > 0 && (
                <>{' '}<span className="badge badge-sky">{chequeCount} {isAr ? 'شيك' : 'Cheque'}</span></>
              )}
            </div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
            <Icons.Users size={22} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? `حضور / غياب (${month})` : `Attendance (${month})`}</div>
            <div className="kpi-value" style={{ color: 'var(--emerald)' }}>{kpis.presentCount}</div>
            <div className="kpi-sub">
              <span style={{ color: 'var(--rose)', fontWeight: 700 }}>{kpis.absentCount} {isAr ? 'غياب' : 'Absent'}</span> •{' '}
              <span style={{ color: 'var(--amber)', fontWeight: 700 }}>{kpis.lateCount} {isAr ? 'تأخير' : 'Late'}</span>
            </div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
            <Icons.Fingerprint size={22} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'الأذونات قيد المراجعة' : 'Pending Permissions'}</div>
            <div className="kpi-value" style={{ color: kpis.pendingPerms > 0 ? 'var(--amber)' : 'var(--text)' }}>{kpis.pendingPerms}</div>
            <div className="kpi-sub">
              <button className="btn btn-ghost btn-sm" style={{ padding: 0, color: 'var(--primary)' }} onClick={() => onNavigate('permissions')}>
                {isAr ? 'مراجعة الطلبات ←' : 'Review requests →'}
              </button>
            </div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>
            <Icons.Clock size={22} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'أجهزة البصمة المتصلة' : 'Biometric Devices'}</div>
            <div className="kpi-value">{kpis.onlineDevices} / {kpis.totalDevices}</div>
            <div className="kpi-sub">
              <button className="btn btn-ghost btn-sm" style={{ padding: 0, color: 'var(--primary)' }} onClick={() => onNavigate('biometric')}>
                {isAr ? 'مزامنة أو رفع إكسل ←' : 'Sync or Upload Excel →'}
              </button>
            </div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--sky-soft)', color: 'var(--sky)' }}>
            <Icons.Wifi size={22} />
          </div>
        </div>
      </div>

      {/* Payroll Split & Department Breakdown */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{isAr ? 'ملخص الرواتب وطرق الصرف' : 'Payroll & Payment Split'}</h3>
            <button className="btn btn-outline btn-sm" onClick={() => onNavigate('payroll')}>
              <Icons.Wallet size={15} /> {isAr ? 'فتح مرتبات الموظفين' : 'Open Payroll'}
            </button>
          </div>
          <div className="card-body">
            <div style={{ marginBottom: 16 }}>
              <div className="flex justify-between text-sm font-bold" style={{ marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                <span>{isAr ? `تحويل بنكي / فيزا (${visaPct}%)` : `Bank / Visa (${visaPct}%)`}</span>
                {chequeCount > 0 && <span>{isAr ? `شيك (${chequePct}%)` : `Cheque (${chequePct}%)`}</span>}
                <span>{isAr ? `نقدي / كاش (${cashPct}%)` : `Cash (${cashPct}%)`}</span>
              </div>
              <div style={{ height: 12, borderRadius: 999, background: '#fde68a', overflow: 'hidden', display: 'flex' }}>
                <div style={{ width: `${visaPct}%`, background: 'var(--primary)', transition: 'width 0.3s' }} />
                {chequePct > 0 && <div style={{ width: `${chequePct}%`, background: 'var(--sky)', transition: 'width 0.3s' }} />}
              </div>
            </div>

            {latestRun ? (
              <div className={Number(latestRun.total_cheque || 0) > 0 ? 'grid-3' : 'grid-2'} style={{ gap: 12, marginTop: 18 }}>
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--primary-soft)' }}>
                  <div className="text-xs font-bold" style={{ color: 'var(--primary)' }}>
                    {isAr ? `تحويل بنكي (${latestRun.month})` : `Bank Transfer (${latestRun.month})`}
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
                    {Number(latestRun.total_bank_transfer || 0).toLocaleString()}
                  </div>
                </div>
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--amber-soft)' }}>
                  <div className="text-xs font-bold" style={{ color: 'var(--amber)' }}>
                    {isAr ? `صرف نقدي كاش (${latestRun.month})` : `Cash Payout (${latestRun.month})`}
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
                    {Number(latestRun.total_cash || 0).toLocaleString()}
                  </div>
                </div>
                {Number(latestRun.total_cheque || 0) > 0 && (
                  <div style={{ padding: 14, borderRadius: 12, background: 'var(--sky-soft)' }}>
                    <div className="text-xs font-bold" style={{ color: 'var(--sky)' }}>
                      {isAr ? `شيكات (${latestRun.month})` : `Cheques (${latestRun.month})`}
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
                      {Number(latestRun.total_cheque || 0).toLocaleString()}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ padding: 16, borderRadius: 12, background: 'var(--surface-subtle)', textAlign: 'center' }} className="text-sm text-muted">
                {isAr
                  ? 'لم يتم احتساب مرتبات الموظفين بعد لهذا الشهر — اضغط "فتح مرتبات الموظفين" لاحتسابها تلقائياً.'
                  : 'No payroll run calculated yet — open Payroll to auto-calculate.'}
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{isAr ? 'توزيع الموظفين حسب الأقسام' : 'Headcount by Department'}</h3>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {deptDistribution.map((d, i) => {
              const pct = kpis.totalEmployees ? Math.round((d.count / kpis.totalEmployees) * 100) : 0;
              return (
                <div key={i}>
                  <div className="flex justify-between text-sm" style={{ marginBottom: 5 }}>
                    <span className="font-bold">{isAr ? d.name_ar : d.name_en}</span>
                    <span className="text-muted">{d.count} ({pct}%)</span>
                  </div>
                  <div style={{ height: 8, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #4f46e5, #06b6d4)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent Attendance Feed */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">{isAr ? 'أحدث حركات البصمة والحضور' : 'Recent Biometric & Attendance Activity'}</h3>
          <button className="btn btn-outline btn-sm" onClick={() => onNavigate('biometric')}>
            {isAr ? 'عرض السجل الكامل' : 'View Full Log'}
          </button>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{isAr ? 'الكود' : 'Code'}</th>
                <th>{isAr ? 'الموظف' : 'Employee'}</th>
                <th>{isAr ? 'التاريخ' : 'Date'}</th>
                <th>{isAr ? 'الحضور' : 'Check In'}</th>
                <th>{isAr ? 'الانصراف' : 'Check Out'}</th>
                <th>{isAr ? 'الحالة' : 'Status'}</th>
                <th>{isAr ? 'المصدر' : 'Source'}</th>
              </tr>
            </thead>
            <tbody>
              {recentLogs.map((log) => (
                <tr key={log.id}>
                  <td><span className="badge badge-slate">{log.emp_code}</span></td>
                  <td className="font-bold">{log.full_name}</td>
                  <td>{log.date}</td>
                  <td>{log.check_in || '—'}</td>
                  <td>{log.check_out || '—'}</td>
                  <td>
                    <span className={`badge ${log.status === 'present' ? 'badge-emerald' : log.status === 'late' ? 'badge-amber' : 'badge-rose'}`}>
                      {log.status === 'present' ? (isAr ? 'حاضر' : 'Present') : log.status === 'late' ? (isAr ? `متأخر (${log.late_minutes} د)` : `Late (${log.late_minutes}m)`) : (isAr ? 'غائب' : 'Absent')}
                    </span>
                  </td>
                  <td><span className="text-xs text-muted">{log.source}</span></td>
                </tr>
              ))}
              {recentLogs.length === 0 && (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 24 }} className="text-muted">{isAr ? 'لا توجد سجلات حضور بعد' : 'No attendance records yet'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
