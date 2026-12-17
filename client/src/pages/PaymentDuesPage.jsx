import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const MONTHS_LABELS = [
  { num: '01', ar: 'يناير', en: 'January' },
  { num: '02', ar: 'فبراير', en: 'February' },
  { num: '03', ar: 'مارس', en: 'March' },
  { num: '04', ar: 'أبريل', en: 'April' },
  { num: '05', ar: 'مايو', en: 'May' },
  { num: '06', ar: 'يونيو', en: 'June' },
  { num: '07', ar: 'يوليو', en: 'July' },
  { num: '08', ar: 'أغسطس', en: 'August' },
  { num: '09', ar: 'سبتمبر', en: 'September' },
  { num: '10', ar: 'أكتوبر', en: 'October' },
  { num: '11', ar: 'نوفمبر', en: 'November' },
  { num: '12', ar: 'ديسمبر', en: 'December' },
];

const ENTITY_THEME = {
  employees_salaries: {
    color: '#059669',
    bg: '#ecfdf5',
    border: '#a7f3d0',
    badgeClass: 'badge-emerald',
    icon: Icons.Wallet,
  },
  social_insurance: {
    color: '#4f46e5',
    bg: '#eef2ff',
    border: '#c7d2fe',
    badgeClass: 'badge-indigo',
    icon: Icons.Shield,
  },
  stamp_duty: {
    color: '#d97706',
    bg: '#fffbeb',
    border: '#fde68a',
    badgeClass: 'badge-amber',
    icon: Icons.FileText,
  },
  taxes: {
    color: '#e11d48',
    bg: '#fff1f2',
    border: '#fecdd3',
    badgeClass: 'badge-rose',
    icon: Icons.Banknote,
  },
  syndicate: {
    color: '#0284c7',
    bg: '#f0f9ff',
    border: '#bae6fd',
    badgeClass: 'badge-sky',
    icon: Icons.Briefcase,
  },
  fellowship: {
    color: '#7c3aed',
    bg: '#f5f3ff',
    border: '#ddd6fe',
    badgeClass: 'badge-indigo',
    icon: Icons.CreditCard,
  },
};

