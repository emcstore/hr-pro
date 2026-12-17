import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { Icons } from '../components/Icons';

export default function CommunicationsPage({ lang, notify, preselectedEmployee }) {
  const [channel, setChannel] = useState('whatsapp');
  const [employees, setEmployees] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [waMode, setWaMode] = useState('');
  const [logs, setLogs] = useState([]);
  const [sending, setSending] = useState(false);

  const isAr = lang === 'ar';

  const load = async () => {
    try {
      const [emps, logRows] = await Promise.all([
        apiFetch('/api/employees'),
        apiFetch('/api/communications/logs'),
      ]);
      setEmployees(emps);
      setLogs(logRows);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (preselectedEmployee) {
      setSelectedIds([preselectedEmployee.id]);
    }
  }, [preselectedEmployee]);

  const toggleEmp = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAll = () => {
    if (selectedIds.length === employees.length) setSelectedIds([]);
    else setSelectedIds(employees.map((e) => e.id));
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (selectedIds.length === 0) {
      return notify(isAr ? 'يرجى تحديد موظف واحد على الأقل' : 'Select at least one employee', 'error');
    }
    setSending(true);
    try {
      if (channel === 'email') {
        const res = await apiFetch('/api/communications/email', {
          method: 'POST',
          body: { employee_ids: selectedIds, subject, message },
        });
        const okCount = res.results.filter((r) => r.ok).length;
        const firstErr = res.results.find((r) => !r.ok)?.error;
        if (okCount > 0) {
          notify(isAr ? `تم إرسال ${okCount} من ${res.results.length} رسالة بريد بنجاح` : `Sent ${okCount}/${res.results.length} emails`, 'success');
        } else {
          notify(firstErr || (isAr ? 'فشل إرسال البريد الإلكتروني' : 'Email delivery failed'), 'error');
        }
      } else {
        const res = await apiFetch('/api/communications/whatsapp', {
          method: 'POST',
          body: { employee_ids: selectedIds, message, mode_override: waMode },
        });
        const firstLink = res.results.find((r) => r.waUrl && r.mode === 'wa_me');
        if (firstLink) {
          window.open(firstLink.waUrl, '_blank');
        }
        const okCount = res.results.filter((r) => r.ok).length;
        const firstErr = res.results.find((r) => !r.ok)?.error;
        if (okCount > 0) {
          notify(isAr ? `تم إرسال ${okCount} رسالة واتساب بنجاح` : `Sent ${okCount} WhatsApp messages`, 'success');
        } else {
          notify(firstErr || (isAr ? 'فشل إرسال رسالة الواتساب' : 'WhatsApp send failed'), 'error');
        }
      }
      load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid-2">
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">{isAr ? 'إرسال رسائل للموظفين (إيميل / واتساب)' : 'Message Employees (Email / WhatsApp)'}</h3>
          <div className="tabs">
            <button className={`tab-btn ${channel === 'whatsapp' ? 'active' : ''}`} onClick={() => setChannel('whatsapp')}>
              <Icons.Message size={15} /> {isAr ? 'واتساب' : 'WhatsApp'}
            </button>
            <button className={`tab-btn ${channel === 'email' ? 'active' : ''}`} onClick={() => setChannel('email')}>
              <Icons.Mail size={15} /> {isAr ? 'إيميل' : 'Email'}
            </button>
          </div>
        </div>

        <form onSubmit={handleSend} className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div className="flex justify-between items-center" style={{ marginBottom: 8 }}>
              <label className="form-label">{isAr ? `اختر الموظفين (${selectedIds.length} محدد)` : `Select Employees (${selectedIds.length})`}</label>
              <button type="button" className="btn btn-outline btn-sm" onClick={selectAll}>
                {selectedIds.length === employees.length ? (isAr ? 'إلغاء التحديد' : 'Unselect All') : (isAr ? 'تحديد الكل' : 'Select All')}
              </button>
            </div>
            <div style={{ maxHeight: 190, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 10, padding: 8 }}>
              {employees.map((emp) => (
                <label key={emp.id} className="flex items-center justify-between" style={{ padding: '6px 8px', cursor: 'pointer', borderRadius: 6 }}>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" checked={selectedIds.includes(emp.id)} onChange={() => toggleEmp(emp.id)} />
                    <span className="font-bold text-sm">{emp.full_name}</span>
                  </div>
                  <span className="text-xs text-muted">{channel === 'email' ? (emp.email || '—') : (emp.whatsapp_number || emp.phone || '—')}</span>
                </label>
              ))}
            </div>
          </div>

          {channel === 'email' ? (
            <div className="form-group">
              <label className="form-label">{isAr ? 'عنوان الإيميل (Subject)' : 'Email Subject'}</label>
              <input className="form-control" required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={isAr ? 'مثال: إشعار هام من إدارة الموارد البشرية' : 'HR Notice'} />
            </div>
          ) : (
            <div className="form-group">
              <label className="form-label">{isAr ? 'طريقة إرسال الواتساب' : 'WhatsApp Delivery Mode'}</label>
              <select className="form-control" value={waMode} onChange={(e) => setWaMode(e.target.value)}>
                <option value="">{isAr ? 'استخدام الإعداد الافتراضي للنظام' : 'Use Default System Setting'}</option>
                <option value="whatsapp_web">{isAr ? 'إرسال تلقائي مباشر (واتساب المربوط QR)' : 'Auto WhatsApp Web (QR Linked)'}</option>
                <option value="wa_me">{isAr ? 'فتح واتساب ويب يدوياً (wa.me)' : 'Manual WhatsApp Web Link (wa.me)'}</option>
                <option value="cloud_api">{isAr ? 'WhatsApp Cloud API (إرسال آلي)' : 'WhatsApp Cloud API (Automated)'}</option>
                <option value="webhook">{isAr ? 'بوابة Webhook خارجية' : 'External Webhook API'}</option>
              </select>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">{isAr ? 'نص الرسالة' : 'Message Content'}</label>
            <textarea rows={5} className="form-control" required value={message} onChange={(e) => setMessage(e.target.value)} placeholder={isAr ? 'اكتب رسالتك هنا...' : 'Write your message...'} />
          </div>

          <button type="submit" className="btn btn-primary" disabled={sending}>
            <Icons.Send size={16} /> {sending ? '...' : (channel === 'email' ? (isAr ? 'إرسال البريد الإلكتروني' : 'Send Emails') : (isAr ? 'إرسال عبر واتساب' : 'Send WhatsApp'))}
          </button>
        </form>
      </div>

      {/* Logs */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">{isAr ? 'سجل المراسلات الصادرة' : 'Communication History'}</h3>
        </div>
        <div className="table-wrap" style={{ maxHeight: 540, overflowY: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>{isAr ? 'القناة' : 'Channel'}</th>
                <th>{isAr ? 'المستلم' : 'Recipient'}</th>
                <th>{isAr ? 'الرسالة' : 'Message'}</th>
                <th>{isAr ? 'الحالة' : 'Status'}</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td>
                    <span className={`badge ${l.channel === 'whatsapp' ? 'badge-emerald' : 'badge-indigo'}`}>
                      {l.channel}
                    </span>
                  </td>
                  <td>
                    <div className="font-bold text-sm">{l.recipient_name}</div>
                    <div className="text-xs text-muted">{l.recipient_address}</div>
                  </td>
                  <td className="text-xs" style={{ maxWidth: 220 }}>{l.message.slice(0, 75)}{l.message.length > 75 ? '...' : ''}</td>
                  <td>
                    <span className={`badge ${l.status === 'failed' ? 'badge-rose' : 'badge-emerald'}`}>{l.status}</span>
                    {l.error_message && <div className="text-xs" style={{ color: 'var(--rose)' }}>{l.error_message}</div>}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr><td colSpan={4} style={{ textAlign: 'center', padding: 28 }} className="text-muted">{isAr ? 'لا توجد رسائل مسجلة بعد' : 'No communication logs yet'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
