# Machine Monitor — Mobile PWA

An installable mobile app for your **Machine Downtime Monitoring** system.
It reads live data from your existing Google Apps Script Web App (the same
`Code.gs` you already have) and shows the dashboard + stopped-machine alarms
on a phone. Installs to the home screen and runs full-screen.

## What it shows
- Live machine cards: status, uptime %, downtime, stop count
- Summary totals: Running / Stopped / Stops / Downtime
- **Alarm banner** listing any stopped machines
- Filters: Daily / Monthly / Yearly · date · Shift (All / S1 / S2)
- Search + sort, pull-to-refresh, auto-refresh every 10s

---

## Setup (3 steps)

### 1. Deploy your Apps Script as a Web App
In the Apps Script editor (where `Code.gs` lives):
1. **Deploy ▸ New deployment ▸** gear icon ▸ **Web app**
2. **Execute as:** `Me`
3. **Who has access:** `Anyone`
4. Click **Deploy**, authorize, and **copy the Web app URL** (ends in `/exec`).

> Your `Code.gs` already serves JSON at `?action=summary` — no backend changes needed.

### 2. Paste the URL into the app
Open **`app.js`** and replace the placeholder on the `WEB_APP_URL` line:
```js
const WEB_APP_URL = "https://script.google.com/macros/s/AKfyc.../exec";
```

### 3. Generate the icons, then host the folder
1. Open **`icons/generate-icons.html`** in a browser and click both download
   buttons. Save the files into the `icons/` folder as `icon-192.png` and
   `icon-512.png`. (The SVG icon works on its own for Android; the PNGs make
   iOS home-screen icons look right.)
2. Host this folder over **HTTPS** (required for PWA install + service worker).
   Free options: **GitHub Pages**, **Netlify drop** (drag the folder to
   app.netlify.com/drop), or **Firebase Hosting**.

Open the hosted URL on your phone:
- **Android/Chrome:** menu ▸ *Install app* / *Add to Home screen*
- **iPhone/Safari:** Share ▸ *Add to Home Screen*

---

## Files
| File | Purpose |
|------|---------|
| `index.html` | App shell / layout |
| `styles.css` | Mobile-first dark theme |
| `app.js` | Data fetching + rendering (**edit `WEB_APP_URL` here**) |
| `manifest.webmanifest` | PWA metadata (name, icons, colors) |
| `sw.js` | Service worker (caches shell; live data always from network) |
| `icons/icon.svg` | Source app icon |
| `icons/generate-icons.html` | One-click PNG icon exporter |

## Notes
- Live data is **never cached** — every refresh hits your Sheet through Apps Script.
- The service worker only caches the app shell, so the app opens instantly and
  is installable, but always shows fresh numbers when online.
- Testing locally with `file://` won't register the service worker; use a local
  HTTPS/localhost server or a real host.
