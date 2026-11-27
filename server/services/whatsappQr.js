import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db, { MEDIA_DIR, REPORTS_DIR, getSetting, logActivity } from '../db.js';
import { normalizePhone, toWhatsAppDigits } from '../utils/phone.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DEFAULT_AUTH_DIR = path.join(ROOT_DIR, 'data', 'wa-qr-auth');

function getAuthDir() {
  return process.env.WA_QR_AUTH_DIR || DEFAULT_AUTH_DIR;
}

const silentLogger = pino({ level: 'silent' });

const session = {
  sock: null,
  status: 'disconnected', // 'disconnected' | 'connecting' | 'qr_ready' | 'connected' | 'logged_out' | 'error'
  qrDataUrl: '',
  phone: '',
  pushName: '',
  lastError: '',
  updatedAt: new Date().toISOString(),
  manualDisconnect: false,
  reconnectTimer: null,
  connectingPromise: null
};

function setSessionState(patch) {
  Object.assign(session, patch, { updatedAt: new Date().toISOString() });
}

function wipeAuthDir() {
  const dir = getAuthDir();
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function getQrStatus() {
  return {
    status: session.status,
    qrDataUrl: session.qrDataUrl,
    phone: session.phone,
    pushName: session.pushName,
    lastError: session.lastError,
    updatedAt: session.updatedAt,
    hasSavedSession: fs.existsSync(path.join(getAuthDir(), 'creds.json'))
  };
}

async function resolveWaVersion() {
  try {
    const waWeb = await fetchLatestWaWebVersion({});
    if (waWeb?.version) return waWeb.version;
  } catch {
    // fallback below
  }
  try {
    const latest = await fetchLatestBaileysVersion({});
    if (latest?.version) return latest.version;
  } catch {
    // fallback default
  }
  return undefined;
}

export async function connectWhatsAppQr({ fresh = false } = {}) {
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }

  if (fresh) {
    await disconnectWhatsAppQr({ logout: false, keepStatus: false });
    wipeAuthDir();
  }

  if (session.status === 'connected' && session.sock) {
    return getQrStatus();
  }

  if (session.connectingPromise) {
    return session.connectingPromise;
  }

  session.connectingPromise = (async () => {
    try {
      session.manualDisconnect = false;
      const authDir = getAuthDir();
      fs.mkdirSync(authDir, { recursive: true });

      setSessionState({
        status: 'connecting',
        qrDataUrl: '',
        lastError: ''
      });

      const { state, saveCreds } = await useMultiFileAuthState(authDir);
      const version = await resolveWaVersion();

      if (session.sock) {
        try {
          session.sock.end(undefined);
        } catch {
          // ignore
        }
        session.sock = null;
      }

      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: {
          creds: state.creds,
          keys: makeCacheableSignalKeyStore(state.keys, silentLogger)
        },
        browser: Browsers.macOS('Chrome'),
        logger: silentLogger,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        generateHighQualityLinkPreview: false,
        qrTimeout: 45000
      });

      session.sock = sock;

      sock.ev.on('creds.update', saveCreds);

      // Listen for inbound STOP / UNSUBSCRIBE messages so DND list stays automatically updated
      sock.ev.on('messages.upsert', ({ messages }) => {
        if (!Array.isArray(messages)) return;
        const labProfile = getSetting('lab_profile');
        const cc = labProfile?.defaultCountryCode || '+91';
        for (const msg of messages) {
          if (msg.key?.fromMe) continue;
          const jid = msg.key?.remoteJid || '';
          if (!jid.endsWith('@s.whatsapp.net')) continue;
          const text = (
            msg.message?.conversation ||
            msg.message?.extendedTextMessage?.text ||
            ''
          )
            .trim()
            .toUpperCase();
          if (['STOP', 'UNSUBSCRIBE', 'OPT OUT', 'OPTOUT', 'CANCEL'].includes(text)) {
            const rawDigits = jid.split('@')[0];
            const phone = normalizePhone(rawDigits, cc);
            if (phone) {
              const info = db
                .prepare('UPDATE contacts SET opted_out = 1, updated_at = ? WHERE phone = ?')
                .run(new Date().toISOString(), phone);
              if (info.changes > 0) {
                logActivity('optout', `Auto opted-out ${phone}`, 'Patient replied STOP via QR WhatsApp');
              }
            }
          }
        }
      });

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr, {
              width: 280,
              margin: 2,
              color: { dark: '#0f2928', light: '#ffffff' }
            });
            setSessionState({
              status: 'qr_ready',
              qrDataUrl,
              lastError: ''
            });
          } catch (err) {
            setSessionState({ status: 'error', lastError: err.message });
          }
        }

        if (connection === 'open') {
          const userId = sock.user?.id || '';
          const digits = userId.split(':')[0].split('@')[0];
          const formattedPhone = digits ? `+${digits}` : '';
          setSessionState({
            status: 'connected',
            qrDataUrl: '',
            phone: formattedPhone,
            pushName: sock.user?.name || 'WhatsApp Linked Device',
            lastError: ''
          });
          logActivity('whatsapp_qr', 'Linked WhatsApp via QR Code', formattedPhone || 'Device connected');
        }

        if (connection === 'close') {
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          const errMessage = lastDisconnect?.error?.message || '';

          if (session.manualDisconnect) {
            setSessionState({ status: 'disconnected', qrDataUrl: '', phone: '', pushName: '' });
            return;
          }

          if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
            wipeAuthDir();
            session.sock = null;
            setSessionState({
              status: 'logged_out',
              qrDataUrl: '',
              phone: '',
              pushName: '',
              lastError: 'WhatsApp device was logged out. Click Generate QR Code to link again.'
            });
            return;
          }

          // If QR code expired before user scanned it, stop cleanly and ask user to click Generate
          if (statusCode === DisconnectReason.timedOut && !state.creds?.registered) {
            session.sock = null;
            setSessionState({
              status: 'disconnected',
              qrDataUrl: '',
              lastError: 'QR code expired before scanning. Click "Generate QR Code" to try again.'
            });
            return;
          }

          // Normal post-QR-scan restart (515) or transient disconnect -> reconnect automatically
          setSessionState({
            status: 'connecting',
            qrDataUrl: '',
            lastError: errMessage ? `Reconnecting (${errMessage})...` : 'Reconnecting...'
          });
          session.reconnectTimer = setTimeout(() => {
            session.reconnectTimer = null;
            connectWhatsAppQr({ fresh: false }).catch((err) => {
              setSessionState({ status: 'error', lastError: err.message });
            });
          }, 2000);
        }
      });

      return getQrStatus();
    } catch (err) {
      setSessionState({ status: 'error', lastError: err.message });
      return getQrStatus();
    } finally {
      session.connectingPromise = null;
    }
  })();

  return session.connectingPromise;
}

