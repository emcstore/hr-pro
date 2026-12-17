import nodemailer from 'nodemailer';
import { db, getSetting } from './db.js';
import { getWhatsAppStatus, sendWhatsAppWebMessage } from './whatsappWeb.js';

export function formatWhatsAppPhone(rawPhone, defaultCountryCode = '20') {
  let digits = String(rawPhone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && defaultCountryCode) {
    digits = `${defaultCountryCode}${digits.slice(1)}`;
  }
  return digits;
}

function formatSmtpError(err) {
  const msg = String(err?.message || '');
  if (msg.includes('535') || msg.includes('BadCredentials') || msg.includes('Username and Password not accepted') || err?.code === 'EAUTH') {
    return 'فشل تسجيل الدخول في SMTP: خادم البريد (مثل Gmail) يرفض كلمة المرور العادية. يجب تفعيل التحقق بخطوتين وإنشاء App Password مكوّن من 16 حرفاً من إعدادات أمان حساب Google ووضعه في حقل كلمة المرور.';
  }
  if (err?.code === 'ETIMEDOUT' || err?.code === 'ECONNREFUSED') {
    return `تعذّر الاتصال بخادم البريد (${err.code}): تأكد من SMTP Host والمنفذ (Port 587 أو 465 مع SSL).`;
  }
  return msg;
}

function resolveSafeEmployeeId(employee) {
  const rawId = employee?.employee_id || employee?.id;
  if (!rawId) return null;
  const exists = db.prepare('SELECT id FROM employees WHERE id = ?').get(Number(rawId));
  return exists ? exists.id : null;
}

