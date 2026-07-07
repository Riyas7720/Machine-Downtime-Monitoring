/* ══════════════════════════════════════════════════════════════
   Machine Monitor — Mobile PWA
   Talks to your Google Apps Script Web App JSON endpoints:
     ?action=summary  &period=&shift=&date=
     ?action=history  &machine=&period=&shift=&date=   (not used here)
     ?action=saveReason&machine=&rowIndex=&reason=&corrective=  (not used here)
   ══════════════════════════════════════════════════════════════ */

/* ┌────────────────────────────────────────────────────────────┐
   │  CONFIG — PASTE YOUR DEPLOYED WEB APP URL HERE               │
   │  In Apps Script: Deploy ▸ New deployment ▸ Web app,         │
   │  "Execute as: Me", "Who has access: Anyone".                │
   │  Copy the /exec URL and paste it below.                      │
   └────────────────────────────────────────────────────────────┘ */
const WEB_APP_URL = "https://script.google.com/macros/s/AKfycbw0cG2NEpp6NWSe4ygm8mRbbyEcCXfC-GSPWgS4dLPwd25OmUuYu1B5C_yxOcbXCWsGHg/exec";

const REFRESH_MS = 10000;   // auto-refresh interval

/* ── STATE ── */
let allData    = [];
let period     = "daily";
let shift      = "all";
let dateStr    = todayStr();
let sortMode   = "name";
let searchTerm = "";
let firstLoad  = true;
let inFlight   = false;
let previousMachineStates = {};

/* ══════════════════════════════════════════════════════════════
   HELPERS
   ══════════════════════════════════════════════════════════════ */
function todayStr() { return new Date().toISOString().slice(0, 10); }

function apiDate() {
  if (period === "daily")   return dateStr.slice(0, 10);
  if (period === "monthly") return dateStr.slice(0, 7);
  return dateStr.slice(0, 4);
}

function fmtSeconds(sec) {
  sec = Number(sec) || 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
}