export async function disconnectWhatsAppQr({ logout = false, keepStatus = true } = {}) {
  session.manualDisconnect = true;
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }

  const sock = session.sock;
  session.sock = null;

  if (sock) {
    try {
      if (logout) {
        await sock.logout();
      } else {
        await sock.end(undefined);
      }
    } catch {
      // ignore close errors
    }
  }

  if (logout) {
    wipeAuthDir();
  }

  if (keepStatus) {
    setSessionState({
      status: 'disconnected',
      qrDataUrl: '',
      phone: '',
      pushName: '',
      lastError: ''
    });
  }

  return getQrStatus();
}

function resolveLocalAttachment(mediaUrl = '', fallbackFilename = 'Lab_Report.pdf') {
  if (!mediaUrl) return null;

  try {
    let pathname = mediaUrl;
    if (/^https?:\/\//i.test(mediaUrl)) {
      pathname = new URL(mediaUrl).pathname;
    }

    // Check hosted lab report token: /reports/:token or /reports/:token/:filename
    const reportMatch = pathname.match(/^\/reports\/([a-zA-Z0-9_-]+)/);
    if (reportMatch) {
      const token = reportMatch[1];
      const report = db.prepare('SELECT * FROM reports WHERE token = ?').get(token);
      if (report) {
        const diskPath = path.join(REPORTS_DIR, report.stored_filename);
        if (fs.existsSync(diskPath)) {
          return {
            buffer: fs.readFileSync(diskPath),
            mimetype: report.mime_type || 'application/pdf',
            fileName: report.original_name || fallbackFilename
          };
        }
      }
    }

    // Check uploaded media attachment: /uploads/media/:filename
    const mediaMatch = pathname.match(/^\/uploads\/media\/([^/]+)$/);
    if (mediaMatch) {
      const safeName = path.basename(mediaMatch[1]);
      const diskPath = path.join(MEDIA_DIR, safeName);
      if (fs.existsSync(diskPath)) {
        const ext = path.extname(safeName).toLowerCase();
        const mimeMap = {
          '.pdf': 'application/pdf',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp'
        };
        return {
          buffer: fs.readFileSync(diskPath),
          mimetype: mimeMap[ext] || 'application/octet-stream',
          fileName: fallbackFilename || safeName
        };
      }
    }
  } catch {
    // Fallback to URL mode if URL parsing fails
  }

  return null;
}

