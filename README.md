# PathLab WhatsApp Hub

A simple, versatile bulk WhatsApp messaging & lab report dispatch web app built specifically for **Pathology Labs & Diagnostic Centers**.

## Key Features
- **Bulk WhatsApp Messenger**: Send personalized messages to all patients, specific tags/groups (`Diabetes`, `Full Body Checkup`, `Referring Doctors`, etc.), selected contacts, pasted phone numbers, or directly uploaded Excel (`.xlsx`, `.xls`) / `.csv` files.
- **PDF Lab Report Dispatch Center**: Drag & drop multiple patient PDF reports; auto-matches patients by phone number, Sample ID, or name in the filename, generates private hosted report links (`/reports/:token/...`), and dispatches all matched reports in one click.
- **Live Interactive WhatsApp Preview**: Cycle through actual patient variables (`{{name}}`, `{{test_name}}`, `{{sample_id}}`, `{{report_url}}`, `{{doctor_name}}`, `{{amount}}`) before launching.
- **5 Versatile WhatsApp Engines** (switch anytime in **Settings**):
  1. **WhatsApp QR Login (Auto-Send)**: Link your lab's WhatsApp phone via QR code (*Linked Devices*), send PDFs/images directly from disk without a public domain, and auto-send bulk campaigns using safe slow 15–30s randomized pacing.
  2. **Safe Simulator**: Instant local dry-run testing with zero external API keys or cost.
  3. **Official Meta WhatsApp Cloud API**: Production Graph API integration supporting approved templates, PDF/image attachments, connection testing, and delivery/opt-out webhooks (`/api/webhook/whatsapp`).
  4. **BSP / Custom HTTP API**: 1-click presets for AiSensy, WATI, Interakt, Twilio, or any custom REST JSON gateway.
  5. **WhatsApp Web Assisted Queue**: Zero-API click-to-send queue that opens pre-filled personalized messages directly in WhatsApp Web / Desktop.
- **Patient Directory & Compliance**: Searchable contacts with Excel/CSV import & export, auto phone normalization (`+91` default), duplicate prevention, bulk tagging, and automatic DND / Opt-Out enforcement (`STOP` replies via webhook or manual toggle).
- **Campaign Controls & Audit Logs**: Real-time progress, Pause / Resume / Cancel, Retry Failed, scheduled campaigns, and downloadable CSV delivery logs.

## Quick Start

```bash
npm install
npm run build
npm start
```

Open **http://localhost:3000** in your browser.

For development with hot reload:
```bash
npm run dev
```
- Frontend (Vite): `http://localhost:5173`
- Backend API: `http://localhost:3001`

## Deploy Online (Render)

Because this app runs a persistent Node.js server (SQLite database, PDF storage, background bulk pacing, and WhatsApp QR WebSocket), deploy the full stack on **Render** (not static-only hosts like Netlify):

1. Open [Render Dashboard](https://dashboard.render.com) → **New +** → **Blueprint** (or **Web Service**).
2. Connect your GitHub repo (`gamechanger162/pathlab-whatsapp-hub`).
3. Render automatically reads `render.yaml` (`npm install && npm run build` and `npm start`).
4. *(Recommended for production)* If using a paid Render instance with a Persistent Disk mounted at `/var/data`, set `STORAGE_DIR=/var/data` in Environment Variables so your SQLite contacts/campaigns, uploaded PDFs, and WhatsApp QR session persist across deploys.
