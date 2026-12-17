import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const emptyDevice = {
  name: '',
  protocol: 'zkteco_tcp',
  connection_scope: 'local',
  ip_address: '',
  port: 4370,
  use_https: false,
  api_endpoint: '/api/attendance/logs',
  api_token: '',
  device_username: '',
  device_password: '',
  timeout_ms: 5000,
};

export default function BiometricPage({ month, lang, user, notify }) {
  const [tab, setTab] = useState('devices');
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [deviceModal, setDeviceModal] = useState(false);
  const [deviceForm, setDeviceForm] = useState(emptyDevice);
  const [editingDeviceId, setEditingDeviceId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [manualForm, setManualForm] = useState({ employee_id: '', date: new Date().toISOString().slice(0, 10), check_in: '09:00', check_out: '17:00', status: 'present' });

  const isAr = lang === 'ar';
  const canSync = user.role === 'admin' || user.permissions?.includes('attendance.sync');
  const canUpload = user.role === 'admin' || user.permissions?.includes('attendance.upload');

  const loadAll = async () => {
    try {
      const [devs, att, emps] = await Promise.all([
        apiFetch('/api/devices'),
        apiFetch(`/api/attendance?month=${month}`),
        apiFetch('/api/employees'),
      ]);
      setDevices(devs);
      setLogs(att);
      setEmployees(emps);
      if (!manualForm.employee_id && emps.length > 0) {
        setManualForm((prev) => ({ ...prev, employee_id: emps[0].id }));
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, [month]);

  const handleSaveDevice = async (e) => {
    e.preventDefault();
    try {
      if (editingDeviceId) {
        await apiFetch(`/api/devices/${editingDeviceId}`, { method: 'PUT', body: deviceForm });
      } else {
        await apiFetch('/api/devices', { method: 'POST', body: deviceForm });
      }
      notify(isAr ? 'تم حفظ إعدادات جهاز البصمة' : 'Biometric device saved');
      setDeviceModal(false);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const testDevice = async (id) => {
    setBusyId(`test-${id}`);
    try {
      const res = await apiFetch(`/api/devices/${id}/test`, { method: 'POST' });
      notify(res.message, res.ok ? 'success' : 'error');
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const syncDevice = async (id) => {
    setBusyId(`sync-${id}`);
    try {
      const res = await apiFetch(`/api/devices/${id}/sync`, { method: 'POST' });
      notify(res.message, res.ok ? 'success' : 'error');
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const exportDeviceExcel = async (dev) => {
    setBusyId(`export-${dev.id}`);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const safeName = String(dev.name || `device_${dev.id}`).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `device_${dev.id}`;
      const res = await downloadFile(`/api/devices/${dev.id}/export`, `biometric_${safeName}_${today}.xlsx`);
      const count = res?.headers?.get('X-Export-Count');
      notify(
        isAr
          ? `تم سحب البصمات وتصدير ملف الإكسل بنجاح${count !== null ? ` (${count} حركة بصمة)` : ''}`
          : `Biometric logs exported to Excel${count !== null ? ` (${count} punches)` : ''}`,
        'success'
      );
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
      loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleExcelUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile) return notify(isAr ? 'اختر ملف إكسل أولاً' : 'Select an Excel file first', 'error');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      const res = await apiFetch('/api/attendance/upload', { method: 'POST', body: fd });
      notify(res.message, 'success');
      setUploadFile(null);
      setTab('logs');
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleManualSave = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/attendance', { method: 'POST', body: manualForm });
      notify(isAr ? 'تم تسجيل الحركة بنجاح' : 'Attendance record saved');
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="tabs">
          <button className={`tab-btn ${tab === 'devices' ? 'active' : ''}`} onClick={() => setTab('devices')}>
            <Icons.Wifi size={16} /> {isAr ? 'أجهزة البصمة (API / IP)' : 'Biometric Devices (IP & Port)'}
          </button>
          <button className={`tab-btn ${tab === 'excel' ? 'active' : ''}`} onClick={() => setTab('excel')}>
            <Icons.Upload size={16} /> {isAr ? 'رفع ملف إكسل (بديل الطوارئ)' : 'Excel Fallback Upload'}
          </button>
          <button className={`tab-btn ${tab === 'logs' ? 'active' : ''}`} onClick={() => setTab('logs')}>
            <Icons.Clock size={16} /> {isAr ? `سجل الحضور (${logs.length})` : `Attendance Logs (${logs.length})`}
          </button>
        </div>

        {tab === 'devices' && canSync && (
          <button className="btn btn-primary" onClick={() => { setEditingDeviceId(null); setDeviceForm(emptyDevice); setDeviceModal(true); }}>
            <Icons.Plus size={16} /> {isAr ? 'إضافة جهاز بصمة جديد' : 'Add Biometric Device'}
          </button>
        )}
      </div>

      {/* TAB 1: BIOMETRIC DEVICES */}
      {tab === 'devices' && (
        <div className="grid-2">
          {devices.map((dev) => (
            <div className="card" key={dev.id}>
              <div className="card-header">
                <div>
                  <div className="font-bold">{dev.name}</div>
                  <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                    {dev.ip_address}:{dev.port} •{' '}
                    <span className="badge badge-slate">
                      {dev.connection_scope === 'local' ? (isAr ? 'شبكة محلية LAN' : 'Local LAN') : (isAr ? 'إنترنت WAN/DDNS' : 'Internet WAN')}
                    </span>
                  </div>
                </div>
                <span className={`badge ${dev.status === 'online' ? 'badge-emerald' : dev.status === 'error' ? 'badge-rose' : 'badge-slate'}`}>
                  {dev.status === 'online' ? (isAr ? 'متصل' : 'Online') : dev.status === 'error' ? (isAr ? 'خطأ اتصال' : 'Error') : (isAr ? 'غير متصل' : 'Offline')}
                </span>
              </div>
              <div className="card-body">
                <div className="flex gap-2" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
                  <span className="badge badge-indigo">
                    {dev.protocol === 'zkteco_tcp' ? 'ZKTeco TCP/IP' : dev.protocol === 'http_rest' ? 'HTTP / REST API' : 'Simulator'}
                  </span>
                  {dev.protocol === 'http_rest' && (
                    <span className="badge badge-sky">{dev.use_https ? 'HTTPS' : 'HTTP'} {dev.api_endpoint}</span>
                  )}
                </div>
                <div className="text-xs text-muted" style={{ minHeight: 34 }}>
                  {dev.last_sync_message || '—'}
                  {dev.last_sync_at ? ` (${dev.last_sync_at})` : ''}
                </div>
                {canSync && (
                  <div className="flex gap-2 mt-3" style={{ flexWrap: 'wrap' }}>
                    <button className="btn btn-outline btn-sm" disabled={busyId === `test-${dev.id}`} onClick={() => testDevice(dev.id)}>
                      <Icons.Wifi size={14} /> {busyId === `test-${dev.id}` ? '...' : (isAr ? 'اختبار الاتصال' : 'Test Ping')}
                    </button>
                    <button className="btn btn-primary btn-sm" disabled={busyId === `sync-${dev.id}` || busyId === `export-${dev.id}`} onClick={() => syncDevice(dev.id)}>
                      <Icons.Refresh size={14} /> {busyId === `sync-${dev.id}` ? '...' : (isAr ? 'سحب البصمات الآن' : 'Sync Logs Now')}
                    </button>
                    <button className="btn btn-outline btn-sm" disabled={busyId === `export-${dev.id}` || busyId === `sync-${dev.id}`} onClick={() => exportDeviceExcel(dev)}>
                      <Icons.Download size={14} /> {busyId === `export-${dev.id}` ? (isAr ? 'جاري التصدير...' : 'Exporting...') : (isAr ? 'تصدير البصمات لملف اكسيل' : 'Export Logs to Excel')}
                    </button>
                    <button className="btn btn-outline btn-sm" onClick={() => { setEditingDeviceId(dev.id); setDeviceForm({ ...dev, use_https: Boolean(dev.use_https) }); setDeviceModal(true); }}>
                      <Icons.Edit size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: EXCEL FALLBACK UPLOAD */}
      {tab === 'excel' && (
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">{isAr ? 'رفع شيت البصمة (Excel / CSV) في حالة تعطل الجهاز' : 'Upload Attendance Excel (Device Failure Fallback)'}</h3>
            </div>
            <div className="card-body">
              <p className="text-sm text-muted" style={{ marginTop: 0 }}>
                {isAr
                  ? 'في حال تعطل جهاز البصمة أو انقطاع الاتصال، يمكنك تصدير ملف البصمة من الفلاشة أو أي ملف Excel ورفعه هنا ليتم مطابقته فوراً برقم البصمة وحساب التأخير والغياب تلقائياً.'
                  : 'When a biometric device is offline, upload an Excel/CSV sheet (.xlsx, .xls, .csv) to automatically parse check-in/out times and compute lateness & absences.'}
              </p>

              <form onSubmit={handleExcelUpload} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    border: '2px dashed var(--border-strong)',
                    borderRadius: 14,
                    padding: 28,
                    textAlign: 'center',
                    background: 'var(--surface-subtle)',
                  }}
                >
                  <Icons.Upload size={32} className="text-muted" />
                  <div className="font-bold mt-3">
                    {uploadFile ? uploadFile.name : (isAr ? 'اختر ملف إكسل (.xlsx / .xls / .csv)' : 'Choose Excel/CSV file')}
                  </div>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    style={{ marginTop: 12 }}
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    disabled={!canUpload}
                  />
                </div>

                <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                  <button type="submit" className="btn btn-primary" disabled={!canUpload || uploading}>
                    <Icons.Upload size={16} /> {uploading ? (isAr ? 'جاري المعالجة...' : 'Uploading...') : (isAr ? 'استيراد ومعالجة البصمات' : 'Import & Process')}
                  </button>
                  <button type="button" className="btn btn-outline" onClick={() => downloadFile('/api/attendance/template', 'attendance_template.xlsx')}>
                    <Icons.Download size={16} /> {isAr ? 'تحميل قالب الإكسل الجاهز' : 'Download Excel Template'}
                  </button>
                </div>
              </form>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">{isAr ? 'إدخال أو تعديل حضور يدوي' : 'Manual Attendance Entry'}</h3>
            </div>
            <div className="card-body">
              <form onSubmit={handleManualSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'الموظف' : 'Employee'}</label>
                  <select className="form-control" value={manualForm.employee_id} onChange={(e) => setManualForm({ ...manualForm, employee_id: e.target.value })}>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.emp_code} — {emp.full_name} (#{emp.biometric_id})</option>
                    ))}
                  </select>
                </div>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'التاريخ' : 'Date'}</label>
                    <input type="date" className="form-control" value={manualForm.date} onChange={(e) => setManualForm({ ...manualForm, date: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الحالة' : 'Status'}</label>
                    <select className="form-control" value={manualForm.status} onChange={(e) => setManualForm({ ...manualForm, status: e.target.value })}>
                      <option value="present">{isAr ? 'حاضر' : 'Present'}</option>
                      <option value="late">{isAr ? 'متأخر' : 'Late'}</option>
                      <option value="absent">{isAr ? 'غائب' : 'Absent'}</option>
                      <option value="half_day">{isAr ? 'نصف يوم' : 'Half Day'}</option>
                    </select>
                  </div>
                </div>
                {manualForm.status !== 'absent' && (
                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'وقت الحضور' : 'Check In'}</label>
                      <input type="time" className="form-control" value={manualForm.check_in} onChange={(e) => setManualForm({ ...manualForm, check_in: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'وقت الانصراف' : 'Check Out'}</label>
                      <input type="time" className="form-control" value={manualForm.check_out} onChange={(e) => setManualForm({ ...manualForm, check_out: e.target.value })} />
                    </div>
                  </div>
                )}
                <button type="submit" className="btn btn-emerald" disabled={!canUpload}>
                  <Icons.Check size={16} /> {isAr ? 'حفظ حركة الحضور' : 'Save Attendance'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ATTENDANCE LOGS */}
      {tab === 'logs' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{isAr ? `سجل الحضور والانصراف (${month})` : `Attendance Logs (${month})`}</h3>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'التاريخ' : 'Date'}</th>
                  <th>{isAr ? 'الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'رقم البصمة' : 'Bio ID'}</th>
                  <th>{isAr ? 'حضور' : 'In'}</th>
                  <th>{isAr ? 'انصراف' : 'Out'}</th>
                  <th>{isAr ? 'تأخير (د)' : 'Late (m)'}</th>
                  <th>{isAr ? 'إضافي (د)' : 'OT (m)'}</th>
                  <th>{isAr ? 'الحالة' : 'Status'}</th>
                  <th>{isAr ? 'المصدر' : 'Source'}</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((row) => (
                  <tr key={row.id}>
                    <td>{row.date}</td>
                    <td className="font-bold">{row.full_name}</td>
                    <td><span className="badge badge-indigo">#{row.biometric_id}</span></td>
                    <td>{row.check_in || '—'}</td>
                    <td>{row.check_out || '—'}</td>
                    <td>{row.late_minutes || 0}</td>
                    <td>{row.overtime_minutes || 0}</td>
                    <td>
                      <span className={`badge ${row.status === 'present' ? 'badge-emerald' : row.status === 'late' ? 'badge-amber' : 'badge-rose'}`}>
                        {row.status === 'present' ? (isAr ? 'حاضر' : 'Present') : row.status === 'late' ? (isAr ? 'متأخر' : 'Late') : (isAr ? 'غائب' : 'Absent')}
                      </span>
                    </td>
                    <td><span className="badge badge-slate">{row.source}</span></td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: 28 }} className="text-muted">{isAr ? 'لا توجد سجلات حضور لهذا الشهر' : 'No logs found for this month'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Device Modal */}
      {deviceModal && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <div className="modal-header">
              <h3 className="card-title">{editingDeviceId ? (isAr ? 'تعديل جهاز البصمة' : 'Edit Biometric Device') : (isAr ? 'إضافة جهاز بصمة' : 'Add Biometric Device')}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setDeviceModal(false)}><Icons.X size={18} /></button>
            </div>
            <form onSubmit={handleSaveDevice}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'اسم الجهاز / الفرع' : 'Device Name'}</label>
                  <input className="form-control" required value={deviceForm.name} onChange={(e) => setDeviceForm({ ...deviceForm, name: e.target.value })} />
                </div>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'بروتوكول الربط' : 'Protocol'}</label>
                    <select className="form-control" value={deviceForm.protocol} onChange={(e) => setDeviceForm({ ...deviceForm, protocol: e.target.value, port: e.target.value === 'zkteco_tcp' ? 4370 : 80 })}>
                      <option value="zkteco_tcp">ZKTeco TCP/IP (Port 4370)</option>
                      <option value="http_rest">HTTP / REST API (JSON)</option>
                      <option value="simulator">Built-in Simulator (Demo)</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'نطاق الاتصال' : 'Network Scope'}</label>
                    <select className="form-control" value={deviceForm.connection_scope} onChange={(e) => setDeviceForm({ ...deviceForm, connection_scope: e.target.value })}>
                      <option value="local">{isAr ? 'شبكة محلية (LAN IP)' : 'Local Network (LAN)'}</option>
                      <option value="internet">{isAr ? 'عبر الإنترنت (Static IP / DDNS)' : 'Internet (Public IP / DDNS)'}</option>
                    </select>
                  </div>
                </div>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'عنوان IP أو الدومين' : 'IP Address / Hostname'}</label>
                    <input className="form-control" required placeholder="192.168.1.201 or bio.company.com" value={deviceForm.ip_address} onChange={(e) => setDeviceForm({ ...deviceForm, ip_address: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'رقم البورت (Port)' : 'Port'}</label>
                    <input type="number" className="form-control" required value={deviceForm.port} onChange={(e) => setDeviceForm({ ...deviceForm, port: e.target.value })} />
                  </div>
                </div>

                {deviceForm.protocol === 'zkteco_tcp' && (
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'كلمة مرور الاتصال بالجهاز (CommKey - الافتراضي 0)' : 'Device CommKey Password (default 0)'}</label>
                    <input
                      type="number"
                      className="form-control"
                      placeholder="0"
                      value={deviceForm.device_password || ''}
                      onChange={(e) => setDeviceForm({ ...deviceForm, device_password: e.target.value })}
                    />
                  </div>
                )}

                {deviceForm.protocol === 'http_rest' && (
                  <>
                    <div className="grid-2">
                      <div className="form-group">
                        <label className="form-label">{isAr ? 'مسار الـ API' : 'API Endpoint Path'}</label>
                        <input className="form-control" value={deviceForm.api_endpoint} onChange={(e) => setDeviceForm({ ...deviceForm, api_endpoint: e.target.value })} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{isAr ? 'توكن المصادقة (اختياري)' : 'Bearer API Token (Optional)'}</label>
                        <input className="form-control" value={deviceForm.api_token} onChange={(e) => setDeviceForm({ ...deviceForm, api_token: e.target.value })} />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-sm font-bold">
                      <input type="checkbox" checked={Boolean(deviceForm.use_https)} onChange={(e) => setDeviceForm({ ...deviceForm, use_https: e.target.checked })} />
                      <span>{isAr ? 'استخدام HTTPS مشفر (SSL/TLS)' : 'Use HTTPS (SSL/TLS)'}</span>
                    </label>
                  </>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setDeviceModal(false)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                <button type="submit" className="btn btn-primary">{isAr ? 'حفظ الجهاز' : 'Save Device'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