const fmt = (v) =>
  Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PaymentDuesPage({ month, lang, user, notify, reportMode = false }) {
  const isAr = lang === 'ar';
  const canEdit = user?.role === 'admin' || user?.permissions?.includes('payroll.calculate');

  const [scope, setScope] = useState('monthly'); // 'monthly' | 'yearly'
  const [selectedMonth, setSelectedMonth] = useState(month || new Date().toISOString().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(() => (month || new Date().toISOString().slice(0, 7)).slice(0, 4));
  const [data, setData] = useState({ entities: [], employeeRows: [], monthlyBreakdown: [], summary: {} });
  const [loading, setLoading] = useState(false);

  // Employee breakdown filters (monthly view)
  const [empSearch, setEmpSearch] = useState('');
  const [empInsuredFilter, setEmpInsuredFilter] = useState('');

  // Modal state for marking paid / editing taxes
  const [editModal, setEditModal] = useState(null);
  const [savingRecord, setSavingRecord] = useState(false);

  useEffect(() => {
    if (month) {
      setSelectedMonth(month);
      setSelectedYear(month.slice(0, 4));
    }
  }, [month]);

  const buildQuery = () => {
    const qs = new URLSearchParams({ scope });
    if (scope === 'monthly') qs.set('month', selectedMonth);
    else qs.set('year', selectedYear);
    return qs.toString();
  };

  const loadDues = async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/payment-dues?${buildQuery()}`);
      setData(res);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDues();
  }, [scope, selectedMonth, selectedYear]);

  const handleExport = () => {
    const file = scope === 'yearly' ? `payment_dues_${selectedYear}.xlsx` : `payment_dues_${selectedMonth}.xlsx`;
    downloadFile(`/api/payment-dues/export?${buildQuery()}`, file).catch((err) => notify(err.message, 'error'));
  };

  const openEntityModal = (entity) => {
    setEditModal({
      entity,
      month: selectedMonth,
      override_amount: entity.editable_amount ? String(entity.override_amount ?? entity.amount ?? 0) : '',
      is_paid: Boolean(entity.is_paid),
      paid_date: entity.paid_date || new Date().toISOString().slice(0, 10),
      payment_reference: entity.payment_reference || '',
      notes: entity.notes || '',
    });
  };

  const handleSaveRecord = async (e) => {
    e.preventDefault();
    if (!editModal) return;
    setSavingRecord(true);
    try {
      const payload = {
        month: editModal.month,
        entity_key: editModal.entity.key,
        is_paid: editModal.is_paid,
        paid_date: editModal.paid_date,
        payment_reference: editModal.payment_reference,
        notes: editModal.notes,
      };
      if (editModal.entity.editable_amount) {
        payload.override_amount = editModal.override_amount === '' ? null : Number(editModal.override_amount);
      }
      const res = await apiFetch('/api/payment-dues/record', { method: 'PUT', body: payload });
      if (res?.data && scope === 'monthly') {
        setData(res.data);
      } else {
        await loadDues();
      }
      setEditModal(null);
      notify(isAr ? 'تم تحديث بيانات مستحق الدفع بنجاح' : 'Payment due updated successfully');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingRecord(false);
    }
  };

  const handleQuickTogglePaid = async (entity) => {
    if (!canEdit || scope !== 'monthly') return;
    try {
      const nextPaid = !entity.is_paid;
      const payload = {
        month: selectedMonth,
        entity_key: entity.key,
        is_paid: nextPaid,
        paid_date: nextPaid ? (entity.paid_date || new Date().toISOString().slice(0, 10)) : '',
        payment_reference: entity.payment_reference || '',
        notes: entity.notes || '',
      };
      if (entity.editable_amount && entity.override_amount !== null && entity.override_amount !== undefined) {
        payload.override_amount = entity.override_amount;
      }
      const res = await apiFetch('/api/payment-dues/record', { method: 'PUT', body: payload });
      if (res?.data) setData(res.data);
      notify(
        nextPaid
          ? (isAr ? `تم تسجيل سداد (${entity.title_ar})` : `Marked paid: ${entity.title_en}`)
          : (isAr ? `تم إعادة (${entity.title_ar}) إلى قيد الدفع` : `Marked pending: ${entity.title_en}`)
      );
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const s = data.summary || {};
  const entities = data.entities || [];
  const grandTotal = Number(s.grand_total || 0);
  const employeesSharePct = grandTotal > 0 ? Math.round((Number(s.employees_net || 0) / grandTotal) * 1000) / 10 : 0;
  const authoritiesSharePct = grandTotal > 0 ? Math.round((Number(s.authorities_total || 0) / grandTotal) * 1000) / 10 : 0;

  const filteredEmployeeRows = useMemo(() => {
    const rows = data.employeeRows || [];
    const q = empSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (empInsuredFilter !== '' && String(r.is_insured) !== empInsuredFilter) return false;
      if (!q) return true;
      if (reportMode) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const totalDue = items.reduce((s, it) => s + Number(it.due_amount || 0), 0);
    const totalPaid = items.reduce((s, it) => s + Number(it.paid_amount || 0), 0);
    const totalRem = items.reduce((s, it) => s + Math.max(0, Number(it.due_amount || 0) - Number(it.paid_amount || 0)), 0);
    const paidCount = items.filter((it) => Number(it.paid_amount || 0) >= Number(it.due_amount || 0) && Number(it.due_amount || 0) > 0).length;
    const partialCount = items.filter((it) => Number(it.paid_amount || 0) > 0 && Number(it.paid_amount || 0) < Number(it.due_amount || 0)).length;
    const unpaidCount = items.filter((it) => Number(it.paid_amount || 0) <= 0 && Number(it.due_amount || 0) > 0).length;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card" style={{ padding: 20 }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>{isAr ? 'تقرير حالة سداد المستحقات' : 'Dues Payment Status Report'}</h3>
              <div className="text-xs text-muted">{periodTitle}</div>
            </div>
            <button className="btn btn-outline btn-sm no-print" onClick={() => window.print()}>
              {isAr ? 'طباعة التقرير' : 'Print Report'}
            </button>
          </div>

          <div className="grid-4" style={{ gap: 12 }}>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المستحق' : 'Total Due'}</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>{totalDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المسدد' : 'Total Paid'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--emerald)' }}>{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المتبقي' : 'Total Remaining'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--rose)' }}>{totalRem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'الحالة (كامل / جزئي / غير مسدد)' : 'Status Breakdown'}</div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{paidCount} / {partialCount} / {unpaidCount}</div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          {loading ? (
            <p className="text-muted">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
          ) : items.length === 0 ? (
            <p className="text-muted">{isAr ? 'لا توجد مستحقات لهذه الفترة.' : 'No dues for this period.'}</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>{isAr ? 'البند / المستحق' : 'Due Item'}</th>
                    <th>{isAr ? 'الجهة' : 'Authority'}</th>
                    <th>{isAr ? 'المبلغ المستحق' : 'Due Amount'}</th>
                    <th>{isAr ? 'المسدد' : 'Paid'}</th>
                    <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                    <th>{isAr ? 'حالة السداد' : 'Status'}</th>
                    <th>{isAr ? 'تاريخ السداد' : 'Paid At'}</th>
                    <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const due = Number(it.due_amount || 0);
                    const paid = Number(it.paid_amount || 0);
                    const rem = Math.max(0, due - paid);
                    const isPaid = due > 0 && paid >= due;
                    const isPartial = paid > 0 && paid < due;
                    const statusLabel = isPaid
                      ? (isAr ? 'تم السداد بالكامل' : 'Paid')
                      : isPartial
                        ? (isAr ? 'سداد جزئي' : 'Partial')
                        : (isAr ? 'لم يتم السداد' : 'Unpaid');
                    const badgeClass = isPaid ? 'badge-success' : isPartial ? 'badge-warning' : 'badge-danger';
                    return (
                      <tr key={it.key || it.title_ar}>
                        <td style={{ fontWeight: 700 }}>{isAr ? it.title_ar : (it.title_en || it.title_ar)}</td>
                        <td>{isAr ? (it.authority_ar || '-') : (it.authority_en || it.authority_ar || '-')}</td>
                        <td>{due.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{paid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: rem > 0 ? 'var(--rose)' : 'inherit', fontWeight: 700 }}>{rem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td><span className={`badge ${badgeClass}`}>{statusLabel}</span></td>
                        <td>{it.paid_at || '-'}</td>
                        <td>{it.notes || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
        String(r.full_name || '').toLowerCase().includes(q) ||
        String(r.emp_code || '').toLowerCase().includes(q) ||
        String(r.department_name_ar || '').toLowerCase().includes(q) ||
        String(r.job_title || '').toLowerCase().includes(q)
      );
    });
  }, [data.employeeRows, empSearch, empInsuredFilter]);

  const filteredEmpTotals = useMemo(() => {
    return filteredEmployeeRows.reduce(
      (acc, r) => {
        acc.net_salary += Number(r.net_salary || 0);
        acc.employer_1875 += Number(r.employer_insurance_1875 || 0);
        acc.emp_11 += Number(r.emp_insurance_11 || 0);
        acc.social_insurance_total += Number(r.social_insurance_total || 0);
        acc.stamp_duty += Number(r.stamp_duty || 0);
        acc.syndicate += Number(r.syndicate || 0);
        acc.fellowship_7 += Number(r.fellowship_7 || 0);
        acc.total_dues += Number(r.total_dues || 0);
        return acc;
      },
      {
        net_salary: 0,
        employer_1875: 0,
        emp_11: 0,
        social_insurance_total: 0,
        stamp_duty: 0,
        syndicate: 0,
        fellowship_7: 0,
        total_dues: 0,
      }
    );
  }, [filteredEmployeeRows]);

  const periodTitle = scope === 'monthly'
    ? (isAr ? `شهر ${selectedMonth}` : selectedMonth)
    : (isAr ? `عام ${selectedYear}` : `Year ${selectedYear}`);

  if (reportMode) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const totalDue = items.reduce((s, it) => s + Number(it.due_amount || 0), 0);
    const totalPaid = items.reduce((s, it) => s + Number(it.paid_amount || 0), 0);
    const totalRem = items.reduce((s, it) => s + Math.max(0, Number(it.due_amount || 0) - Number(it.paid_amount || 0)), 0);
    const paidCount = items.filter((it) => Number(it.paid_amount || 0) >= Number(it.due_amount || 0) && Number(it.due_amount || 0) > 0).length;
    const partialCount = items.filter((it) => Number(it.paid_amount || 0) > 0 && Number(it.paid_amount || 0) < Number(it.due_amount || 0)).length;
    const unpaidCount = items.filter((it) => Number(it.paid_amount || 0) <= 0 && Number(it.due_amount || 0) > 0).length;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card" style={{ padding: 20 }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>{isAr ? 'تقرير حالة سداد المستحقات' : 'Dues Payment Status Report'}</h3>
              <div className="text-xs text-muted">{periodTitle}</div>
            </div>
            <button className="btn btn-outline btn-sm no-print" onClick={() => window.print()}>
              {isAr ? 'طباعة التقرير' : 'Print Report'}
            </button>
          </div>

          <div className="grid-4" style={{ gap: 12 }}>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المستحق' : 'Total Due'}</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>{totalDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المسدد' : 'Total Paid'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--emerald)' }}>{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المتبقي' : 'Total Remaining'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--rose)' }}>{totalRem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'الحالة (كامل / جزئي / غير مسدد)' : 'Status Breakdown'}</div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{paidCount} / {partialCount} / {unpaidCount}</div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          {loading ? (
            <p className="text-muted">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
          ) : items.length === 0 ? (
            <p className="text-muted">{isAr ? 'لا توجد مستحقات لهذه الفترة.' : 'No dues for this period.'}</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>{isAr ? 'البند / المستحق' : 'Due Item'}</th>
                    <th>{isAr ? 'الجهة' : 'Authority'}</th>
                    <th>{isAr ? 'المبلغ المستحق' : 'Due Amount'}</th>
                    <th>{isAr ? 'المسدد' : 'Paid'}</th>
                    <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                    <th>{isAr ? 'حالة السداد' : 'Status'}</th>
                    <th>{isAr ? 'تاريخ السداد' : 'Paid At'}</th>
                    <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const due = Number(it.due_amount || 0);
                    const paid = Number(it.paid_amount || 0);
                    const rem = Math.max(0, due - paid);
                    const isPaid = due > 0 && paid >= due;
                    const isPartial = paid > 0 && paid < due;
                    const statusLabel = isPaid
                      ? (isAr ? 'تم السداد بالكامل' : 'Paid')
                      : isPartial
                        ? (isAr ? 'سداد جزئي' : 'Partial')
                        : (isAr ? 'لم يتم السداد' : 'Unpaid');
                    const badgeClass = isPaid ? 'badge-success' : isPartial ? 'badge-warning' : 'badge-danger';
                    return (
                      <tr key={it.key || it.title_ar}>
                        <td style={{ fontWeight: 700 }}>{isAr ? it.title_ar : (it.title_en || it.title_ar)}</td>
                        <td>{isAr ? (it.authority_ar || '-') : (it.authority_en || it.authority_ar || '-')}</td>
                        <td>{due.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{paid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: rem > 0 ? 'var(--rose)' : 'inherit', fontWeight: 700 }}>{rem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td><span className={`badge ${badgeClass}`}>{statusLabel}</span></td>
                        <td>{it.paid_at || '-'}</td>
                        <td>{it.notes || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Top Controls & Mode Switcher */}
      <div className="card no-print">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icons.Banknote size={20} style={{ color: 'var(--primary)' }} />
              <span>{isAr ? 'مستحقات الدفع للموظفين والجهات' : 'Payment Dues (Employees & Authorities)'}</span>
            </h3>
            <div className="text-xs text-muted" style={{ marginTop: 4 }}>
              {scope === 'monthly'
                ? (isAr
                    ? `بيان منسق بجميع المبالغ الواجب سدادها للموظفين والجهات عن شهر ${selectedMonth}`
                    : `Detailed payment obligations for ${selectedMonth}`)
                : (isAr
                    ? `بيان سنوي مجمع بجميع المبالغ الواجب سدادها للموظفين والجهات عن عام ${selectedYear}`
                    : `Full-year payment obligations for ${selectedYear}`)}
            </div>
          </div>

          <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
            <div className="tabs" style={{ margin: 0 }}>
              <button
                type="button"
                className={`tab-btn ${scope === 'monthly' ? 'active' : ''}`}
                onClick={() => setScope('monthly')}
              >
                {isAr ? 'مستحقات شهر معين' : 'Monthly Dues'}
              </button>
              <button
                type="button"
                className={`tab-btn ${scope === 'yearly' ? 'active' : ''}`}
                onClick={() => setScope('yearly')}
              >
                {isAr ? 'مستحقات عام كامل' : 'Annual Dues'}
              </button>
            </div>

            {scope === 'monthly' ? (
              <input
                type="month"
                className="form-control"
                style={{ width: 160, padding: '7px 10px' }}
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
              />
            ) : (
              <input
                type="number"
                min="2020"
                max="2099"
                className="form-control"
                style={{ width: 115, padding: '7px 10px' }}
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
              />
            )}

            <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
              <Icons.Printer size={15} /> {isAr ? 'طباعة' : 'Print'}
            </button>
            <button type="button" className="btn btn-emerald btn-sm" onClick={handleExport}>
              <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
            </button>
          </div>
        </div>
      </div>

      {/* Print-only Header */}
      <div style={{ display: 'none' }} className="print-header-only">
        <h2 style={{ margin: 0 }}>
          {isAr ? `كشف مستحقات الدفع للموظفين والجهات — ${periodTitle}` : `Payment Dues Statement — ${periodTitle}`}
        </h2>
      </div>

      {/* Notice if monthly payroll hasn't been calculated yet */}
      {scope === 'monthly' && !loading && !data.hasPayrollRun && (
        <div
          className="card card-body no-print"
          style={{
            background: 'var(--amber-soft)',
            borderColor: '#fcd34d',
            color: '#92400e',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div className="text-sm font-bold">
            {isAr
              ? `تنبيه: لم يتم احتساب مسير الرواتب لشهر ${selectedMonth} بعد — يرجى احتساب الرواتب من صفحة "مرتبات الموظفين" لتظهر مستحقات الشهر تلقائياً.`
              : `No payroll run calculated for ${selectedMonth} yet. Calculate payroll first to populate obligations.`}
          </div>
        </div>
      )}

      {/* Executive Hero Card + Segmented Breakdown Bar */}
      <div
        className="card"
        style={{
          background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 58%, #312e81 100%)',
          color: '#ffffff',
          border: 'none',
          boxShadow: 'var(--shadow-lg)',
          overflow: 'hidden',
        }}
      >
        <div className="card-body" style={{ padding: '24px 26px' }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 18 }}>
            <div>
              <div style={{ fontSize: 13, color: '#cbd5e1', fontWeight: 600 }}>
                {isAr ? `الإجمالي الكلي المستحق دفعه (${periodTitle})` : `Total Payment Obligations (${periodTitle})`}
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 34, fontWeight: 900, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>
                  {fmt(grandTotal)}
                </span>
                <span style={{ fontSize: 14, color: '#a5b4fc', fontWeight: 700 }}>
                  {isAr ? 'ج.م' : 'EGP'}
                </span>
                {grandTotal > 0 && (
                  <span
                    className="badge"
                    style={{
                      background: Number(s.total_remaining || 0) === 0 ? 'rgba(16, 185, 129, 0.22)' : 'rgba(251, 191, 36, 0.2)',
                      color: Number(s.total_remaining || 0) === 0 ? '#6ee7b7' : '#fde68a',
                      border: '1px solid rgba(255,255,255,0.14)',
                    }}
                  >
                    {Number(s.total_remaining || 0) === 0
                      ? (isAr ? 'تم سداد جميع المستحقات' : 'All Paid')
                      : Number(s.total_paid || 0) > 0
                      ? (isAr ? 'مسدد جزئياً' : 'Partially Paid')
                      : (isAr ? 'مستحق الدفع' : 'Pending Payment')}
                  </span>
                )}
              </div>
            </div>

            {/* 3 Glass Sub-Metrics */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12, flex: '1 1 520px', maxWidth: 680 }}>
              <div
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 11.5, color: '#a7f3d0', fontWeight: 700 }}>
                  {isAr ? `مستحقات الموظفين (${employeesSharePct}%)` : `Employees (${employeesSharePct}%)`}
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                  {fmt(s.employees_net)}
                </div>
                <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 3 }}>
                  {isAr
                    ? `فيزا: ${fmt(s.bank_transfer)} • كاش: ${fmt(s.cash)}${Number(s.cheque || 0) > 0 ? ` • شيك: ${fmt(s.cheque)}` : ''}`
                    : `Bank: ${fmt(s.bank_transfer)} • Cash: ${fmt(s.cash)}${Number(s.cheque || 0) > 0 ? ` • Cheque: ${fmt(s.cheque)}` : ''}`}
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 11.5, color: '#c7d2fe', fontWeight: 700 }}>
                  {isAr ? `مستحقات الجهات الأخرى (${authoritiesSharePct}%)` : `Authorities (${authoritiesSharePct}%)`}
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                  {fmt(s.authorities_total)}
                </div>
                <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 3 }}>
                  {isAr ? 'تأمينات + دمغة + ضرائب + نقابة + زمالة' : 'Insurance + Stamp + Tax + Syndicate + Fellowship'}
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 11.5, color: '#fde68a', fontWeight: 700 }}>
                  {isAr ? 'حالة التحصيل والسداد' : 'Settlement Status'}
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4, color: '#6ee7b7', fontVariantNumeric: 'tabular-nums' }}>
                  {fmt(s.total_paid)}
                </div>
                <div style={{ fontSize: 11, color: '#fca5a5', marginTop: 3, fontWeight: 700 }}>
                  {isAr ? `المتبقي للسداد: ${fmt(s.total_remaining)}` : `Remaining: ${fmt(s.total_remaining)}`}
                </div>
              </div>
            </div>
          </div>

          {/* Segmented Distribution Bar */}
          {grandTotal > 0 && (
            <div style={{ marginTop: 18 }}>
              <div
                style={{
                  height: 11,
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.12)',
                  overflow: 'hidden',
                  display: 'flex',
                  gap: 2,
                }}
              >
                {entities
                  .filter((e) => e.amount > 0)
                  .map((e) => {
                    const theme = ENTITY_THEME[e.key] || ENTITY_THEME.social_insurance;
                    if (reportMode) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const totalDue = items.reduce((s, it) => s + Number(it.due_amount || 0), 0);
    const totalPaid = items.reduce((s, it) => s + Number(it.paid_amount || 0), 0);
    const totalRem = items.reduce((s, it) => s + Math.max(0, Number(it.due_amount || 0) - Number(it.paid_amount || 0)), 0);
    const paidCount = items.filter((it) => Number(it.paid_amount || 0) >= Number(it.due_amount || 0) && Number(it.due_amount || 0) > 0).length;
    const partialCount = items.filter((it) => Number(it.paid_amount || 0) > 0 && Number(it.paid_amount || 0) < Number(it.due_amount || 0)).length;
    const unpaidCount = items.filter((it) => Number(it.paid_amount || 0) <= 0 && Number(it.due_amount || 0) > 0).length;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card" style={{ padding: 20 }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>{isAr ? 'تقرير حالة سداد المستحقات' : 'Dues Payment Status Report'}</h3>
              <div className="text-xs text-muted">{periodTitle}</div>
            </div>
            <button className="btn btn-outline btn-sm no-print" onClick={() => window.print()}>
              {isAr ? 'طباعة التقرير' : 'Print Report'}
            </button>
          </div>

          <div className="grid-4" style={{ gap: 12 }}>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المستحق' : 'Total Due'}</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>{totalDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المسدد' : 'Total Paid'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--emerald)' }}>{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المتبقي' : 'Total Remaining'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--rose)' }}>{totalRem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'الحالة (كامل / جزئي / غير مسدد)' : 'Status Breakdown'}</div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{paidCount} / {partialCount} / {unpaidCount}</div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          {loading ? (
            <p className="text-muted">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
          ) : items.length === 0 ? (
            <p className="text-muted">{isAr ? 'لا توجد مستحقات لهذه الفترة.' : 'No dues for this period.'}</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>{isAr ? 'البند / المستحق' : 'Due Item'}</th>
                    <th>{isAr ? 'الجهة' : 'Authority'}</th>
                    <th>{isAr ? 'المبلغ المستحق' : 'Due Amount'}</th>
                    <th>{isAr ? 'المسدد' : 'Paid'}</th>
                    <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                    <th>{isAr ? 'حالة السداد' : 'Status'}</th>
                    <th>{isAr ? 'تاريخ السداد' : 'Paid At'}</th>
                    <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const due = Number(it.due_amount || 0);
                    const paid = Number(it.paid_amount || 0);
                    const rem = Math.max(0, due - paid);
                    const isPaid = due > 0 && paid >= due;
                    const isPartial = paid > 0 && paid < due;
                    const statusLabel = isPaid
                      ? (isAr ? 'تم السداد بالكامل' : 'Paid')
                      : isPartial
                        ? (isAr ? 'سداد جزئي' : 'Partial')
                        : (isAr ? 'لم يتم السداد' : 'Unpaid');
                    const badgeClass = isPaid ? 'badge-success' : isPartial ? 'badge-warning' : 'badge-danger';
                    return (
                      <tr key={it.key || it.title_ar}>
                        <td style={{ fontWeight: 700 }}>{isAr ? it.title_ar : (it.title_en || it.title_ar)}</td>
                        <td>{isAr ? (it.authority_ar || '-') : (it.authority_en || it.authority_ar || '-')}</td>
                        <td>{due.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{paid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: rem > 0 ? 'var(--rose)' : 'inherit', fontWeight: 700 }}>{rem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td><span className={`badge ${badgeClass}`}>{statusLabel}</span></td>
                        <td>{it.paid_at || '-'}</td>
                        <td>{it.notes || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
                      <div
                        key={e.key}
                        title={`${isAr ? e.title_ar : e.title_en}: ${fmt(e.amount)} (${e.share_pct}%)`}
                        style={{
                          width: `${Math.max(e.share_pct, 1.2)}%`,
                          background: theme.color,
                          height: '100%',
                          transition: 'width 0.3s ease',
                        }}
                      />
                    );
                  })}
              </div>

              <div className="flex gap-3 mt-3" style={{ flexWrap: 'wrap' }}>
                {entities.map((e) => {
                  const theme = ENTITY_THEME[e.key] || ENTITY_THEME.social_insurance;
                  if (reportMode) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const totalDue = items.reduce((s, it) => s + Number(it.due_amount || 0), 0);
    const totalPaid = items.reduce((s, it) => s + Number(it.paid_amount || 0), 0);
    const totalRem = items.reduce((s, it) => s + Math.max(0, Number(it.due_amount || 0) - Number(it.paid_amount || 0)), 0);
    const paidCount = items.filter((it) => Number(it.paid_amount || 0) >= Number(it.due_amount || 0) && Number(it.due_amount || 0) > 0).length;
    const partialCount = items.filter((it) => Number(it.paid_amount || 0) > 0 && Number(it.paid_amount || 0) < Number(it.due_amount || 0)).length;
    const unpaidCount = items.filter((it) => Number(it.paid_amount || 0) <= 0 && Number(it.due_amount || 0) > 0).length;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card" style={{ padding: 20 }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>{isAr ? 'تقرير حالة سداد المستحقات' : 'Dues Payment Status Report'}</h3>
              <div className="text-xs text-muted">{periodTitle}</div>
            </div>
            <button className="btn btn-outline btn-sm no-print" onClick={() => window.print()}>
              {isAr ? 'طباعة التقرير' : 'Print Report'}
            </button>
          </div>

          <div className="grid-4" style={{ gap: 12 }}>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المستحق' : 'Total Due'}</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>{totalDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المسدد' : 'Total Paid'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--emerald)' }}>{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المتبقي' : 'Total Remaining'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--rose)' }}>{totalRem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'الحالة (كامل / جزئي / غير مسدد)' : 'Status Breakdown'}</div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{paidCount} / {partialCount} / {unpaidCount}</div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          {loading ? (
            <p className="text-muted">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
          ) : items.length === 0 ? (
            <p className="text-muted">{isAr ? 'لا توجد مستحقات لهذه الفترة.' : 'No dues for this period.'}</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>{isAr ? 'البند / المستحق' : 'Due Item'}</th>
                    <th>{isAr ? 'الجهة' : 'Authority'}</th>
                    <th>{isAr ? 'المبلغ المستحق' : 'Due Amount'}</th>
                    <th>{isAr ? 'المسدد' : 'Paid'}</th>
                    <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                    <th>{isAr ? 'حالة السداد' : 'Status'}</th>
                    <th>{isAr ? 'تاريخ السداد' : 'Paid At'}</th>
                    <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const due = Number(it.due_amount || 0);
                    const paid = Number(it.paid_amount || 0);
                    const rem = Math.max(0, due - paid);
                    const isPaid = due > 0 && paid >= due;
                    const isPartial = paid > 0 && paid < due;
                    const statusLabel = isPaid
                      ? (isAr ? 'تم السداد بالكامل' : 'Paid')
                      : isPartial
                        ? (isAr ? 'سداد جزئي' : 'Partial')
                        : (isAr ? 'لم يتم السداد' : 'Unpaid');
                    const badgeClass = isPaid ? 'badge-success' : isPartial ? 'badge-warning' : 'badge-danger';
                    return (
                      <tr key={it.key || it.title_ar}>
                        <td style={{ fontWeight: 700 }}>{isAr ? it.title_ar : (it.title_en || it.title_ar)}</td>
                        <td>{isAr ? (it.authority_ar || '-') : (it.authority_en || it.authority_ar || '-')}</td>
                        <td>{due.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{paid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: rem > 0 ? 'var(--rose)' : 'inherit', fontWeight: 700 }}>{rem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td><span className={`badge ${badgeClass}`}>{statusLabel}</span></td>
                        <td>{it.paid_at || '-'}</td>
                        <td>{it.notes || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
                    <div key={e.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#e2e8f0' }}>
                      <span style={{ width: 9, height: 9, borderRadius: 999, background: theme.color, display: 'inline-block' }} />
                      <span>{isAr ? e.title_ar : e.title_en}:</span>
                      <b style={{ color: '#fff' }}>{e.share_pct}%</b>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 6 Entity Obligation Cards */}
      <div className="grid-3" style={{ gap: 16 }}>
        {entities.map((entity) => {
          const theme = ENTITY_THEME[entity.key] || ENTITY_THEME.social_insurance;
          const IconComp = theme.icon;
          const d = entity.details || {};
          if (reportMode) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const totalDue = items.reduce((s, it) => s + Number(it.due_amount || 0), 0);
    const totalPaid = items.reduce((s, it) => s + Number(it.paid_amount || 0), 0);
    const totalRem = items.reduce((s, it) => s + Math.max(0, Number(it.due_amount || 0) - Number(it.paid_amount || 0)), 0);
    const paidCount = items.filter((it) => Number(it.paid_amount || 0) >= Number(it.due_amount || 0) && Number(it.due_amount || 0) > 0).length;
    const partialCount = items.filter((it) => Number(it.paid_amount || 0) > 0 && Number(it.paid_amount || 0) < Number(it.due_amount || 0)).length;
    const unpaidCount = items.filter((it) => Number(it.paid_amount || 0) <= 0 && Number(it.due_amount || 0) > 0).length;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card" style={{ padding: 20 }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>{isAr ? 'تقرير حالة سداد المستحقات' : 'Dues Payment Status Report'}</h3>
              <div className="text-xs text-muted">{periodTitle}</div>
            </div>
            <button className="btn btn-outline btn-sm no-print" onClick={() => window.print()}>
              {isAr ? 'طباعة التقرير' : 'Print Report'}
            </button>
          </div>

          <div className="grid-4" style={{ gap: 12 }}>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المستحق' : 'Total Due'}</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>{totalDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المسدد' : 'Total Paid'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--emerald)' }}>{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المتبقي' : 'Total Remaining'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--rose)' }}>{totalRem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'الحالة (كامل / جزئي / غير مسدد)' : 'Status Breakdown'}</div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{paidCount} / {partialCount} / {unpaidCount}</div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          {loading ? (
            <p className="text-muted">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
          ) : items.length === 0 ? (
            <p className="text-muted">{isAr ? 'لا توجد مستحقات لهذه الفترة.' : 'No dues for this period.'}</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>{isAr ? 'البند / المستحق' : 'Due Item'}</th>
                    <th>{isAr ? 'الجهة' : 'Authority'}</th>
                    <th>{isAr ? 'المبلغ المستحق' : 'Due Amount'}</th>
                    <th>{isAr ? 'المسدد' : 'Paid'}</th>
                    <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                    <th>{isAr ? 'حالة السداد' : 'Status'}</th>
                    <th>{isAr ? 'تاريخ السداد' : 'Paid At'}</th>
                    <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const due = Number(it.due_amount || 0);
                    const paid = Number(it.paid_amount || 0);
                    const rem = Math.max(0, due - paid);
                    const isPaid = due > 0 && paid >= due;
                    const isPartial = paid > 0 && paid < due;
                    const statusLabel = isPaid
                      ? (isAr ? 'تم السداد بالكامل' : 'Paid')
                      : isPartial
                        ? (isAr ? 'سداد جزئي' : 'Partial')
                        : (isAr ? 'لم يتم السداد' : 'Unpaid');
                    const badgeClass = isPaid ? 'badge-success' : isPartial ? 'badge-warning' : 'badge-danger';
                    return (
                      <tr key={it.key || it.title_ar}>
                        <td style={{ fontWeight: 700 }}>{isAr ? it.title_ar : (it.title_en || it.title_ar)}</td>
                        <td>{isAr ? (it.authority_ar || '-') : (it.authority_en || it.authority_ar || '-')}</td>
                        <td>{due.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{paid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: rem > 0 ? 'var(--rose)' : 'inherit', fontWeight: 700 }}>{rem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td><span className={`badge ${badgeClass}`}>{statusLabel}</span></td>
                        <td>{it.paid_at || '-'}</td>
                        <td>{it.notes || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
            <div
              key={entity.key}
              className="card"
              style={{
                borderTop: `4px solid ${theme.color}`,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div className="card-body" style={{ padding: '18px 20px' }}>
                <div className="flex justify-between items-center" style={{ gap: 10 }}>
                  <div className="flex items-center gap-3">
                    <div
                      className="kpi-icon"
                      style={{
                        background: theme.bg,
                        color: theme.color,
                        border: `1px solid ${theme.border}`,
                        width: 42,
                        height: 42,
                      }}
                    >
                      <IconComp size={20} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 14.5, color: 'var(--text)' }}>
                        {isAr ? entity.title_ar : entity.title_en}
                      </div>
                      <div className="text-xs text-muted" style={{ marginTop: 2 }}>
                        {isAr ? entity.authority_ar : entity.authority_en}
                      </div>
                    </div>
                  </div>
                  <span className={`badge ${theme.badgeClass}`}>{entity.share_pct}%</span>
                </div>

                <div style={{ marginTop: 16, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <span style={{ fontSize: 25, fontWeight: 900, color: theme.color, fontVariantNumeric: 'tabular-nums' }}>
                      {fmt(entity.amount)}
                    </span>
                    <span className="text-xs text-muted" style={{ marginInlineStart: 5, fontWeight: 700 }}>
                      {isAr ? 'ج.م' : 'EGP'}
                    </span>
                  </div>

                  {scope === 'monthly' ? (
                    entity.amount > 0 ? (
                      <span className={`badge ${entity.is_paid ? 'badge-emerald' : 'badge-amber'}`}>
                        {entity.is_paid ? (isAr ? 'تم السداد' : 'Paid') : (isAr ? 'مستحق الدفع' : 'Pending')}
                      </span>
                    ) : (
                      <span className="badge badge-slate">{isAr ? 'لا يوجد مبلغ' : 'Zero'}</span>
                    )
                  ) : (
                    <span className={`badge ${entity.is_paid ? 'badge-emerald' : 'badge-slate'}`}>
                      {isAr
                        ? `${entity.paid_months_count || 0} / ${entity.active_months_count || 0} شهر مسدد`
                        : `${entity.paid_months_count || 0}/${entity.active_months_count || 0} mo paid`}
                    </span>
                  )}
                </div>

                {/* Entity Sub-Details */}
                <div
                  style={{
                    marginTop: 12,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border)',
                    fontSize: 12,
                    color: '#334155',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  {entity.key === 'employees_salaries' && (
                    <>
                      <div className="flex justify-between">
                        <span>{isAr ? 'تحويل بنكي (فيزا)' : 'Bank (Visa)'}</span>
                        <b>{fmt(d.bank_transfer)}</b>
                      </div>
                      <div className="flex justify-between">
                        <span>{isAr ? 'صرف نقدي (كاش)' : 'Cash'}</span>
                        <b>{fmt(d.cash)}</b>
                      </div>
                      {Number(d.cheque || 0) > 0 && (
                        <div className="flex justify-between">
                          <span>{isAr ? 'شيك' : 'Cheque'}</span>
                          <b>{fmt(d.cheque)}</b>
                        </div>
                      )}
                      <div className="flex justify-between text-muted">
                        <span>{isAr ? 'إجمالي قبل الاستقطاعات' : 'Gross Payroll'}</span>
                        <span>{fmt(d.gross_salary)} ({d.employees_count || 0} {isAr ? 'موظف' : 'emp'})</span>
                      </div>
                    </>
                  )}

                  {entity.key === 'social_insurance' && (
                    <>
                      <div className="flex justify-between">
                        <span>{isAr ? 'حصة جهة العمل (18.75%)' : 'Employer Share (18.75%)'}</span>
                        <b>{fmt(d.employer_1875)}</b>
                      </div>
                      <div className="flex justify-between">
                        <span>{isAr ? 'حصة الموظف (11%)' : 'Employee Share (11%)'}</span>
                        <b>{fmt(d.emp_11)}</b>
                      </div>
                    </>
                  )}

                  {entity.key === 'stamp_duty' && (
                    <div className="flex justify-between">
                      <span>{isAr ? 'الدمغة المستحقة للتوريد' : 'Stamp Duty Payable'}</span>
                      <b>{fmt(entity.amount)}</b>
                    </div>
                  )}

                  {entity.key === 'taxes' && (
                    <div className="flex justify-between">
                      <span>{isAr ? 'ضرائب المرتبات / كسب العمل' : 'Payroll / Income Taxes'}</span>
                      <b>{fmt(entity.amount)}</b>
                    </div>
                  )}

                  {entity.key === 'syndicate' && (
                    <div className="flex justify-between">
                      <span>{isAr ? 'اشتراكات النقابة المستحقة' : 'Syndicate Subscriptions'}</span>
                      <b>{fmt(entity.amount)}</b>
                    </div>
                  )}

                  {entity.key === 'fellowship' && (
                    <div className="flex justify-between">
                      <span>{isAr ? 'اشتراكات صندوق الزمالة (7%)' : 'Fellowship Subscriptions (7%)'}</span>
                      <b>{fmt(entity.amount)}</b>
                    </div>
                  )}

                  {scope === 'monthly' && entity.is_paid === 1 && (entity.paid_date || entity.payment_reference) && (
                    <div style={{ marginTop: 4, paddingTop: 4, borderTop: '1px dashed var(--border)', color: 'var(--emerald)', fontSize: 11.5 }}>
                      {entity.paid_date ? `${isAr ? 'تاريخ السداد:' : 'Paid:'} ${entity.paid_date}` : ''}
                      {entity.payment_reference ? ` • ${isAr ? 'مرجع:' : 'Ref:'} ${entity.payment_reference}` : ''}
                    </div>
                  )}
                </div>

                {scope === 'monthly' && canEdit && (
                  <div className="flex gap-2 mt-3 no-print">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => openEntityModal(entity)}
                    >
                      <Icons.Edit size={14} />
                      {entity.editable_amount
                        ? (isAr ? 'تعديل الضرائب / السداد' : 'Edit Tax / Status')
                        : (isAr ? 'تسجيل السداد / مرجع' : 'Payment Details')}
                    </button>
                    {entity.amount > 0 && (
                      <button
                        type="button"
                        className={`btn btn-sm ${entity.is_paid ? 'btn-ghost' : 'btn-emerald'}`}
                        onClick={() => handleQuickTogglePaid(entity)}
                        title={entity.is_paid ? (isAr ? 'إلغاء علامة السداد' : 'Mark Pending') : (isAr ? 'تحديد كمسدد' : 'Mark Paid')}
                      >
                        <Icons.Check size={14} />
                        {entity.is_paid ? (isAr ? 'تراجع' : 'Undo') : (isAr ? 'تم السداد' : 'Pay')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Organized Entities Summary Table */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            {isAr
              ? `جدول مستحقات الدفع المنسق حسب الجهة — ${periodTitle}`
              : `Payment Dues Schedule by Authority — ${periodTitle}`}
          </h3>
          <span className="badge badge-indigo">
            {isAr ? `الإجمالي: ${fmt(grandTotal)} ج.م` : `Total: ${fmt(grandTotal)} EGP`}
          </span>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div style={{ padding: 28, textAlign: 'center' }}>...</div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'م' : '#'}</th>
                  <th>{isAr ? 'بند الاستحقاق' : 'Payable Item'}</th>
                  <th>{isAr ? 'الجهة المستحقة' : 'Beneficiary / Authority'}</th>
                  <th>{isAr ? 'التصنيف' : 'Category'}</th>
                  <th>{isAr ? 'التفصيل' : 'Breakdown'}</th>
                  <th>{isAr ? 'النسبة' : 'Share'}</th>
                  <th>{isAr ? 'المبلغ المستحق' : 'Amount Due'}</th>
                  <th>{isAr ? 'المسدد' : 'Paid'}</th>
                  <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                  <th>{isAr ? 'الحالة' : 'Status'}</th>
                  {scope === 'monthly' && <th className="no-print">{isAr ? 'إجراءات' : 'Actions'}</th>}
                </tr>
              </thead>
              <tbody>
                {entities.map((e, idx) => {
                  const theme = ENTITY_THEME[e.key] || ENTITY_THEME.social_insurance;
                  const d = e.details || {};
                  let breakdownText = '—';
                  if (e.key === 'employees_salaries') {
                    breakdownText = isAr
                      ? `فيزا: ${fmt(d.bank_transfer)} | كاش: ${fmt(d.cash)}${Number(d.cheque || 0) > 0 ? ` | شيك: ${fmt(d.cheque)}` : ''}`
                      : `Bank: ${fmt(d.bank_transfer)} | Cash: ${fmt(d.cash)}${Number(d.cheque || 0) > 0 ? ` | Cheque: ${fmt(d.cheque)}` : ''}`;
                  } else if (e.key === 'social_insurance') {
                    breakdownText = isAr
                      ? `عمل 18.75%: ${fmt(d.employer_1875)} | موظف 11%: ${fmt(d.emp_11)}`
                      : `Employer 18.75%: ${fmt(d.employer_1875)} | Emp 11%: ${fmt(d.emp_11)}`;
                  } else if (e.key === 'taxes') {
                    breakdownText = isAr ? 'مبلغ شهري قابل للتعديل' : 'Monthly editable amount';
                  } else if (e.key === 'fellowship') {
                    breakdownText = isAr ? '7% من الماهية الأصلية للمشتركين' : '7% of insured basic salary';
                  } else if (e.key === 'stamp_duty') {
                    breakdownText = isAr ? 'الدمغة العادية المقررة' : 'Standard payroll stamp duty';
                  } else if (e.key === 'syndicate') {
                    breakdownText = isAr ? 'اشتراك النقابة الشهري' : 'Monthly syndicate fee';
                  }

                  if (reportMode) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const totalDue = items.reduce((s, it) => s + Number(it.due_amount || 0), 0);
    const totalPaid = items.reduce((s, it) => s + Number(it.paid_amount || 0), 0);
    const totalRem = items.reduce((s, it) => s + Math.max(0, Number(it.due_amount || 0) - Number(it.paid_amount || 0)), 0);
    const paidCount = items.filter((it) => Number(it.paid_amount || 0) >= Number(it.due_amount || 0) && Number(it.due_amount || 0) > 0).length;
    const partialCount = items.filter((it) => Number(it.paid_amount || 0) > 0 && Number(it.paid_amount || 0) < Number(it.due_amount || 0)).length;
    const unpaidCount = items.filter((it) => Number(it.paid_amount || 0) <= 0 && Number(it.due_amount || 0) > 0).length;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card" style={{ padding: 20 }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>{isAr ? 'تقرير حالة سداد المستحقات' : 'Dues Payment Status Report'}</h3>
              <div className="text-xs text-muted">{periodTitle}</div>
            </div>
            <button className="btn btn-outline btn-sm no-print" onClick={() => window.print()}>
              {isAr ? 'طباعة التقرير' : 'Print Report'}
            </button>
          </div>

          <div className="grid-4" style={{ gap: 12 }}>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المستحق' : 'Total Due'}</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>{totalDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المسدد' : 'Total Paid'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--emerald)' }}>{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المتبقي' : 'Total Remaining'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--rose)' }}>{totalRem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'الحالة (كامل / جزئي / غير مسدد)' : 'Status Breakdown'}</div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{paidCount} / {partialCount} / {unpaidCount}</div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          {loading ? (
            <p className="text-muted">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
          ) : items.length === 0 ? (
            <p className="text-muted">{isAr ? 'لا توجد مستحقات لهذه الفترة.' : 'No dues for this period.'}</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>{isAr ? 'البند / المستحق' : 'Due Item'}</th>
                    <th>{isAr ? 'الجهة' : 'Authority'}</th>
                    <th>{isAr ? 'المبلغ المستحق' : 'Due Amount'}</th>
                    <th>{isAr ? 'المسدد' : 'Paid'}</th>
                    <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                    <th>{isAr ? 'حالة السداد' : 'Status'}</th>
                    <th>{isAr ? 'تاريخ السداد' : 'Paid At'}</th>
                    <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const due = Number(it.due_amount || 0);
                    const paid = Number(it.paid_amount || 0);
                    const rem = Math.max(0, due - paid);
                    const isPaid = due > 0 && paid >= due;
                    const isPartial = paid > 0 && paid < due;
                    const statusLabel = isPaid
                      ? (isAr ? 'تم السداد بالكامل' : 'Paid')
                      : isPartial
                        ? (isAr ? 'سداد جزئي' : 'Partial')
                        : (isAr ? 'لم يتم السداد' : 'Unpaid');
                    const badgeClass = isPaid ? 'badge-success' : isPartial ? 'badge-warning' : 'badge-danger';
                    return (
                      <tr key={it.key || it.title_ar}>
                        <td style={{ fontWeight: 700 }}>{isAr ? it.title_ar : (it.title_en || it.title_ar)}</td>
                        <td>{isAr ? (it.authority_ar || '-') : (it.authority_en || it.authority_ar || '-')}</td>
                        <td>{due.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{paid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: rem > 0 ? 'var(--rose)' : 'inherit', fontWeight: 700 }}>{rem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td><span className={`badge ${badgeClass}`}>{statusLabel}</span></td>
                        <td>{it.paid_at || '-'}</td>
                        <td>{it.notes || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
                    <tr key={e.key}>
                      <td>{idx + 1}</td>
                      <td style={{ fontWeight: 800, color: theme.color }}>
                        {isAr ? e.title_ar : e.title_en}
                      </td>
                      <td className="font-bold">{isAr ? e.authority_ar : e.authority_en}</td>
                      <td>
                        <span className={`badge ${e.category === 'employees' ? 'badge-emerald' : 'badge-indigo'}`}>
                          {e.category === 'employees'
                            ? (isAr ? 'الموظفون' : 'Employees')
                            : (isAr ? 'جهات أخرى' : 'Authorities')}
                        </span>
                      </td>
                      <td className="text-xs text-muted">{breakdownText}</td>
                      <td><span className="badge badge-slate">{e.share_pct}%</span></td>
                      <td style={{ fontWeight: 800, fontSize: 14, color: 'var(--text)' }}>{fmt(e.amount)}</td>
                      <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{fmt(e.paid_amount)}</td>
                      <td style={{ color: e.remaining_amount > 0 ? 'var(--rose)' : 'var(--text-muted)', fontWeight: 700 }}>
                        {fmt(e.remaining_amount)}
                      </td>
                      <td>
                        {scope === 'monthly' ? (
                          e.amount > 0 ? (
                            <div>
                              <span className={`badge ${e.is_paid ? 'badge-emerald' : 'badge-amber'}`}>
                                {e.is_paid ? (isAr ? 'تم السداد' : 'Paid') : (isAr ? 'مستحق الدفع' : 'Pending')}
                              </span>
                              {e.is_paid === 1 && e.paid_date && (
                                <div className="text-xs text-muted" style={{ marginTop: 2 }}>{e.paid_date}</div>
                              )}
                            </div>
                          ) : (
                            <span className="badge badge-slate">—</span>
                          )
                        ) : (
                          <span className={`badge ${e.is_paid ? 'badge-emerald' : 'badge-slate'}`}>
                            {e.paid_months_count || 0} / {e.active_months_count || 0}
                          </span>
                        )}
                      </td>
                      {scope === 'monthly' && (
                        <td className="no-print">
                          {canEdit && (
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => openEntityModal(e)}>
                              <Icons.Edit size={13} /> {isAr ? 'تحديث' : 'Update'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}

                <tr style={{ fontWeight: 900, background: '#f8fafc', borderTop: '2px solid var(--border-strong)' }}>
                  <td colSpan={5} style={{ textAlign: 'center', fontSize: 14 }}>
                    {isAr ? 'الإجمالي الكلي لمستحقات الدفع' : 'GRAND TOTAL PAYABLES'}
                  </td>
                  <td>100%</td>
                  <td style={{ fontSize: 15.5, color: 'var(--primary)' }}>{fmt(grandTotal)}</td>
                  <td style={{ color: 'var(--emerald)' }}>{fmt(s.total_paid)}</td>
                  <td style={{ color: 'var(--rose)' }}>{fmt(s.total_remaining)}</td>
                  <td></td>
                  {scope === 'monthly' && <td className="no-print"></td>}
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Yearly Monthly Matrix Table */}
      {scope === 'yearly' && Array.isArray(data.monthlyBreakdown) && (
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                {isAr
                  ? `📅 مستحقات الدفع الشهرية لعام ${selectedYear} (يناير ← ديسمبر)`
                  : `Monthly Payment Dues for ${selectedYear} (Jan - Dec)`}
              </h3>
              <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                {isAr ? 'اضغط على أي شهر لعرض تفاصيل الشهر وتسجيل حالة السداد لكل جهة' : 'Click any month row to drill down into monthly details'}
              </div>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'الشهر' : 'Month'}</th>
                  <th>{isAr ? 'الموظفين' : 'Emp.'}</th>
                  <th>{isAr ? 'صافي الرواتب' : 'Net Salaries'}</th>
                  <th>{isAr ? 'تأمينات 18.75%' : 'Emplyr 18.75%'}</th>
                  <th>{isAr ? 'تأمينات 11%' : 'Emp 11%'}</th>
                  <th>{isAr ? 'إجمالي التأمينات' : 'Total Ins.'}</th>
                  <th>{isAr ? 'الدمغة' : 'Stamp'}</th>
                  <th>{isAr ? 'الضرائب' : 'Taxes'}</th>
                  <th>{isAr ? 'النقابة' : 'Syndicate'}</th>
                  <th>{isAr ? 'الزمالة 7%' : 'Fellow 7%'}</th>
                  <th>{isAr ? 'إجمالي الجهات' : 'Authorities'}</th>
                  <th>{isAr ? 'الإجمالي الكلي' : 'Grand Total'}</th>
                  <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                  <th>{isAr ? 'السداد' : 'Paid'}</th>
                </tr>
              </thead>
              <tbody>
                {data.monthlyBreakdown.map((m) => {
                  const mLabel = MONTHS_LABELS.find((x) => x.num === m.month_num);
                  if (reportMode) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const totalDue = items.reduce((s, it) => s + Number(it.due_amount || 0), 0);
    const totalPaid = items.reduce((s, it) => s + Number(it.paid_amount || 0), 0);
    const totalRem = items.reduce((s, it) => s + Math.max(0, Number(it.due_amount || 0) - Number(it.paid_amount || 0)), 0);
    const paidCount = items.filter((it) => Number(it.paid_amount || 0) >= Number(it.due_amount || 0) && Number(it.due_amount || 0) > 0).length;
    const partialCount = items.filter((it) => Number(it.paid_amount || 0) > 0 && Number(it.paid_amount || 0) < Number(it.due_amount || 0)).length;
    const unpaidCount = items.filter((it) => Number(it.paid_amount || 0) <= 0 && Number(it.due_amount || 0) > 0).length;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card" style={{ padding: 20 }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>{isAr ? 'تقرير حالة سداد المستحقات' : 'Dues Payment Status Report'}</h3>
              <div className="text-xs text-muted">{periodTitle}</div>
            </div>
            <button className="btn btn-outline btn-sm no-print" onClick={() => window.print()}>
              {isAr ? 'طباعة التقرير' : 'Print Report'}
            </button>
          </div>

          <div className="grid-4" style={{ gap: 12 }}>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المستحق' : 'Total Due'}</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>{totalDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المسدد' : 'Total Paid'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--emerald)' }}>{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'إجمالي المتبقي' : 'Total Remaining'}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--rose)' }}>{totalRem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'الحالة (كامل / جزئي / غير مسدد)' : 'Status Breakdown'}</div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{paidCount} / {partialCount} / {unpaidCount}</div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          {loading ? (
            <p className="text-muted">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
          ) : items.length === 0 ? (
            <p className="text-muted">{isAr ? 'لا توجد مستحقات لهذه الفترة.' : 'No dues for this period.'}</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>{isAr ? 'البند / المستحق' : 'Due Item'}</th>
                    <th>{isAr ? 'الجهة' : 'Authority'}</th>
                    <th>{isAr ? 'المبلغ المستحق' : 'Due Amount'}</th>
                    <th>{isAr ? 'المسدد' : 'Paid'}</th>
                    <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                    <th>{isAr ? 'حالة السداد' : 'Status'}</th>
                    <th>{isAr ? 'تاريخ السداد' : 'Paid At'}</th>
                    <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const due = Number(it.due_amount || 0);
                    const paid = Number(it.paid_amount || 0);
                    const rem = Math.max(0, due - paid);
                    const isPaid = due > 0 && paid >= due;
                    const isPartial = paid > 0 && paid < due;
                    const statusLabel = isPaid
                      ? (isAr ? 'تم السداد بالكامل' : 'Paid')
                      : isPartial
                        ? (isAr ? 'سداد جزئي' : 'Partial')
                        : (isAr ? 'لم يتم السداد' : 'Unpaid');
                    const badgeClass = isPaid ? 'badge-success' : isPartial ? 'badge-warning' : 'badge-danger';
                    return (
                      <tr key={it.key || it.title_ar}>
                        <td style={{ fontWeight: 700 }}>{isAr ? it.title_ar : (it.title_en || it.title_ar)}</td>
                        <td>{isAr ? (it.authority_ar || '-') : (it.authority_en || it.authority_ar || '-')}</td>
                        <td>{due.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{paid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td style={{ color: rem > 0 ? 'var(--rose)' : 'inherit', fontWeight: 700 }}>{rem.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td><span className={`badge ${badgeClass}`}>{statusLabel}</span></td>
                        <td>{it.paid_at || '-'}</td>
                        <td>{it.notes || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
                    <tr
                      key={m.month}
                      style={{ opacity: m.has_data ? 1 : 0.52, cursor: 'pointer' }}
                      onClick={() => {
                        setSelectedMonth(m.month);
                        setScope('monthly');
                      }}
                    >
                      <td className="font-bold" style={{ color: 'var(--primary)' }}>
                        {isAr ? `${mLabel?.ar || m.month_num} (${m.month})` : `${mLabel?.en || m.month_num} (${m.month})`}
                      </td>
                      <td>{m.employees_count}</td>
                      <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{fmt(m.employees_net)}</td>
                      <td>{fmt(m.employer_1875)}</td>
                      <td>{fmt(m.emp_11)}</td>
                      <td style={{ color: '#4f46e5', fontWeight: 700 }}>{fmt(m.social_insurance_total)}</td>
                      <td>{fmt(m.stamp_duty)}</td>
                      <td style={{ color: m.taxes > 0 ? '#e11d48' : undefined, fontWeight: m.taxes > 0 ? 700 : 400 }}>{fmt(m.taxes)}</td>
                      <td>{fmt(m.syndicate)}</td>
                      <td>{fmt(m.fellowship)}</td>
                      <td style={{ fontWeight: 700 }}>{fmt(m.authorities_total)}</td>
                      <td style={{ fontWeight: 900, color: 'var(--text)' }}>{fmt(m.grand_total)}</td>
                      <td style={{ color: m.total_remaining > 0 ? 'var(--rose)' : 'var(--emerald)', fontWeight: 700 }}>
                        {fmt(m.total_remaining)}
                      </td>
                      <td>
                        {m.active_entities_count > 0 ? (
                          <span className={`badge ${m.paid_entities_count === m.active_entities_count ? 'badge-emerald' : 'badge-amber'}`}>
                            {m.paid_entities_count}/{m.active_entities_count}
                          </span>
                        ) : (
                          <span className="badge badge-slate">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr style={{ fontWeight: 900, background: '#f8fafc', borderTop: '2px solid var(--border-strong)' }}>
                  <td>{isAr ? `إجمالي عام ${selectedYear}` : `Year ${selectedYear} Total`}</td>
                  <td>{s.employees_count ?? 0}</td>
                  <td style={{ color: 'var(--emerald)' }}>{fmt(s.employees_net)}</td>
                  <td>{fmt(s.employer_1875)}</td>
                  <td>{fmt(s.emp_11)}</td>
                  <td style={{ color: '#4f46e5' }}>{fmt(s.social_insurance_total)}</td>
                  <td>{fmt(s.stamp_duty)}</td>
                  <td style={{ color: '#e11d48' }}>{fmt(s.taxes)}</td>
                  <td>{fmt(s.syndicate)}</td>
                  <td>{fmt(s.fellowship)}</td>
                  <td>{fmt(s.authorities_total)}</td>
                  <td style={{ color: 'var(--primary)', fontSize: 15 }}>{fmt(s.grand_total)}</td>
                  <td style={{ color: 'var(--rose)' }}>{fmt(s.total_remaining)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Monthly Employee-Level Breakdown Table */}
      {scope === 'monthly' && (data.employeeRows || []).length > 0 && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 className="card-title">
                {isAr
                  ? `تفصيل المستحقات والجهات حسب الموظف — شهر ${selectedMonth} (${filteredEmployeeRows.length})`
                  : `Per-Employee Dues Breakdown — ${selectedMonth} (${filteredEmployeeRows.length})`}
              </h3>
              <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                {isAr
                  ? 'يوضح نصيب كل موظف من صافي الراتب وحصص التأمينات والدمغة والنقابة وصندوق الزمالة'
                  : 'Shows each employee share of net salary, social insurance, stamp duty, syndicate, and fellowship'}
              </div>
            </div>

            <div className="flex gap-2 no-print" style={{ flexWrap: 'wrap' }}>
              <select
                className="form-control"
                style={{ width: 170, padding: '6px 10px' }}
                value={empInsuredFilter}
                onChange={(e) => setEmpInsuredFilter(e.target.value)}
              >
                <option value="">{isAr ? 'كل الموظفين' : 'All Employees'}</option>
                <option value="1">{isAr ? 'مؤمن عليه' : 'Insured'}</option>
                <option value="0">{isAr ? 'غير مؤمن عليه' : 'Uninsured'}</option>
              </select>
              <input
                className="form-control"
                style={{ width: 230, padding: '6px 10px' }}
                placeholder={isAr ? 'بحث بالاسم أو الكود أو القسم...' : 'Search name, code, dept...'}
                value={empSearch}
                onChange={(e) => setEmpSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'م' : '#'}</th>
                  <th>{isAr ? 'الكود' : 'Code'}</th>
                  <th>{isAr ? 'اسم الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'القسم' : 'Department'}</th>
                  <th>{isAr ? 'التأمين' : 'Status'}</th>
                  <th>{isAr ? 'صافي للموظف' : 'Emp. Net'}</th>
                  <th>{isAr ? 'عمل 18.75%' : 'Emplyr 18.75%'}</th>
                  <th>{isAr ? 'موظف 11%' : 'Emp 11%'}</th>
                  <th>{isAr ? 'إجمالي تأمينات 29.75%' : 'Ins. 29.75%'}</th>
                  <th>{isAr ? 'الدمغة' : 'Stamp'}</th>
                  <th>{isAr ? 'النقابة' : 'Syndicate'}</th>
                  <th>{isAr ? 'الزمالة 7%' : 'Fellow 7%'}</th>
                  <th>{isAr ? 'إجمالي المستحق عن الموظف' : 'Total Cost'}</th>
                  <th>{isAr ? 'طريقة الصرف' : 'Method'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployeeRows.map((r, idx) => (
                  <tr key={r.employee_id}>
                    <td>{idx + 1}</td>
                    <td><span className="badge badge-slate">{r.emp_code}</span></td>
                    <td>
                      <div className="font-bold">{r.full_name}</div>
                      <div className="text-xs text-muted">{r.job_title || '—'}</div>
                    </td>
                    <td>{r.department_name_ar || '—'}</td>
                    <td>
                      <span className={`badge ${r.is_insured === 1 ? 'badge-emerald' : 'badge-indigo'}`}>
                        {r.is_insured === 1 ? (isAr ? 'مؤمن عليه' : 'Insured') : (isAr ? 'غير مؤمن' : 'Uninsured')}
                      </span>
                    </td>
                    <td style={{ color: 'var(--emerald)', fontWeight: 800 }}>{fmt(r.net_salary)}</td>
                    <td>{fmt(r.employer_insurance_1875)}</td>
                    <td>{fmt(r.emp_insurance_11)}</td>
                    <td style={{ color: '#4f46e5', fontWeight: 700 }}>{fmt(r.social_insurance_total)}</td>
                    <td>{fmt(r.stamp_duty)}</td>
                    <td>{fmt(r.syndicate)}</td>
                    <td>{fmt(r.fellowship_7)}</td>
                    <td style={{ fontWeight: 800, color: 'var(--text)' }}>{fmt(r.total_dues)}</td>
                    <td>
                      <span className={`badge ${r.payment_method === 'bank_transfer' ? 'badge-indigo' : r.payment_method === 'cheque' ? 'badge-sky' : 'badge-amber'}`}>
                        {r.payment_method === 'bank_transfer' ? (isAr ? 'فيزا / بنكي' : 'Bank') : r.payment_method === 'cheque' ? (isAr ? 'شيك' : 'Cheque') : (isAr ? 'كاش' : 'Cash')}
                      </span>
                    </td>
                  </tr>
                ))}

                <tr style={{ fontWeight: 900, background: '#f8fafc', borderTop: '2px solid var(--border-strong)' }}>
                  <td colSpan={5} style={{ textAlign: 'center' }}>{isAr ? 'الإجمالي' : 'TOTAL'}</td>
                  <td style={{ color: 'var(--emerald)' }}>{fmt(filteredEmpTotals.net_salary)}</td>
                  <td>{fmt(filteredEmpTotals.employer_1875)}</td>
                  <td>{fmt(filteredEmpTotals.emp_11)}</td>
                  <td style={{ color: '#4f46e5' }}>{fmt(filteredEmpTotals.social_insurance_total)}</td>
                  <td>{fmt(filteredEmpTotals.stamp_duty)}</td>
                  <td>{fmt(filteredEmpTotals.syndicate)}</td>
                  <td>{fmt(filteredEmpTotals.fellowship_7)}</td>
                  <td style={{ color: 'var(--primary)' }}>{fmt(filteredEmpTotals.total_dues)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Update Payment Status / Taxes Amount */}
      {editModal && (
        <div className="modal-backdrop" onClick={() => setEditModal(null)}>
          <div className="modal-box" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 className="modal-title">
                  {isAr ? editModal.entity.title_ar : editModal.entity.title_en}
                </h3>
                <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                  {isAr ? `${editModal.entity.authority_ar} — شهر ${editModal.month}` : `${editModal.entity.authority_en} — ${editModal.month}`}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditModal(null)}>
                <Icons.X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveRecord}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {editModal.entity.editable_amount ? (
                  <div className="form-group">
                    <label className="form-label">
                      {isAr ? 'قيمة الضرائب المستحقة للشهر (ج.م)' : 'Monthly Tax Payable Amount'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-control"
                      value={editModal.override_amount}
                      onChange={(e) => setEditModal({ ...editModal, override_amount: e.target.value })}
                      placeholder="0.00"
                    />
                  </div>
                ) : (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 10,
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span className="text-sm font-bold">{isAr ? 'المبلغ المستحق المحسوب:' : 'Calculated Due Amount:'}</span>
                    <span style={{ fontSize: 18, fontWeight: 900, color: 'var(--primary)' }}>
                      {fmt(editModal.entity.amount)} {isAr ? 'ج.م' : 'EGP'}
                    </span>
                  </div>
                )}

                <label className="flex items-center gap-2 font-bold text-sm" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editModal.is_paid}
                    onChange={(e) => setEditModal({ ...editModal, is_paid: e.target.checked })}
                  />
                  <span>{isAr ? 'تم سداد هذا المستحق بالكامل للجهة' : 'Mark this obligation as paid'}</span>
                </label>

                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'تاريخ السداد' : 'Payment Date'}</label>
                    <input
                      type="date"
                      className="form-control"
                      disabled={!editModal.is_paid}
                      value={editModal.paid_date}
                      onChange={(e) => setEditModal({ ...editModal, paid_date: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'رقم الإيصال / المرجع' : 'Receipt / Reference #'}</label>
                    <input
                      className="form-control"
                      value={editModal.payment_reference}
                      onChange={(e) => setEditModal({ ...editModal, payment_reference: e.target.value })}
                      placeholder={isAr ? 'مثال: شيك 4021 / تحويل...' : 'Receipt or ref...'}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">{isAr ? 'ملاحظات' : 'Notes'}</label>
                  <textarea
                    rows={2}
                    className="form-control"
                    value={editModal.notes}
                    onChange={(e) => setEditModal({ ...editModal, notes: e.target.value })}
                    placeholder={isAr ? 'أي تفاصيل إضافية حول السداد...' : 'Optional payment notes...'}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setEditModal(null)}>
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingRecord}>
                  <Icons.Save size={15} /> {savingRecord ? '...' : (isAr ? 'حفظ التغييرات' : 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