function fmtShort(sec) {
  sec = Number(sec) || 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

const $ = (id) => document.getElementById(id);

/* ══════════════════════════════════════════════════════════════
   CLOCK
   ══════════════════════════════════════════════════════════════ */
function tickClock() {
  $("clock").textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
}

/* ══════════════════════════════════════════════════════════════
   CONNECTION STATUS
   ══════════════════════════════════════════════════════════════ */
function setConn(state, text) {
  const dot = $("statusDot");
  dot.className = "conn-dot " + state;
  $("connText").textContent = text;
}

/* ══════════════════════════════════════════════════════════════
   FETCH DASHBOARD SUMMARY
   ══════════════════════════════════════════════════════════════ */
async function loadData(manual) {
  if (inFlight) return;

  if (WEB_APP_URL.includes("PASTE_YOUR_DEPLOYMENT_ID")) {
    showState(
      "⚙️ Not configured yet.<br>Open <b>app.js</b> and paste your Apps Script Web App <b>/exec</b> URL into <code>WEB_APP_URL</code>."
    );
    setConn("offline", "Not configured");
    return;
  }

  inFlight = true;
  setConn("loading", "Refreshing…");
  if (manual) $("refreshBtn").classList.add("spinning");

  const url = `${WEB_APP_URL}?action=summary&period=${encodeURIComponent(period)}`
            + `&shift=${encodeURIComponent(shift)}&date=${encodeURIComponent(apiDate())}`;

  try {
    const res  = await fetch(url, { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();

    allData   = Array.isArray(data) ? data : [];
    
    // 🔔 നോട്ടിഫിക്കേഷൻ ചെക്ക് ചെയ്യാനുള്ള കോഡ് ഇവിടെ ചേർക്കുന്നു
    checkMachineStatusChanges(allData);

    firstLoad = false;
    hideState();
    renderAll();
    setConn("online", "Live");
    $("lastRefresh").textContent =
      "Last refresh: " + new Date().toLocaleTimeString('en-GB', { hour12: false });
  }catch (err) {
    setConn("offline", "Offline");
    if (firstLoad) {
      showState(
        `⚠️ Could not reach the server.<br><span style="font-size:12px">${String(err.message || err)}</span>`,
        true
      );
    }
  } finally {
    inFlight = false;
    $("refreshBtn").classList.remove("spinning");
  }
}

/* ══════════════════════════════════════════════════════════════
   RENDER
   ══════════════════════════════════════════════════════════════ */
function renderAll() {
  updateFilterLabel();
  updateSummary(allData);
  updateAlarms(allData);

  let data = allData.slice();
  if (searchTerm) {
    const q = searchTerm.toLowerCase();
    data = data.filter(m => String(m.machine).toLowerCase().includes(q));
  }
  if (sortMode === "name") {
    data.sort((a, b) => String(a.machine).localeCompare(String(b.machine)));
  } else if (sortMode === "status") {
    data.sort((a, b) =>
      (a.status.includes("Running") ? 0 : 1) - (b.status.includes("Running") ? 0 : 1));
  } else if (sortMode === "downtime") {
    data.sort((a, b) => (b.downtime || 0) - (a.downtime || 0));
  }

  drawCards(data);
}

function drawCards(data) {
  const list = $("machineList");
  if (!data.length) {
    list.innerHTML = `<div class="state-msg">No machines match your search.</div>`;
    return;
  }

  list.innerHTML = data.map(m => {
    const running = m.status.includes("Running");
    const cls = running ? "running" : "stopped";
    const secs = Number(m.downtime) || 0;

    const dur = Number(m.shiftDuration) || (shift === "all" ? 86400 : 43200);
    const uptime = Math.max(0, Math.min(100, Math.round(((dur - secs) / dur) * 100)));
    const barColor = uptime >= 95 ? "var(--green)" : uptime >= 80 ? "var(--yellow)" : "var(--red)";

    const updated = m.lastUpdate
      ? new Date(m.lastUpdate).toLocaleString('en-GB', { hour12: false, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
      : "—";

    return `
    <div class="card ${cls}" data-machine="${esc(m.machine)}" role="button" tabindex="0">
      <div class="card-top">
        <span class="card-name"><span class="dot"></span>${esc(m.machine)}</span>
        <span class="uptime" style="color:${barColor}">${uptime}%</span>
      </div>
      <div class="status-text">${esc(m.status)}</div>
      <div class="card-meta">
        <div>Downtime<b>${fmtSeconds(secs)}</b></div>
        <div>Stops<b>${Number(m.stopCount) || 0}</b></div>
        <div>Updated<b>${updated}</b></div>
      </div>
      <div class="bar"><div class="bar-fill" style="width:${uptime}%;background:${barColor}"></div></div>
    </div>`;
  }).join("");
}

function updateSummary(data) {
  let running = 0, stopped = 0, stops = 0, secs = 0;
  data.forEach(m => {
    if (m.status.includes("Running")) running++; else stopped++;
    stops += Number(m.stopCount) || 0;
    secs  += Number(m.downtime)  || 0;
  });
  $("runningCount").textContent  = running;
  $("stoppedCount").textContent  = stopped;
  $("totalStops").textContent    = stops;
  $("totalDowntime").textContent = fmtShort(secs);
}

/* ── ALARM BANNER ── */
function updateAlarms(data) {
  const stopped = data.filter(m => m.status.includes("Stopped"));
  const banner = $("alarmBanner");
  if (!stopped.length) { banner.classList.add("hidden"); return; }

  banner.classList.remove("hidden");
  $("alarmTitle").textContent =
    `${stopped.length} Machine${stopped.length > 1 ? "s" : ""} Stopped`;
  $("alarmTags").innerHTML =
    stopped.map(m => `<span class="alarm-tag">⚠ ${esc(m.machine)}</span>`).join("");
}

function updateFilterLabel() {
  const shiftTxt = shift === "all" ? "All Shifts"
                 : shift === "1"   ? "Shift 1 (8AM–8PM)"
                 :                   "Shift 2 (8PM–8AM)";
  const pfx = period === "daily" ? "Today's" : period === "monthly" ? "Month's" : "Year's";
  $("filterLabel").textContent = `Showing: ${apiDate()} · ${shiftTxt}`;
  $("stopsLabel").textContent    = `${pfx} Stops`;
  $("downtimeLabel").textContent = `${pfx} Downtime`;
}

/* ── STATE MESSAGES ── */
function showState(html, retry) {
  const el = $("stateMsg");
  el.innerHTML = html + (retry ? `<br><button id="retryBtn">Retry</button>` : "");
  el.classList.remove("hidden");
  $("machineList").innerHTML = "";
  if (retry) $("retryBtn").onclick = () => loadData(true);
}
function hideState() { $("stateMsg").classList.add("hidden"); }

function esc(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ══════════════════════════════════════════════════════════════
   DATE INPUT SYNC (daily/monthly/yearly)
   ══════════════════════════════════════════════════════════════ */
function syncDateInput() {
  const inp = $("dateInput");
  if (period === "daily") {
    inp.type = "date";  inp.value = dateStr.slice(0, 10);
  } else if (period === "monthly") {
    inp.type = "month"; inp.value = dateStr.slice(0, 7);
  } else {
    inp.type = "number"; inp.min = "2020"; inp.max = "2099";
    inp.value = dateStr.slice(0, 4);
  }
}

/* ══════════════════════════════════════════════════════════════
   EVENT WIRING
   ══════════════════════════════════════════════════════════════ */
function wire() {
  // Period segment
  $("periodSeg").addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn"); if (!btn) return;
    period = btn.dataset.period;
    setActive("periodSeg", btn);
    syncDateInput();
    dateStr = $("dateInput").value || todayStr();
    loadData(true);
  });

  // Shift segment
  $("shiftSeg").addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn"); if (!btn) return;
    shift = btn.dataset.shift;
    setActive("shiftSeg", btn);
    loadData(true);
  });

  // Date input
  $("dateInput").addEventListener("change", (e) => {
    dateStr = e.target.value || todayStr();
    loadData(true);
  });

  // Search + sort
  $("searchBox").addEventListener("input", (e) => { searchTerm = e.target.value.trim(); renderAll(); });
  $("sortSelect").addEventListener("change", (e) => { sortMode = e.target.value; renderAll(); });

  // Manual refresh
  $("refreshBtn").addEventListener("click", () => loadData(true));

  // Machine card tap → open detail bottom sheet (event delegation)
  $("machineList").addEventListener("click", (e) => {
    const card = e.target.closest(".card"); if (!card) return;
    openPopup(card.dataset.machine);
  });
  $("machineList").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target.closest(".card"); if (!card) return;
    e.preventDefault();
    openPopup(card.dataset.machine);
  });

  // Sheet close controls
  $("sheetClose").addEventListener("click", closePopup);
  $("sheetOverlay").addEventListener("click", closePopup);
  $("saveBtn").addEventListener("click", saveReason);
  setupSheetDrag();

  // Browser online/offline
  window.addEventListener("online",  () => loadData(true));
  window.addEventListener("offline", () => setConn("offline", "Offline"));

  // Escape closes the sheet
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sheetMachine) closePopup();
  });

  setupPullToRefresh();
}

