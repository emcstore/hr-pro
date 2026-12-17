import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';

export default function PerformancePage({ lang, month, notify, reportMode = false }) {
  const isAr = lang === 'ar';
  const [employees, setEmployees] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [filterPeriod, setFilterPeriod] = useState('');
  const [filterRating, setFilterRating] = useState('');
  const [form, setForm] = useState({
    employee_id: '',
    period: month || new Date().toISOString().slice(0, 7),
    commitment_score: 90,
    quality_score: 90,
    teamwork_score: 90,
    productivity_score: 90,
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [emps, evals] = await Promise.all([
        apiFetch('/api/employees'),
        apiFetch('/api/performance'),
      ]);
      setEmployees(Array.isArray(emps) ? emps : []);
      setRows(Array.isArray(evals) ? evals : []);
    } catch (err) {
      notify(err.message || 'Failed to load performance data', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.employee_id) {
      notify(isAr ? 'اختر الموظف أولاً' : 'Select an employee first', 'error');
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetch('/api/performance', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setRows((prev) => [created, ...prev]);
      setForm((prev) => ({ ...prev, notes: '' }));
      notify(isAr ? 'تم حفظ تقييم الأداء بنجاح' : 'Evaluation saved', 'success');
    } catch (err) {
      notify(err.message || 'Error saving evaluation', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await apiFetch(`/api/performance/${id}`, { method: 'DELETE' });
      setRows((prev) => prev.filter((r) => r.id !== id));
      notify(isAr ? 'تم حذف التقييم' : 'Evaluation deleted', 'success');
    } catch (err) {
      notify(err.message || 'Delete failed', 'error');
    }
  };

  const avgPreview = Math.round(
    ((Number(form.commitment_score || 0) +
      Number(form.quality_score || 0) +
      Number(form.teamwork_score || 0) +
      Number(form.productivity_score || 0)) /
      4) *
      100
  ) / 100;

  const filteredRows = rows.filter((r) => {
    if (filterPeriod && r.period !== filterPeriod) return false;
    if (filterRating && r.rating !== filterRating) return false;
    return true;
  });

  const avgAll = filteredRows.length
    ? Math.round((filteredRows.reduce((s, r) => s + Number(r.total_score || 0), 0) / filteredRows.length) * 100) / 100
    : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!reportMode && (
      <div className="card" style={{ padding: 20 }}>
        <h3 style={{ marginTop: 0, marginBottom: 14 }}>
          {isAr ? 'إضافة تقييم أداء جديد' : 'New Performance Evaluation'}
        </h3>
        <form onSubmit={handleSubmit}>
          <div className="grid-3" style={{ gap: 12, marginBottom: 12 }}>
            <div className="form-group">
              <label className="form-label">{isAr ? 'الموظف' : 'Employee'} *</label>
              <select
                className="form-control"
                value={form.employee_id}
                onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
                required
              >
                <option value="">{isAr ? '-- اختر الموظف --' : '-- Select Employee --'}</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.emp_code} - {emp.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'الفترة (الشهر)' : 'Period'}</label>
              <input
                type="month"
                className="form-control"
                value={form.period}
                onChange={(e) => setForm({ ...form, period: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'المتوسط المتوقع' : 'Average Score'}</label>
              <div className="form-control" style={{ fontWeight: 800, background: 'var(--bg-subtle)' }}>
                {avgPreview}%
              </div>
            </div>
          </div>

          <div className="grid-4" style={{ gap: 12, marginBottom: 12 }}>
            <div className="form-group">
              <label className="form-label">{isAr ? 'الالتزام والانضباط (0-100)' : 'Commitment'}</label>
              <input
                type="number"
                min="0"
                max="100"
                className="form-control"
                value={form.commitment_score}
                onChange={(e) => setForm({ ...form, commitment_score: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'جودة العمل (0-100)' : 'Quality'}</label>
              <input
                type="number"
                min="0"
                max="100"
                className="form-control"
                value={form.quality_score}
                onChange={(e) => setForm({ ...form, quality_score: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'التعاون الجماعي (0-100)' : 'Teamwork'}</label>
              <input
                type="number"
                min="0"
                max="100"
                className="form-control"
                value={form.teamwork_score}
                onChange={(e) => setForm({ ...form, teamwork_score: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'الإنتاجية (0-100)' : 'Productivity'}</label>
              <input
                type="number"
                min="0"
                max="100"
                className="form-control"
                value={form.productivity_score}
                onChange={(e) => setForm({ ...form, productivity_score: e.target.value })}
              />
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 12 }}>
            <label className="form-label">{isAr ? 'ملاحظات' : 'Notes'}</label>
            <input
              type="text"
              className="form-control"
              placeholder={isAr ? 'ملاحظات إضافية...' : 'Additional notes...'}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : (isAr ? 'حفظ التقييم' : 'Save Evaluation')}
          </button>
        </form>
      </div>
      )}

      {reportMode && (
        <div className="card" style={{ padding: 20 }}>
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12 }}>
            <h3 style={{ margin: 0 }}>{isAr ? 'تقارير الأداء' : 'Performance Reports'}</h3>
            <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
              <input
                type="month"
                className="form-control"
                style={{ width: 160 }}
                value={filterPeriod}
                onChange={(e) => setFilterPeriod(e.target.value)}
              />
              <select
                className="form-control"
                style={{ width: 150 }}
                value={filterRating}
                onChange={(e) => setFilterRating(e.target.value)}
              >
                <option value="">{isAr ? 'كل التقديرات' : 'All Ratings'}</option>
                <option value="ممتاز">ممتاز</option>
                <option value="جيد جداً">جيد جداً</option>
                <option value="جيد">جيد</option>
                <option value="مقبول">مقبول</option>
                <option value="ضعيف">ضعيف</option>
              </select>
              <button className="btn btn-outline btn-sm" onClick={() => window.print()}>
                {isAr ? 'طباعة التقرير' : 'Print'}
              </button>
            </div>
          </div>
          <div className="grid-3" style={{ gap: 12, marginTop: 14 }}>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'عدد التقييمات' : 'Total Evaluations'}</div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{filteredRows.length}</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'متوسط الأداء العام' : 'Overall Average'}</div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{avgAll}%</div>
            </div>
            <div className="card" style={{ padding: 12, background: 'var(--bg-subtle)' }}>
              <div className="text-xs text-muted">{isAr ? 'تقدير ممتاز' : 'Excellent Count'}</div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>
                {filteredRows.filter((r) => r.rating === 'ممتاز').length}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card" style={{ padding: 20 }}>
        <h3 style={{ marginTop: 0, marginBottom: 12 }}>
          {isAr ? 'سجل تقييمات الأداء' : 'Performance Evaluations'} ({filteredRows.length})
        </h3>
        {loading ? (
          <p className="text-muted">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
        ) : filteredRows.length === 0 ? (
          <p className="text-muted">{isAr ? 'لا توجد تقييمات مسجلة بعد.' : 'No evaluations yet.'}</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>{isAr ? 'الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'الفترة' : 'Period'}</th>
                  <th>{isAr ? 'الالتزام' : 'Commitment'}</th>
                  <th>{isAr ? 'الجودة' : 'Quality'}</th>
                  <th>{isAr ? 'التعاون' : 'Teamwork'}</th>
                  <th>{isAr ? 'الإنتاجية' : 'Productivity'}</th>
                  <th>{isAr ? 'الإجمالي' : 'Total'}</th>
                  <th>{isAr ? 'التقدير' : 'Rating'}</th>
                  <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 700 }}>{r.emp_code} - {r.full_name}</td>
                    <td>{r.period}</td>
                    <td>{r.commitment_score}</td>
                    <td>{r.quality_score}</td>
                    <td>{r.teamwork_score}</td>
                    <td>{r.productivity_score}</td>
                    <td style={{ fontWeight: 800 }}>{r.total_score}%</td>
                    <td>
                      <span className="badge badge-info">{r.rating}</span>
                    </td>
                    <td>{r.notes || '-'}</td>
                    <td>
                      <button
                        className="btn btn-outline btn-sm"
                        style={{ color: 'var(--rose)' }}
                        onClick={() => handleDelete(r.id)}
                      >
                        {isAr ? 'حذف' : 'Delete'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
