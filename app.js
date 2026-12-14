(function () {
  'use strict';

  const STORAGE_KEY = 'gss_discount_cards_v1';
  const SYNC_URL_KEY = 'gss_apps_script_url_v1';
  const USER_SESSION_KEY = 'gss_logged_in_user_v1';
  // Paste your deployed Google Apps Script Web App URL below before pushing to GitHub Pages (or set it in Backup & Settings):
  const DEFAULT_SYNC_URL = 'https://script.google.com/macros/s/AKfycbxFSPxnjJkQCXY5BUa9guC8Xrb5k55ojuJEvFgqupaQdLeB0C8Zp7vbXORc4EfIKi8R/exec';
  const CARDS_PER_SHEET = 20;

  const STAFF_ACCOUNTS = {
    kawishka: { name: 'Kawishka', pass: '102030' },
    tharanga: { name: 'Tharanga', pass: '102030' },
    indunil: { name: 'Indunil', pass: '102030' },
    nisansala: { name: 'Nisansala', pass: '102030' },
    chanuka: { name: 'Chanuka', pass: '102030' },
    gayan: { name: 'Gayan', pass: '102030' }
  };

  let currentUser = sessionStorage.getItem(USER_SESSION_KEY) || null;
  let syncUrl = localStorage.getItem(SYNC_URL_KEY) || DEFAULT_SYNC_URL;
  let state = loadState();
  let previewSide = 'front';
  let activeCameras = { issue: null, verify: null };
  let syncTimer = null;

  // =========================================================
  // Staff Authentication
  // =========================================================
  function applyAuthUI() {
    const loginScreen = document.getElementById('login-screen');
    const appShell = document.getElementById('app-shell');
    if (currentUser) {
      loginScreen.classList.add('hidden');
      appShell.classList.remove('hidden');
      document.getElementById('current-user-name').textContent = currentUser;
      renderDashboard();
      if (syncUrl) {
        syncFromCloud(false);
        startAutoSync();
      } else {
        setSyncStatus('local', 'Local Mode');
      }
    } else {
      appShell.classList.add('hidden');
      loginScreen.classList.remove('hidden');
      stopAutoSync();
    }
  }

  window.handleLogin = function (e) {
    e.preventDefault();
    const u = (document.getElementById('login-username').value || '').trim().toLowerCase();
    const p = document.getElementById('login-password').value || '';
    const errBox = document.getElementById('login-error');

    const account = STAFF_ACCOUNTS[u];
    if (!account || account.pass !== p) {
      errBox.textContent = 'Invalid username or password.';
      errBox.classList.remove('hidden');
      return;
    }

    errBox.classList.add('hidden');
    currentUser = account.name;
    sessionStorage.setItem(USER_SESSION_KEY, currentUser);
    document.getElementById('login-form').reset();
    applyAuthUI();
    showToast('Welcome, ' + currentUser + '!');
  };

  window.handleLogout = function () {
    stopAllCameras();
    currentUser = null;
    sessionStorage.removeItem(USER_SESSION_KEY);
    applyAuthUI();
  };

  // =========================================================
  // Live Cloud Sync (Google Apps Script)
  // =========================================================
  function setSyncStatus(mode, text) {
    const pill = document.getElementById('sync-status-pill');
    const label = document.getElementById('sync-status-text');
    if (!pill || !label) return;
    pill.className = 'sync-pill ' + mode;
    label.textContent = text;
  }

  function startAutoSync() {
    stopAutoSync();
    if (!syncUrl) return;
    syncTimer = setInterval(() => {
      if (currentUser && syncUrl) syncFromCloud(false);
    }, 20000);
  }

  function stopAutoSync() {
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
  }

  window.syncFromCloud = async function (notify) {
    if (!syncUrl) {
      setSyncStatus('local', 'Local Mode');
      if (notify) showToast('Set your Google Apps Script URL in Backup & Settings to enable live sync.');
      return;
    }
    setSyncStatus('syncing', 'Syncing...');
    try {
      const res = await fetch(syncUrl + (syncUrl.includes('?') ? '&' : '?') + 'action=getAll&t=' + Date.now());
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Sync failed');

      if (Array.isArray(data.cards)) {
        state.cards = data.cards;
      }
      if (data.settings) {
        state.settings = { ...state.settings, ...data.settings };
        state.settings.expiryDate = normalizeIsoDate(state.settings.expiryDate);
        if (state.settings.expiryDate === '2026-01-31') {
          state.settings.expiryDate = '2027-01-31';
        }
      }
      if (data.nextSeq) {
        state.nextSeq = Math.max(state.nextSeq, Number(data.nextSeq));
      }
      saveState();
      setSyncStatus('live', 'Live Synced');
      refreshActiveTab();
      if (notify) showToast('Synced with Google Sheet (' + state.cards.length + ' cards).');
    } catch (err) {
      setSyncStatus('error', 'Sync Error');
      if (notify) showToast('Could not sync with Google Apps Script: ' + err.message);
    }
  };

  async function pushCardsToCloud(cardsToPush) {
    if (!syncUrl || !cardsToPush || cardsToPush.length === 0) return;
    setSyncStatus('syncing', 'Saving...');
    try {
      const res = await fetch(syncUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'upsertCards',
          cards: cardsToPush,
          nextSeq: state.nextSeq
        })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Save failed');
      setSyncStatus('live', 'Live Synced');
    } catch (err) {
      setSyncStatus('error', 'Sync Error');
    }
  }

  window.pushAllToCloud = async function () {
    const inputUrl = document.getElementById('set-sync-url').value.trim();
    if (inputUrl) {
      syncUrl = inputUrl;
      localStorage.setItem(SYNC_URL_KEY, syncUrl);
    }
    if (!syncUrl) {
      showToast('Please enter your Google Apps Script Web App URL first.');
      return;
    }
    setSyncStatus('syncing', 'Uploading...');
    try {
      const res = await fetch(syncUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'syncAll',
          cards: state.cards,
          settings: state.settings,
          nextSeq: state.nextSeq
        })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Upload failed');
      setSyncStatus('live', 'Live Synced');
      startAutoSync();
      showToast('All ' + state.cards.length + ' cards pushed to Google Sheet!');
    } catch (err) {
      setSyncStatus('error', 'Sync Error');
      showToast('Upload failed: ' + err.message);
    }
  };

  window.saveSyncUrl = function () {
    const val = document.getElementById('set-sync-url').value.trim();
    syncUrl = val;
    if (val) {
      localStorage.setItem(SYNC_URL_KEY, val);
      startAutoSync();
      syncFromCloud(true);
    } else {
      localStorage.removeItem(SYNC_URL_KEY);
      stopAutoSync();
      setSyncStatus('local', 'Local Mode');
      showToast('Live sync disabled (Local Mode).');
    }
  };

  function refreshActiveTab() {
    const activeBtn = document.querySelector('.nav-btn.active');
    const tabId = activeBtn ? activeBtn.dataset.tab : 'dashboard';
    if (tabId === 'dashboard') renderDashboard();
    if (tabId === 'generate') renderGenerateTab();
    if (tabId === 'issue') renderIssueTab();
    if (tabId === 'registry') renderRegistry();
  }

  // =========================================================
  // State Management
  // =========================================================
  function createDefault400Cards() {
    const now = new Date().toISOString();
    const list = [];
    for (let i = 1; i <= 400; i++) {
      list.push({
        id: 'GSCS-2026-NYD-' + String(i).padStart(4, '0'),
        batch: 'New Year 2026 (400)',
        status: 'available',
        holderName: '',
        holderType: '',
        accountNo: '',
        phone: '',
        nic: '',
        notes: '',
        createdAt: now,
        updatedAt: now,
        issuedAt: null,
        returnedAt: null,
        issuedBy: '',
        returnedBy: ''
      });
    }
    return list;
  }

  function defaultState() {
    return {
      settings: {
        orgName: 'Galapitiyagama Sanasa Samithiya',
        cardTitle: 'New Year Discount Card',
        expiryDate: '2027-01-31'
      },
      nextSeq: 401,
      cards: createDefault400Cards()
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const cards = Array.isArray(parsed.cards) && parsed.cards.length > 0 ? parsed.cards : createDefault400Cards();
      const settings = { ...defaultState().settings, ...(parsed.settings || {}) };
      if (settings.expiryDate === '2026-01-31') {
        settings.expiryDate = '2027-01-31';
      }
      return {
        settings,
        nextSeq: parsed.nextSeq || cards.length + 1,
        cards
      };
    } catch (e) {
      return defaultState();
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function normalizeIsoDate(val) {
    if (!val) return '2027-01-31';
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    if (/^\d{4}\/\d{2}\/\d{2}$/.test(str)) return str.replace(/\//g, '-');
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return '2027-01-31';
  }

  function formatExpiryDisplay(val) {
    return normalizeIsoDate(val).replace(/-/g, '/');
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const ICONS = {
    camera: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    stop: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    check: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    card: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>',
    ban: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>',
    undo: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>',
    edit: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>'
  };

  // =========================================================
  // Navigation
  // =========================================================
  const TAB_META = {
    dashboard: ['Dashboard', 'Overview of Galapitiyagama Sanasa Samithiya New Year Discount Cards'],
    generate: ['A3 Card Print', 'Preview and print all 400 QR discount cards (20 cards per A3 board)'],
    issue: ['Issue Card', 'Scan a printed card QR and assign it to a Member or Customer'],
    scan: ['Scan & Verify', 'Scan a returned or presented card to view holder details'],
    registry: ['Card Registry', 'Search, filter, and export all discount card records'],
    settings: ['Backup & Settings', 'Configure validity date and backup your card database']
  };

  window.switchTab = function (tabId) {
    stopAllCameras();
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'tab-' + tabId);
    });
    const meta = TAB_META[tabId] || ['', ''];
    document.getElementById('page-title').textContent = meta[0];
    document.getElementById('page-subtitle').textContent = meta[1];

    if (tabId === 'dashboard') renderDashboard();
    if (tabId === 'generate') renderGenerateTab();
    if (tabId === 'issue') renderIssueTab();
    if (tabId === 'scan') {
      setTimeout(() => {
        const inp = document.getElementById('verify-card-input');
        if (inp) inp.focus();
      }, 50);
    }
    if (tabId === 'registry') renderRegistry();
    if (tabId === 'settings') renderSettings();
  };

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // =========================================================
  // Dashboard
  // =========================================================
  function renderDashboard() {
    const total = state.cards.length;
    const issued = state.cards.filter((c) => c.status === 'issued').length;
    const available = state.cards.filter((c) => c.status === 'available').length;
    const returned = state.cards.filter((c) => c.status === 'returned').length;

    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-issued').textContent = issued;
    document.getElementById('stat-available').textContent = available;
    document.getElementById('stat-returned').textContent = returned;

    const expText = formatExpiryDisplay(state.settings.expiryDate);
    document.getElementById('sidebar-expiry').textContent = expText;
    document.querySelectorAll('.expiry-text').forEach((el) => (el.textContent = expText));

    const tbody = document.getElementById('recent-activity-body');
    const recent = [...state.cards]
      .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
      .slice(0, 8);

    if (recent.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="5" class="empty-cell">No cards generated yet. Go to "Generate &amp; A3 Print" to create your first batch of 20 cards.</td></tr>';
      return;
    }

    tbody.innerHTML = recent
      .map(
        (c) => `
      <tr>
        <td><code>${escapeHtml(c.id)}</code></td>
        <td>${escapeHtml(c.holderName || '—')}</td>
        <td>${escapeHtml(c.holderType || '—')}</td>
        <td><span class="badge badge-${c.status}">${c.status}</span></td>
        <td>${new Date(c.updatedAt || c.createdAt).toLocaleString()}</td>
      </tr>`
      )
      .join('');
  }

  // =========================================================
  // A3 Print
  // =========================================================

  function getSheets(cardsList) {
    const list = cardsList || state.cards;
    const sheets = [];
    for (let i = 0; i < list.length; i += CARDS_PER_SHEET) {
      sheets.push(list.slice(i, i + CARDS_PER_SHEET));
    }
    return sheets;
  }

  function getSelectedSheets() {
    const val = document.getElementById('print-sheet-select').value;
    if (!val || val === '-1') return [];
    if (val === 'all') return getSheets(state.cards);
    if (val.startsWith('batch:')) {
      const batchName = val.slice(6);
      const batchCards = state.cards.filter((c) => (c.batch || '') === batchName);
      return getSheets(batchCards);
    }
    if (val.startsWith('sheet:')) {
      const idx = parseInt(val.slice(6), 10);
      const allSheets = getSheets(state.cards);
      return allSheets[idx] ? [allSheets[idx]] : [];
    }
    return [];
  }

  function renderGenerateTab(selectLastBatch) {
    const select = document.getElementById('print-sheet-select');
    const sheets = getSheets(state.cards);

    if (sheets.length === 0) {
      select.innerHTML = '<option value="-1">No cards generated yet</option>';
      document.getElementById('a3-preview-container').innerHTML =
        '<div style="padding:40px;color:#334155;font-weight:600;">Generate a batch of 20 cards above to preview the A3 print layout.</div>';
      return;
    }

    const prevVal = select.value;
    const batches = [];
    const seenBatches = new Set();
    state.cards.forEach((c) => {
      const b = c.batch || 'Default';
      if (!seenBatches.has(b)) {
        seenBatches.add(b);
        batches.push(b);
      }
    });

    let optionsHtml = `<option value="all">All Sheets (${sheets.length} A3 sheets, ${state.cards.length} cards)</option>`;
    if (batches.length > 1) {
      optionsHtml += '<optgroup label="Print Entire Batch (Save as PDF)">';
      batches.forEach((b) => {
        const bCards = state.cards.filter((c) => (c.batch || 'Default') === b);
        const bSheets = Math.ceil(bCards.length / CARDS_PER_SHEET);
        optionsHtml += `<option value="batch:${escapeHtml(b)}">Batch: ${escapeHtml(b)} (${bSheets} A3 sheets, ${bCards.length} cards)</option>`;
      });
      optionsHtml += '</optgroup>';
    }

    optionsHtml += '<optgroup label="Individual A3 Sheets">';
    optionsHtml += sheets
      .map((sheet, idx) => {
        const first = sheet[0].id;
        const last = sheet[sheet.length - 1].id;
        return `<option value="sheet:${idx}">A3 Sheet ${idx + 1} (${first} → ${last}, ${sheet.length} cards)</option>`;
      })
      .join('');
    optionsHtml += '</optgroup>';

    select.innerHTML = optionsHtml;

    if (selectLastBatch && batches.length > 1) {
      select.value = 'batch:' + batches[batches.length - 1];
    } else if (selectLastBatch) {
      select.value = 'all';
    } else if (prevVal && [...select.options].some((o) => o.value === prevVal)) {
      select.value = prevVal;
    } else {
      select.value = 'all';
    }

    renderA3Preview();
  }

  document.getElementById('print-sheet-select').addEventListener('change', renderA3Preview);
  document.getElementById('chk-mirror-back').addEventListener('change', renderA3Preview);
  document.getElementById('chk-cut-marks').addEventListener('change', renderA3Preview);

  window.togglePreviewSide = function (side) {
    previewSide = side;
    document.getElementById('preview-btn-front').classList.toggle('active', side === 'front');
    document.getElementById('preview-btn-back').classList.toggle('active', side === 'back');
    renderA3Preview();
  };

  function buildCardFrontHtml(card) {
    return `
      <div class="card-slot">
        <div class="dc-front">
          <img class="dc-front-img" src="assets/card-front.jpg" alt="Discount Card Front (${escapeHtml(card.id)})" />
        </div>
      </div>
    `;
  }

  function buildCardBackHtml(card) {
    const exp = formatExpiryDisplay(state.settings.expiryDate);
    const qrSvg = window.OfflineQR.toSvg(card.id, 120);
    return `
      <div class="card-slot">
        <div class="dc-back">
          <div class="dc-mag-stripe">
            <span>GALAPITIYAGAMA SANASA BANK</span>
            <span>VALID THRU: ${exp}</span>
          </div>
          <div class="dc-back-body">
            <div class="dc-back-info">
              <h4>Scan QR to Verify Holder</h4>
              <div class="dc-back-terms">
                Valid <strong>ONLY</strong> at:<br/>
                • <strong>For Shoes:</strong> Lakwijaya Super - Hewenpelessa, Nikaweratiya<br/>
                • <strong>Stationery &amp; School Supplies:</strong> LOL Book Store - Townhall, Nikaweratiya<br/>
                Valid until <strong>${exp}</strong>. Non-transferable.
              </div>
              <div class="dc-back-serial">${escapeHtml(card.id)}</div>
            </div>
            <div class="dc-qr-box">${qrSvg}</div>
          </div>
          <div class="dc-back-footer">
            <span>Galapitiyagama Sanasa Co-operative Society</span>
            <span>Discount shop: collect &amp; return card to bank</span>
          </div>
        </div>
      </div>
    `;
  }

  function buildA3SheetHtml(cards, side, mirrorBack, showCutMarks) {
    // Pad to 20 slots so mirroring aligns accurately on A3 4x5 grid
    const slots = new Array(CARDS_PER_SHEET).fill(null);
    cards.forEach((c, i) => {
      if (i < CARDS_PER_SHEET) slots[i] = c;
    });

    let orderedSlots = slots;
    if (side === 'back' && mirrorBack) {
      orderedSlots = [];
      for (let row = 0; row < 5; row++) {
        const rowSlice = slots.slice(row * 4, row * 4 + 4).reverse();
        orderedSlots.push(...rowSlice);
      }
    }

    const slotsHtml = orderedSlots
      .map((card) => {
        if (!card) return '<div class="card-slot empty-slot"></div>';
        return side === 'front' ? buildCardFrontHtml(card) : buildCardBackHtml(card);
      })
      .join('');

    const cutClass = showCutMarks ? ' with-cut-marks' : '';
    return `<div class="a3-sheet${cutClass}">${slotsHtml}</div>`;
  }

  function renderA3Preview() {
    const selectedSheets = getSelectedSheets();
    const container = document.getElementById('a3-preview-container');
    if (!selectedSheets || selectedSheets.length === 0) {
      container.innerHTML = '';
      return;
    }
    const mirror = document.getElementById('chk-mirror-back').checked;
    const cutMarks = document.getElementById('chk-cut-marks').checked;
    const note =
      selectedSheets.length > 1
        ? `<div style="width:100%;text-align:center;margin-bottom:10px;font-size:13px;font-weight:600;color:#0f172a;">Previewing Sheet 1 of ${selectedSheets.length} — all ${selectedSheets.length} A3 sheets (${selectedSheets.reduce((s, sh) => s + sh.length, 0)} cards) will be included when printing or saving as PDF.</div>`
        : '';
    container.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;">${note}${buildA3SheetHtml(selectedSheets[0], previewSide, mirror, cutMarks)}</div>`;
  }

  window.printSheet = function (mode) {
    const selectedSheets = getSelectedSheets();
    if (!selectedSheets || selectedSheets.length === 0) {
      showToast('Generate cards first before printing.');
      return;
    }
    const mirror = document.getElementById('chk-mirror-back').checked;
    const cutMarks = document.getElementById('chk-cut-marks').checked;
    const printArea = document.getElementById('print-area');

    let html = '';
    selectedSheets.forEach((sheetCards) => {
      if (mode === 'front' || mode === 'both') {
        html += buildA3SheetHtml(sheetCards, 'front', mirror, cutMarks);
      }
      if (mode === 'back' || mode === 'both') {
        html += buildA3SheetHtml(sheetCards, 'back', mirror, cutMarks);
      }
    });
    printArea.innerHTML = html;
    document.getElementById('toast').classList.add('hidden');
    setTimeout(() => window.print(), 100);
  };

  // =========================================================
  // Camera & Image QR Scanning (Native BarcodeDetector + Fallback)
  // =========================================================
  function stopAllCameras() {
    ['issue', 'verify'].forEach((mode) => {
      if (activeCameras[mode]) {
        clearInterval(activeCameras[mode].timer);
        activeCameras[mode].stream.getTracks().forEach((t) => t.stop());
        activeCameras[mode] = null;
      }
      const view = document.getElementById(mode + '-scanner-view');
      const btn = document.getElementById('btn-' + mode + '-cam');
      if (view) view.classList.add('hidden');
      if (btn) btn.innerHTML = ICONS.camera + ' Start Camera Scan';
    });
  }

  async function ensureQrDecoder() {
    if ('BarcodeDetector' in window) {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      return async (source) => {
        const codes = await detector.detect(source);
        return codes.length > 0 ? codes[0].rawValue : null;
      };
    }

    if (!window.jsQR) {
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
        s.onload = resolve;
        s.onerror = () => reject(new Error('QR scanner library failed to load'));
        document.head.appendChild(s);
      });
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return async (source) => {
      const w = source.videoWidth || source.width;
      const h = source.videoHeight || source.height;
      if (!w || !h) return null;
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(source, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const code = window.jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
      return code ? code.data : null;
    };
  }

  window.toggleCamera = async function (mode) {
    if (activeCameras[mode]) {
      stopAllCameras();
      return;
    }
    stopAllCameras();

    let decodeFrame;
    try {
      decodeFrame = await ensureQrDecoder();
    } catch (e) {
      showToast('Camera QR decoder unavailable offline. Use Chrome/Edge, USB scanner, or manual Card ID.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } }
      });
      const video = document.getElementById(mode + '-video');
      const view = document.getElementById(mode + '-scanner-view');
      const btn = document.getElementById('btn-' + mode + '-cam');

      video.srcObject = stream;
      view.classList.remove('hidden');
      btn.innerHTML = ICONS.stop + ' Stop Camera';

      const timer = setInterval(async () => {
        if (video.readyState < 2) return;
        try {
          const val = await decodeFrame(video);
          if (val) {
            const scannedValue = val.trim();
            stopAllCameras();
            onQrScanned(mode, scannedValue);
          }
        } catch (_) {}
      }, 280);

      activeCameras[mode] = { stream, timer };
    } catch (err) {
      showToast('Unable to access camera. Check browser camera permissions or use Image scan / manual ID.');
    }
  };

  window.scanImageFile = async function (input, mode) {
    const file = input.files && input.files[0];
    if (!file) return;
    input.value = '';

    try {
      const decodeFrame = await ensureQrDecoder();
      const bitmap = await createImageBitmap(file);
      const val = await decodeFrame(bitmap);
      if (val) {
        onQrScanned(mode, val.trim());
      } else {
        showToast('No QR code found in the selected image.');
      }
    } catch (err) {
      showToast('Could not read QR code from image.');
    }
  };

  function onQrScanned(mode, value) {
    showToast('Scanned QR: ' + value);
    if (mode === 'issue') {
      document.getElementById('issue-card-id').value = value;
      lookupCardForIssue();
    } else {
      document.getElementById('verify-card-input').value = value;
      verifyCardById(value);
    }
  }

  // =========================================================
  // Issue Card
  // =========================================================
  function renderIssueTab() {
    const select = document.getElementById('issue-available-select');
    const available = state.cards.filter((c) => c.status === 'available');
    select.innerHTML =
      '<option value="">-- Select available card (' + available.length + ' in stock) --</option>' +
      available.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.id)} (${escapeHtml(c.batch)})</option>`).join('');
  }

  window.selectAvailableCard = function (val) {
    if (!val) return;
    document.getElementById('issue-card-id').value = val;
    lookupCardForIssue();
  };

  window.lookupCardForIssue = function () {
    const id = document.getElementById('issue-card-id').value.trim();
    const banner = document.getElementById('issue-card-status-box');
    if (!id) {
      banner.classList.add('hidden');
      return null;
    }
    const card = state.cards.find((c) => c.id.toLowerCase() === id.toLowerCase());
    banner.classList.remove('hidden', 'ok', 'warn', 'err');

    if (!card) {
      banner.classList.add('err');
      banner.textContent = `Card "${id}" was not found in the generated registry.`;
      return null;
    }
    if (card.status === 'available') {
      banner.classList.add('ok');
      banner.textContent = `Card "${card.id}" is AVAILABLE and ready to be issued.`;
    } else if (card.status === 'issued') {
      banner.classList.add('warn');
      banner.textContent = `Card "${card.id}" is already ISSUED to ${card.holderName}. Submitting will update holder details.`;
      document.getElementById('holder-name').value = card.holderName || '';
      document.getElementById('holder-type').value = card.holderType || 'Member';
      document.getElementById('holder-account').value = card.accountNo || '';
      document.getElementById('holder-phone').value = card.phone || '';
      document.getElementById('holder-nic').value = card.nic || '';
      document.getElementById('holder-notes').value = card.notes || '';
    } else {
      banner.classList.add('err');
      banner.textContent = `Card "${card.id}" has status: ${card.status.toUpperCase()}.`;
    }
    return card;
  };

  window.handleIssueSubmit = function (e) {
    e.preventDefault();
    const id = document.getElementById('issue-card-id').value.trim();
    const card = state.cards.find((c) => c.id.toLowerCase() === id.toLowerCase());
    if (!card) {
      showToast('Please enter or scan a valid generated Card ID.');
      return;
    }

    const now = new Date().toISOString();
    card.status = 'issued';
    card.holderName = document.getElementById('holder-name').value.trim();
    card.holderType = document.getElementById('holder-type').value;
    card.accountNo = document.getElementById('holder-account').value.trim();
    card.phone = document.getElementById('holder-phone').value.trim();
    card.nic = document.getElementById('holder-nic').value.trim();
    card.notes = document.getElementById('holder-notes').value.trim();
    card.issuedAt = card.issuedAt || now;
    card.issuedBy = currentUser || card.issuedBy || '';
    card.updatedAt = now;

    saveState();
    pushCardsToCloud([card]);
    showToast(`Card ${card.id} issued to ${card.holderName}!`);
    document.getElementById('issue-form').reset();
    document.getElementById('issue-card-id').value = '';
    document.getElementById('issue-card-status-box').classList.add('hidden');
    renderIssueTab();
    renderDashboard();
  };

  // =========================================================
  // Scan & Verify / Return
  // =========================================================
  window.verifyCardById = function (rawId, skipAutoRedeem) {
    const id = (rawId || '').trim();
    const container = document.getElementById('verify-result-container');
    const inputEl = document.getElementById('verify-card-input');
    if (!id) return;

    const card = state.cards.find((c) => c.id.toLowerCase() === id.toLowerCase());
    if (!card) {
      container.innerHTML = `
        <div class="status-banner err">
          <strong>Unknown Card:</strong> No card with ID <code>${escapeHtml(id)}</code> exists in the system.
        </div>`;
      if (inputEl) {
        inputEl.select();
        inputEl.focus();
      }
      return;
    }

    const autoRedeemEl = document.getElementById('chk-auto-redeem');
    const autoRedeem = autoRedeemEl && autoRedeemEl.checked && !skipAutoRedeem;
    let justAutoRedeemed = false;

    if (autoRedeem && card.status === 'issued') {
      const now = new Date().toISOString();
      card.status = 'returned';
      card.returnedAt = now;
      card.returnedBy = currentUser || '';
      card.updatedAt = now;
      saveState();
      pushCardsToCloud([card]);
      renderDashboard();
      justAutoRedeemed = true;
      showToast(`Redeemed! ${card.id} (${card.holderName || 'Holder'}) marked as Returned.`);
    }

    const expIso = normalizeIsoDate(state.settings.expiryDate);
    const expDate = new Date(expIso + 'T23:59:59');
    const isExpired = new Date() > expDate;
    const expDisplay = formatExpiryDisplay(expIso);

    let statusBanner = '';
    if (justAutoRedeemed) {
      statusBanner = `<div class="status-banner ok"><strong>REDEEMED ON SCAN:</strong> Card belonging to <strong>${escapeHtml(card.holderName || 'Member/Customer')}</strong> has been marked as Returned / Redeemed.</div>`;
    } else if (card.status === 'available') {
      statusBanner = '<div class="status-banner warn">This card has NOT been issued to anyone yet (Available in stock).</div>';
    } else if (card.status === 'issued') {
      statusBanner = isExpired
        ? `<div class="status-banner err">Card is EXPIRED (Valid until ${expDisplay}).</div>`
        : `<div class="status-banner ok">VALID ACTIVE CARD — Valid until ${expDisplay}.</div>`;
    } else if (card.status === 'returned') {
      statusBanner = `<div class="status-banner warn">Card was already RETURNED / REDEEMED on ${new Date(card.returnedAt).toLocaleString()}.</div>`;
    } else {
      statusBanner = '<div class="status-banner err">This card is VOID / CANCELLED.</div>';
    }

    container.innerHTML = `
      <div class="verify-card-detail">
        ${statusBanner}
        <div class="detail-grid">
          <div class="detail-item"><span>Card ID</span><strong>${escapeHtml(card.id)}</strong></div>
          <div class="detail-item"><span>Status</span><span class="badge badge-${card.status}">${card.status}</span></div>
          <div class="detail-item"><span>Holder Name</span><strong>${escapeHtml(card.holderName || 'Not Assigned')}</strong></div>
          <div class="detail-item"><span>Category</span><strong>${escapeHtml(card.holderType || '—')}</strong></div>
          <div class="detail-item"><span>Member / Acc No</span><strong>${escapeHtml(card.accountNo || '—')}</strong></div>
          <div class="detail-item"><span>Phone</span><strong>${escapeHtml(card.phone || '—')}</strong></div>
          <div class="detail-item"><span>NIC</span><strong>${escapeHtml(card.nic || '—')}</strong></div>
          <div class="detail-item"><span>Issued Date</span><strong>${card.issuedAt ? new Date(card.issuedAt).toLocaleDateString() : '—'}</strong></div>
        </div>
        ${card.notes ? `<div class="muted"><strong>Notes:</strong> ${escapeHtml(card.notes)}</div>` : ''}
        <div class="scanner-actions">
          ${
            card.status === 'issued'
              ? `<button class="btn btn-success" onclick="updateCardStatus('${escapeHtml(card.id)}', 'returned')">${ICONS.check} Mark as Returned / Redeemed</button>`
              : ''
          }
          ${
            card.status === 'returned'
              ? `<button class="btn btn-secondary" onclick="updateCardStatus('${escapeHtml(card.id)}', 'issued')">${ICONS.undo} Undo (Restore to Issued)</button>`
              : ''
          }
          ${
            card.status === 'available'
              ? `<button class="btn btn-primary" onclick="jumpToIssue('${escapeHtml(card.id)}')">${ICONS.card} Issue This Card Now</button>`
              : ''
          }
          ${
            card.status !== 'available'
              ? `<button class="btn btn-secondary" onclick="openEditCardModal('${escapeHtml(card.id)}')">${ICONS.edit} Edit Details</button>`
              : ''
          }
          ${
            card.status !== 'void'
              ? `<button class="btn btn-danger" onclick="updateCardStatus('${escapeHtml(card.id)}', 'void')">${ICONS.ban} Mark Void</button>`
              : `<button class="btn btn-secondary" onclick="updateCardStatus('${escapeHtml(card.id)}', 'issued')">${ICONS.undo} Restore to Issued</button>`
          }
        </div>
      </div>
    `;

    if (inputEl) {
      inputEl.value = '';
      inputEl.focus();
    }
  };

  window.updateCardStatus = function (id, newStatus) {
    const card = state.cards.find((c) => c.id === id);
    if (!card) return;
    const now = new Date().toISOString();
    card.status = newStatus;
    card.updatedAt = now;
    if (newStatus === 'returned') {
      card.returnedAt = now;
      card.returnedBy = currentUser || '';
    }
    saveState();
    pushCardsToCloud([card]);
    showToast(`Card ${id} marked as ${newStatus.toUpperCase()}.`);
    verifyCardById(id, true);
    renderDashboard();
  };

  window.jumpToIssue = function (id) {
    switchTab('issue');
    document.getElementById('issue-card-id').value = id;
    lookupCardForIssue();
  };

  // =========================================================
  // Registry, A4 Report & Export
  // =========================================================
  function getFilteredRegistryCards() {
    const q = (document.getElementById('reg-search').value || '').trim().toLowerCase();
    const filter = document.getElementById('reg-status-filter').value;
    return state.cards.filter((c) => {
      if (filter !== 'all' && c.status !== filter) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        (c.holderName || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.accountNo || '').toLowerCase().includes(q)
      );
    });
  }

  window.renderRegistry = function () {
    const tbody = document.getElementById('registry-table-body');
    const rows = getFilteredRegistryCards();

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No matching cards found.</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map(
        (c) => `
      <tr>
        <td><code>${escapeHtml(c.id)}</code></td>
        <td>${escapeHtml(c.batch || '—')}</td>
        <td><span class="badge badge-${c.status}">${c.status}</span></td>
        <td><strong>${escapeHtml(c.holderName || '—')}</strong></td>
        <td>${escapeHtml(c.holderType || '—')} ${c.accountNo ? '(' + escapeHtml(c.accountNo) + ')' : ''}</td>
        <td>${escapeHtml(c.phone || '—')}</td>
        <td>${c.issuedAt ? new Date(c.issuedAt).toLocaleDateString() : '—'}</td>
        <td>
          <div class="table-actions">
            <button class="btn btn-sm btn-secondary" onclick="quickVerify('${escapeHtml(c.id)}')">View</button>
            ${
              c.status !== 'available'
                ? `<button class="btn btn-sm btn-primary" onclick="openEditCardModal('${escapeHtml(c.id)}')">Edit</button>`
                : ''
            }
          </div>
        </td>
      </tr>`
      )
      .join('');
  };

  window.printRegistryReport = function () {
    const rows = getFilteredRegistryCards();
    if (rows.length === 0) {
      showToast('No matching cards to print in the report.');
      return;
    }

    const filter = document.getElementById('reg-status-filter').value;
    const searchQ = (document.getElementById('reg-search').value || '').trim();
    const titles = {
      all: 'ALL DISCOUNT CARDS REGISTRY REPORT',
      issued: 'ISSUED DISCOUNT CARDS REPORT',
      returned: 'RETURNED / REDEEMED DISCOUNT CARDS REPORT',
      available: 'AVAILABLE (UNISSUED) DISCOUNT CARDS REPORT',
      void: 'VOID / CANCELLED DISCOUNT CARDS REPORT'
    };
    const reportTitle = titles[filter] || titles.all;
    const printedOn = new Date().toLocaleString();

    const tableRows = rows
      .map(
        (c, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(c.id)}</td>
        <td>${escapeHtml(c.holderName || '—')}</td>
        <td>${escapeHtml(c.holderType || '—')}${c.accountNo ? ' (' + escapeHtml(c.accountNo) + ')' : ''}</td>
        <td>${escapeHtml(c.phone || '—')}</td>
        <td>${escapeHtml(c.status.toUpperCase())}</td>
        <td>${c.issuedAt ? new Date(c.issuedAt).toLocaleDateString() : '—'}</td>
        <td>${c.returnedAt ? new Date(c.returnedAt).toLocaleDateString() : '—'}</td>
      </tr>`
      )
      .join('');

    document.getElementById('print-area').innerHTML = `
      <div class="a4-report">
        <div class="a4-report-header">
          <h1>GALAPITIYAGAMA SANASA BANK</h1>
          <h2>${reportTitle}</h2>
        </div>
        <div class="a4-report-meta">
          <span><strong>Filter:</strong> ${escapeHtml(filter.toUpperCase())}${searchQ ? ' | Search: "' + escapeHtml(searchQ) + '"' : ''}</span>
          <span><strong>Total Records:</strong> ${rows.length}</span>
          <span><strong>Printed:</strong> ${escapeHtml(printedOn)}</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Card ID</th>
              <th>Holder Name</th>
              <th>Type / Acc No</th>
              <th>Phone</th>
              <th>Status</th>
              <th>Issued Date</th>
              <th>Returned Date</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>
        <div class="a4-report-footer">
          <span>Prepared By: __________________________</span>
          <span>Checked By: __________________________</span>
        </div>
      </div>
    `;

    document.getElementById('toast').classList.add('hidden');
    setTimeout(() => window.print(), 100);
  };

  window.quickVerify = function (id) {
    switchTab('scan');
    document.getElementById('verify-card-input').value = id;
    verifyCardById(id);
  };

  window.openEditCardModal = function (id) {
    const card = state.cards.find((c) => c.id === id);
    if (!card) return;

    document.getElementById('edit-card-id').value = card.id;
    document.getElementById('edit-card-id-label').textContent = card.id;

    const statusBadge = document.getElementById('edit-card-status-badge');
    statusBadge.className = `badge badge-${card.status}`;
    statusBadge.textContent = card.status;

    document.getElementById('edit-holder-name').value = card.holderName || '';
    document.getElementById('edit-holder-type').value = card.holderType || 'Member';
    document.getElementById('edit-holder-account').value = card.accountNo || '';
    document.getElementById('edit-holder-phone').value = card.phone || '';
    document.getElementById('edit-holder-nic').value = card.nic || '';
    document.getElementById('edit-holder-notes').value = card.notes || '';

    document.getElementById('edit-card-modal').classList.remove('hidden');
    setTimeout(() => document.getElementById('edit-holder-name').focus(), 20);
  };

  window.closeEditCardModal = function () {
    document.getElementById('edit-card-modal').classList.add('hidden');
  };

  window.saveCardEdit = function (e) {
    e.preventDefault();
    const id = document.getElementById('edit-card-id').value;
    const card = state.cards.find((c) => c.id === id);
    if (!card) return;

    const holderName = document.getElementById('edit-holder-name').value.trim();
    if (!holderName) {
      showToast('Holder name cannot be empty.');
      return;
    }

    card.holderName = holderName;
    card.holderType = document.getElementById('edit-holder-type').value;
    card.accountNo = document.getElementById('edit-holder-account').value.trim();
    card.phone = document.getElementById('edit-holder-phone').value.trim();
    card.nic = document.getElementById('edit-holder-nic').value.trim();
    card.notes = document.getElementById('edit-holder-notes').value.trim();
    card.updatedAt = new Date().toISOString();

    saveState();
    pushCardsToCloud([card]);
    closeEditCardModal();
    renderRegistry();
    renderDashboard();

    const scanTabActive = document.getElementById('tab-scan').classList.contains('active');
    if (scanTabActive) {
      verifyCardById(card.id, true);
    }

    showToast(`Updated details for ${card.id} (${card.holderName}).`);
  };

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modal = document.getElementById('edit-card-modal');
      if (modal && !modal.classList.contains('hidden')) {
        closeEditCardModal();
      }
    }
  });

  window.exportCSV = function () {
    if (state.cards.length === 0) {
      showToast('No cards to export.');
      return;
    }
    const headers = ['Card ID', 'Batch', 'Status', 'Holder Name', 'Type', 'Account No', 'Phone', 'NIC', 'Issued At', 'Returned At', 'Notes'];
    const lines = [headers.join(',')];
    state.cards.forEach((c) => {
      const vals = [c.id, c.batch, c.status, c.holderName, c.holderType, c.accountNo, c.phone, c.nic, c.issuedAt || '', c.returnedAt || '', c.notes || ''];
      lines.push(vals.map((v) => '"' + String(v || '').replace(/"/g, '""') + '"').join(','));
    });

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, 'sanasa-discount-cards.csv');
  };

  // =========================================================
  // Settings & Backup
  // =========================================================
  function renderSettings() {
    document.getElementById('set-org-name').value = state.settings.orgName;
    document.getElementById('set-expiry-date').value = normalizeIsoDate(state.settings.expiryDate);
    document.getElementById('set-card-title').value = state.settings.cardTitle;
    const syncEl = document.getElementById('set-sync-url');
    if (syncEl) syncEl.value = syncUrl || '';
  }

  window.saveSettings = function (e) {
    e.preventDefault();
    state.settings.orgName = document.getElementById('set-org-name').value.trim() || 'Galapitiyagama Sanasa Samithiya';
    state.settings.expiryDate = document.getElementById('set-expiry-date').value || '2027-01-31';
    state.settings.cardTitle = document.getElementById('set-card-title').value.trim() || 'New Year Discount Card';
    saveState();
    if (syncUrl) {
      fetch(syncUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'saveSettings', settings: state.settings, nextSeq: state.nextSeq })
      }).catch(() => {});
    }
    renderDashboard();
    showToast('Settings saved!');
  };

  window.exportJSON = function () {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    downloadBlob(blob, 'sanasa-cards-backup-' + new Date().toISOString().slice(0, 10) + '.json');
  };

  window.importJSON = function (input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const parsed = JSON.parse(reader.result);
        if (!Array.isArray(parsed.cards)) throw new Error('Invalid format');
        state = {
          settings: { ...defaultState().settings, ...(parsed.settings || {}) },
          nextSeq: parsed.nextSeq || parsed.cards.length + 1,
          cards: parsed.cards
        };
        saveState();
        renderDashboard();
        showToast(`Restored ${state.cards.length} cards from backup!`);
      } catch (err) {
        showToast('Invalid backup JSON file.');
      }
    };
    reader.readAsText(file);
    input.value = '';
  };

  window.clearAllData = function () {
    if (!confirm('Are you sure you want to delete ALL generated cards and holder records? Download a backup first!')) return;
    state = defaultState();
    saveState();
    renderDashboard();
    showToast('All data cleared.');
  };

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Initial auth & render
  applyAuthUI();
})();
