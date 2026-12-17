import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import { getSetting, setSetting } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const authDir = path.resolve(__dirname, '../data/wa_auth');

const silentLogger = {
  level: 'silent',
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  child() {
    return this;
  },
};

let sock = null;
let stateInfo = {
  status: 'disconnected', // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
  qrDataUrl: null,
  phone: null,
  name: null,
  lastError: '',
};
let reconnectTimer = null;
let isConnecting = false;

export function getWhatsAppStatus() {
  return { ...stateInfo };
}

export function initWhatsAppIfLinked() {
  const credsPath = path.join(authDir, 'creds.json');
  if (fs.existsSync(credsPath)) {
    connectWhatsAppWeb().catch(() => {});
  }
}

export async function connectWhatsAppWeb() {
  if (isConnecting || stateInfo.status === 'connected') {
    return getWhatsAppStatus();
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  isConnecting = true;
  stateInfo = {
    ...stateInfo,
    status: 'connecting',
    lastError: '',
  };

  try {
    if (!fs.existsSync(authDir)) {
      fs.mkdirSync(authDir, { recursive: true });
    }
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      version = undefined;
    }

    sock = makeWASocket({
      version,
      auth: state,
      logger: silentLogger,
      printQRInTerminal: false,
      browser: ['HR Pro Suite', 'Chrome', '124.0.0'],
      syncFullHistory: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          const qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
          stateInfo = {
            status: 'qr_ready',
            qrDataUrl,
            phone: null,
            name: null,
            lastError: '',
          };
        } catch (err) {
          stateInfo.lastError = err.message;
        }
      }

      if (connection === 'open') {
        isConnecting = false;
        const jid = sock?.user?.id || '';
        const phone = jid.split(':')[0].split('@')[0] || '';
        stateInfo = {
          status: 'connected',
          qrDataUrl: null,
          phone,
          name: sock?.user?.name || 'WhatsApp Linked',
          lastError: '',
        };
        // Automatically switch default WhatsApp mode to whatsapp_web when linked
        const waCfg = getSetting('whatsapp', {});
        if (!waCfg.mode || waCfg.mode === 'wa_me') {
          setSetting('whatsapp', { ...waCfg, enabled: true, mode: 'whatsapp_web' });
        }
      }

      if (connection === 'close') {
        isConnecting = false;
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        if (loggedOut) {
          try { fs.rmSync(authDir, { recursive: true, force: true }); } catch {}
          sock = null;
          stateInfo = {
            status: 'disconnected',
            qrDataUrl: null,
            phone: null,
            name: null,
            lastError: 'تم تسجيل الخروج من جلسة الواتساب، يرجى مسح QR Code مجدداً',
          };
        } else {
          stateInfo = {
            ...stateInfo,
            status: 'connecting',
            lastError: lastDisconnect?.error?.message || '',
          };
          reconnectTimer = setTimeout(() => {
            connectWhatsAppWeb().catch(() => {});
          }, 3000);
        }
      }
    });
  } catch (err) {
    isConnecting = false;
    stateInfo = {
      status: 'disconnected',
      qrDataUrl: null,
      phone: null,
      name: null,
      lastError: err.message,
    };
  }

  return getWhatsAppStatus();
}

export async function disconnectWhatsAppWeb() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    if (sock) await sock.logout();
  } catch {}
  try {
    sock?.end?.();
  } catch {}
  sock = null;
  isConnecting = false;
  try {
    fs.rmSync(authDir, { recursive: true, force: true });
  } catch {}
  stateInfo = {
    status: 'disconnected',
    qrDataUrl: null,
    phone: null,
    name: null,
    lastError: '',
  };
  return getWhatsAppStatus();
}

export async function sendWhatsAppWebMessage(phoneDigits, text) {
  if (!sock || stateInfo.status !== 'connected') {
    throw new Error('واتساب غير متصل حالياً. يرجى مسح QR Code من صفحة الإعدادات أولاً.');
  }
  const jid = `${phoneDigits}@s.whatsapp.net`;
  const sent = await sock.sendMessage(jid, { text });
  return { ok: true, id: sent?.key?.id || '' };
}