function setActive(segId, btn) {
  $(segId).querySelectorAll(".seg-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
}

/* ── PULL-TO-REFRESH ── */
function setupPullToRefresh() {
  const ptr = $("ptr");
  let startY = 0, pulling = false, dist = 0;
  const THRESH = 70;

  window.addEventListener("touchstart", (e) => {
    if (window.scrollY <= 0 && e.touches.length === 1) { startY = e.touches[0].clientY; pulling = true; }
  }, { passive: true });

  window.addEventListener("touchmove", (e) => {
    if (!pulling) return;
    dist = e.touches[0].clientY - startY;
    if (dist > 0 && window.scrollY <= 0) {
      ptr.classList.add("active");
      ptr.style.height = Math.min(dist / 2, 60) + "px";
    }
  }, { passive: true });

  window.addEventListener("touchend", () => {
    if (pulling && dist > THRESH) loadData(true);
    pulling = false; dist = 0;
    ptr.style.height = "";
    ptr.classList.remove("active");
  });
}

/* ══════════════════════════════════════════════════════════════
   MACHINE DETAIL BOTTOM SHEET
   ══════════════════════════════════════════════════════════════ */
let sheetMachine = "";
let latestRow    = null;   // { rowIndex } of the newest stoppage, for saving

/* Open the sheet for a machine and kick off a history fetch. */
function openPopup(machine) {
  if (!machine) return;
  sheetMachine = machine;
  latestRow    = null;

  // Fill header from the already-loaded dashboard data (no extra request).
  const m = allData.find(x => String(x.machine) === String(machine)) || {};
  const running = String(m.status || "").includes("Running");

  $("sheetName").textContent   = machine;
  $("sheetStatus").textContent = m.status || "—";
  $("sheetStatus").style.color = running ? "var(--green)" : "var(--red)";
  $("shUpdated").textContent   = m.lastUpdate
    ? new Date(m.lastUpdate).toLocaleString('en-GB', { hour12: false, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : "—";
  $("shDowntime").textContent  = fmtSeconds(m.downtime);
  $("shStops").textContent     = Number(m.stopCount) || 0;

  // Reset body + footer
  $("sheetBody").innerHTML = `<div class="sheet-loading"><span class="ptr-spinner"></span><span>Loading history…</span></div>`;
  $("sheetFooter").classList.add("hidden");
  clearSaveMsg();

  // Show with slide-up animation
  const overlay = $("sheetOverlay"), sheet = $("sheet");
  overlay.classList.remove("hidden");
  requestAnimationFrame(() => { overlay.classList.add("show"); sheet.classList.add("show"); });
  document.body.style.overflow = "hidden";

  loadHistory(machine);
}

/* Close the sheet (outside tap / close button / drag-down). */
function closePopup() {
  const overlay = $("sheetOverlay"), sheet = $("sheet");
  overlay.classList.remove("show");
  sheet.classList.remove("show");
  sheet.style.transform = "";                 // clear any drag transform
  document.body.style.overflow = "";
  setTimeout(() => overlay.classList.add("hidden"), 300);
  sheetMachine = "";
}

/* Fetch history for one machine — only ever called from openPopup (perf). */
async function loadHistory(machine) {
  if (WEB_APP_URL.includes("PASTE_YOUR_DEPLOYMENT_ID")) {
    renderHistory(null);
    return;
  }
  const url = `${WEB_APP_URL}?action=history&machine=${encodeURIComponent(machine)}`
            + `&period=${encodeURIComponent(period)}&shift=${encodeURIComponent(shift)}`
            + `&date=${encodeURIComponent(apiDate())}`;
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (sheetMachine !== machine) return;     // sheet changed/closed mid-flight
    renderHistory(Array.isArray(data) ? data : []);
  } catch (err) {
    if (sheetMachine !== machine) return;
    renderHistory(null);                       // null → "No history available"
  }
}

/* Render editor + history table. `null` = fetch failed. */
function renderHistory(data) {
  const body = $("sheetBody");

  if (data === null) {
    body.innerHTML = `<div class="sheet-empty">No history available</div>`;
    $("sheetFooter").classList.add("hidden");
    return;
  }
  if (!data.length) {
    body.innerHTML = `<div class="sheet-empty">No stoppages recorded for this filter.</div>`;
    $("sheetFooter").classList.add("hidden");
    return;
  }

  // Newest first (backend returns ascending by row).
  const rows = data.slice().sort((a, b) => tOf(b.offTime) - tOf(a.offTime));
  const latest = rows[0];
  latestRow = { rowIndex: latest.rowIndex };

  // ── Breakdown editor for the latest stoppage ──
  const editorHtml = `
    <div class="editor">
      <div class="sheet-section-title">Latest Stoppage — Edit</div>
      <div class="editor-meta">Started <b>${fmtDT(latest.offTime)}</b> · Duration <b>${esc(latest.downtime || "—")}</b></div>
      <label for="edReason">Breakdown Reason</label>
      <input id="edReason" type="text" placeholder="e.g. Motor overheating" value="${esc(latest.reason || "")}" />
      <label for="edAction">Corrective Action</label>
      <textarea id="edAction" rows="2" placeholder="e.g. Replaced bearing, cooled motor">${esc(latest.correctiveAction || "")}</textarea>
    </div>`;

  // ── History table (newest first) ──
  const bodyRows = rows.map((r, i) => `
    <tr class="${i === 0 ? "is-latest" : ""}">
      <td>${fmtDT(r.offTime)}${i === 0 ? '<span class="badge-latest">LATEST</span>' : ""}</td>
      <td>${fmtTime(r.onTime)}</td>
      <td>${esc(r.downtime || "—")}</td>
      <td class="hist-reason">${r.reason ? esc(r.reason) : '<span class="muted">—</span>'}</td>
      <td class="hist-reason">${r.correctiveAction ? esc(r.correctiveAction) : '<span class="muted">—</span>'}</td>
    </tr>`).join("");

  body.innerHTML = editorHtml + `
    <div class="sheet-section-title">History (${rows.length})</div>
    <div class="hist-wrap">
      <table class="hist-table">
        <thead><tr>
          <th>Start Time</th><th>End Time</th><th>Duration</th>
          <th>Breakdown Reason</th><th>Corrective Action</th>
        </tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>`;

  $("sheetFooter").classList.remove("hidden");
}

/* Save the latest stoppage's reason + corrective action. */
async function saveReason() {
  if (!latestRow || !sheetMachine) return;
  const reasonEl = $("edReason"), actionEl = $("edAction");
  const reason     = reasonEl ? reasonEl.value.trim() : "";
  const corrective = actionEl ? actionEl.value.trim() : "";

  if (WEB_APP_URL.includes("PASTE_YOUR_DEPLOYMENT_ID")) {
    setSaveMsg("err", "Not configured: set WEB_APP_URL in app.js.");
    return;
  }

  const btn = $("saveBtn");
  btn.disabled = true;
  setSaveMsg("pending", "Saving…");

  const url = `${WEB_APP_URL}?action=saveReason&machine=${encodeURIComponent(sheetMachine)}`
            + `&rowIndex=${encodeURIComponent(latestRow.rowIndex)}`
            + `&reason=${encodeURIComponent(reason)}&corrective=${encodeURIComponent(corrective)}`;
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    setSaveMsg("ok", "Saved successfully ✓");
  } catch (err) {
    setSaveMsg("err", "Error: could not save. " + String(err.message || err));
  } finally {
    btn.disabled = false;
    setTimeout(() => { if ($("saveMsg").classList.contains("ok")) clearSaveMsg(); }, 3000);
  }
}

/* ── sheet helpers ── */
function setSaveMsg(kind, text) {
  const el = $("saveMsg");
  el.className = "save-msg " + kind;
  el.textContent = text;
}
function clearSaveMsg() { const el = $("saveMsg"); el.className = "save-msg"; el.textContent = ""; }

function tOf(iso) { const t = iso ? new Date(iso).getTime() : NaN; return isNaN(t) ? 0 : t; }
function fmtDT(iso) {
  if (!iso) return "—";
  const d = new Date(iso); if (isNaN(d.getTime())) return "—";
  return d.toLocaleString('en-GB', { hour12: false, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function fmtTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso); if (isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

/* Drag-down-to-close on the handle. */
function setupSheetDrag() {
  const sheet = $("sheet"), handle = $("sheetHandle");
  let startY = 0, dy = 0, dragging = false;

  const start = (y) => { startY = y; dy = 0; dragging = true; sheet.style.transition = "none"; };
  const move  = (y) => {
    if (!dragging) return;
    dy = Math.max(0, y - startY);
    sheet.style.transform = `translateY(${dy}px)`;
  };
  const end = () => {
    if (!dragging) return;
    dragging = false;
    sheet.style.transition = "";
    if (dy > 110) closePopup();
    else sheet.style.transform = "";
  };

  handle.addEventListener("touchstart", (e) => start(e.touches[0].clientY), { passive: true });
  handle.addEventListener("touchmove",  (e) => move(e.touches[0].clientY),  { passive: true });
  handle.addEventListener("touchend", end);
  // Mouse (desktop) support
  handle.addEventListener("mousedown", (e) => { start(e.clientY);
    const mm = (ev) => move(ev.clientY);
    const mu = () => { end(); document.removeEventListener("mousemove", mm); document.removeEventListener("mouseup", mu); };
    document.addEventListener("mousemove", mm); document.addEventListener("mouseup", mu);
  });
}

/* ══════════════════════════════════════════════════════════════
   SERVICE WORKER
   ══════════════════════════════════════════════════════════════ */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

/* ══════════════════════════════════════════════════════════════
   INIT
   ══════════════════════════════════════════════════════════════ */
function init() {
  tickClock();
  syncDateInput();
  wire();
  requestNotificationPermission();
  // skeletons
  $("machineList").innerHTML = Array(5).fill('<div class="skel"></div>').join("");

  loadData();
  setInterval(tickClock, 1000);
  setInterval(() => { if (document.visibilityState === "visible") loadData(); }, REFRESH_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") loadData();
  });
}

/* ══════════════════════════════════════════════════════════════
   NOTIFICATIONS LOGIC
   ══════════════════════════════════════════════════════════════ */

// Machine Notification Permission
function requestNotificationPermission() {
  if ("Notification" in window) {
    if (Notification.permission !== "granted" && Notification.permission !== "denied") {
      Notification.requestPermission();
    }
  }
}

// Checking Status Change
function checkMachineStatusChanges(newData) {
  // First time Notification hide
  if (firstLoad) {
    newData.forEach(m => {
      previousMachineStates[m.machine] = {
        status: m.status,
        downtime: Number(m.downtime) || 0
      };
    });
    return;
  }

  newData.forEach(m => {
    const prevState = previousMachineStates[m.machine];
    
    if (prevState) {
      const wasRunning = prevState.status.includes("Running");
      const isRunning = m.status.includes("Running");

      // 1. Machine OFF (Stopped)
      if (wasRunning && !isRunning) {
        showWebNotification(`⚠️ Machine OFF`, `Machine ${m.machine} off ആയിട്ടുണ്ട്!`);
      } 
      
      // 2. Machine ON (Running)
      else if (!wasRunning && isRunning) {
        const totalDowntimeSec = Number(m.downtime) || 0;
        const formattedDowntime = fmtSeconds(totalDowntimeSec);
        
        showWebNotification(`✅ Machine ON`, `Machine ${m.machine} തിരികെ ഓൺ ആയി. Total Downtime: ${formattedDowntime}`);
      }
    }

    // Current Status Save
    previousMachineStates[m.machine] = {
      status: m.status,
      downtime: Number(m.downtime) || 0
    };
  });
}

// Notification
function showWebNotification(title, message) {
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(title, {
      body: message,
      icon: "icons/icon-192.png" // App icon
    });
  }
}
init();
