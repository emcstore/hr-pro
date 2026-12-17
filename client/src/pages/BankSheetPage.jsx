import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const EXCEL_HEADERS = [
  'corporateID',
  'CreditorBank',
  'CreditorBankBranch',
  'TransactionAmount',
  'CreditorAccountNumber',
  'EmployeeID',
  'CreditorName',
  'RemittanceInformation',
  'CategoryPurpose',
  'SettlementDate',
];

const fmt2 = (v) => Number(v || 0).toFixed(2);
const fmtMoney = (v) =>
  Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function BankSheetPage({ month, lang, user, notify }) {
  const isAr = lang === 'ar';
  const canEdit = user?.role === 'admin' || user?.permissions?.includes('payroll.calculate');

  const [selectedMonth, setSelectedMonth] = useState(month || new Date().toISOString().slice(0, 7));
  const [filter, setFilter] = useState('all'); // 'all' | 'bank_transfer' | 'uninsured' | 'insured' | 'cash'
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const [sheetData, setSheetData] = useState({
    month: selectedMonth,
    hasPayrollRun: true,
    runStatus: '',
    config: {
      corporateID: '05934030000083',
      defaultCreditorBank: 'BDC',
      defaultCreditorBankBranch: '',
      defaultRemittanceInformation: 'SALARY',
      defaultCategoryPurpose: 'CASH',
      defaultSettlementDate: '',
      resolvedSettlementDate: `${selectedMonth.replace('-', '')}25`,
      bankCodeMode: 'uniform',
      employeeIdMode: 'serial',
      syncAccountToEmployee: true,
    },
    rows: [],
    summary: {
      total_employees: 0,
      included_count: 0,
      excluded_count: 0,
      total_amount: 0,
      missing_accounts_count: 0,
    },
  });

  const [configOpen, setConfigOpen] = useState(false);
  const [configForm, setConfigForm] = useState(sheetData.config);
  const [savingConfig, setSavingConfig] = useState(false);

  const [editRow, setEditRow] = useState(null);
  const [savingRow, setSavingRow] = useState(false);

  useEffect(() => {
    if (month) setSelectedMonth(month);
  }, [month]);

  const loadSheet = async (targetMonth = selectedMonth, targetFilter = filter) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ month: targetMonth, filter: targetFilter });
      const res = await apiFetch(`/api/bank-sheet?${qs.toString()}`);
      setSheetData(res);
      setConfigForm(res.config);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSheet(selectedMonth, filter);
  }, [selectedMonth, filter]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sheetData.rows || [];
    return (sheetData.rows || []).filter(
      (r) =>
        String(r.CreditorName || '').toLowerCase().includes(q) ||
        String(r.emp_code || '').toLowerCase().includes(q) ||
        String(r.CreditorAccountNumber || '').toLowerCase().includes(q) ||
        String(r.CreditorBank || '').toLowerCase().includes(q)
    );
  }, [sheetData.rows, search]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await apiFetch('/api/bank-sheet/config', { method: 'PUT', body: configForm });
      setConfigOpen(false);
      notify(isAr ? 'تم حفظ إعدادات شيت البنك بنجاح' : 'Bank sheet settings saved');
      await loadSheet(selectedMonth, filter);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleInclude = async (row) => {
    if (!canEdit) return;
    try {
      const res = await apiFetch('/api/bank-sheet/entry', {
        method: 'PUT',
        body: {
          month: selectedMonth,
          employee_id: row.employee_id,
          included: row.included === 1 ? 0 : 1,
          filter,
        },
      });
      setSheetData(res);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleBulkToggle = async (includedVal) => {
    if (!canEdit || visibleRows.length === 0) return;
    try {
      const res = await apiFetch('/api/bank-sheet/bulk-toggle', {
        method: 'POST',
        body: {
          month: selectedMonth,
          employee_ids: visibleRows.map((r) => r.employee_id),
          included: includedVal,
          filter,
        },
      });
      setSheetData(res);
      notify(
        includedVal
          ? (isAr ? 'تم تضمين جميع الموظفين الظاهرين في الشيت' : 'All visible employees included')
          : (isAr ? 'تم استبعاد جميع الموظفين الظاهرين' : 'All visible employees excluded')
      );
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const openEditModal = (row) => {
    setEditRow({
      employee_id: row.employee_id,
      emp_code: row.emp_code,
      CreditorName: row.CreditorName,
      included: row.included === 1,
      creditor_bank: row.CreditorBank || '',
      creditor_bank_branch: row.CreditorBankBranch || '',
      creditor_account_number: row.CreditorAccountNumber || '',
      transaction_amount: row.has_override ? String(row.TransactionAmount) : String(row.TransactionAmount),
      payroll_net_salary: row.payroll_net_salary,
      remittance_information: row.RemittanceInformation || 'SALARY',
      category_purpose: row.CategoryPurpose || 'CASH',
      settlement_date: row.SettlementDate || sheetData.config.resolvedSettlementDate,
    });
  };

  const handleSaveRow = async (e) => {
    e.preventDefault();
    if (!editRow) return;
    setSavingRow(true);
    try {
      const res = await apiFetch('/api/bank-sheet/entry', {
        method: 'PUT',
        body: {
          month: selectedMonth,
          filter,
          employee_id: editRow.employee_id,
          included: editRow.included ? 1 : 0,
          creditor_bank: editRow.creditor_bank,
          creditor_bank_branch: editRow.creditor_bank_branch,
          creditor_account_number: editRow.creditor_account_number,
          transaction_amount: editRow.transaction_amount === '' ? null : Number(editRow.transaction_amount),
          remittance_information: editRow.remittance_information,
          category_purpose: editRow.category_purpose,
          settlement_date: editRow.settlement_date,
        },
      });
      setSheetData(res);
      setEditRow(null);
      notify(isAr ? 'تم تحديث صف الموظف في شيت البنك' : 'Bank sheet row updated');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingRow(false);
    }
  };

  const handleExportExcel = () => {
    const qs = new URLSearchParams({ month: selectedMonth, filter });
    downloadFile(`/api/bank-sheet/export?${qs.toString()}`, `bank_sheet_${selectedMonth}.xlsx`).catch((err) =>
      notify(err.message, 'error')
    );
  };

  const summary = sheetData.summary || {};
  const cfg = sheetData.config || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Top Toolbar Card */}
      <div className="card no-print">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icons.CreditCard size={20} style={{ color: 'var(--primary)' }} />
              <span>{isAr ? 'شيت البنك (نموذج التحويل البنكي الموحد)' : 'Bank Sheet (Corporate Salary Transfer)'}</span>
            </h3>
            <div className="text-xs text-muted" style={{ marginTop: 4 }}>
              {isAr
                ? `نموذج رفع رواتب شهر ${selectedMonth} للبنك بنفس الأعمدة القياسية (corporateID | CreditorBank | TransactionAmount | CreditorAccountNumber ...)`
                : `Corporate bank salary transfer file for ${selectedMonth}`}
            </div>
          </div>

          <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
            <input
              type="month"
              className="form-control"
              style={{ width: 160, padding: '7px 10px' }}
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            />

            {canEdit && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setConfigOpen((o) => !o)}
              >
                <Icons.Settings size={15} />
                {isAr ? 'إعدادات الشيت (Corporate ID / البنك)' : 'Sheet Settings'}
              </button>
            )}

            <button
              type="button"
              className="btn btn-success btn-sm"
              onClick={handleExportExcel}
              disabled={summary.included_count === 0}
            >
              <Icons.Download size={15} />
              {isAr ? 'تصدير شيت البنك Excel' : 'Export Bank Excel'}
            </button>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => window.print()}
            >
              <Icons.Printer size={15} />
              {isAr ? 'طباعة' : 'Print'}
            </button>
          </div>
        </div>

        {/* Collapsible Bank Sheet Settings */}
        {configOpen && canEdit && (
          <form
            onSubmit={handleSaveConfig}
            style={{
              padding: '16px 20px',
              background: '#f8fafc',
              borderTop: '1px solid var(--border)',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <div className="flex justify-between items-center" style={{ marginBottom: 12 }}>
              <div className="font-bold text-sm" style={{ color: 'var(--primary)' }}>
                {isAr ? '⚙️ الإعدادات الافتراضية لملف البنك' : 'Bank Sheet Default Settings'}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfigOpen(false)}>
                <Icons.X size={16} />
              </button>
            </div>
            <div className="grid-4" style={{ gap: 12 }}>
              <div className="form-group">
                <label className="form-label">corporateID</label>
                <input
                  className="form-control"
                  style={{ direction: 'ltr', fontFamily: 'monospace' }}
                  value={configForm.corporateID || ''}
                  onChange={(e) => setConfigForm({ ...configForm, corporateID: e.target.value })}
                  placeholder="05934030000083"
                />
              </div>
              <div className="form-group">
                <label className="form-label">CreditorBank ({isAr ? 'كود البنك الافتراضي' : 'Default Bank Code'})</label>
                <input
                  className="form-control"
                  style={{ direction: 'ltr' }}
                  value={configForm.defaultCreditorBank || ''}
                  onChange={(e) => setConfigForm({ ...configForm, defaultCreditorBank: e.target.value })}
                  placeholder="BDC"
                />
              </div>
              <div className="form-group">
                <label className="form-label">CreditorBankBranch ({isAr ? 'الفرع - اختياري' : 'Branch'})</label>
                <input
                  className="form-control"
                  style={{ direction: 'ltr' }}
                  value={configForm.defaultCreditorBankBranch || ''}
                  onChange={(e) => setConfigForm({ ...configForm, defaultCreditorBankBranch: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">SettlementDate ({isAr ? 'تاريخ الصرف YYYYMMDD' : 'YYYYMMDD'})</label>
                <input
                  className="form-control"
                  style={{ direction: 'ltr', fontFamily: 'monospace' }}
                  value={configForm.defaultSettlementDate || ''}
                  onChange={(e) => setConfigForm({ ...configForm, defaultSettlementDate: e.target.value })}
                  placeholder={`${selectedMonth.replace('-', '')}25`}
                />
              </div>
              <div className="form-group">
                <label className="form-label">RemittanceInformation</label>
                <input
                  className="form-control"
                  style={{ direction: 'ltr' }}
                  value={configForm.defaultRemittanceInformation || ''}
                  onChange={(e) => setConfigForm({ ...configForm, defaultRemittanceInformation: e.target.value })}
                  placeholder="SALARY"
                />
              </div>
              <div className="form-group">
                <label className="form-label">CategoryPurpose</label>
                <input
                  className="form-control"
                  style={{ direction: 'ltr' }}
                  value={configForm.defaultCategoryPurpose || ''}
                  onChange={(e) => setConfigForm({ ...configForm, defaultCategoryPurpose: e.target.value })}
                  placeholder="CASH"
                />
              </div>
              <div className="form-group">
                <label className="form-label">{isAr ? 'مصدر EmployeeID' : 'EmployeeID Source'}</label>
                <select
                  className="form-control"
                  value={configForm.employeeIdMode || 'serial'}
                  onChange={(e) => setConfigForm({ ...configForm, employeeIdMode: e.target.value })}
                >
                  <option value="serial">{isAr ? 'تسلسلي (1, 2, 3... مثل الصورة)' : 'Serial (1, 2, 3...)'}</option>
                  <option value="emp_code">{isAr ? 'كود الموظف (EMP-1001)' : 'Employee Code'}</option>
                  <option value="id">{isAr ? 'رقم الموظف بالنظام' : 'System ID'}</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">{isAr ? 'نظام كود البنك' : 'Bank Code Mode'}</label>
                <select
                  className="form-control"
                  value={configForm.bankCodeMode || 'uniform'}
                  onChange={(e) => setConfigForm({ ...configForm, bankCodeMode: e.target.value })}
                >
                  <option value="uniform">{isAr ? 'موحد لجميع الموظفين (BDC)' : 'Uniform Code (BDC)'}</option>
                  <option value="auto_map">{isAr ? 'تلقائي حسب بنك كل موظف' : 'Auto-map Employee Bank'}</option>
                </select>
              </div>
            </div>

            <div className="flex justify-between items-center" style={{ marginTop: 12 }}>
              <label className="flex items-center gap-2 text-xs font-bold" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(configForm.syncAccountToEmployee)}
                  onChange={(e) => setConfigForm({ ...configForm, syncAccountToEmployee: e.target.checked })}
                />
                <span>
                  {isAr
                    ? 'مزامنة تعديل رقم الحساب (CreditorAccountNumber) مع ملف الموظف تلقائياً'
                    : 'Sync edited account number back to employee profile'}
                </span>
              </label>

              <button type="submit" className="btn btn-primary btn-sm" disabled={savingConfig}>
                <Icons.Check size={15} /> {savingConfig ? '...' : (isAr ? 'حفظ الإعدادات' : 'Save Settings')}
              </button>
            </div>
          </form>
        )}

        {/* Filter & Search Row */}
        <div
          className="card-body"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingTop: 14, paddingBottom: 14 }}
        >
          <div className="tabs" style={{ margin: 0, flexWrap: 'wrap' }}>
            {[
              { id: 'all', ar: 'جميع الموظفين', en: 'All Employees' },
              { id: 'bank_transfer', ar: 'التحويل البنكي فقط', en: 'Bank Transfer Only' },
              { id: 'uninsured', ar: 'غير المؤمن عليهم', en: 'Uninsured' },
              { id: 'insured', ar: 'المؤمن عليهم', en: 'Insured' },
              { id: 'cash', ar: 'نقدي (كاش)', en: 'Cash' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`tab-btn ${filter === tab.id ? 'active' : ''}`}
                onClick={() => setFilter(tab.id)}
              >
                {isAr ? tab.ar : tab.en}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <input
                className="form-control"
                style={{ width: 240, padding: '6px 12px' }}
                placeholder={isAr ? 'بحث بالاسم أو رقم الحساب...' : 'Search name or account...'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {canEdit && visibleRows.length > 0 && (
              <>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => handleBulkToggle(1)}>
                  {isAr ? 'تحديد الكل' : 'Select All'}
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => handleBulkToggle(0)}>
                  {isAr ? 'إلغاء الكل' : 'Unselect All'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Payroll notice if month has no calculated payroll run yet */}
      {!sheetData.hasPayrollRun && (
        <div
          className="card no-print"
          style={{
            background: '#fffbeb',
            borderColor: '#fcd34d',
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            color: '#92400e',
            fontWeight: 700,
            fontSize: 13,
          }}
        >
          <Icons.AlertCircle size={18} />
          <span>
            {isAr
              ? `تنبيه: لم يتم احتساب مسير رواتب شهر ${selectedMonth} بعد — المبالغ الظاهرة حالياً هي الرواتب الأساسية والبدلات من ملفات الموظفين.`
              : `No payroll run found for ${selectedMonth}; showing base salaries + allowances.`}
          </span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="kpi-grid no-print">
        <div className="kpi-card">
          <div className="kpi-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
            <Icons.Users size={22} />
          </div>
          <div>
            <div className="kpi-label">{isAr ? 'الموظفون المشمولون بالشيت' : 'Included Employees'}</div>
            <div className="kpi-value" style={{ color: '#059669' }}>
              {summary.included_count} / {summary.total_employees}
            </div>
            <div className="text-xs text-muted">
              {isAr ? `المستبعدون: ${summary.excluded_count || 0}` : `Excluded: ${summary.excluded_count || 0}`}
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon" style={{ background: '#eef2ff', color: '#4f46e5' }}>
            <Icons.Banknote size={22} />
          </div>
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي مبلغ التحويل (TransactionAmount)' : 'Total Transfer Amount'}</div>
            <div className="kpi-value" style={{ color: '#4f46e5' }}>{fmtMoney(summary.total_amount)}</div>
            <div className="text-xs text-muted">{isAr ? 'جنيه مصري (EGP)' : 'EGP'}</div>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon" style={{ background: '#f0f9ff', color: '#0284c7' }}>
            <Icons.Calendar size={22} />
          </div>
          <div>
            <div className="kpi-label">corporateID & SettlementDate</div>
            <div className="kpi-value" style={{ fontSize: 16, fontFamily: 'monospace', color: '#0284c7' }}>
              {cfg.resolvedSettlementDate}
            </div>
            <div className="text-xs text-muted" style={{ fontFamily: 'monospace' }}>
              ID: {cfg.corporateID} ({cfg.defaultCreditorBank})
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <div
            className="kpi-icon"
            style={{
              background: summary.missing_accounts_count > 0 ? '#fff1f2' : '#ecfdf5',
              color: summary.missing_accounts_count > 0 ? '#e11d48' : '#059669',
            }}
          >
            <Icons.CreditCard size={22} />
          </div>
          <div>
            <div className="kpi-label">{isAr ? 'جاهزية أرقام الحسابات' : 'Account Readiness'}</div>
            <div
              className="kpi-value"
              style={{ color: summary.missing_accounts_count > 0 ? '#e11d48' : '#059669' }}
            >
              {summary.missing_accounts_count > 0
                ? (isAr ? `${summary.missing_accounts_count} بدون حساب` : `${summary.missing_accounts_count} Missing`)
                : (isAr ? 'مكتملة 100%' : '100% Ready')}
            </div>
            <div className="text-xs text-muted">
              {isAr ? 'اضغط على أي صف لتعديل رقم الحساب' : 'Click edit on any row to update account'}
            </div>
          </div>
        </div>
      </div>

      {/* Print Header */}
      <div className="print-header-only" style={{ display: 'none', direction: 'rtl' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 900 }}>كشف التحويل البنكي للرواتب — شيت البنك</div>
            <div style={{ fontSize: 13 }}>
              الشهر: {selectedMonth} | corporateID: {cfg.corporateID} | البنك: {cfg.defaultCreditorBank}
            </div>
          </div>
          <div style={{ textAlign: 'left', fontSize: 13 }}>
            <div>SettlementDate: {cfg.resolvedSettlementDate}</div>
            <div>إجمالي التحويل: {fmtMoney(summary.total_amount)} EGP</div>
          </div>
        </div>
      </div>

      {/* Exact Excel-Style Bank Sheet Table */}
      <div className="card">
        <div className="card-header no-print">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm">
              {isAr ? 'معاينة شيت البنك (بنفس ترتيب وتنسيق ملف البنك)' : 'Bank Sheet Preview (Exact Upload Format)'}
            </span>
            <span className="badge badge-indigo" style={{ direction: 'ltr' }}>
              {summary.included_count} rows • {fmtMoney(summary.total_amount)} EGP
            </span>
          </div>
          <div className="text-xs text-muted">
            {isAr
              ? 'الأعمدة مرتبة من اليسار لليمين كما يتطلبها نظام البنك'
              : 'Columns ordered Left-to-Right per bank specification'}
          </div>
        </div>

        <div className="bank-sheet-container">
          <table className="bank-sheet-table">
            <thead>
              <tr>
                <th className="no-print" style={{ width: 38, textAlign: 'center' }}>✓</th>
                {EXCEL_HEADERS.map((h) => (
                  <th key={h}>
                    <span>{h}</span>
                    <span className="excel-filter-arrow">▼</span>
                  </th>
                ))}
                <th className="no-print" style={{ width: 70, textAlign: 'center' }}>
                  {isAr ? 'تعديل' : 'Edit'}
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={12} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    {isAr ? 'جاري تحميل بيانات شيت البنك...' : 'Loading bank sheet...'}
                  </td>
                </tr>
              )}

              {!loading && visibleRows.length === 0 && (
                <tr>
                  <td colSpan={12} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    {isAr ? 'لا يوجد موظفون مطابقون للفلتر المختار' : 'No matching employees found'}
                  </td>
                </tr>
              )}

              {!loading &&
                visibleRows.map((row) => (
                  <tr
                    key={row.employee_id}
                    className={row.included === 0 ? 'bank-row-excluded' : ''}
                  >
                    <td className="no-print" style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={row.included === 1}
                        disabled={!canEdit}
                        onChange={() => handleToggleInclude(row)}
                        style={{ cursor: canEdit ? 'pointer' : 'default' }}
                      />
                    </td>
                    <td className="bank-cell-text-code">{row.corporateID}</td>
                    <td>{row.CreditorBank}</td>
                    <td>{row.CreditorBankBranch}</td>
                    <td className="bank-cell-amount">{fmt2(row.TransactionAmount)}</td>
                    <td
                      className={row.CreditorAccountNumber ? 'bank-cell-text-code' : ''}
                      style={!row.CreditorAccountNumber ? { color: '#dc2626', fontStyle: 'italic', fontSize: 12 } : undefined}
                    >
                      {row.CreditorAccountNumber || (isAr ? '— بدون رقم حساب —' : '— Missing —')}
                    </td>
                    <td>{row.EmployeeID}</td>
                    <td className="bank-cell-name">{row.CreditorName}</td>
                    <td>{row.RemittanceInformation}</td>
                    <td>{row.CategoryPurpose}</td>
                    <td>{row.SettlementDate}</td>
                    <td className="no-print" style={{ textAlign: 'center' }}>
                      {canEdit && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ padding: '2px 7px', fontSize: 11.5 }}
                          onClick={() => openEditModal(row)}
                          title={isAr ? 'تعديل بيانات التحويل للموظف' : 'Edit Transfer Row'}
                        >
                          <Icons.Edit size={13} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}

              {!loading && visibleRows.length > 0 && (
                <tr style={{ background: '#f8fafc', fontWeight: 900 }}>
                  <td className="no-print"></td>
                  <td colSpan={3} style={{ textAlign: 'center', fontWeight: 900 }}>
                    TOTAL ({summary.included_count} Employees)
                  </td>
                  <td className="bank-cell-amount" style={{ background: '#ecfdf5', color: '#065f46', fontSize: 14 }}>
                    {fmt2(summary.total_amount)}
                  </td>
                  <td colSpan={6}></td>
                  <td className="no-print"></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row Edit Modal */}
      {editRow && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 580 }}>
            <div className="modal-header">
              <div>
                <h3 className="modal-title">
                  {isAr ? 'تعديل بيانات الموظف في شيت البنك' : 'Edit Bank Sheet Row'}
                </h3>
                <div className="text-xs text-muted">
                  {editRow.CreditorName} ({editRow.emp_code})
                </div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditRow(null)}>
                <Icons.X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveRow}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="flex items-center gap-2 font-bold text-sm" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editRow.included}
                    onChange={(e) => setEditRow({ ...editRow, included: e.target.checked })}
                  />
                  <span>{isAr ? 'تضمين الموظف في شيت البنك لهذا الشهر' : 'Include in this month bank sheet'}</span>
                </label>

                <div className="grid-2" style={{ gap: 12 }}>
                  <div className="form-group">
                    <label className="form-label">CreditorAccountNumber ({isAr ? 'رقم الحساب' : 'Account No'})</label>
                    <input
                      className="form-control"
                      style={{ direction: 'ltr', fontFamily: 'monospace' }}
                      value={editRow.creditor_account_number}
                      onChange={(e) => setEditRow({ ...editRow, creditor_account_number: e.target.value })}
                      placeholder="05934190001371"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">
                      TransactionAmount ({isAr ? `صافي المسير: ${fmt2(editRow.payroll_net_salary)}` : 'Amount'})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      className="form-control"
                      style={{ direction: 'ltr', fontWeight: 700 }}
                      value={editRow.transaction_amount}
                      onChange={(e) => setEditRow({ ...editRow, transaction_amount: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">CreditorBank</label>
                    <input
                      className="form-control"
                      style={{ direction: 'ltr' }}
                      value={editRow.creditor_bank}
                      onChange={(e) => setEditRow({ ...editRow, creditor_bank: e.target.value })}
                      placeholder="BDC"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">CreditorBankBranch</label>
                    <input
                      className="form-control"
                      style={{ direction: 'ltr' }}
                      value={editRow.creditor_bank_branch}
                      onChange={(e) => setEditRow({ ...editRow, creditor_bank_branch: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">RemittanceInformation</label>
                    <input
                      className="form-control"
                      style={{ direction: 'ltr' }}
                      value={editRow.remittance_information}
                      onChange={(e) => setEditRow({ ...editRow, remittance_information: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">CategoryPurpose</label>
                    <input
                      className="form-control"
                      style={{ direction: 'ltr' }}
                      value={editRow.category_purpose}
                      onChange={(e) => setEditRow({ ...editRow, category_purpose: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">SettlementDate (YYYYMMDD)</label>
                    <input
                      className="form-control"
                      style={{ direction: 'ltr', fontFamily: 'monospace' }}
                      value={editRow.settlement_date}
                      onChange={(e) => setEditRow({ ...editRow, settlement_date: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setEditRow(null)}>
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingRow}>
                  <Icons.Check size={16} /> {savingRow ? '...' : (isAr ? 'حفظ التعديلات' : 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
