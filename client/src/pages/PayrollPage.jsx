import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const MONTH_DAYS_MAP = { 1: 31, 2: 28, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31 };
const getDaysForMonth = (mStr) => MONTH_DAYS_MAP[Number(String(mStr || '').split('-')[1])] || 30;

export default function PayrollPage({ month, lang, user, notify, onNavigate }) {
  const [run, setRun] = useState(null);
  const [items, setItems] = useState([]);
  const [payFilter, setPayFilter] = useState('');
  const [insuranceFilter, setInsuranceFilter] = useState(''); // '' | 'insured' | 'uninsured'
  const [payrollSearch, setPayrollSearch] = useState('');
  const [onlySettlements, setOnlySettlements] = useState(false);
  const [viewMode, setViewMode] = useState('uninsured'); // 'uninsured' | 'insured' | 'general'
  const [calculating, setCalculating] = useState(false);
  const [payslip, setPayslip] = useState(null);

  // Insured State
  const [editInsuredItem, setEditInsuredItem] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingBreakdown, setSavingBreakdown] = useState(false);
  const [officialPrintOpen, setOfficialPrintOpen] = useState(false);

  // Uninsured State
  const [editUninsuredItem, setEditUninsuredItem] = useState(null);
  const [uninsuredForm, setUninsuredForm] = useState({
    gross_salary: 0,
    absent_days: 0,
    absence_deduction: 0,
    settlement_days: 0,
    settlement_deduction: 0,
  });
  const [savingUninsured, setSavingUninsured] = useState(false);
  const [uninsuredPrintOpen, setUninsuredPrintOpen] = useState(false);

  const isAr = lang === 'ar';
  const canCalculate = user.role === 'admin' || user.permissions?.includes('payroll.calculate');
  const canApprove = user.role === 'admin' || user.permissions?.includes('payroll.approve');

  const loadRun = async () => {
    try {
      const data = await apiFetch(`/api/payroll/runs/${month}`);
      setRun(data.run);
      setItems(data.items || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    loadRun();
  }, [month]);

  const handleCalculate = async () => {
    setCalculating(true);
    try {
      const res = await apiFetch('/api/payroll/calculate', { method: 'POST', body: { month } });
      const msg = res?.settlementsCount > 0
        ? (isAr
            ? `تم احتساب رواتب شهر ${month} بنجاح (مع تسوية تعيين تلقائية لـ ${res.settlementsCount} موظف)`
            : `Payroll calculated for ${month} (${res.settlementsCount} hiring settlements applied)`)
        : (isAr ? `تم احتساب رواتب شهر ${month} تلقائياً بنجاح` : `Payroll calculated for ${month}`);
      notify(msg);
      loadRun();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setCalculating(false);
    }
  };

  const handleStatusChange = async (status) => {
    try {
      await apiFetch(`/api/payroll/runs/${month}/status`, { method: 'PATCH', body: { status } });
      notify(isAr ? 'تم تحديث حالة مرتبات الموظفين' : 'Payroll status updated');
      loadRun();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleAdjust = async (item, field, value) => {
    try {
      await apiFetch(`/api/payroll/items/${item.id}`, {
        method: 'PATCH',
        body: { [field]: Number(value || 0) },
      });
      loadRun();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const sendPayslipNotify = async (item, channel) => {
    try {
      const res = await apiFetch('/api/communications/payslip-notify', {
        method: 'POST',
        body: { payroll_item_id: item.id, channel },
      });
      if (channel === 'whatsapp' && res.waUrl && res.mode === 'wa_me') {
        window.open(res.waUrl, '_blank');
        notify(isAr ? 'تم فتح محادثة الواتساب بتفاصيل الراتب' : 'Opened WhatsApp with payslip details');
      } else if (res.ok) {
        notify(isAr ? 'تم إرسال قسيمة الراتب بنجاح' : 'Payslip notification sent');
      } else {
        notify(res.error || 'Failed to send', 'error');
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const parseBreakdown = (item) => {
    if (!item) return {};
    if (item.insurance_breakdown) {
      try {
        return JSON.parse(item.insurance_breakdown);
      } catch {
        return {};
      }
    }
    return {};
  };

  // Open Edit for Insured
  const openEditInsured = (item) => {
    const b = parseBreakdown(item);
    setEditInsuredItem(item);
    setEditForm({
      basic_salary: Number(b.basic_salary ?? item.base_salary ?? 2438.50),
      grant_amount: Number(b.grant_amount ?? 10),
      social_allowance: Number(b.social_allowance ?? 2),
      additional_allowance: Number(b.additional_allowance ?? 4),
      activity_allowance: Number(b.activity_allowance ?? 8),
      special_2007: Number(b.special_2007 ?? 0),
      special_2008: Number(b.special_2008 ?? 0),
      special_2009: Number(b.special_2009 ?? 0),
      special_2010: Number(b.special_2010 ?? 0),
      cadre_allowance: Number(b.cadre_allowance ?? 0),
      teacher_cadre_accreditation: Number(b.teacher_cadre_accreditation ?? 385),
      allowance_2023: Number(b.allowance_2023 ?? 245),
      allowance_2017: Number(b.allowance_2017 ?? 165),
      min_wage_diff: Number(b.min_wage_diff ?? 0),
      social_allowance_2020: Number(b.social_allowance_2020 ?? 245),
      orig_total: Number(b.orig_total ?? 0),
      syndicate_deduction: Number(b.syndicate_deduction ?? 4.5),
      has_fellowship: Boolean(b.has_fellowship ?? 1),
      stamp_duty: Number(b.stamp_duty ?? 16.72),
      absence_deduction: Number(b.absence_deduction ?? item.absence_deduction ?? 0),
      settlement_days: Number(item.settlement_days ?? b.settlement_days ?? 0),
      settlement_deduction: Number(item.settlement_deduction ?? b.settlement_deduction ?? 0),
    });
  };

  const handleSaveInsuredBreakdown = async (e) => {
    e.preventDefault();
    if (!editInsuredItem) return;
    setSavingBreakdown(true);
    try {
      await apiFetch(`/api/payroll/items/${editInsuredItem.id}/insurance-breakdown`, {
        method: 'PATCH',
        body: editForm,
      });
      notify(isAr ? 'تم تحديث مفردات مرتب المؤمن عليه بنجاح' : 'Insured payroll breakdown updated');
      setEditInsuredItem(null);
      loadRun();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingBreakdown(false);
    }
  };

  // Open Edit for Uninsured
  const openEditUninsured = (item) => {
    setEditUninsuredItem(item);
    setUninsuredForm({
      gross_salary: Number(item.gross_salary || 0),
      absent_days: Number(item.absent_days || 0) + Number(item.unpaid_leave_days || 0),
      absence_deduction: Math.round((Number(item.absence_deduction || 0) + Number(item.unpaid_leave_deduction || 0) + Number.EPSILON) * 100) / 100,
      settlement_days: Number(item.settlement_days || 0),
      settlement_deduction: Number(item.settlement_deduction || 0),
    });
  };

  const handleSaveUninsured = async (e) => {
    e.preventDefault();
    if (!editUninsuredItem) return;
    setSavingUninsured(true);
    try {
      await apiFetch(`/api/payroll/items/${editUninsuredItem.id}/uninsured-adjust`, {
        method: 'PATCH',
        body: uninsuredForm,
      });
      notify(isAr ? 'تم تحديث راتب غير المؤمن عليه بنجاح' : 'Uninsured salary updated');
      setEditUninsuredItem(null);
      loadRun();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingUninsured(false);
    }
  };

  const settlementItems = items.filter((i) => Number(i.has_settlement) === 1 || Number(i.settlement_days || 0) > 0);
  const matchesFilter = (i) => {
    if (onlySettlements && !(Number(i.has_settlement) === 1 || Number(i.settlement_days || 0) > 0)) return false;
    const q = payrollSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      String(i.full_name || '').toLowerCase().includes(q) ||
      String(i.emp_code || '').toLowerCase().includes(q) ||
      String(i.department_name_ar || '').toLowerCase().includes(q) ||
      String(i.hire_date || '').toLowerCase().includes(q)
    );
  };
  const insuredItems = items.filter((i) => (i.is_insured || i.insurance_breakdown) && matchesFilter(i));
  const uninsuredItems = items.filter((i) => !i.is_insured && !i.insurance_breakdown && matchesFilter(i));
  const generalFiltered = items.filter((i) => {
    const isIns = Boolean(i.is_insured || i.insurance_breakdown);
    if (payFilter && i.payment_method !== payFilter) return false;
    if (insuranceFilter === 'insured' && !isIns) return false;
    if (insuranceFilter === 'uninsured' && isIns) return false;
    return matchesFilter(i);
  });

  const round2Num = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
  const getItemStrategyData = (it) => {
    const isIns = Boolean(it.is_insured || it.insurance_breakdown);
    const b = isIns ? parseBreakdown(it) : {};
    const gross = Number(isIns ? (b.gross_salary ?? it.gross_salary ?? 0) : (it.gross_salary || 0));
    const absDays = Number(it.absent_days || 0) + Number(it.unpaid_leave_days || 0);
    const absDed = isIns
      ? round2Num(Number(b.absence_deduction ?? it.absence_deduction ?? 0) + Number(it.unpaid_leave_deduction || 0))
      : round2Num(Number(it.absence_deduction || 0) + Number(it.unpaid_leave_deduction || 0));
    const settDays = Number(it.settlement_days || 0);
    const settDed = Number(it.settlement_deduction ?? b.settlement_deduction ?? 0);
    const govIns = isIns ? Number(b.gov_insurance_ded ?? b.gov_insurance_earning ?? 0) : 0;
    const empIns11 = isIns ? Number(b.emp_insurance_ded ?? it.insurance_deduction ?? 0) : 0;
    const fellowship = isIns ? Number(b.fellowship_ded ?? 0) : 0;
    const stamp = isIns ? Number(b.stamp_duty ?? 0) : 0;
    const syndicate = isIns ? Number(b.syndicate_ded ?? 0) : 0;
    const legalExtra = round2Num(govIns + fellowship + stamp + syndicate);
    const totalDed = isIns
      ? Number(b.total_deductions ?? round2Num(govIns + empIns11 + fellowship + stamp + syndicate + absDed + settDed))
      : round2Num(absDed + settDed + Number(it.other_deductions || 0));
    const net = Number(isIns ? (b.net_payable ?? it.net_salary ?? 0) : (it.net_salary || 0));
    return { isIns, gross, absDays, absDed, settDays, settDed, govIns, empIns11, fellowship, stamp, syndicate, legalExtra, totalDed, net };
  };

  const generalTotalsRaw = generalFiltered.reduce(
    (acc, it) => {
      const s = getItemStrategyData(it);
      if (s.isIns) acc.insuredCount += 1;
      else acc.uninsuredCount += 1;
      acc.gross += s.gross;
      acc.absDays += s.absDays;
      acc.absDed += s.absDed;
      acc.settDays += s.settDays;
      acc.settDed += s.settDed;
      acc.empIns11 += s.empIns11;
      acc.legalExtra += s.legalExtra;
      acc.totalDed += s.totalDed;
      acc.net += s.net;
      if (it.payment_method === 'bank_transfer') acc.bank += s.net;
      else if (it.payment_method === 'cheque') acc.cheque += s.net;
      else acc.cash += s.net;
      return acc;
    },
    { insuredCount: 0, uninsuredCount: 0, gross: 0, absDays: 0, absDed: 0, settDays: 0, settDed: 0, empIns11: 0, legalExtra: 0, totalDed: 0, net: 0, bank: 0, cash: 0, cheque: 0 }
  );
  const generalTotals = {
    insuredCount: generalTotalsRaw.insuredCount,
    uninsuredCount: generalTotalsRaw.uninsuredCount,
    gross: round2Num(generalTotalsRaw.gross),
    absDays: generalTotalsRaw.absDays,
    absDed: round2Num(generalTotalsRaw.absDed),
    settDays: generalTotalsRaw.settDays,
    settDed: round2Num(generalTotalsRaw.settDed),
    empIns11: round2Num(generalTotalsRaw.empIns11),
    legalExtra: round2Num(generalTotalsRaw.legalExtra),
    totalDed: round2Num(generalTotalsRaw.totalDed),
    net: round2Num(generalTotalsRaw.net),
    bank: round2Num(generalTotalsRaw.bank),
    cash: round2Num(generalTotalsRaw.cash),
    cheque: round2Num(generalTotalsRaw.cheque),
  };

  // Compute live preview inside insured modal
  const calcModalPreview = () => {
    const f = editForm;
    const basic = Number(f.basic_salary || 0);
    const inc15 = Math.round((basic * 0.15 + Number.EPSILON) * 100) / 100;
    const fellowship = f.has_fellowship ? Math.round((basic * 0.07 + Number.EPSILON) * 100) / 100 : 0;
    let orig = Number(f.orig_total || 0);
    if (!orig) {
      orig = Math.round(
        (basic +
          Number(f.social_allowance || 0) +
          Number(f.additional_allowance || 0) +
          inc15 +
          Number(f.activity_allowance || 0) +
          Number(f.special_2007 || 0) +
          Number(f.special_2008 || 0) +
          Number(f.special_2009 || 0) +
          Number(f.special_2010 || 0) +
          Number(f.cadre_allowance || 0) +
          Number(f.teacher_cadre_accreditation || 0) +
          Number(f.allowance_2023 || 0) +
          Number(f.allowance_2017 || 0) +
          Number(f.min_wage_diff || 0) +
          Number(f.social_allowance_2020 || 0) +
          Number.EPSILON) *
          10000
      ) / 10000;
    }
    const govIns = Math.round((orig * 0.1875 + Number.EPSILON) * 10000) / 10000;
    const gross = Math.round((orig + govIns + Number(f.grant_amount || 10) + Number(f.emp_allowances || 0) + Number.EPSILON) * 10000) / 10000;
    const empIns = Math.round((orig * 0.11 + Number.EPSILON) * 100) / 100;
    const totDed = Math.round(
      (govIns +
        empIns +
        Number(f.syndicate_deduction || 0) +
        fellowship +
        Number(f.stamp_duty || 0) +
        Number(f.absence_deduction || 0) +
        Number(f.settlement_deduction || 0) +
        Number.EPSILON) *
        100
    ) / 100;
    const net = Math.max(0, Math.round((gross - totDed + Number.EPSILON) * 10000) / 10000);
    return { inc15, orig, govIns, gross, empIns, fellowship, totDed, net };
  };

  const modalPreview = editInsuredItem ? calcModalPreview() : {};

  // Compute Totals for Insured Table
  const insuredTotals = insuredItems.reduce(
    (acc, it) => {
      const b = parseBreakdown(it);
      acc.basic += Number(b.basic_salary ?? it.base_salary ?? 0);
      acc.grant += Number(b.grant_amount ?? 10);
      acc.soc += Number(b.social_allowance ?? 0);
      acc.add += Number(b.additional_allowance ?? 0);
      acc.inc15 += Number(b.incentive_15 ?? 0);
      acc.act += Number(b.activity_allowance ?? 0);
      acc.sp2007 += Number(b.special_2007 ?? 0);
      acc.sp2008 += Number(b.special_2008 ?? 0);
      acc.sp2009 += Number(b.special_2009 ?? 0);
      acc.sp2010 += Number(b.special_2010 ?? 0);
      acc.cadre += Number(b.cadre_allowance ?? 0);
      acc.teacher_cadre += Number(b.teacher_cadre_accreditation ?? 0);
      acc.b2023 += Number(b.allowance_2023 ?? 0);
      acc.b2017 += Number(b.allowance_2017 ?? 0);
      acc.min_diff += Number(b.min_wage_diff ?? 0);
      acc.soc2020 += Number(b.social_allowance_2020 ?? 0);
      acc.gov_ins1 += Number(b.gov_insurance_earning ?? 0);
      acc.orig_total += Number(b.orig_total ?? 0);
      acc.gross += Number(b.gross_salary ?? it.gross_salary ?? 0);
      acc.gov_ins2 += Number(b.gov_insurance_ded ?? b.gov_insurance_earning ?? 0);
      acc.emp_ins += Number(b.emp_insurance_ded ?? it.insurance_deduction ?? 0);
      acc.syndicate += Number(b.syndicate_ded ?? 0);
      acc.fellowship += Number(b.fellowship_ded ?? 0);
      acc.stamp += Number(b.stamp_duty ?? 0);
      acc.abs_ded += Number(b.absence_deduction ?? it.absence_deduction ?? 0);
      acc.settlement_days += Number(it.settlement_days || 0);
      acc.settlement_ded += Number(it.settlement_deduction ?? b.settlement_deduction ?? 0);
      acc.tot_ded += Number(b.total_deductions ?? (it.gross_salary - it.net_salary));
      acc.net += Number(b.net_payable ?? it.net_salary ?? 0);
      return acc;
    },
    {
      basic: 0,
      grant: 0,
      soc: 0,
      add: 0,
      inc15: 0,
      act: 0,
      sp2007: 0,
      sp2008: 0,
      sp2009: 0,
      sp2010: 0,
      cadre: 0,
      teacher_cadre: 0,
      b2023: 0,
      b2017: 0,
      min_diff: 0,
      soc2020: 0,
      gov_ins1: 0,
      orig_total: 0,
      gross: 0,
      gov_ins2: 0,
      emp_ins: 0,
      syndicate: 0,
      fellowship: 0,
      stamp: 0,
      abs_ded: 0,
      settlement_days: 0,
      settlement_ded: 0,
      tot_ded: 0,
      net: 0,
    }
  );

  // Compute Totals for Uninsured Table
  const uninsuredTotalsRaw = uninsuredItems.reduce(
    (acc, it) => {
      acc.gross += Number(it.gross_salary || 0);
      acc.absent += Number(it.absent_days || 0) + Number(it.unpaid_leave_days || 0);
      acc.absenceDed += Number(it.absence_deduction || 0) + Number(it.unpaid_leave_deduction || 0);
      acc.settlementDays += Number(it.settlement_days || 0);
      acc.settlementDed += Number(it.settlement_deduction || 0);
      acc.net += Number(it.net_salary || 0);
      return acc;
    },
    { gross: 0, absent: 0, absenceDed: 0, settlementDays: 0, settlementDed: 0, net: 0 }
  );
  const uninsuredTotals = {
    gross: Math.round((uninsuredTotalsRaw.gross + Number.EPSILON) * 100) / 100,
    absent: uninsuredTotalsRaw.absent,
    absenceDed: Math.round((uninsuredTotalsRaw.absenceDed + Number.EPSILON) * 100) / 100,
    settlementDays: uninsuredTotalsRaw.settlementDays,
    settlementDed: Math.round((uninsuredTotalsRaw.settlementDed + Number.EPSILON) * 100) / 100,
    net: Math.round((uninsuredTotalsRaw.net + Number.EPSILON) * 100) / 100,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Top Action Bar */}
      <div className="card card-body flex items-center justify-between no-print" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="flex items-center gap-3">
            <h3 className="card-title" style={{ margin: 0 }}>
              {isAr ? `مرتبات الموظفين — شهر ${month}` : `Employees Payroll (${month})`}
            </h3>
            <span
              className={`badge ${
                run?.status === 'paid' ? 'badge-emerald' : run?.status === 'approved' ? 'badge-indigo' : 'badge-amber'
              }`}
            >
              {run?.status === 'paid'
                ? isAr
                  ? 'تم الصرف والإقفال'
                  : 'Paid'
                : run?.status === 'approved'
                ? isAr
                  ? 'معتمد للصرف'
                  : 'Approved'
                : isAr
                ? 'مسودة قابلة للتعديل'
                : 'Draft'}
            </span>
            <span className="badge badge-slate">
              {isAr
                ? `أيام الشهر: ${run?.working_days || getDaysForMonth(month)} يوم`
                : `Month Days: ${run?.working_days || getDaysForMonth(month)}`}
            </span>
          </div>
          <div className="text-xs text-muted" style={{ marginTop: 4 }}>
            {isAr
              ? 'نظام الرواتب المتكامل: كشف غير المؤمن عليهم + كشف المؤمن عليهم + كشف المرتبات الشامل'
              : 'Integrated Payroll: Uninsured, Insured Cadre & Comprehensive Payroll'}
          </div>
        </div>

        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
          {canCalculate && (
            <button className="btn btn-primary" onClick={handleCalculate} disabled={calculating || run?.status === 'paid'}>
              <Icons.Refresh size={16} /> {calculating ? '...' : isAr ? 'احتساب الرواتب تلقائياً' : 'Auto-Calculate'}
            </button>
          )}

          {viewMode === 'uninsured' && (
            <>
              <button
                className="btn btn-emerald"
                onClick={() => downloadFile(`/api/payroll/runs/${month}/export-uninsured`, `uninsured_payroll_${month}.xlsx`)}
                title={isAr ? 'تصدير كشف غير المؤمن عليهم Excel' : 'Export Uninsured Excel'}
              >
                <Icons.Download size={16} /> {isAr ? 'تصدير كشف غير المؤمن عليهم Excel' : 'Export Uninsured Excel'}
              </button>
              <button
                className="btn btn-outline"
                onClick={() => setUninsuredPrintOpen(true)}
                title={isAr ? 'طباعة كشف غير المؤمن عليهم الرسمي' : 'Print Uninsured Sheet'}
              >
                <Icons.Printer size={16} /> {isAr ? 'طباعة الكشف الرسمي' : 'Print Official Sheet'}
              </button>
            </>
          )}

          {viewMode === 'insured' && (
            <>
              <button
                className="btn btn-emerald"
                onClick={() => downloadFile(`/api/payroll/runs/${month}/export-insured`, `insured_payroll_${month}.xlsx`)}
                title={isAr ? 'تصدير كشف المؤمن عليهم بالمطابقة التامة' : 'Export Insured Excel'}
              >
                <Icons.Download size={16} /> {isAr ? 'تصدير كشف المؤمن عليهم Excel' : 'Export Insured Excel'}
              </button>
              <button
                className="btn btn-outline"
                onClick={() => setOfficialPrintOpen(true)}
                title={isAr ? 'طباعة كشف مرتبات المؤمن عليهم الرسمي' : 'Print Official Sheet'}
              >
                <Icons.Printer size={16} /> {isAr ? 'طباعة الكشف الرسمي' : 'Print Official Sheet'}
              </button>
            </>
          )}

          {viewMode === 'general' && run && (
            <button
              className="btn btn-outline"
              onClick={() => downloadFile(`/api/payroll/runs/${month}/export`, `payroll_${month}.xlsx`)}
            >
              <Icons.Download size={16} /> {isAr ? 'تصدير كشف المرتبات الشامل Excel' : 'Export Excel'}
            </button>
          )}

          {run && canApprove && run.status === 'draft' && (
            <button className="btn btn-emerald" onClick={() => handleStatusChange('approved')}>
              <Icons.Check size={16} /> {isAr ? 'اعتماد المسير' : 'Approve'}
            </button>
          )}
          {run && canApprove && run.status === 'approved' && (
            <button className="btn btn-emerald" onClick={() => handleStatusChange('paid')}>
              <Icons.Wallet size={16} /> {isAr ? 'تأكيد الصرف (إقفال)' : 'Mark Paid'}
            </button>
          )}
        </div>
      </div>

      {run ? (
        <>
          {/* Main View Mode Switcher Tabs */}
          <div className="card no-print" style={{ padding: '8px 14px' }}>
            <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div className="tabs" style={{ margin: 0 }}>
                <button
                  className={`tab-btn ${viewMode === 'uninsured' ? 'active' : ''}`}
                  onClick={() => setViewMode('uninsured')}
                  style={{ fontWeight: 800, fontSize: 13.5 }}
                >
                  <Icons.Users size={16} />
                  <span>
                    {isAr
                      ? `كشف مرتبات غير المؤمن عليهم (${uninsuredItems.length})`
                      : `Uninsured Payroll (${uninsuredItems.length})`}
                  </span>
                </button>
                <button
                  className={`tab-btn ${viewMode === 'insured' ? 'active' : ''}`}
                  onClick={() => setViewMode('insured')}
                  style={{ fontWeight: 800, fontSize: 13.5 }}
                >
                  <Icons.Shield size={16} />
                  <span>
                    {isAr
                      ? `كشف مرتبات المؤمن عليهم (كادر المعلمين / التأمينات) (${insuredItems.length})`
                      : `Insured Cadre Payroll (${insuredItems.length})`}
                  </span>
                </button>
                <button
                  className={`tab-btn ${viewMode === 'general' ? 'active' : ''}`}
                  onClick={() => setViewMode('general')}
                  style={{ fontWeight: 700, fontSize: 13.5 }}
                >
                  <Icons.Wallet size={16} />
                  <span>{isAr ? `كشف المرتبات الشامل (${items.length})` : `Comprehensive Payroll (${items.length})`}</span>
                </button>
              </div>

              {viewMode === 'uninsured' && (
                <div className="text-xs" style={{ color: '#047857', fontWeight: 800 }}>
                  {isAr
                    ? '✨ نموذج كشف غير المؤمن عليهم: (اجمالى | أيام الغياب | خصومات الغياب | أيام التسوية | قيمة التسوية | الصافى)'
                    : 'Uninsured Format: (Gross | Absent Days | Absence Ded | Settl. Days | Settl. Ded | Net)'}
                </div>
              )}

              {viewMode === 'insured' && (
                <div className="text-xs" style={{ color: 'var(--primary)', fontWeight: 800 }}>
                  {isAr
                    ? '✨ كشف مرتبات المؤمن عليهم وكادر المعلمين والتأمينات (27 بنداً)'
                    : 'Official Egyptian Insured Cadre Payroll Format'}
                </div>
              )}

              {viewMode === 'general' && (
                <div className="text-xs" style={{ color: '#1e40af', fontWeight: 800 }}>
                  {isAr
                    ? '✨ كشف المرتبات الشامل: يعرض جميع العاملين طبقاً لاستراتيجية الحساب (مؤمن عليه بكادر التأمينات / غير مؤمن عليه بالراتب الشامل)'
                    : 'Comprehensive Payroll: Displays each employee by their salary calculation strategy (Insured Cadre vs Uninsured)'}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2" style={{ marginTop: 10, flexWrap: 'wrap' }}>
              <input
                className="form-control"
                style={{ maxWidth: 280, padding: '6px 10px', fontSize: 13 }}
                placeholder={isAr ? 'بحث في المسير بالاسم أو الكود أو تاريخ التعيين...' : 'Search payroll...'}
                value={payrollSearch}
                onChange={(e) => setPayrollSearch(e.target.value)}
              />
              {settlementItems.length > 0 && (
                <button
                  type="button"
                  className={`btn btn-sm ${onlySettlements ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => setOnlySettlements((v) => !v)}
                >
                  {isAr
                    ? `عرض موظفي التسويات فقط (${settlementItems.length})`
                    : `Settlements Only (${settlementItems.length})`}
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => onNavigate('report-settlements')}
                >
                  <Icons.FileText size={14} /> {isAr ? 'تقرير التسويات' : 'Settlements Report'}
                </button>
              )}
            </div>
          </div>

          {settlementItems.length > 0 && (
            <div
              className="card card-body no-print"
              style={{
                background: '#fffbeb',
                border: '1px solid #f59e0b',
                padding: '12px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div className="font-bold text-sm" style={{ color: '#92400e' }}>
                  ⚠️{' '}
                  {isAr
                    ? `تم تنفيذ تسوية تعيين تلقائية لـ (${settlementItems.length}) موظف لتعيينهم خلال شهر ${month} (خصم الأيام قبل تاريخ مباشرة العمل):`
                    : `Automatic new-hire settlement applied to ${settlementItems.length} employee(s) in ${month}:`}
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ background: '#fff', borderColor: '#f59e0b', color: '#92400e' }}
                    onClick={() => onNavigate('report-settlements')}
                  >
                    <Icons.FileText size={13} /> {isAr ? 'فتح تقرير وبحث التسويات' : 'Open Settlements Report'}
                  </button>
                )}
              </div>
              <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                {settlementItems.map((s) => (
                  <span
                    key={s.id}
                    className="badge badge-amber"
                    style={{ fontSize: 12, padding: '5px 10px', background: '#fef3c7', color: '#78350f', border: '1px solid #fcd34d' }}
                  >
                    <b>{s.full_name}</b> ({s.is_insured ? (isAr ? 'مؤمن عليه' : 'Insured') : (isAr ? 'غير مؤمن' : 'Uninsured')})
                    {' • '}
                    {isAr ? `تعيين: ${s.hire_date || month}` : `Hired: ${s.hire_date || month}`}
                    {' • '}
                    {isAr ? `أيام التسوية: ${s.settlement_days} يوم` : `${s.settlement_days} days`}
                    {' • '}
                    {isAr ? `قيمة التسوية: -${Number(s.settlement_deduction || 0).toLocaleString()} ج.م` : `-${Number(s.settlement_deduction || 0).toLocaleString()}`}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* ===================== VIEW 1: UNINSURED EMPLOYEES TABLE (EXACT MATCH TO USER IMAGE) ===================== */}
          {viewMode === 'uninsured' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Uninsured KPI Cards */}
              <div className="grid-kpi no-print">
                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي المرتبات (اجمالى)' : 'Total Gross'}</div>
                    <div className="kpi-value">
                      {Number(uninsuredTotals.gross).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#f1f5f9', color: '#0f172a' }}>
                    <Icons.Wallet size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي أيام الغياب' : 'Total Absent Days'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>
                      {uninsuredTotals.absent} {isAr ? 'يوم' : 'd'}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.Clock size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي خصومات الغياب' : 'Absence Deduction'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>
                      {Number(uninsuredTotals.absenceDed).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.Minus size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي أيام التسوية' : 'Total Settlement Days'}</div>
                    <div className="kpi-value" style={{ color: '#b45309' }}>
                      {uninsuredTotals.settlementDays} {isAr ? 'يوم' : 'd'}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
                    <Icons.Clock size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي قيمة التسوية' : 'Total Settlement Deduction'}</div>
                    <div className="kpi-value" style={{ color: '#b45309' }}>
                      {Number(uninsuredTotals.settlementDed).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
                    <Icons.Minus size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي الصافي المستحق (الصافى)' : 'Total Net'}</div>
                    <div className="kpi-value" style={{ color: 'var(--emerald)' }}>
                      {Number(uninsuredTotals.net).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
                    <Icons.CreditCard size={20} />
                  </div>
                </div>
              </div>

              {/* Table Card */}
              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div
                  className="card-header no-print"
                  style={{
                    background: '#f8fafc',
                    borderBottom: '2px solid #cbd5e1',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '12px 18px',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span style={{ fontSize: 16, fontWeight: 900, color: '#0f172a' }}>
                      {isAr ? '📑 كشف مرتبات العاملين غير المؤمن عليهم' : 'Uninsured Employees Payroll Sheet'}
                    </span>
                    <span className="badge badge-slate">{uninsuredItems.length} موظف</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={() => setUninsuredPrintOpen(true)}
                      style={{ background: '#fff' }}
                    >
                      <Icons.Printer size={14} /> {isAr ? 'معاينة الطباعة الرسمية' : 'Print Preview'}
                    </button>
                    <button
                      className="btn btn-emerald btn-sm"
                      onClick={() => downloadFile(`/api/payroll/runs/${month}/export-uninsured`, `uninsured_payroll_${month}.xlsx`)}
                    >
                      <Icons.Download size={14} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
                    </button>
                  </div>
                </div>

                <div className="uninsured-table-container">
                  <table className="uninsured-payroll-table">
                    <thead>
                      <tr>
                        <th style={{ width: 45 }}>م</th>
                        <th style={{ textAlign: 'right', minWidth: 200 }}>
                          {isAr ? 'اسم الموظف' : 'Employee Name'}
                        </th>
                        <th style={{ width: 100 }}>{isAr ? 'كود الموظف' : 'Code'}</th>
                        <th style={{ width: 140, fontSize: 15, fontWeight: 900 }}>
                          {isAr ? 'اجمالى' : 'Gross'}
                        </th>
                        <th style={{ width: 115, fontSize: 14, fontWeight: 900 }}>
                          {isAr ? 'أيام الغياب' : 'Absent Days'}
                        </th>
                        <th style={{ width: 130, fontSize: 14, fontWeight: 900 }}>
                          {isAr ? 'خصومات الغياب' : 'Absence Ded'}
                        </th>
                        <th style={{ width: 100, fontSize: 14, fontWeight: 900, background: '#fef3c7', color: '#78350f' }}>
                          {isAr ? 'أيام التسوية' : 'Settl. Days'}
                        </th>
                        <th style={{ width: 120, fontSize: 14, fontWeight: 900, background: '#fef3c7', color: '#78350f' }}>
                          {isAr ? 'قيمة التسوية' : 'Settl. Ded'}
                        </th>
                        <th style={{ width: 150, fontSize: 15, fontWeight: 900 }}>
                          {isAr ? 'الصافى' : 'Net'}
                        </th>
                        <th style={{ width: 140 }}>{isAr ? 'طريقة الصرف' : 'Payout'}</th>
                        <th className="no-print" style={{ width: 110 }}>{isAr ? 'إجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uninsuredItems.map((item, idx) => {
                        const absDays = Number(item.absent_days || 0) + Number(item.unpaid_leave_days || 0);
                        const absDed = Math.round((Number(item.absence_deduction || 0) + Number(item.unpaid_leave_deduction || 0) + Number.EPSILON) * 100) / 100;
                        return (
                        <tr key={item.id}>
                          <td>{idx + 1}</td>
                          <td style={{ textAlign: 'right', fontWeight: 800 }}>
                            <div>{item.full_name}</div>
                            <div className="text-xs text-muted" style={{ fontWeight: 400 }}>{item.job_title}</div>
                            {(Number(item.has_settlement) === 1 || Number(item.settlement_days || 0) > 0) && (
                              <div style={{ marginTop: 4 }}>
                                <span className="badge badge-amber" style={{ fontSize: 10.5 }}>
                                  {isAr
                                    ? `تسوية تعيين (${item.hire_date || month}): ${item.settlement_days} يوم (-${Number(item.settlement_deduction || 0)})`
                                    : `Hiring Settlement: ${item.settlement_days}d (-${Number(item.settlement_deduction || 0)})`}
                                </span>
                              </div>
                            )}
                          </td>
                          <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.emp_code}</td>
                          <td style={{ fontSize: 16, fontWeight: 900 }}>{Number(item.gross_salary || 0)}</td>
                          <td style={{ fontSize: 15, fontWeight: 800, color: absDays > 0 ? '#b91c1c' : '#000' }}>
                            {absDays}
                          </td>
                          <td style={{ fontSize: 15, fontWeight: 800, color: absDed > 0 ? '#b91c1c' : '#000' }}>
                            {absDed}
                          </td>
                          <td style={{ fontSize: 15, fontWeight: 800, color: Number(item.settlement_days || 0) > 0 ? '#b45309' : '#64748b', background: Number(item.settlement_days || 0) > 0 ? '#fffbeb' : undefined }}>
                            {Number(item.settlement_days || 0)}
                          </td>
                          <td style={{ fontSize: 15, fontWeight: 800, color: Number(item.settlement_deduction || 0) > 0 ? '#b45309' : '#64748b', background: Number(item.settlement_deduction || 0) > 0 ? '#fffbeb' : undefined }}>
                            {Number(item.settlement_deduction || 0)}
                          </td>
                          <td style={{ fontSize: 17, fontWeight: 900, color: '#047857', background: '#f0fdf4' }}>
                            {Number(item.net_salary || 0)}
                          </td>
                          <td>
                            {item.payment_method === 'bank_transfer' ? (
                              <span className="badge badge-indigo">
                                <Icons.CreditCard size={12} /> {isAr ? 'تحويل بنكي' : 'Bank'}
                              </span>
                            ) : item.payment_method === 'cheque' ? (
                              <span className="badge badge-sky">
                                <Icons.FileText size={12} /> {isAr ? 'شيك' : 'Cheque'}
                              </span>
                            ) : (
                              <span className="badge badge-amber">
                                <Icons.Banknote size={12} /> {isAr ? 'نقدي (كاش)' : 'Cash'}
                              </span>
                            )}
                          </td>
                          <td className="no-print">
                            <div className="flex gap-1 justify-center">
                              {run.status === 'draft' && canCalculate && (
                                <button
                                  className="btn btn-outline btn-sm"
                                  style={{ padding: '3px 6px', color: 'var(--primary)' }}
                                  onClick={() => openEditUninsured(item)}
                                  title={isAr ? 'تعديل الراتب والغياب' : 'Adjust Salary'}
                                >
                                  <Icons.Edit size={13} />
                                </button>
                              )}
                              <button
                                className="btn btn-outline btn-sm"
                                style={{ padding: '3px 6px' }}
                                onClick={() => setPayslip(item)}
                                title={isAr ? 'قسيمة راتب' : 'Payslip'}
                              >
                                <Icons.Printer size={13} />
                              </button>
                              <button
                                className="btn btn-outline btn-sm"
                                style={{ padding: '3px 6px', color: '#059669' }}
                                onClick={() => sendPayslipNotify(item, 'whatsapp')}
                                title="WhatsApp"
                              >
                                <Icons.Message size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}

                      {uninsuredItems.length > 0 && (
                        <tr className="total-row">
                          <td colSpan={3} style={{ textAlign: 'center', fontSize: 15, fontWeight: 900 }}>
                            {isAr ? 'الإجـمــالـــــي' : 'TOTAL'}
                          </td>
                          <td style={{ fontSize: 16, fontWeight: 900 }}>{uninsuredTotals.gross}</td>
                          <td style={{ fontSize: 16, fontWeight: 900 }}>{uninsuredTotals.absent}</td>
                          <td style={{ fontSize: 16, fontWeight: 900 }}>{uninsuredTotals.absenceDed}</td>
                          <td style={{ fontSize: 16, fontWeight: 900, color: '#b45309' }}>{uninsuredTotals.settlementDays}</td>
                          <td style={{ fontSize: 16, fontWeight: 900, color: '#b45309' }}>{uninsuredTotals.settlementDed}</td>
                          <td style={{ fontSize: 17, fontWeight: 900, color: '#065f46' }}>{uninsuredTotals.net}</td>
                          <td></td>
                          <td className="no-print"></td>
                        </tr>
                      )}

                      {uninsuredItems.length === 0 && (
                        <tr>
                          <td colSpan={11} style={{ padding: 36, textAlign: 'center' }} className="text-muted">
                            {isAr ? 'لا يوجد موظفون غير مؤمن عليهم في هذا المسير' : 'No uninsured employees found'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===================== VIEW 2: INSURED EMPLOYEES TABLE ===================== */}
          {viewMode === 'insured' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Insured KPI Summary Cards */}
              <div className="grid-kpi no-print">
                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي حصة العمل (18.75%)' : 'Employer Share 18.75%'}</div>
                    <div className="kpi-value" style={{ color: '#1e40af' }}>
                      {Number(insuredTotals.gov_ins1).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#dbeafe', color: '#1e40af' }}>
                    <Icons.Shield size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي تأمينات الموظف (11%)' : 'Employee Share 11%'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>
                      {Number(insuredTotals.emp_ins).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.Shield size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي صندوق الزمالة (7%)' : 'Fellowship 7%'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>
                      {Number(insuredTotals.fellowship).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.Minus size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي الدمغة' : 'Total Stamp Duty'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>
                      {Number(insuredTotals.stamp).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.FileText size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي النقابة' : 'Total Syndicate'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>
                      {Number(insuredTotals.syndicate).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.Users size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي خصومات الغياب' : 'Total Absence Ded.'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>
                      {Number(insuredTotals.abs_ded).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.Clock size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي أيام التسوية' : 'Settlement Days'}</div>
                    <div className="kpi-value" style={{ color: '#b45309' }}>
                      {insuredTotals.settlement_days} {isAr ? 'يوم' : 'd'}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
                    <Icons.Clock size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي قيمة التسوية' : 'Settlement Deduction'}</div>
                    <div className="kpi-value" style={{ color: '#b45309' }}>
                      {Number(insuredTotals.settlement_ded).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
                    <Icons.Minus size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي جملة الاستقطاع' : 'Total Deductions'}</div>
                    <div className="kpi-value" style={{ color: '#be123c' }}>
                      {Number(insuredTotals.tot_ded).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#ffe4e6', color: '#be123c' }}>
                    <Icons.Minus size={20} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي الصافي المقتضى صرفه' : 'Total Net Payable'}</div>
                    <div className="kpi-value" style={{ color: 'var(--emerald)' }}>
                      {Number(insuredTotals.net).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
                    <Icons.CreditCard size={20} />
                  </div>
                </div>
              </div>

              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div
                className="card-header no-print"
                style={{
                  background: '#f0f6ff',
                  borderBottom: '2px solid #bfdbfe',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 18px',
                }}
              >
                <div className="flex items-center gap-2">
                  <span style={{ fontSize: 16, fontWeight: 800, color: '#1e3a8a' }}>
                    {isAr
                      ? '📋 كشف استحقاقات واستقطاعات مرتبات المؤمن عليهم (كادر المعلمين / التأمينات)'
                      : 'Insured Employees Cadre & Social Insurance Payroll Sheet'}
                  </span>
                  <span className="badge badge-indigo">{insuredItems.length} موظف</span>
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() => setOfficialPrintOpen(true)}
                    style={{ background: '#fff' }}
                  >
                    <Icons.Printer size={14} /> {isAr ? 'معاينة الطباعة الرسمية' : 'Print Preview'}
                  </button>
                  <button
                    className="btn btn-emerald btn-sm"
                    onClick={() => downloadFile(`/api/payroll/runs/${month}/export-insured`, `insured_payroll_${month}.xlsx`)}
                  >
                    <Icons.Download size={14} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
                  </button>
                </div>
              </div>

              <div className="insured-table-container">
                <table className="insured-payroll-table">
                  <thead>
                    <tr>
                      <th rowSpan={2} style={{ width: 36 }}>م</th>
                      <th rowSpan={2} className="insured-sticky-name" style={{ minWidth: 160, textAlign: 'right' }}>
                        {isAr ? 'اسم الموظف / المعلم' : 'Employee Name'}
                      </th>
                      <th rowSpan={2} style={{ minWidth: 70 }}>{isAr ? 'الكود' : 'Code'}</th>
                      <th rowSpan={2} className="th-highlight">{isAr ? 'الماهية الأصلية' : 'Base'}</th>
                      <th rowSpan={2}>{isAr ? 'منحة' : 'Grant'}</th>
                      <th rowSpan={2}>{isAr ? 'ع. اجتماعية' : 'Soc.'}</th>
                      <th rowSpan={2}>{isAr ? 'ع. إضافية' : 'Add.'}</th>
                      <th rowSpan={2} className="th-highlight">{isAr ? 'حوافز 15%' : 'Inc 15%'}</th>
                      <th rowSpan={2}>{isAr ? 'نشاط' : 'Act.'}</th>
                      <th colSpan={4}>{isAr ? 'علاوات خاصة' : 'Special Allow.'}</th>
                      <th rowSpan={2}>{isAr ? 'الكادر' : 'Cadre'}</th>
                      <th rowSpan={2} className="th-highlight">{isAr ? 'كادر معلم بدل اعتماد' : 'Teacher Cadre'}</th>
                      <th rowSpan={2}>{isAr ? 'علاوة 2023' : 'Allow 2023'}</th>
                      <th rowSpan={2}>{isAr ? 'علاوة 2017' : 'Allow 2017'}</th>
                      <th rowSpan={2}>{isAr ? 'فرق الحد الادنى' : 'Min Diff'}</th>
                      <th rowSpan={2}>{isAr ? 'علاوة اجتماعية 2020' : 'Soc 2020'}</th>
                      <th rowSpan={2} style={{ background: '#dbeafe', color: '#1e3a8a' }}>18.75%</th>
                      <th rowSpan={2} className="th-highlight" style={{ background: '#bfdbfe', color: '#1e3a8a' }}>
                        {isAr ? 'الجملة الأصلية' : 'Orig Total'}
                      </th>
                      <th rowSpan={2} style={{ background: '#bbf7d0', color: '#14532d', fontWeight: 900 }}>
                        {isAr ? 'إجمالي المرتب' : 'Gross'}
                      </th>
                      <th rowSpan={2} style={{ background: '#fee2e2', color: '#991b1b' }}>18.75%</th>
                      <th rowSpan={2} style={{ background: '#fecaca', color: '#991b1b' }}>11%</th>
                      <th rowSpan={2}>{isAr ? 'نقابة' : 'Syndicate'}</th>
                      <th rowSpan={2}>{isAr ? 'ص.زمالة 7%' : 'Fellow 7%'}</th>
                      <th rowSpan={2}>{isAr ? 'دمغة عادية' : 'Stamp'}</th>
                      <th rowSpan={2}>{isAr ? 'استبعاد غياب' : 'Absence'}</th>
                      <th rowSpan={2} style={{ background: '#fef3c7', color: '#78350f' }}>
                        {isAr ? 'تسوية تعيين' : 'Settlement'}
                      </th>
                      <th rowSpan={2} style={{ background: '#fecdd3', color: '#9f1239', fontWeight: 900 }}>
                        {isAr ? 'جملة الاستقطاع' : 'Total Ded'}
                      </th>
                      <th rowSpan={2} style={{ background: '#bbf7d0', color: '#15803d', fontWeight: 900, fontSize: 13 }}>
                        {isAr ? 'الصافي المقتضى صرفه' : 'Net Salary'}
                      </th>
                      <th rowSpan={2} className="no-print" style={{ minWidth: 90 }}>{isAr ? 'إجراءات' : 'Actions'}</th>
                    </tr>
                    <tr>
                      <th style={{ fontSize: 10 }}>2007 %15 ع.خ</th>
                      <th style={{ fontSize: 10 }}>2008 %30 ع.خ</th>
                      <th style={{ fontSize: 10 }}>2009 %10 ع.خ</th>
                      <th style={{ fontSize: 10 }}>2010 %10 ع.خ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {insuredItems.map((item, idx) => {
                      const b = parseBreakdown(item);
                      const basic = Number(b.basic_salary ?? item.base_salary ?? 0);
                      const grant = Number(b.grant_amount ?? 10);
                      const soc = Number(b.social_allowance ?? 2);
                      const add = Number(b.additional_allowance ?? 4);
                      const inc15 = Number(b.incentive_15 ?? Math.round(basic * 0.15 * 100) / 100);
                      const act = Number(b.activity_allowance ?? 8);
                      const sp2007 = b.special_2007 || '';
                      const sp2008 = b.special_2008 || '';
                      const sp2009 = b.special_2009 || '';
                      const sp2010 = b.special_2010 || '';
                      const cadre = b.cadre_allowance || '';
                      const teacherCadre = Number(b.teacher_cadre_accreditation ?? 0);
                      const b2023 = Number(b.allowance_2023 ?? 245);
                      const b2017 = Number(b.allowance_2017 ?? 165);
                      const minDiff = b.min_wage_diff ? Number(b.min_wage_diff) : '';
                      const soc2020 = Number(b.social_allowance_2020 ?? 245);
                      const govIns1 = Number(b.gov_insurance_earning ?? 0);
                      const origTotal = Number(b.orig_total ?? 0);
                      const gross = Number(b.gross_salary ?? item.gross_salary ?? 0);
                      const govIns2 = Number(b.gov_insurance_ded ?? govIns1);
                      const empIns = Number(b.emp_insurance_ded ?? item.insurance_deduction ?? 0);
                      const syndicate = b.syndicate_ded ? Number(b.syndicate_ded) : '—';
                      const fellowship = Number(b.fellowship_ded ?? 0);
                      const stamp = Number(b.stamp_duty ?? 16.72);
                      const absDed = b.absence_deduction ? Number(b.absence_deduction) : '';
                      const settDays = Number(item.settlement_days ?? b.settlement_days ?? 0);
                      const settDed = Number(item.settlement_deduction ?? b.settlement_deduction ?? 0);
                      const totDed = Number(b.total_deductions ?? (item.gross_salary - item.net_salary));
                      const net = Number(b.net_payable ?? item.net_salary ?? 0);

                      return (
                        <tr key={item.id}>
                          <td>{idx + 1}</td>
                          <td className="insured-sticky-name" style={{ textAlign: 'right', fontWeight: 700 }}>
                            <div>{item.full_name}</div>
                            <div className="text-xs text-muted" style={{ fontWeight: 400 }}>{item.job_title}</div>
                            {(Number(item.has_settlement) === 1 || settDays > 0) && (
                              <div style={{ marginTop: 3 }}>
                                <span className="badge badge-amber" style={{ fontSize: 10 }}>
                                  {isAr
                                    ? `تسوية تعيين: ${settDays} ي (-${settDed})`
                                    : `Settl: ${settDays}d (-${settDed})`}
                                </span>
                              </div>
                            )}
                          </td>
                          <td style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.emp_code}</td>
                          <td style={{ fontWeight: 700 }}>{basic}</td>
                          <td>{grant}</td>
                          <td>{soc}</td>
                          <td>{add}</td>
                          <td style={{ fontWeight: 700 }}>{inc15}</td>
                          <td>{act}</td>
                          <td>{sp2007}</td>
                          <td>{sp2008}</td>
                          <td>{sp2009}</td>
                          <td>{sp2010}</td>
                          <td>{cadre}</td>
                          <td style={{ fontWeight: 700 }}>{teacherCadre || ''}</td>
                          <td>{b2023}</td>
                          <td>{b2017}</td>
                          <td>{minDiff}</td>
                          <td>{soc2020}</td>
                          <td style={{ color: '#1e40af' }}>{govIns1}</td>
                          <td style={{ fontWeight: 800, color: '#1e3a8a', background: '#f8fafc' }}>{origTotal}</td>
                          <td style={{ fontWeight: 800, color: '#047857', background: '#f0fdf4' }}>{gross}</td>
                          <td style={{ color: '#b91c1c' }}>{govIns2}</td>
                          <td style={{ fontWeight: 700, color: '#b91c1c' }}>{empIns}</td>
                          <td>{syndicate}</td>
                          <td>{fellowship || 0}</td>
                          <td>{stamp}</td>
                          <td>{absDed}</td>
                          <td style={{ background: settDed > 0 ? '#fffbeb' : undefined, color: settDed > 0 ? '#b45309' : undefined, fontWeight: settDed > 0 ? 700 : 400 }}>
                            {settDed > 0 ? `${settDed} (${settDays} ي)` : ''}
                          </td>
                          <td style={{ fontWeight: 800, color: '#be123c', background: '#fff1f2' }}>{totDed}</td>
                          <td style={{ fontWeight: 900, color: '#047857', fontSize: 13.5, background: '#ecfdf5' }}>
                            {net}
                          </td>
                          <td className="no-print">
                            <div className="flex gap-1 justify-center">
                              {run.status === 'draft' && canCalculate && (
                                <button
                                  className="btn btn-outline btn-sm"
                                  style={{ padding: '3px 6px', color: 'var(--primary)' }}
                                  onClick={() => openEditInsured(item)}
                                  title={isAr ? 'تعديل مفردات التأمينات والكادر' : 'Edit Cadre Breakdown'}
                                >
                                  <Icons.Edit size={13} />
                                </button>
                              )}
                              <button
                                className="btn btn-outline btn-sm"
                                style={{ padding: '3px 6px' }}
                                onClick={() => setPayslip(item)}
                                title={isAr ? 'قسيمة راتب' : 'Payslip'}
                              >
                                <Icons.Printer size={13} />
                              </button>
                              <button
                                className="btn btn-outline btn-sm"
                                style={{ padding: '3px 6px', color: '#059669' }}
                                onClick={() => sendPayslipNotify(item, 'whatsapp')}
                                title="WhatsApp"
                              >
                                <Icons.Message size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                    {insuredItems.length > 0 && (
                      <tr className="total-row">
                        <td colSpan={3} className="insured-sticky-name" style={{ textAlign: 'center', fontSize: 13 }}>
                          {isAr ? 'الإجـمــالـــــي' : 'TOTAL'}
                        </td>
                        <td>{Math.round(insuredTotals.basic * 100) / 100}</td>
                        <td>{insuredTotals.grant}</td>
                        <td>{insuredTotals.soc}</td>
                        <td>{insuredTotals.add}</td>
                        <td>{Math.round(insuredTotals.inc15 * 100) / 100}</td>
                        <td>{insuredTotals.act}</td>
                        <td>{insuredTotals.sp2007 || ''}</td>
                        <td>{insuredTotals.sp2008 || ''}</td>
                        <td>{insuredTotals.sp2009 || ''}</td>
                        <td>{insuredTotals.sp2010 || ''}</td>
                        <td>{insuredTotals.cadre || ''}</td>
                        <td>{insuredTotals.teacher_cadre}</td>
                        <td>{insuredTotals.b2023}</td>
                        <td>{insuredTotals.b2017}</td>
                        <td>{Math.round(insuredTotals.min_diff * 100) / 100 || ''}</td>
                        <td>{insuredTotals.soc2020}</td>
                        <td>{Math.round(insuredTotals.gov_ins1 * 10000) / 10000}</td>
                        <td style={{ fontSize: 13 }}>{Math.round(insuredTotals.orig_total * 1000) / 1000}</td>
                        <td style={{ fontSize: 13.5, color: '#065f46' }}>{Math.round(insuredTotals.gross * 1000) / 1000}</td>
                        <td>{Math.round(insuredTotals.gov_ins2 * 10000) / 10000}</td>
                        <td>{Math.round(insuredTotals.emp_ins * 100) / 100}</td>
                        <td>{Math.round(insuredTotals.syndicate * 100) / 100}</td>
                        <td>{Math.round(insuredTotals.fellowship * 100) / 100}</td>
                        <td>{Math.round(insuredTotals.stamp * 100) / 100}</td>
                        <td>{Math.round(insuredTotals.abs_ded * 100) / 100 || 0}</td>
                        <td style={{ color: '#b45309' }}>
                          {`${Math.round(insuredTotals.settlement_ded * 100) / 100} (${insuredTotals.settlement_days} ي)`}
                        </td>
                        <td style={{ fontSize: 13, color: '#9f1239' }}>{Math.round(insuredTotals.tot_ded * 100) / 100}</td>
                        <td style={{ fontSize: 14, color: '#065f46' }}>{Math.round(insuredTotals.net * 10000) / 10000}</td>
                        <td className="no-print"></td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              </div>
            </div>
          )}

          {/* ===================== VIEW 3: COMPREHENSIVE PAYROLL TABLE (BY STRATEGY) ===================== */}
          {viewMode === 'general' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Comprehensive KPI Summary Cards */}
              <div className="grid-kpi no-print">
                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'عدد العاملين بالكشف' : 'Employees'}</div>
                    <div className="kpi-value">{generalFiltered.length}</div>
                    <div className="text-xs text-muted">
                      {isAr
                        ? `مؤمن: ${generalTotals.insuredCount} | غير مؤمن: ${generalTotals.uninsuredCount}`
                        : `Ins: ${generalTotals.insuredCount} | Unins: ${generalTotals.uninsuredCount}`}
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                    <Icons.Users size={18} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي المرتبات' : 'Total Gross'}</div>
                    <div className="kpi-value">{generalTotals.gross.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#f1f5f9', color: '#0f172a' }}>
                    <Icons.Wallet size={18} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي خصومات الغياب' : 'Absence Ded.'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>{generalTotals.absDed.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    <div className="text-xs text-muted">{generalTotals.absDays} {isAr ? 'يوم' : 'd'}</div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.Clock size={18} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي قيمة التسويات' : 'Settlement Ded.'}</div>
                    <div className="kpi-value" style={{ color: '#b45309' }}>{generalTotals.settDed.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    <div className="text-xs text-muted">{generalTotals.settDays} {isAr ? 'يوم' : 'd'}</div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
                    <Icons.Minus size={18} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي تأمينات الموظف (11%)' : 'Employee Ins. 11%'}</div>
                    <div className="kpi-value" style={{ color: 'var(--rose)' }}>{generalTotals.empIns11.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                    <Icons.Shield size={18} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي الاستقطاعات' : 'Total Deductions'}</div>
                    <div className="kpi-value" style={{ color: '#be123c' }}>{generalTotals.totalDed.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#ffe4e6', color: '#be123c' }}>
                    <Icons.Minus size={18} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'إجمالي الصافي المستحق' : 'Total Net'}</div>
                    <div className="kpi-value" style={{ color: 'var(--emerald)' }}>{generalTotals.net.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  </div>
                  <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
                    <Icons.CreditCard size={18} />
                  </div>
                </div>

                <div className="kpi-card">
                  <div>
                    <div className="kpi-label">{isAr ? 'فيزا / كاش / شيك' : 'Bank / Cash / Cheque'}</div>
                    <div className="kpi-value" style={{ fontSize: 13.5 }}>
                      <span style={{ color: 'var(--primary)' }}>{generalTotals.bank.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      {' / '}
                      <span style={{ color: '#b45309' }}>{generalTotals.cash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      {' / '}
                      <span style={{ color: 'var(--sky)' }}>{generalTotals.cheque.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                  <div className="kpi-icon" style={{ background: '#dbeafe', color: '#1e40af' }}>
                    <Icons.Banknote size={18} />
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <div className="flex items-center gap-3" style={{ flexWrap: 'wrap' }}>
                    <div className="tabs" style={{ margin: 0 }}>
                      <button className={`tab-btn ${payFilter === '' ? 'active' : ''}`} onClick={() => setPayFilter('')}>
                        {isAr ? `الكل (${items.length})` : `All (${items.length})`}
                      </button>
                      <button
                        className={`tab-btn ${payFilter === 'bank_transfer' ? 'active' : ''}`}
                        onClick={() => setPayFilter('bank_transfer')}
                      >
                        {isAr ? 'تحويل بنكي (فيزا)' : 'Bank / Visa'}
                      </button>
                      <button
                        className={`tab-btn ${payFilter === 'cash' ? 'active' : ''}`}
                        onClick={() => setPayFilter('cash')}
                      >
                        {isAr ? 'صرف نقدي (كاش)' : 'Cash'}
                      </button>
                      <button
                        className={`tab-btn ${payFilter === 'cheque' ? 'active' : ''}`}
                        onClick={() => setPayFilter('cheque')}
                      >
                        {isAr ? 'شيك' : 'Cheque'}
                      </button>
                    </div>

                    <div className="tabs" style={{ margin: 0 }}>
                      <button className={`tab-btn ${insuranceFilter === '' ? 'active' : ''}`} onClick={() => setInsuranceFilter('')}>
                        {isAr ? 'جميع الاستراتيجيات' : 'All Strategies'}
                      </button>
                      <button className={`tab-btn ${insuranceFilter === 'insured' ? 'active' : ''}`} onClick={() => setInsuranceFilter('insured')}>
                        {isAr ? `مؤمن عليه (${insuredItems.length})` : `Insured (${insuredItems.length})`}
                      </button>
                      <button className={`tab-btn ${insuranceFilter === 'uninsured' ? 'active' : ''}`} onClick={() => setInsuranceFilter('uninsured')}>
                        {isAr ? `غير مؤمن عليه (${uninsuredItems.length})` : `Uninsured (${uninsuredItems.length})`}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{isAr ? 'م' : '#'}</th>
                        <th>{isAr ? 'الموظف' : 'Employee'}</th>
                        <th>{isAr ? 'استراتيجية الحساب' : 'Calculation Strategy'}</th>
                        <th>{isAr ? 'إجمالي المرتب' : 'Gross Salary'}</th>
                        <th>{isAr ? 'أيام الغياب' : 'Absent Days'}</th>
                        <th>{isAr ? 'خصومات الغياب' : 'Absence Ded.'}</th>
                        <th>{isAr ? 'أيام التسوية' : 'Settl. Days'}</th>
                        <th>{isAr ? 'قيمة التسوية' : 'Settl. Ded.'}</th>
                        <th>{isAr ? 'تأمينات 11%' : 'Insurance 11%'}</th>
                        <th>{isAr ? 'استقطاعات قانونية (ح.عمل/زمالة/دمغة/نقابة)' : 'Legal & Fund Ded.'}</th>
                        <th>{isAr ? 'جملة الاستقطاعات' : 'Total Deductions'}</th>
                        <th>{isAr ? 'الصافي المستحق' : 'Net Salary'}</th>
                        <th>{isAr ? 'طريقة الصرف' : 'Payout Method'}</th>
                        <th>{isAr ? 'إجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {generalFiltered.map((item, idx) => {
                        const s = getItemStrategyData(item);
                        return (
                          <tr key={item.id}>
                            <td>{idx + 1}</td>
                            <td>
                              <div className="font-bold">{item.full_name}</div>
                              <div className="text-xs text-muted">
                                {item.emp_code} • {item.department_name_ar || '—'}
                                {(Number(item.has_settlement) === 1 || s.settDays > 0) && (
                                  <span className="badge badge-amber" style={{ marginInlineStart: 6, fontSize: 10 }}>
                                    {isAr ? `تسوية تعيين: ${s.settDays} ي` : `Settl: ${s.settDays}d`}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              {s.isIns ? (
                                <span className="badge badge-emerald">
                                  {isAr ? 'مؤمن عليه (كادر التأمينات)' : 'Insured Cadre'}
                                </span>
                              ) : (
                                <span className="badge badge-indigo">
                                  {isAr ? 'غير مؤمن عليه (مباشر)' : 'Uninsured Direct'}
                                </span>
                              )}
                            </td>
                            <td style={{ fontWeight: 700 }}>{s.gross.toLocaleString()}</td>
                            <td style={{ color: s.absDays > 0 ? 'var(--rose)' : undefined, fontWeight: s.absDays > 0 ? 700 : 400 }}>
                              {s.absDays}
                            </td>
                            <td style={{ color: s.absDed > 0 ? 'var(--rose)' : undefined, fontWeight: s.absDed > 0 ? 700 : 400 }}>
                              {s.absDed > 0 ? `-${s.absDed.toLocaleString()}` : 0}
                            </td>
                            <td style={{ color: s.settDays > 0 ? '#b45309' : undefined, fontWeight: s.settDays > 0 ? 700 : 400 }}>
                              {s.settDays}
                            </td>
                            <td style={{ color: s.settDed > 0 ? '#b45309' : undefined, fontWeight: s.settDed > 0 ? 700 : 400 }}>
                              {s.settDed > 0 ? `-${s.settDed.toLocaleString()}` : 0}
                            </td>
                            <td>
                              {s.isIns ? (
                                <span className="badge badge-rose">-{s.empIns11.toLocaleString()}</span>
                              ) : (
                                <span className="text-xs text-muted">{isAr ? 'غير مؤمن' : '—'}</span>
                              )}
                            </td>
                            <td>
                              {s.isIns ? (
                                <div className="text-xs" style={{ lineHeight: 1.45 }}>
                                  <div>{isAr ? `18.75%: ${s.govIns}` : `Gov: ${s.govIns}`}</div>
                                  <div className="text-muted">
                                    {isAr
                                      ? `زمالة: ${s.fellowship} | دمغة: ${s.stamp} | نقابة: ${s.syndicate}`
                                      : `F: ${s.fellowship} | S: ${s.stamp} | Syn: ${s.syndicate}`}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-xs text-muted">—</span>
                              )}
                            </td>
                            <td style={{ color: 'var(--rose)', fontWeight: 700 }}>-{s.totalDed.toLocaleString()}</td>
                            <td style={{ fontSize: 15, fontWeight: 800, color: 'var(--emerald)' }}>
                              {s.net.toLocaleString()}
                            </td>
                            <td>
                              {item.payment_method === 'bank_transfer' ? (
                                <div>
                                  <span className="badge badge-indigo">
                                    <Icons.CreditCard size={12} /> {isAr ? 'تحويل بنكي' : 'Bank / Visa'}
                                  </span>
                                  <div className="text-xs text-muted" style={{ marginTop: 2 }}>
                                    {item.bank_name} {item.visa_card_last4 ? `(${item.visa_card_last4})` : ''}
                                  </div>
                                </div>
                              ) : item.payment_method === 'cheque' ? (
                                <div>
                                  <span className="badge badge-sky">
                                    <Icons.FileText size={12} /> {isAr ? 'شيك' : 'Cheque'}
                                  </span>
                                  {item.bank_name && <div className="text-xs text-muted" style={{ marginTop: 2 }}>{item.bank_name}</div>}
                                </div>
                              ) : (
                                <span className="badge badge-amber">
                                  <Icons.Banknote size={12} /> {isAr ? 'نقدي (كاش)' : 'Cash'}
                                </span>
                              )}
                            </td>
                            <td>
                              <div className="flex gap-1">
                                {run.status === 'draft' && canCalculate && (
                                  <button
                                    className="btn btn-outline btn-sm"
                                    style={{ padding: '3px 6px', color: 'var(--primary)' }}
                                    onClick={() => (s.isIns ? openEditInsured(item) : openEditUninsured(item))}
                                    title={isAr ? 'تعديل الراتب' : 'Edit Salary'}
                                  >
                                    <Icons.Edit size={13} />
                                  </button>
                                )}
                                <button
                                  className="btn btn-outline btn-sm"
                                  style={{ padding: '3px 6px' }}
                                  onClick={() => setPayslip(item)}
                                  title={isAr ? 'طباعة قسيمة' : 'Payslip'}
                                >
                                  <Icons.Printer size={13} />
                                </button>
                                <button
                                  className="btn btn-outline btn-sm"
                                  style={{ padding: '3px 6px' }}
                                  onClick={() => sendPayslipNotify(item, 'email')}
                                  title={isAr ? 'إرسال بالإيميل' : 'Send Email'}
                                >
                                  <Icons.Mail size={13} />
                                </button>
                                <button
                                  className="btn btn-outline btn-sm"
                                  style={{ padding: '3px 6px', color: '#059669' }}
                                  onClick={() => sendPayslipNotify(item, 'whatsapp')}
                                  title={isAr ? 'إرسال بالواتساب' : 'Send WhatsApp'}
                                >
                                  <Icons.Message size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}

                      {generalFiltered.length > 0 && (
                        <tr className="total-row" style={{ fontWeight: 900, background: '#f8fafc' }}>
                          <td colSpan={3} style={{ textAlign: 'center', fontSize: 14 }}>
                            {isAr ? 'الإجـمــالـــــي' : 'TOTAL'}
                          </td>
                          <td>{generalTotals.gross.toLocaleString()}</td>
                          <td style={{ color: 'var(--rose)' }}>{generalTotals.absDays}</td>
                          <td style={{ color: 'var(--rose)' }}>-{generalTotals.absDed.toLocaleString()}</td>
                          <td style={{ color: '#b45309' }}>{generalTotals.settDays}</td>
                          <td style={{ color: '#b45309' }}>-{generalTotals.settDed.toLocaleString()}</td>
                          <td style={{ color: 'var(--rose)' }}>-{generalTotals.empIns11.toLocaleString()}</td>
                          <td>{generalTotals.legalExtra.toLocaleString()}</td>
                          <td style={{ color: '#be123c' }}>-{generalTotals.totalDed.toLocaleString()}</td>
                          <td style={{ color: '#047857', fontSize: 15 }}>{generalTotals.net.toLocaleString()}</td>
                          <td colSpan={2}></td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="card card-body" style={{ textAlign: 'center', padding: 48 }}>
          <Icons.Wallet size={38} className="text-muted" />
          <h3 style={{ marginBottom: 6 }}>
            {isAr ? `لا يوجد سجل مرتبات محسوب لشهر ${month}` : `No payroll calculated for ${month}`}
          </h3>
          <p className="text-muted text-sm">
            {isAr
              ? 'اضغط على زر "احتساب الرواتب تلقائياً" ليقوم النظام بجمع الحضور والغياب وكادر الرواتب وإصدار الكشوف.'
              : 'Click "Auto-Calculate Payroll" to compute salaries from attendance.'}
          </p>
        </div>
      )}

      {/* ===================== MODAL: EDIT UNINSURED SALARY ===================== */}
      {editUninsuredItem && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <div>
                <h3 className="card-title">
                  {isAr ? 'تعديل راتب وغياب الموظف' : 'Adjust Uninsured Salary'}
                </h3>
                <div className="text-xs text-muted" style={{ marginTop: 2 }}>
                  {editUninsuredItem.full_name} ({editUninsuredItem.emp_code})
                </div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditUninsuredItem(null)}>
                <Icons.X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveUninsured} style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'اجمالى الراتب' : 'Gross Salary'}</label>
                  <input
                    type="number"
                    step="0.01"
                    className="form-control"
                    required
                    value={uninsuredForm.gross_salary}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const abs = Number(uninsuredForm.absent_days);
                      const wDays = run?.working_days || getDaysForMonth(month);
                      const autoDed = Math.round(abs * (val / wDays) * 100) / 100;
                      setUninsuredForm({
                        ...uninsuredForm,
                        gross_salary: val,
                        absence_deduction: autoDed,
                      });
                    }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{isAr ? 'أيام الغياب' : 'Absent Days'}</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    className="form-control"
                    value={uninsuredForm.absent_days}
                    onChange={(e) => {
                      const abs = Number(e.target.value);
                      const gross = Number(uninsuredForm.gross_salary);
                      const wDays = run?.working_days || getDaysForMonth(month);
                      const autoDed = Math.round(abs * (gross / wDays) * 100) / 100;
                      setUninsuredForm({
                        ...uninsuredForm,
                        absent_days: abs,
                        absence_deduction: autoDed,
                      });
                    }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{isAr ? 'خصومات الغياب' : 'Absence Deduction'}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-control"
                    value={uninsuredForm.absence_deduction}
                    onChange={(e) => setUninsuredForm({ ...uninsuredForm, absence_deduction: Number(e.target.value) })}
                  />
                </div>

                <div className="grid-2" style={{ gap: 10 }}>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'أيام التسوية (التعيين)' : 'Settlement Days'}</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      className="form-control"
                      value={uninsuredForm.settlement_days}
                      onChange={(e) => {
                        const sd = Number(e.target.value);
                        const gross = Number(uninsuredForm.gross_salary);
                        const wDays = run?.working_days || getDaysForMonth(month);
                        const autoSettDed = Math.round(sd * (gross / wDays) * 100) / 100;
                        setUninsuredForm({
                          ...uninsuredForm,
                          settlement_days: sd,
                          settlement_deduction: autoSettDed,
                        });
                      }}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'قيمة خصم التسوية' : 'Settlement Ded.'}</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-control"
                      value={uninsuredForm.settlement_deduction}
                      onChange={(e) => setUninsuredForm({ ...uninsuredForm, settlement_deduction: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <div style={{ padding: 12, borderRadius: 8, background: '#f0fdf4', border: '1px solid #86efac', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="font-bold">{isAr ? 'الصافى بعد الخصم:' : 'Net Salary:'}</span>
                  <span style={{ fontSize: 20, fontWeight: 900, color: '#15803d' }}>
                    {Math.max(
                      0,
                      Math.round(
                        (Number(uninsuredForm.gross_salary) -
                          Number(uninsuredForm.absence_deduction) -
                          Number(uninsuredForm.settlement_deduction || 0)) *
                          100
                      ) / 100
                    )}
                  </span>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setEditUninsuredItem(null)}>
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingUninsured}>
                  <Icons.Save size={16} /> {savingUninsured ? '...' : isAr ? 'حفظ التعديل' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL: OFFICIAL PRINTABLE UNINSURED SHEET ===================== */}
      {uninsuredPrintOpen && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 880, width: '92vw', height: '88vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header no-print">
              <h3 className="card-title">
                {isAr ? 'معاينة كشف مرتبات غير المؤمن عليهم المعد للطباعة' : 'Uninsured Payroll Print Preview'}
              </h3>
              <div className="flex gap-2">
                <button className="btn btn-primary" onClick={() => window.print()}>
                  <Icons.Printer size={16} /> {isAr ? 'طباعة فورية' : 'Print'}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setUninsuredPrintOpen(false)}>
                  <Icons.X size={18} />
                </button>
              </div>
            </div>

            <div className="modal-body" style={{ overflow: 'auto', padding: 24, background: '#fff' }}>
              {/* Official Header */}
              <div style={{ borderBottom: '2px solid #000', paddingBottom: 10, marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ textAlign: 'right', fontSize: 13, lineHeight: 1.6 }}>
                    <div><b>جمهورية مصر العربية</b></div>
                    <div><b>وزارة التربية والتعليم والتعليم الفني</b></div>
                    <div>إدارة الشؤون المالية والإدارية</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 18, fontWeight: 900, marginBottom: 4 }}>
                      كشف مرتبات العاملين غير المؤمن عليهم
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      عن شهر: {month} — عدد العاملين: ({uninsuredItems.length})
                    </div>
                  </div>
                  <div style={{ textAlign: 'left', fontSize: 13, lineHeight: 1.6 }}>
                    <div>تاريخ التقرير: {new Date().toLocaleDateString('ar-EG')}</div>
                    <div>العملة: جنيه مصري (EGP)</div>
                    <div>حالة الاعتماد: {run.status === 'paid' ? 'منصرف' : 'معتمد'}</div>
                  </div>
                </div>
              </div>

              {/* Uninsured Exact Table */}
              <table className="uninsured-payroll-table" style={{ width: '100%', fontSize: 14 }}>
                <thead>
                  <tr>
                    <th style={{ width: 40 }}>م</th>
                    <th style={{ textAlign: 'right', minWidth: 180 }}>اسم الموظف</th>
                    <th style={{ width: 90 }}>الكود</th>
                    <th style={{ width: 120 }}>اجمالى</th>
                    <th style={{ width: 110 }}>أيام الغياب</th>
                    <th style={{ width: 125 }}>خصومات الغياب</th>
                    <th style={{ width: 85 }}>أيام التسوية</th>
                    <th style={{ width: 105 }}>قيمة التسوية</th>
                    <th style={{ width: 130 }}>الصافى</th>
                    <th style={{ width: 130 }}>طريقة الصرف</th>
                    <th style={{ width: 140 }}>التوقيع بالاستلام</th>
                  </tr>
                </thead>
                <tbody>
                  {uninsuredItems.map((item, idx) => {
                    const absDays = Number(item.absent_days || 0) + Number(item.unpaid_leave_days || 0);
                    const absDed = Math.round((Number(item.absence_deduction || 0) + Number(item.unpaid_leave_deduction || 0) + Number.EPSILON) * 100) / 100;
                    return (
                    <tr key={item.id}>
                      <td>{idx + 1}</td>
                      <td style={{ textAlign: 'right', fontWeight: 800 }}>{item.full_name}</td>
                      <td style={{ fontSize: 12 }}>{item.emp_code}</td>
                      <td style={{ fontSize: 15 }}>{Number(item.gross_salary || 0)}</td>
                      <td style={{ fontSize: 15 }}>{absDays}</td>
                      <td style={{ fontSize: 15 }}>{absDed}</td>
                      <td style={{ fontSize: 14 }}>{Number(item.settlement_days || 0)}</td>
                      <td style={{ fontSize: 14 }}>{Number(item.settlement_deduction || 0)}</td>
                      <td style={{ fontSize: 16, fontWeight: 900 }}>{Number(item.net_salary || 0)}</td>
                      <td style={{ fontSize: 12 }}>
                        {item.payment_method === 'bank_transfer' ? 'تحويل بنكي' : item.payment_method === 'cheque' ? 'شيك' : 'نقدي (كاش)'}
                      </td>
                      <td></td>
                    </tr>
                    );
                  })}
                  <tr className="total-row" style={{ fontWeight: 900 }}>
                    <td colSpan={3} style={{ textAlign: 'center' }}>الإجـمــالـــــي</td>
                    <td style={{ fontSize: 16 }}>{uninsuredTotals.gross}</td>
                    <td style={{ fontSize: 16 }}>{uninsuredTotals.absent}</td>
                    <td style={{ fontSize: 16 }}>{uninsuredTotals.absenceDed}</td>
                    <td style={{ fontSize: 15 }}>{uninsuredTotals.settlementDays}</td>
                    <td style={{ fontSize: 15 }}>{uninsuredTotals.settlementDed}</td>
                    <td style={{ fontSize: 17 }}>{uninsuredTotals.net}</td>
                    <td colSpan={2}></td>
                  </tr>
                </tbody>
              </table>

              {/* Tafqeet & Signatures */}
              <div style={{ marginTop: 18, padding: '10px 14px', background: '#f8fafc', border: '1px solid #000', borderRadius: 4 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  إجمالي الصافي المقتضى صرفه:{' '}
                  <span style={{ fontSize: 15, fontWeight: 900 }}>
                    {uninsuredTotals.net} جنيه مصري لا غير.
                  </span>
                </div>
              </div>

              <div
                style={{
                  marginTop: 32,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(5, 1fr)',
                  textAlign: 'center',
                  fontSize: 12,
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>إعداد شؤون العاملين</div>
                  <div>..............................</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>مراجعة الحسابات</div>
                  <div>..............................</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>رئيس قسم الرواتب</div>
                  <div>..............................</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>المدير المالي</div>
                  <div>..............................</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>يعتمد، مدير عام المنشأة</div>
                  <div>..............................</div>
                </div>
              </div>
            </div>

            <div className="modal-footer no-print">
              <button className="btn btn-outline" onClick={() => setUninsuredPrintOpen(false)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
              <button className="btn btn-primary" onClick={() => window.print()}>
                <Icons.Printer size={16} /> {isAr ? 'طباعة' : 'Print'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== MODAL: EDIT INSURED EMPLOYEE BREAKDOWN ===================== */}
      {editInsuredItem && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 840 }}>
            <div className="modal-header">
              <div>
                <h3 className="card-title">
                  {isAr ? 'تعديل مفردات كادر ومرتب المؤمن عليه' : 'Edit Insured Cadre Payroll'}
                </h3>
                <div className="text-xs text-muted" style={{ marginTop: 2 }}>
                  {editInsuredItem.full_name} ({editInsuredItem.emp_code}) — {editInsuredItem.job_title}
                </div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditInsuredItem(null)}>
                <Icons.X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveInsuredBreakdown} style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ background: '#f8fafc', padding: 12, borderRadius: 8, border: '1px solid var(--border)' }}>
                  <div className="font-bold text-xs" style={{ color: '#1e3a8a', marginBottom: 10 }}>
                    {isAr ? '١. بنود الأجر الأساسي والعلاوات (الاستحقاقات)' : '1. Basic Salary & Cadre Allowances'}
                  </div>
                  <div className="grid-3" style={{ gap: 10 }}>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'الماهية الأصلية *' : 'Base Salary'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        required
                        value={editForm.basic_salary}
                        onChange={(e) => setEditForm({ ...editForm, basic_salary: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'منحة (معفاة من التأمينات)' : 'Grant'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.grant_amount}
                        onChange={(e) => setEditForm({ ...editForm, grant_amount: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'علاوة اجتماعية' : 'Social Allow'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.social_allowance}
                        onChange={(e) => setEditForm({ ...editForm, social_allowance: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'علاوة إضافية' : 'Add. Allow'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.additional_allowance}
                        onChange={(e) => setEditForm({ ...editForm, additional_allowance: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'نشاط' : 'Activity'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.activity_allowance}
                        onChange={(e) => setEditForm({ ...editForm, activity_allowance: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'كادر معلم بدل اعتماد' : 'Teacher Cadre'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.teacher_cadre_accreditation}
                        onChange={(e) => setEditForm({ ...editForm, teacher_cadre_accreditation: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'علاوة 2023' : 'Allow 2023'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.allowance_2023}
                        onChange={(e) => setEditForm({ ...editForm, allowance_2023: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'علاوة 2017' : 'Allow 2017'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.allowance_2017}
                        onChange={(e) => setEditForm({ ...editForm, allowance_2017: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'فرق الحد الادنى' : 'Min Diff'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.min_wage_diff}
                        onChange={(e) => setEditForm({ ...editForm, min_wage_diff: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'علاوة اجتماعية 2020' : 'Soc Allow 2020'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.social_allowance_2020}
                        onChange={(e) => setEditForm({ ...editForm, social_allowance_2020: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>
                        {isAr ? 'الجملة الأصلية (أو اترك 0 للاحتساب الآلي)' : 'Original Total'}
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        className="form-control"
                        placeholder="0 = احتساب آلي"
                        value={editForm.orig_total || ''}
                        onChange={(e) => setEditForm({ ...editForm, orig_total: Number(e.target.value) })}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ background: '#fff5f5', padding: 12, borderRadius: 8, border: '1px solid #fed7aa' }}>
                  <div className="font-bold text-xs" style={{ color: '#9a3412', marginBottom: 10 }}>
                    {isAr ? '٢. الاستقطاعات والاشتراكات' : '2. Deductions & Subscriptions'}
                  </div>
                  <div className="grid-3" style={{ gap: 10 }}>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'اشتراك النقابة' : 'Syndicate'}</label>
                      <input
                        type="number"
                        step="0.1"
                        className="form-control"
                        value={editForm.syndicate_deduction}
                        onChange={(e) => setEditForm({ ...editForm, syndicate_deduction: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'دمغة عادية' : 'Stamp Duty'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.stamp_duty}
                        onChange={(e) => setEditForm({ ...editForm, stamp_duty: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'استبعاد غياب' : 'Absence Ded.'}</label>
                      <input
                        type="number"
                        step="0.01"
                        className="form-control"
                        value={editForm.absence_deduction}
                        onChange={(e) => setEditForm({ ...editForm, absence_deduction: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'أيام تسوية التعيين' : 'Settlement Days'}</label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        className="form-control"
                        value={editForm.settlement_days ?? 0}
                        onChange={(e) => setEditForm({ ...editForm, settlement_days: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11.5 }}>{isAr ? 'قيمة تسوية التعيين' : 'Settlement Ded.'}</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="form-control"
                        value={editForm.settlement_deduction ?? 0}
                        onChange={(e) => setEditForm({ ...editForm, settlement_deduction: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group" style={{ gridColumn: 'span 3' }}>
                      <label className="flex items-center gap-2 text-sm font-bold" style={{ cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(editForm.has_fellowship)}
                          onChange={(e) => setEditForm({ ...editForm, has_fellowship: e.target.checked })}
                          style={{ width: 17, height: 17 }}
                        />
                        <span>{isAr ? 'مشترك في صندوق الزمالة (7% من الماهية الأصلية)' : 'Subscribed to Fellowship Fund (7%)'}</span>
                      </label>
                    </div>
                  </div>
                </div>

                {/* Live Preview Box */}
                <div style={{ background: '#ecfdf5', padding: 12, borderRadius: 8, border: '1px solid #a7f3d0' }}>
                  <div className="font-bold text-xs" style={{ color: '#065f46', marginBottom: 6 }}>
                    {isAr ? '⚡ الحسابات الآلية المحدثة تلقائياً:' : 'Live Calculations:'}
                  </div>
                  <div className="grid-4 text-xs" style={{ gap: 8 }}>
                    <div>حوافز 15%: <b>{modalPreview.inc15}</b></div>
                    <div>الجملة الأصلية: <b>{modalPreview.orig}</b></div>
                    <div>حصة الحكومة (18.75%): <b>{modalPreview.govIns}</b></div>
                    <div>إجمالي المرتب: <b style={{ color: '#047857' }}>{modalPreview.gross}</b></div>
                    <div>تأمينات الموظف (11%): <b>{modalPreview.empIns}</b></div>
                    <div>صندوق زمالة (7%): <b>{modalPreview.fellowship}</b></div>
                    <div>جملة الاستقطاع: <b style={{ color: '#be123c' }}>{modalPreview.totDed}</b></div>
                    <div style={{ fontSize: 13, color: '#047857' }}>الصافي المستحق: <b>{modalPreview.net}</b></div>
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setEditInsuredItem(null)}>
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingBreakdown}>
                  <Icons.Save size={16} /> {savingBreakdown ? '...' : isAr ? 'حفظ التعديلات' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL: OFFICIAL PRINTABLE INSURED SHEET ===================== */}
      {officialPrintOpen && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: '96vw', width: '96vw', height: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header no-print">
              <h3 className="card-title">
                {isAr ? 'معاينة كشف مرتبات المؤمن عليهم الرسمي المعد للطباعة' : 'Official Insured Payroll Sheet'}
              </h3>
              <div className="flex gap-2">
                <button className="btn btn-primary" onClick={() => window.print()}>
                  <Icons.Printer size={16} /> {isAr ? 'طباعة فورية' : 'Print'}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setOfficialPrintOpen(false)}>
                  <Icons.X size={18} />
                </button>
              </div>
            </div>

            <div className="modal-body" style={{ overflow: 'auto', padding: 20, background: '#fff' }}>
              {/* Official Document Header */}
              <div style={{ borderBottom: '2px solid #000', paddingBottom: 10, marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ textAlign: 'right', fontSize: 12, lineHeight: 1.6 }}>
                    <div><b>جمهورية مصر العربية</b></div>
                    <div><b>وزارة التربية والتعليم والتعليم الفني</b></div>
                    <div>إدارة الشؤون المالية والإدارية</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 16, fontWeight: 900, color: '#002060', marginBottom: 2 }}>
                      كشف استحقاقات واستقطاعات مرتبات العاملين المؤمن عليهم (كادر المعلمين)
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      عن شهر: {month} — إجمالي عدد المؤمن عليهم: ({insuredItems.length})
                    </div>
                  </div>
                  <div style={{ textAlign: 'left', fontSize: 12, lineHeight: 1.6 }}>
                    <div>تاريخ التقرير: {new Date().toLocaleDateString('ar-EG')}</div>
                    <div>العملة: جنيه مصري (EGP)</div>
                    <div>الحالة: {run.status === 'paid' ? 'منصرف ومقفل' : run.status === 'approved' ? 'معتمد' : 'مسودة'}</div>
                  </div>
                </div>
              </div>

              {/* Exact Table */}
              <table className="insured-payroll-table" style={{ fontSize: 11, width: '100%', minWidth: '100%' }}>
                <thead>
                  <tr>
                    <th rowSpan={2} style={{ width: 28 }}>م</th>
                    <th rowSpan={2} style={{ textAlign: 'right', minWidth: 140 }}>اسم الموظف / المعلم</th>
                    <th rowSpan={2} style={{ width: 65 }}>كود</th>
                    <th rowSpan={2} className="th-highlight">الماهية الأصلية</th>
                    <th rowSpan={2}>منحة</th>
                    <th rowSpan={2}>ع. اجتماعية</th>
                    <th rowSpan={2}>ع. إضافية</th>
                    <th rowSpan={2} className="th-highlight">حوافز 15%</th>
                    <th rowSpan={2}>نشاط</th>
                    <th colSpan={4}>علاوات خاصة</th>
                    <th rowSpan={2}>الكادر</th>
                    <th rowSpan={2} className="th-highlight">كادر معلم بدل اعتماد</th>
                    <th rowSpan={2}>علاوة 2023</th>
                    <th rowSpan={2}>علاوة 2017</th>
                    <th rowSpan={2}>فرق الحد الادنى</th>
                    <th rowSpan={2}>علاوة اجتماعية 2020</th>
                    <th rowSpan={2} style={{ background: '#dbeafe' }}>18.75%</th>
                    <th rowSpan={2} className="th-highlight" style={{ background: '#bfdbfe' }}>الجملة الأصلية</th>
                    <th rowSpan={2} style={{ background: '#bbf7d0', fontWeight: 900 }}>إجمالي المرتب</th>
                    <th rowSpan={2} style={{ background: '#fee2e2' }}>18.75%</th>
                    <th rowSpan={2} style={{ background: '#fecaca' }}>11%</th>
                    <th rowSpan={2}>نقابة</th>
                    <th rowSpan={2}>ص.زمالة 7%</th>
                    <th rowSpan={2}>دمغة عادية</th>
                    <th rowSpan={2}>استبعاد غياب</th>
                    <th rowSpan={2}>تسوية تعيين</th>
                    <th rowSpan={2} style={{ background: '#fecdd3', fontWeight: 900 }}>جملة الاستقطاع</th>
                    <th rowSpan={2} style={{ background: '#bbf7d0', fontWeight: 900 }}>الصافي المقتضى صرفه</th>
                  </tr>
                  <tr>
                    <th style={{ fontSize: 9.5 }}>2007 %15 ع.خ</th>
                    <th style={{ fontSize: 9.5 }}>2008 %30 ع.خ</th>
                    <th style={{ fontSize: 9.5 }}>2009 %10 ع.خ</th>
                    <th style={{ fontSize: 9.5 }}>2010 %10 ع.خ</th>
                  </tr>
                </thead>
                <tbody>
                  {insuredItems.map((item, idx) => {
                    const b = parseBreakdown(item);
                    return (
                      <tr key={item.id}>
                        <td>{idx + 1}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{item.full_name}</td>
                        <td style={{ fontSize: 10 }}>{item.emp_code}</td>
                        <td style={{ fontWeight: 700 }}>{Number(b.basic_salary ?? item.base_salary ?? 0)}</td>
                        <td>{Number(b.grant_amount ?? 10)}</td>
                        <td>{Number(b.social_allowance ?? 2)}</td>
                        <td>{Number(b.additional_allowance ?? 4)}</td>
                        <td style={{ fontWeight: 700 }}>{Number(b.incentive_15 ?? 0)}</td>
                        <td>{Number(b.activity_allowance ?? 8)}</td>
                        <td>{b.special_2007 || ''}</td>
                        <td>{b.special_2008 || ''}</td>
                        <td>{b.special_2009 || ''}</td>
                        <td>{b.special_2010 || ''}</td>
                        <td>{b.cadre_allowance || ''}</td>
                        <td style={{ fontWeight: 700 }}>{Number(b.teacher_cadre_accreditation ?? 0) || ''}</td>
                        <td>{Number(b.allowance_2023 ?? 245)}</td>
                        <td>{Number(b.allowance_2017 ?? 165)}</td>
                        <td>{b.min_wage_diff || ''}</td>
                        <td>{Number(b.social_allowance_2020 ?? 245)}</td>
                        <td>{Number(b.gov_insurance_earning ?? 0)}</td>
                        <td style={{ fontWeight: 800 }}>{Number(b.orig_total ?? 0)}</td>
                        <td style={{ fontWeight: 800 }}>{Number(b.gross_salary ?? item.gross_salary ?? 0)}</td>
                        <td>{Number(b.gov_insurance_ded ?? b.gov_insurance_earning ?? 0)}</td>
                        <td style={{ fontWeight: 700 }}>{Number(b.emp_insurance_ded ?? item.insurance_deduction ?? 0)}</td>
                        <td>{b.syndicate_ded ? Number(b.syndicate_ded) : '—'}</td>
                        <td>{Number(b.fellowship_ded ?? 0) || 0}</td>
                        <td>{Number(b.stamp_duty ?? 16.72)}</td>
                        <td>{b.absence_deduction || ''}</td>
                        <td>{item.settlement_deduction ? `${item.settlement_deduction} (${item.settlement_days} ي)` : ''}</td>
                        <td style={{ fontWeight: 800 }}>{Number(b.total_deductions ?? 0)}</td>
                        <td style={{ fontWeight: 900, fontSize: 12 }}>{Number(b.net_payable ?? item.net_salary ?? 0)}</td>
                      </tr>
                    );
                  })}
                  <tr className="total-row" style={{ fontWeight: 800 }}>
                    <td colSpan={3} style={{ textAlign: 'center' }}>الإجـمــالـــــي</td>
                    <td>{Math.round(insuredTotals.basic * 100) / 100}</td>
                    <td>{insuredTotals.grant}</td>
                    <td>{insuredTotals.soc}</td>
                    <td>{insuredTotals.add}</td>
                    <td>{Math.round(insuredTotals.inc15 * 100) / 100}</td>
                    <td>{insuredTotals.act}</td>
                    <td>{insuredTotals.sp2007 || ''}</td>
                    <td>{insuredTotals.sp2008 || ''}</td>
                    <td>{insuredTotals.sp2009 || ''}</td>
                    <td>{insuredTotals.sp2010 || ''}</td>
                    <td>{insuredTotals.cadre || ''}</td>
                    <td>{insuredTotals.teacher_cadre}</td>
                    <td>{insuredTotals.b2023}</td>
                    <td>{insuredTotals.b2017}</td>
                    <td>{Math.round(insuredTotals.min_diff * 100) / 100 || ''}</td>
                    <td>{insuredTotals.soc2020}</td>
                    <td>{Math.round(insuredTotals.gov_ins1 * 10000) / 10000}</td>
                    <td>{Math.round(insuredTotals.orig_total * 1000) / 1000}</td>
                    <td>{Math.round(insuredTotals.gross * 1000) / 1000}</td>
                    <td>{Math.round(insuredTotals.gov_ins2 * 10000) / 10000}</td>
                    <td>{Math.round(insuredTotals.emp_ins * 100) / 100}</td>
                    <td>{Math.round(insuredTotals.syndicate * 100) / 100}</td>
                    <td>{Math.round(insuredTotals.fellowship * 100) / 100}</td>
                    <td>{Math.round(insuredTotals.stamp * 100) / 100}</td>
                    <td>{Math.round(insuredTotals.abs_ded * 100) / 100 || 0}</td>
                    <td>{`${Math.round(insuredTotals.settlement_ded * 100) / 100} (${insuredTotals.settlement_days} ي)`}</td>
                    <td>{Math.round(insuredTotals.tot_ded * 100) / 100}</td>
                    <td style={{ fontSize: 13 }}>{Math.round(insuredTotals.net * 10000) / 10000}</td>
                  </tr>
                </tbody>
              </table>

              {/* Tafqeet & Signatures Block */}
              <div style={{ marginTop: 16, padding: '10px 14px', background: '#f8fafc', border: '1px solid #000', borderRadius: 4 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                  إجمالي الصافي المقتضى صرفه:{' '}
                  <span style={{ color: '#047857', fontSize: 14 }}>
                    {Math.round(insuredTotals.net * 100) / 100} جنيه مصري
                  </span>
                </div>
              </div>

              <div
                style={{
                  marginTop: 28,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(5, 1fr)',
                  textAlign: 'center',
                  fontSize: 12,
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>إعداد شؤون العاملين</div>
                  <div>..............................</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>مراجعة الحسابات</div>
                  <div>..............................</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>رئيس قسم الرواتب</div>
                  <div>..............................</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>المدير المالي</div>
                  <div>..............................</div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, marginBottom: 35 }}>يعتمد، مدير عام المنشأة</div>
                  <div>..............................</div>
                </div>
              </div>
            </div>

            <div className="modal-footer no-print">
              <button className="btn btn-outline" onClick={() => setOfficialPrintOpen(false)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
              <button className="btn btn-primary" onClick={() => window.print()}>
                <Icons.Printer size={16} /> {isAr ? 'طباعة' : 'Print'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== MODAL: SINGLE EMPLOYEE PAYSLIP ===================== */}
      {payslip && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 620 }}>
            <div className="modal-header no-print">
              <h3 className="card-title">{isAr ? 'قسيمة راتب شهرية' : 'Monthly Payslip'}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setPayslip(null)}>
                <Icons.X size={18} />
              </button>
            </div>
            <div className="modal-body" id="payslip-print">
              <div
                className="flex justify-between items-center"
                style={{ borderBottom: '2px solid var(--border)', paddingBottom: 14, marginBottom: 16 }}
              >
                <div>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>{payslip.full_name}</div>
                  <div className="text-sm text-muted">
                    {payslip.emp_code} • {payslip.job_title}
                    {payslip.is_insured ? (
                      <span className="badge badge-emerald" style={{ marginInlineStart: 6 }}>
                        مؤمن عليه
                      </span>
                    ) : (
                      <span className="badge badge-slate" style={{ marginInlineStart: 6 }}>
                        غير مؤمن
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: 'end' }}>
                  <div className="badge badge-indigo">{payslip.month}</div>
                  <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                    {payslip.payment_method === 'bank_transfer'
                      ? `${isAr ? 'تحويل بنكي:' : 'Bank:'} ${payslip.bank_name}`
                      : payslip.payment_method === 'cheque'
                      ? `${isAr ? 'شيك' : 'Cheque'}${payslip.bank_name ? `: ${payslip.bank_name}` : ''}`
                      : isAr
                      ? 'صرف نقدي (كاش)'
                      : 'Cash'}
                  </div>
                </div>
              </div>

              {payslip.insurance_breakdown ? (
                (() => {
                  const b = parseBreakdown(payslip);
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div className="grid-2" style={{ gap: 12 }}>
                        <div style={{ background: 'var(--surface-subtle)', padding: 14, borderRadius: 10 }}>
                          <div className="font-bold text-sm" style={{ marginBottom: 8, color: 'var(--emerald)' }}>
                            {isAr ? 'الاستحقاقات (كادر ومؤمن عليه)' : 'Earnings'}
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>الماهية الأصلية</span>
                            <b>{b.basic_salary}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>منحة</span>
                            <b>{b.grant_amount}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>علاوة اجتماعية</span>
                            <b>{b.social_allowance}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>علاوة إضافية</span>
                            <b>{b.additional_allowance}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>حوافز 15%</span>
                            <b>{b.incentive_15}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>كادر معلم بدل اعتماد</span>
                            <b>{b.teacher_cadre_accreditation}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>علاوة 2023</span>
                            <b>{b.allowance_2023}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>علاوة 2017</span>
                            <b>{b.allowance_2017}</b>
                          </div>
                          {b.min_wage_diff ? (
                            <div className="flex justify-between text-sm">
                              <span>فرق الحد الأدنى</span>
                              <b>{b.min_wage_diff}</b>
                            </div>
                          ) : null}
                          <div className="flex justify-between text-sm">
                            <span>علاوة اجتماعية 2020</span>
                            <b>{b.social_allowance_2020}</b>
                          </div>
                          <div className="flex justify-between text-sm" style={{ borderTop: '1px solid var(--border)', paddingTop: 4, marginTop: 4 }}>
                            <span>الجملة الأصلية</span>
                            <b>{b.orig_total}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>حصة الحكومة (18.75%)</span>
                            <b>{b.gov_insurance_earning}</b>
                          </div>
                          <div className="flex justify-between text-sm font-bold" style={{ color: 'var(--emerald)' }}>
                            <span>إجمالي المرتب</span>
                            <b>{b.gross_salary}</b>
                          </div>
                        </div>

                        <div style={{ background: 'var(--surface-subtle)', padding: 14, borderRadius: 10 }}>
                          <div className="font-bold text-sm" style={{ marginBottom: 8, color: 'var(--rose)' }}>
                            {isAr ? 'الاستقطاعات' : 'Deductions'}
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>حصة الحكومة (18.75%)</span>
                            <b>{b.gov_insurance_ded}</b>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span>تأمينات الموظف (11%)</span>
                            <b>{b.emp_insurance_ded}</b>
                          </div>
                          {b.syndicate_ded ? (
                            <div className="flex justify-between text-sm">
                              <span>اشتراك النقابة</span>
                              <b>{b.syndicate_ded}</b>
                            </div>
                          ) : null}
                          {b.fellowship_ded ? (
                            <div className="flex justify-between text-sm">
                              <span>صندوق الزمالة (7%)</span>
                              <b>{b.fellowship_ded}</b>
                            </div>
                          ) : null}
                          <div className="flex justify-between text-sm">
                            <span>دمغة عادية</span>
                            <b>{b.stamp_duty}</b>
                          </div>
                          {b.absence_deduction ? (
                            <div className="flex justify-between text-sm">
                              <span>استبعاد غياب</span>
                              <b>{b.absence_deduction}</b>
                            </div>
                          ) : null}
                          {Number(payslip.settlement_deduction ?? b.settlement_deduction ?? 0) > 0 ? (
                            <div className="flex justify-between text-sm" style={{ color: '#b45309' }}>
                              <span>تسوية تعيين ({payslip.settlement_days ?? b.settlement_days ?? 0} يوم)</span>
                              <b>{payslip.settlement_deduction ?? b.settlement_deduction}</b>
                            </div>
                          ) : null}
                          <div className="flex justify-between text-sm font-bold" style={{ borderTop: '1px solid var(--border)', paddingTop: 4, marginTop: 4, color: 'var(--rose)' }}>
                            <span>جملة الاستقطاع</span>
                            <b>{b.total_deductions}</b>
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          padding: 16,
                          borderRadius: 12,
                          background: 'var(--primary-soft)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <span className="font-bold">{isAr ? 'الصافي المقتضى صرفه' : 'Net Payable Salary'}</span>
                        <span style={{ fontSize: 24, fontWeight: 800, color: 'var(--primary)' }}>
                          {b.net_payable}
                        </span>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <>
                  <div className="grid-2" style={{ gap: 12 }}>
                    <div style={{ background: 'var(--surface-subtle)', padding: 14, borderRadius: 10 }}>
                      <div className="font-bold text-sm" style={{ marginBottom: 8, color: 'var(--emerald)' }}>
                        {isAr ? 'المستحقات' : 'Earnings'}
                      </div>
                      <div className="flex justify-between text-sm">
                        <span>{isAr ? 'اجمالى الراتب' : 'Gross Salary'}</span>
                        <b style={{ fontSize: 16 }}>{payslip.gross_salary}</b>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span>{isAr ? 'الراتب الأساسي' : 'Base Salary'}</span>
                        <b>{payslip.base_salary}</b>
                      </div>
                      {Number(payslip.allowances) > 0 && (
                        <div className="flex justify-between text-sm">
                          <span>{isAr ? 'البدلات' : 'Allowances'}</span>
                          <b>{payslip.allowances}</b>
                        </div>
                      )}
                    </div>

                    <div style={{ background: 'var(--surface-subtle)', padding: 14, borderRadius: 10 }}>
                      <div className="font-bold text-sm" style={{ marginBottom: 8, color: 'var(--rose)' }}>
                        {isAr ? 'الاستقطاعات' : 'Deductions'}
                      </div>
                      <div className="flex justify-between text-sm">
                        <span>{isAr ? 'أيام الغياب' : 'Absent Days'}</span>
                        <b style={{ color: 'var(--rose)' }}>{payslip.absent_days || 0} {isAr ? 'يوم' : 'd'}</b>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span>{isAr ? 'خصومات الغياب' : 'Absence Ded'}</span>
                        <b style={{ color: 'var(--rose)', fontSize: 15 }}>{payslip.absence_deduction || 0}</b>
                      </div>
                      {(Number(payslip.has_settlement) === 1 || Number(payslip.settlement_days || 0) > 0) && (
                        <>
                          <div className="flex justify-between text-sm" style={{ color: '#b45309' }}>
                            <span>{isAr ? 'أيام تسوية التعيين' : 'Hiring Settlement Days'}</span>
                            <b>{payslip.settlement_days || 0} {isAr ? 'يوم' : 'd'}</b>
                          </div>
                          <div className="flex justify-between text-sm" style={{ color: '#b45309' }}>
                            <span>{isAr ? 'قيمة تسوية التعيين' : 'Settlement Deduction'}</span>
                            <b>{payslip.settlement_deduction || 0}</b>
                          </div>
                        </>
                      )}
                      {Number(payslip.late_deduction || 0) > 0 && (
                        <div className="flex justify-between text-sm">
                          <span>{isAr ? 'خصم تأخير' : 'Late Ded'}</span>
                          <b>{payslip.late_deduction}</b>
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      marginTop: 18,
                      padding: 16,
                      borderRadius: 12,
                      background: 'var(--primary-soft)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span className="font-bold" style={{ fontSize: 16 }}>{isAr ? 'الصافى المستحق صرفه' : 'Net Salary'}</span>
                    <span style={{ fontSize: 24, fontWeight: 900, color: '#15803d' }}>
                      {Number(payslip.net_salary).toLocaleString()}
                    </span>
                  </div>
                </>
              )}
            </div>
            <div className="modal-footer no-print">
              <button className="btn btn-outline" onClick={() => setPayslip(null)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
              <button className="btn btn-primary" onClick={() => window.print()}>
                <Icons.Printer size={16} /> {isAr ? 'طباعة' : 'Print'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