function logComm({ channel, employee, recipientAddress, subject, message, deliveryMode, status, errorMessage = '', sentBy }) {
  try {
    db.prepare(`
      INSERT INTO communication_logs (channel, recipient_employee_id, recipient_name, recipient_address, subject, message, delivery_mode, status, error_message, sent_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      channel,
      resolveSafeEmployeeId(employee),
      employee?.full_name || recipientAddress,
      recipientAddress,
      subject,
      message,
      deliveryMode,
      status,
      errorMessage,
      sentBy || null
    );
  } catch (logErr) {
    console.error('Failed to write communication_logs:', logErr.message);
  }
}

export async function sendEmailToEmployee({ employee, toEmail, subject, message, sentBy, smtpOverride }) {
  const smtp = smtpOverride || getSetting('smtp', {});
  const recipientAddress = (toEmail || employee?.email || '').trim();
  if (!recipientAddress) {
    throw new Error('Recipient email address is missing.');
  }

  const host = String(smtp.host || '').trim();
  const user = String(smtp.user || '').trim();
  const isGmail = host.toLowerCase().includes('gmail.com') || host.toLowerCase().includes('googlemail.com');
  const pass = isGmail ? String(smtp.pass || '').replace(/\s+/g, '') : String(smtp.pass || '');
  const port = Number(smtp.port || 587);
  const secure = port === 465 ? true : Boolean(smtp.secure);

  if (!smtp.enabled || !host || !user || !pass) {
    logComm({
      channel: 'email',
      employee,
      recipientAddress,
      subject,
      message,
      deliveryMode: 'smtp',
      status: 'failed',
      errorMessage: 'SMTP is not enabled or missing credentials in Settings',
      sentBy,
    });
    return {
      ok: false,
      status: 'failed',
      error: 'إعدادات البريد الإلكتروني (SMTP) غير مفعّلة أو غير مكتملة في صفحة الإعدادات (تأكد من تفعيل الخيار وحفظ البيانات).',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    const fromEmail = String(smtp.from_email || user).trim();
    const info = await transporter.sendMail({
      from: `"${smtp.from_name || 'HR System'}" <${fromEmail}>`,
      to: recipientAddress,
      subject,
      text: message,
      html: `<div dir="auto" style="font-family: Cairo, Segoe UI, sans-serif; line-height: 1.7; color: #1e293b;">${message.replace(/\n/g, '<br/>')}</div>`,
    });

    logComm({
      channel: 'email',
      employee,
      recipientAddress,
      subject,
      message,
      deliveryMode: 'smtp',
      status: 'sent',
      sentBy,
    });

    return { ok: true, status: 'sent', messageId: info.messageId };
  } catch (err) {
    const friendlyError = formatSmtpError(err);
    logComm({
      channel: 'email',
      employee,
      recipientAddress,
      subject,
      message,
      deliveryMode: 'smtp',
      status: 'failed',
      errorMessage: friendlyError,
      sentBy,
    });
    return { ok: false, status: 'failed', error: friendlyError };
  }
}

export async function sendWhatsAppToEmployee({ employee, phone, message, modeOverride, sentBy }) {
  const wa = getSetting('whatsapp', { mode: 'wa_me', default_country_code: '20' });
  const rawNumber = phone || employee?.whatsapp_number || employee?.phone || '';
  const formattedPhone = formatWhatsAppPhone(rawNumber, wa.default_country_code || '20');
  if (!formattedPhone) {
    throw new Error('Recipient WhatsApp / phone number is missing.');
  }

  const mode = modeOverride || wa.mode || 'wa_me';
  const waUrl = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(message)}`;

  if (mode === 'whatsapp_web') {
    const waStatus = getWhatsAppStatus();
    if (waStatus.status !== 'connected') {
      const errMsg = 'واتساب غير مربوط عبر QR Code حالياً. افتح الإعدادات وامسح الرمز للربط.';
      logComm({ channel: 'whatsapp', employee, recipientAddress: formattedPhone, subject: 'WhatsApp Web Auto', message, deliveryMode: 'whatsapp_web', status: 'failed', errorMessage: errMsg, sentBy });
      return { ok: false, mode: 'whatsapp_web', waUrl, status: 'failed', error: errMsg };
    }
    try {
      const sent = await sendWhatsAppWebMessage(formattedPhone, message);
      logComm({ channel: 'whatsapp', employee, recipientAddress: formattedPhone, subject: 'WhatsApp Web Auto', message, deliveryMode: 'whatsapp_web', status: 'sent', sentBy });
      return { ok: true, mode: 'whatsapp_web', waUrl, status: 'sent', messageId: sent.id };
    } catch (err) {
      logComm({ channel: 'whatsapp', employee, recipientAddress: formattedPhone, subject: 'WhatsApp Web Auto', message, deliveryMode: 'whatsapp_web', status: 'failed', errorMessage: err.message, sentBy });
      return { ok: false, mode: 'whatsapp_web', waUrl, status: 'failed', error: err.message };
    }
  }

  if (mode === 'wa_me') {
    logComm({ channel: 'whatsapp', employee, recipientAddress: formattedPhone, subject: 'WhatsApp Direct Link', message, deliveryMode: 'wa_me_link', status: 'opened_link', sentBy });
    return { ok: true, mode: 'wa_me', waUrl, status: 'opened_link' };
  }

  if (mode === 'cloud_api') {
    if (!wa.phone_number_id || !wa.access_token) {
      return {
        ok: false,
        mode: 'cloud_api',
        waUrl,
        error: 'بيانات WhatsApp Cloud API غير مكتملة في الإعدادات (Phone Number ID / Access Token).',
      };
    }

    try {
      const apiUrl = `https://graph.facebook.com/v20.0/${wa.phone_number_id}/messages`;
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${wa.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: formattedPhone,
          type: 'text',
          text: { body: message },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data?.error?.message || `HTTP ${res.status}`;
        logComm({ channel: 'whatsapp', employee, recipientAddress: formattedPhone, subject: 'WhatsApp Cloud API', message, deliveryMode: 'cloud_api', status: 'failed', errorMessage: errMsg, sentBy });
        return { ok: false, mode: 'cloud_api', waUrl, error: errMsg };
      }

      logComm({ channel: 'whatsapp', employee, recipientAddress: formattedPhone, subject: 'WhatsApp Cloud API', message, deliveryMode: 'cloud_api', status: 'sent', sentBy });
      return { ok: true, mode: 'cloud_api', waUrl, status: 'sent', response: data };
    } catch (err) {
      return { ok: false, mode: 'cloud_api', waUrl, error: err.message };
    }
  }

  if (mode === 'webhook') {
    if (!wa.webhook_url) {
      return {
        ok: false,
        mode: 'webhook',
        waUrl,
        error: 'رابط Webhook الواتساب غير مضبوط في الإعدادات.',
      };
    }
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (wa.webhook_secret) headers['X-Webhook-Secret'] = wa.webhook_secret;
      const res = await fetch(wa.webhook_url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: formattedPhone,
          message,
          employee_id: resolveSafeEmployeeId(employee),
          employee_name: employee?.full_name || '',
        }),
      });
      const ok = res.ok;
      logComm({ channel: 'whatsapp', employee, recipientAddress: formattedPhone, subject: 'WhatsApp Webhook', message, deliveryMode: 'webhook', status: ok ? 'sent' : 'failed', errorMessage: ok ? '' : `HTTP ${res.status}`, sentBy });
      return { ok, mode: 'webhook', waUrl, status: ok ? 'sent' : 'failed', error: ok ? undefined : `Webhook returned HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, mode: 'webhook', waUrl, error: err.message };
    }
  }

  return { ok: true, mode: 'wa_me', waUrl, status: 'opened_link' };
}
