import crypto from 'crypto';
import { toWhatsAppDigits } from '../utils/phone.js';
import { getQrStatus, sendQrMessage } from './whatsappQr.js';

function inferMediaKind(mediaUrl = '', mediaType = '') {
  if (mediaType) return mediaType;
  const lower = mediaUrl.toLowerCase().split('?')[0];
  if (/\.(png|jpe?g|webp|gif)$/.test(lower)) return 'image';
  if (/\.(mp4|mov)$/.test(lower)) return 'video';
  return 'document';
}

function substitutePayloadTemplate(node, vars) {
  if (typeof node === 'string') {
    let out = node;
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{{${k}}}`, v ?? '');
    }
    return out;
  }
  if (Array.isArray(node)) {
    return node.map((item) => substitutePayloadTemplate(item, vars));
  }
  if (node && typeof node === 'object') {
    const result = {};
    for (const [k, v] of Object.entries(node)) {
      result[k] = substitutePayloadTemplate(v, vars);
    }
    return result;
  }
  return node;
}

export function buildWhatsAppWebUrl(phone, message) {
  const digits = toWhatsAppDigits(phone);
  return `https://web.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(message || '')}`;
}

export async function testProviderConnection(config) {
  const mode = config?.mode || 'simulator';

  if (mode === 'simulator') {
    return {
      ok: true,
      mode,
      detail: 'Safe Simulator is active. Bulk campaigns run locally with realistic logs and zero external cost.'
    };
  }

  if (mode === 'web_queue') {
    return {
      ok: true,
      mode,
      detail: 'WhatsApp Web Assisted Queue is active. Zero API keys required—launch personalized messages directly into WhatsApp Web/Desktop.'
    };
  }

  if (mode === 'whatsapp_qr') {
    const qr = getQrStatus();
    if (qr.status === 'connected') {
      return {
        ok: true,
        mode,
        detail: `Connected to WhatsApp via QR as ${qr.pushName || 'Linked Device'} (${qr.phone || 'Active'}).`
      };
    }
    return {
      ok: false,
      mode,
      error: `WhatsApp QR device is ${qr.status.replace(/_/g, ' ')}. Click "Generate QR Code" and scan from WhatsApp → Linked Devices.`
    };
  }

  if (mode === 'meta_cloud') {
    const { phoneNumberId, accessToken, apiVersion = 'v21.0' } = config.meta || {};
    if (!phoneNumberId || !accessToken) {
      return { ok: false, mode, error: 'Phone Number ID and Permanent Access Token are required.' };
    }
    try {
      const url = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          ok: false,
          mode,
          error: data?.error?.message || `Meta API HTTP ${res.status}`
        };
      }
      return {
        ok: true,
        mode,
        detail: `Connected: ${data.verified_name || 'Business Number'} (${data.display_phone_number || phoneNumberId}) • Quality: ${data.quality_rating || 'GREEN'}`
      };
    } catch (err) {
      return { ok: false, mode, error: err.message };
    }
  }

  if (mode === 'custom_webhook') {
    const { url, headersJson, payloadTemplateJson } = config.webhook || {};
    if (!url || !/^https?:\/\//i.test(url)) {
      return { ok: false, mode, error: 'Valid HTTP/HTTPS endpoint URL is required.' };
    }
    try {
      JSON.parse(headersJson || '{}');
    } catch {
      return { ok: false, mode, error: 'Headers JSON is not valid JSON.' };
    }
    try {
      JSON.parse(payloadTemplateJson || '{}');
    } catch {
      return { ok: false, mode, error: 'Payload Template JSON is not valid JSON.' };
    }
    return {
      ok: true,
      mode,
      detail: `Webhook configuration syntax valid (${url}). Send a test message to verify live delivery.`
    };
  }

  return { ok: false, mode, error: `Unknown provider mode: ${mode}` };
}

