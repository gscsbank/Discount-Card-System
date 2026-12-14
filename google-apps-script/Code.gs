/**
 * Galapitiyagama Sanasa Bank — New Year Discount Card System
 * Google Apps Script Backend (Google Sheets Live Sync)
 *
 * SETUP:
 * 1. Create a new Google Sheet (e.g. "Sanasa Discount Cards 2026").
 * 2. Open Extensions -> Apps Script.
 * 3. Delete any code in Code.gs and paste this entire file.
 * 4. Click Deploy -> New deployment -> Select type: Web app.
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Copy the Web App URL and paste it into the System's "Backup & Settings -> Live Sync URL"
 *    (or set DEFAULT_SYNC_URL in app.js before pushing to GitHub Pages).
 */

const CARDS_SHEET = 'Cards';
const SETTINGS_SHEET = 'Settings';
const CARD_HEADERS = [
  'id', 'batch', 'status', 'holderName', 'holderType',
  'accountNo', 'phone', 'nic', 'notes',
  'createdAt', 'updatedAt', 'issuedAt', 'returnedAt',
  'issuedBy', 'returnedBy'
];

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    }
  }
  return sheet;
}

function readCards(ss) {
  const sheet = getOrCreateSheet(ss, CARDS_SHEET, CARD_HEADERS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const data = sheet.getRange(2, 1, lastRow - 1, CARD_HEADERS.length).getValues();
  return data
    .filter((row) => row[0] !== '')
    .map((row) => {
      const obj = {};
      CARD_HEADERS.forEach((h, i) => {
        obj[h] = row[i] === '' ? (h === 'issuedAt' || h === 'returnedAt' ? null : '') : String(row[i]);
      });
      return obj;
    });
}

function readSettings(ss) {
  const sheet = getOrCreateSheet(ss, SETTINGS_SHEET, ['key', 'value']);
  const lastRow = sheet.getLastRow();
  const settings = {
    orgName: 'Galapitiyagama Sanasa Samithiya',
    cardTitle: 'New Year Discount Card',
    expiryDate: '2027-01-31',
    nextSeq: 1
  };
  if (lastRow < 2) return settings;
  const rows = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  rows.forEach(([k, v]) => {
    if (k === 'nextSeq') settings.nextSeq = Number(v) || 1;
    else if (k && v instanceof Date) {
      settings[k] = Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    else if (k) settings[k] = String(v);
  });
  return settings;
}

function writeSettings(ss, settingsObj) {
  const sheet = getOrCreateSheet(ss, SETTINGS_SHEET, ['key', 'value']);
  sheet.clearContents();
  const rows = [['key', 'value']];
  Object.keys(settingsObj).forEach((k) => {
    rows.push([k, settingsObj[k]]);
  });
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
}

function upsertCards(ss, incomingCards) {
  if (!Array.isArray(incomingCards) || incomingCards.length === 0) return;
  const sheet = getOrCreateSheet(ss, CARDS_SHEET, CARD_HEADERS);
  const lastRow = sheet.getLastRow();
  const existingMap = {};

  if (lastRow >= 2) {
    const existingIds = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    existingIds.forEach((r, idx) => {
      if (r[0]) existingMap[String(r[0])] = idx + 2;
    });
  }

  const rowsToAppend = [];
  incomingCards.forEach((card) => {
    const rowVals = CARD_HEADERS.map((h) => (card[h] === null || card[h] === undefined ? '' : card[h]));
    const rowNum = existingMap[String(card.id)];
    if (rowNum) {
      sheet.getRange(rowNum, 1, 1, CARD_HEADERS.length).setValues([rowVals]);
    } else {
      rowsToAppend.push(rowVals);
    }
  });

  if (rowsToAppend.length > 0) {
    const startRow = Math.max(2, sheet.getLastRow() + 1);
    sheet.getRange(startRow, 1, rowsToAppend.length, CARD_HEADERS.length).setValues(rowsToAppend);
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const cards = readCards(ss);
    const settings = readSettings(ss);
    return jsonResponse({
      ok: true,
      cards: cards,
      settings: {
        orgName: settings.orgName,
        cardTitle: settings.cardTitle,
        expiryDate: settings.expiryDate
      },
      nextSeq: Math.max(settings.nextSeq || 1, cards.length + 1)
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const payload = JSON.parse(e.postData.contents || '{}');
    const action = payload.action || 'upsertCards';

    if (action === 'upsertCards') {
      upsertCards(ss, payload.cards || []);
      if (payload.nextSeq) {
        const cur = readSettings(ss);
        cur.nextSeq = Math.max(cur.nextSeq || 1, Number(payload.nextSeq));
        writeSettings(ss, cur);
      }
    } else if (action === 'saveSettings') {
      const cur = readSettings(ss);
      const updated = Object.assign(cur, payload.settings || {});
      if (payload.nextSeq) updated.nextSeq = Number(payload.nextSeq);
      writeSettings(ss, updated);
    } else if (action === 'syncAll') {
      const sheet = getOrCreateSheet(ss, CARDS_SHEET, CARD_HEADERS);
      sheet.clearContents();
      sheet.getRange(1, 1, 1, CARD_HEADERS.length).setValues([CARD_HEADERS]);
      upsertCards(ss, payload.cards || []);
      const s = Object.assign({}, payload.settings || {}, { nextSeq: payload.nextSeq || 1 });
      writeSettings(ss, s);
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}
