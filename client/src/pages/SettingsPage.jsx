import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { Icons } from '../components/Icons';

export default function SettingsPage({ lang, notify }) {
  const [company, setCompany] = useState({});
  const [smtp, setSmtp] = useState({});
  const [whatsapp, setWhatsapp] = useState({});
  const [testEmail, setTestEmail] = useState('');
  const [saving, setSaving] = useState('');
  const [waWeb, setWaWeb] = useState({ status: 'disconnected', qrDataUrl: null, phone: null, name: null, lastError: '' });

  const isAr = lang === 'ar';

  const loadWaStatus = async () => {
    try {
      const s = await apiFetch('/api/whatsapp-web/status');
      setWaWeb(s);
    } catch {}
  };

  useEffect(() => {
    apiFetch('/api/settings')
      .then((d) => {
        setCompany(d.company || {});
        setSmtp(d.smtp || {});
        setWhatsapp(d.whatsapp || {});
      })
      .catch((err) => notify(err.message, 'error'));
    loadWaStatus();
  }, []);

  useEffect(() => {
    if (waWeb.status !== 'connecting' && waWeb.status !== 'qr_ready') return;
    const t = setInterval(loadWaStatus, 2000);
    return () => clearInterval(t);
  }, [waWeb.status]);

  const handleConnectWa = async () => {
    try {
      const s = await apiFetch('/api/whatsapp-web/connect', { method: 'POST' });
      setWaWeb(s);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDisconnectWa = async () => {
    try {
      const s = await apiFetch('/api/whatsapp-web/logout', { method: 'POST' });
      setWaWeb(s);
      notify(isAr ? 'تم فصل جلسة الواتساب' : 'WhatsApp disconnected');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const saveSection = async (key, payload) => {
    setSaving(key);
    try {
      await apiFetch(`/api/settings/${key}`, { method: 'PUT', body: payload });
      notify(isAr ? 'تم حفظ الإعدادات بنجاح' : 'Settings saved successfully');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving('');
    }
  };

  const handleTestSmtp = async () => {
    try {
      const res = await apiFetch('/api/settings/smtp/test', {
        method: 'POST',
        body: { to_email: testEmail || smtp.user, smtp },
      });
      notify(res.ok ? (isAr ? 'تم إرسال رسالة الاختبار وحفظ الإعدادات بنجاح!' : 'Test email sent & saved!') : res.error, res.ok ? 'success' : 'error');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Company & Payroll Rules */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">{isAr ? 'إعدادات الشركة وقواعد احتساب الرواتب' : 'Company & Payroll Rules'}</h3>
          <button className="btn btn-primary btn-sm" disabled={saving === 'company'} onClick={() => saveSection('company', company)}>
            <Icons.Check size={15} /> {isAr ? 'حفظ قواعد الرواتب' : 'Save Rules'}
          </button>
        </div>
        <div className="card-body grid-3">
          <div className="form-group">
            <label className="form-label">{isAr ? 'اسم الشركة (عربي)' : 'Company Name (AR)'}</label>
            <input className="form-control" value={company.name_ar || ''} onChange={(e) => setCompany({ ...company, name_ar: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'العملة' : 'Currency'}</label>
            <input className="form-control" value={company.currency || 'EGP'} onChange={(e) => setCompany({ ...company, currency: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'أيام الشهر لحساب الأجر اليومي' : 'Working Days / Month'}</label>
            <input
              type="number"
              className="form-control"
              disabled={company.use_calendar_month_days !== false}
              value={company.use_calendar_month_days !== false ? '' : (company.working_days_per_month || 30)}
              placeholder={company.use_calendar_month_days !== false ? (isAr ? 'تلقائي حسب الشهر (30 / 31 / 28)' : 'Auto (30 / 31 / 28)') : ''}
              onChange={(e) => setCompany({ ...company, working_days_per_month: Number(e.target.value) })}
            />
            <label className="flex items-center gap-2 text-xs font-bold text-muted" style={{ marginTop: 4, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={company.use_calendar_month_days !== false}
                onChange={(e) => setCompany({ ...company, use_calendar_month_days: e.target.checked })}
              />
              <span>
                {isAr
                  ? 'تلقائي حسب أيام الشهر (30 لأبريل/يونيو/سبتمبر/نوفمبر، 31 لـ 7 أشهر، 28 لفبراير)'
                  : 'Auto calendar days (30 Apr/Jun/Sep/Nov, 31 for 7 months, 28 Feb)'}
              </span>
            </label>
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'معامل خصم يوم الغياب (مثال: 1 أو 2)' : 'Absence Deduction Multiplier'}</label>
            <input type="number" step="0.5" className="form-control" value={company.absence_deduction_multiplier ?? 1} onChange={(e) => setCompany({ ...company, absence_deduction_multiplier: Number(e.target.value) })} />
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'ساعات الأذونات المجانية شهرياً' : 'Free Permission Hours / Month'}</label>
            <input type="number" className="form-control" value={company.free_permission_hours_monthly ?? 4} onChange={(e) => setCompany({ ...company, free_permission_hours_monthly: Number(e.target.value) })} />
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'معامل حساب الساعة الإضافية' : 'Overtime Multiplier'}</label>
            <input type="number" step="0.25" className="form-control" value={company.overtime_multiplier ?? 1.5} onChange={(e) => setCompany({ ...company, overtime_multiplier: Number(e.target.value) })} />
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'بداية العام الدراسي (لحساب رصيد الإجازات)' : 'Academic Year Start'}</label>
            <input type="date" className="form-control" value={company.academic_year_start || '2026-09-01'} onChange={(e) => setCompany({ ...company, academic_year_start: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'نهاية العام الدراسي (لحساب رصيد الإجازات)' : 'Academic Year End'}</label>
            <input type="date" className="form-control" value={company.academic_year_end || '2027-08-31'} onChange={(e) => setCompany({ ...company, academic_year_end: e.target.value })} />
          </div>
        </div>
      </div>

      <div className="grid-2">
        {/* SMTP Settings */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{isAr ? 'ربط البريد الإلكتروني (SMTP Email)' : 'SMTP Email Integration'}</h3>
            <button className="btn btn-primary btn-sm" disabled={saving === 'smtp'} onClick={() => saveSection('smtp', smtp)}>
              <Icons.Check size={15} /> {isAr ? 'حفظ' : 'Save'}
            </button>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="flex items-center gap-2 font-bold text-sm">
              <input type="checkbox" checked={Boolean(smtp.enabled)} onChange={(e) => setSmtp({ ...smtp, enabled: e.target.checked })} />
              <span>{isAr ? 'تفعيل إرسال الإيميلات للموظفين' : 'Enable Email Sending'}</span>
            </label>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">SMTP Host</label>
                <input className="form-control" value={smtp.host || ''} onChange={(e) => setSmtp({ ...smtp, host: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label">Port</label>
                <input
                  type="number"
                  className="form-control"
                  value={smtp.port || 587}
                  onChange={(e) => {
                    const p = Number(e.target.value);
                    setSmtp({ ...smtp, port: p, secure: p === 465 });
                  }}
                />
              </div>
            </div>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">{isAr ? 'البريد / اسم المستخدم' : 'SMTP User'}</label>
                <input className="form-control" value={smtp.user || ''} onChange={(e) => setSmtp({ ...smtp, user: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label">{isAr ? 'كلمة مرور التطبيقات (App Password)' : 'App Password'}</label>
                <input type="password" className="form-control" value={smtp.pass || ''} onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })} />
              </div>
            </div>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">{isAr ? 'اسم المُرسل' : 'From Name'}</label>
                <input className="form-control" value={smtp.from_name || ''} onChange={(e) => setSmtp({ ...smtp, from_name: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label">{isAr ? 'بريد المُرسل (اختياري)' : 'From Email (optional)'}</label>
                <input className="form-control" placeholder={smtp.user || 'hr@company.com'} value={smtp.from_email || ''} onChange={(e) => setSmtp({ ...smtp, from_email: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-muted">
              <input type="checkbox" checked={Boolean(smtp.secure)} onChange={(e) => setSmtp({ ...smtp, secure: e.target.checked })} />
              <span>{isAr ? 'استخدام SSL مباشر (لمنفذ 465)' : 'Use SSL (Port 465)'}</span>
            </label>
            <div style={{ padding: 10, borderRadius: 10, background: 'var(--amber-soft)', color: '#92400e', fontSize: 12, lineHeight: 1.6 }}>
              {isAr
                ? 'ملاحظة لـ Gmail: لا يقبل Google كلمة مرور البريد العادية (خطأ 535). فعّل التحقق بخطوتين في حساب Google ثم أنشئ "كلمة مرور تطبيقات" (App Password من 16 حرفاً) وضعها هنا.'
                : 'Gmail Note: Google blocks regular passwords (535). Enable 2-Step Verification and generate a 16-character App Password.'}
            </div>
            <div className="flex gap-2 mt-2">
              <input className="form-control" placeholder={isAr ? 'بريد لاختبار الإرسال...' : 'Test email address...'} value={testEmail} onChange={(e) => setTestEmail(e.target.value)} />
              <button type="button" className="btn btn-outline" onClick={handleTestSmtp}>{isAr ? 'حفظ واختبار' : 'Save & Test'}</button>
            </div>
          </div>
        </div>

        {/* WhatsApp Settings */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{isAr ? 'ربط رسائل الواتساب (WhatsApp)' : 'WhatsApp Integration'}</h3>
            <button className="btn btn-primary btn-sm" disabled={saving === 'whatsapp'} onClick={() => saveSection('whatsapp', whatsapp)}>
              <Icons.Check size={15} /> {isAr ? 'حفظ' : 'Save'}
            </button>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* WhatsApp Web QR Link Box */}
            <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface-subtle)' }}>
              <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div className="font-bold text-sm">{isAr ? 'ربط واتساب الشركة التلقائي (QR Code)' : 'WhatsApp Web Auto-Sender (QR Code)'}</div>
                  <div className="text-xs text-muted" style={{ marginTop: 2 }}>
                    {waWeb.status === 'connected'
                      ? `${isAr ? 'متصل الآن:' : 'Connected:'} +${waWeb.phone} (${waWeb.name || 'WhatsApp'})`
                      : waWeb.status === 'qr_ready'
                      ? (isAr ? 'امسح الكود من تطبيق الواتساب (الأجهزة المرتبطة)' : 'Scan QR from WhatsApp -> Linked Devices')
                      : waWeb.status === 'connecting'
                      ? (isAr ? 'جاري تجهيز رمز QR...' : 'Generating QR code...')
                      : (isAr ? 'غير مربوط — امسح الرمز مرة واحدة ليبدأ الإرسال التلقائي' : 'Not linked yet')}
                  </div>
                </div>
                <span className={`badge ${waWeb.status === 'connected' ? 'badge-emerald' : waWeb.status === 'qr_ready' ? 'badge-indigo' : 'badge-slate'}`}>
                  {waWeb.status === 'connected' ? (isAr ? 'متصل' : 'Connected') : waWeb.status === 'qr_ready' ? 'QR Ready' : waWeb.status === 'connecting' ? '...' : (isAr ? 'غير متصل' : 'Offline')}
                </span>
              </div>

              {waWeb.qrDataUrl && waWeb.status !== 'connected' && (
                <div style={{ textAlign: 'center', marginTop: 14 }}>
                  <img src={waWeb.qrDataUrl} alt="WhatsApp QR Code" style={{ width: 220, height: 220, borderRadius: 12, border: '1px solid var(--border)', background: '#fff', padding: 6 }} />
                  <div className="text-xs text-muted mt-2">
                    {isAr ? 'افتح واتساب على هاتفك ← الإعدادات ← الأجهزة المرتبطة ← ربط جهاز' : 'Open WhatsApp -> Settings -> Linked Devices -> Link a Device'}
                  </div>
                </div>
              )}

              {waWeb.lastError && (
                <div className="text-xs" style={{ color: 'var(--rose)', marginTop: 8 }}>{waWeb.lastError}</div>
              )}

              <div className="flex gap-2 mt-3">
                {waWeb.status !== 'connected' ? (
                  <button type="button" className="btn btn-emerald btn-sm" onClick={handleConnectWa}>
                    <Icons.Message size={14} /> {waWeb.status === 'qr_ready' ? (isAr ? 'تحديث QR Code' : 'Refresh QR') : (isAr ? 'ربط واتساب بمسح QR Code' : 'Link WhatsApp via QR')}
                  </button>
                ) : (
                  <button type="button" className="btn btn-rose btn-sm" onClick={handleDisconnectWa}>
                    <Icons.X size={14} /> {isAr ? 'فصل جلسة الواتساب' : 'Disconnect WhatsApp'}
                  </button>
                )}
              </div>
            </div>

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">{isAr ? 'وضع التشغيل الافتراضي' : 'Default Delivery Mode'}</label>
                <select className="form-control" value={whatsapp.mode || 'wa_me'} onChange={(e) => setWhatsapp({ ...whatsapp, mode: e.target.value })}>
                  <option value="whatsapp_web">{isAr ? 'إرسال تلقائي عبر واتساب المربوط (QR Code)' : 'Auto WhatsApp Web (QR Linked)'}</option>
                  <option value="wa_me">{isAr ? 'فتح واتساب ويب يدوياً (wa.me)' : 'Manual WhatsApp Web Link (wa.me)'}</option>
                  <option value="cloud_api">{isAr ? 'WhatsApp Cloud API (Meta)' : 'WhatsApp Cloud API (Meta)'}</option>
                  <option value="webhook">{isAr ? 'بوابة Webhook خارجية' : 'Custom Webhook Gateway'}</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">{isAr ? 'كود الدولة الافتراضي' : 'Default Country Code'}</label>
                <input className="form-control" value={whatsapp.default_country_code || '20'} onChange={(e) => setWhatsapp({ ...whatsapp, default_country_code: e.target.value })} />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={whatsapp.auto_notify_leave_decision !== false}
                onChange={(e) => setWhatsapp({ ...whatsapp, auto_notify_leave_decision: e.target.checked })}
              />
              <span>{isAr ? 'إرسال رسالة واتساب تلقائياً للموظف عند اعتماد أو رفض طلب الإجازة / الإذن' : 'Auto-send WhatsApp when Leave/Permission is approved or rejected'}</span>
            </label>

            {whatsapp.mode === 'cloud_api' && (
              <>
                <div className="form-group">
                  <label className="form-label">Meta Phone Number ID</label>
                  <input className="form-control" value={whatsapp.phone_number_id || ''} onChange={(e) => setWhatsapp({ ...whatsapp, phone_number_id: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Meta Access Token</label>
                  <input type="password" className="form-control" value={whatsapp.access_token || ''} onChange={(e) => setWhatsapp({ ...whatsapp, access_token: e.target.value })} />
                </div>
              </>
            )}

            {whatsapp.mode === 'webhook' && (
              <>
                <div className="form-group">
                  <label className="form-label">Webhook Endpoint URL</label>
                  <input className="form-control" value={whatsapp.webhook_url || ''} onChange={(e) => setWhatsapp({ ...whatsapp, webhook_url: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Webhook Secret Header</label>
                  <input type="password" className="form-control" value={whatsapp.webhook_secret || ''} onChange={(e) => setWhatsapp({ ...whatsapp, webhook_secret: e.target.value })} />
                </div>
              </>
            )}

            {whatsapp.mode === 'wa_me' && (
              <div style={{ padding: 12, borderRadius: 10, background: 'var(--emerald-soft)', color: 'var(--emerald)' }} className="text-xs font-bold">
                {isAr
                  ? 'وضع wa.me لا يتطلب أي اشتراكات أو مفاتيح API — يفتح رسالة الواتساب جاهزة بالرقم والنص فوراً.'
                  : 'wa.me mode works out-of-the-box with zero API keys or subscription fees.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