export async function sendSingleMessage({
  phone,
  name,
  message,
  mediaUrl = '',
  mediaType = '',
  mediaFilename = 'Lab_Report.pdf',
  metaTemplateName = '',
  metaLanguage = 'en',
  templateParams = [],
  config
}) {
  const mode = config?.mode || 'simulator';
  const digits = toWhatsAppDigits(phone);

  if (!digits) {
    return { ok: false, status: 'failed', error: 'Invalid phone number' };
  }

  if (mode === 'simulator') {
    await new Promise((r) => setTimeout(r, 80 + Math.floor(Math.random() * 140)));
    const failRate = Number(config?.simulator?.simulateFailureRate || 0);
    if (failRate > 0 && Math.random() * 100 < failRate) {
      return {
        ok: false,
        status: 'failed',
        error: 'Simulated undelivered number (test failure rate enabled)'
      };
    }
    return {
      ok: true,
      status: 'delivered',
      externalId: `sim_${crypto.randomBytes(6).toString('hex')}`
    };
  }

  if (mode === 'meta_cloud') {
    const { phoneNumberId, accessToken, apiVersion = 'v21.0' } = config.meta || {};
    if (!phoneNumberId || !accessToken) {
      return { ok: false, status: 'failed', error: 'Meta Cloud API credentials missing in Settings.' };
    }

    const endpoint = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`;
    let payload;

    if (metaTemplateName) {
      const components = [];
      if (mediaUrl) {
        const kind = inferMediaKind(mediaUrl, mediaType);
        if (kind === 'image') {
          components.push({
            type: 'header',
            parameters: [{ type: 'image', image: { link: mediaUrl } }]
          });
        } else {
          components.push({
            type: 'header',
            parameters: [{ type: 'document', document: { link: mediaUrl, filename: mediaFilename || 'Report.pdf' } }]
          });
        }
      }
      if (Array.isArray(templateParams) && templateParams.length > 0) {
        components.push({
          type: 'body',
          parameters: templateParams.map((val) => ({ type: 'text', text: String(val ?? '') }))
        });
      }
      payload = {
        messaging_product: 'whatsapp',
        to: digits,
        type: 'template',
        template: {
          name: metaTemplateName,
          language: { code: metaLanguage || 'en' },
          ...(components.length ? { components } : {})
        }
      };
    } else if (mediaUrl) {
      const kind = inferMediaKind(mediaUrl, mediaType);
      if (kind === 'image') {
        payload = {
          messaging_product: 'whatsapp',
          to: digits,
          type: 'image',
          image: { link: mediaUrl, caption: message }
        };
      } else {
        payload = {
          messaging_product: 'whatsapp',
          to: digits,
          type: 'document',
          document: {
            link: mediaUrl,
            filename: mediaFilename || 'Lab_Report.pdf',
            caption: message
          }
        };
      }
    } else {
      payload = {
        messaging_product: 'whatsapp',
        to: digits,
        type: 'text',
        text: { preview_url: true, body: message }
      };
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          ok: false,
          status: 'failed',
          error: data?.error?.message || `Meta Cloud API error (${res.status})`
        };
      }
      return {
        ok: true,
        status: 'sent',
        externalId: data?.messages?.[0]?.id || ''
      };
    } catch (err) {
      return { ok: false, status: 'failed', error: err.message };
    }
  }

  if (mode === 'custom_webhook') {
    const { url, method = 'POST', headersJson = '{}', payloadTemplateJson = '{}' } = config.webhook || {};
    if (!url) {
      return { ok: false, status: 'failed', error: 'Custom Webhook URL is not configured in Settings.' };
    }
    try {
      const headers = JSON.parse(headersJson || '{}');
      const templateObj = JSON.parse(payloadTemplateJson || '{}');
      const bodyObj = substitutePayloadTemplate(templateObj, {
        phone,
        phone_digits: digits,
        name: name || 'Patient',
        message,
        media_url: mediaUrl || '',
        media_filename: mediaFilename || 'Report.pdf',
        meta_template_name: metaTemplateName || ''
      });

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(bodyObj)
      });

      const rawText = await res.text();
      let parsed = {};
      try {
        parsed = JSON.parse(rawText);
      } catch {
        // non-JSON response allowed
      }

      if (!res.ok) {
        return {
          ok: false,
          status: 'failed',
          error: parsed?.message || parsed?.error || `HTTP ${res.status}: ${rawText.slice(0, 180)}`
        };
      }

      return {
        ok: true,
        status: 'sent',
        externalId: parsed?.id || parsed?.messageId || parsed?.sid || `wh_${Date.now()}`
      };
    } catch (err) {
      return { ok: false, status: 'failed', error: err.message };
    }
  }

  if (mode === 'whatsapp_qr') {
    return sendQrMessage({
      phone,
      message,
      mediaUrl,
      mediaType,
      mediaFilename
    });
  }

  return {
    ok: false,
    status: 'failed',
    error: `Provider mode "${mode}" requires interactive queue delivery.`
  };
}