export async function sendQrMessage({
  phone,
  message,
  mediaUrl = '',
  mediaType = '',
  mediaFilename = 'Lab_Report.pdf'
}) {
  if (session.status !== 'connected' || !session.sock) {
    return {
      ok: false,
      status: 'failed',
      error: 'WhatsApp QR session is not connected. Scan QR code in Settings first.'
    };
  }

  const digits = toWhatsAppDigits(phone);
  if (!digits) {
    return { ok: false, status: 'failed', error: 'Invalid phone number' };
  }

  try {
    let targetJid = `${digits}@s.whatsapp.net`;
    try {
      const check = await session.sock.onWhatsApp(digits);
      if (Array.isArray(check) && check.length > 0) {
        if (!check[0].exists) {
          return {
            ok: false,
            status: 'failed',
            error: `Number ${phone} is not registered on WhatsApp`
          };
        }
        if (check[0].jid) {
          targetJid = check[0].jid;
        }
      }
    } catch {
      // Proceed with direct JID if onWhatsApp lookup is unavailable transiently
    }

    let payload;
    if (mediaUrl) {
      const localFile = resolveLocalAttachment(mediaUrl, mediaFilename);
      const isImage =
        mediaType === 'image' ||
        (localFile?.mimetype || '').startsWith('image/') ||
        /\.(png|jpe?g|webp|gif)(\?|$)/i.test(mediaUrl);

      if (localFile) {
        payload = isImage
          ? { image: localFile.buffer, caption: message }
          : {
              document: localFile.buffer,
              mimetype: localFile.mimetype,
              fileName: localFile.fileName,
              caption: message
            };
      } else {
        payload = isImage
          ? { image: { url: mediaUrl }, caption: message }
          : {
              document: { url: mediaUrl },
              mimetype: 'application/pdf',
              fileName: mediaFilename || 'Lab_Report.pdf',
              caption: message
            };
      }
    } else {
      payload = { text: message };
    }

    const sent = await session.sock.sendMessage(targetJid, payload);
    return {
      ok: true,
      status: 'sent',
      externalId: sent?.key?.id || `qr_${Date.now()}`
    };
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      error: err.message || 'WhatsApp QR send failed'
    };
  }
}

// Auto-resume existing linked session on server startup if creds.json already exists
export function initExistingQrSession() {
  const credsPath = path.join(getAuthDir(), 'creds.json');
  const waConfig = getSetting('whatsapp_config');
  if (fs.existsSync(credsPath) && waConfig?.mode === 'whatsapp_qr') {
    connectWhatsAppQr({ fresh: false }).catch((err) => {
      console.error('QR auto-resume error:', err.message);
    });
  }
}
