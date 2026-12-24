/**
 * FinancialHub loader. Paste this into your sheet's Apps Script ONCE (replace everything in Code.gs, and delete any other files).
 * It stays the same for good. The real program (the "engine") is downloaded from the FinancialHub project, kept inside this script,
 * and replaced only when you tap Update in the app (Settings). Nothing else needs pasting.
 *
 * @OnlyCurrentDoc
 * (Limits the Google Sheets permission to this one spreadsheet instead of all of your spreadsheets.)
 */
const FRONTEND_URL = 'https://elk-apps.github.io/FinancialHub/';   // where the engine is published
const LOADER_VERSION = '1';
const FH_CHUNK = 8000;   // a script property holds at most about 9 KB, so the engine is stored in pieces

let ENG_ = null;

// Google works out which permissions a script needs by reading its code. The engine is downloaded, so the editor cannot see
// what it uses: every service it may use is named here (this function is never run). Keep in step with the engine.
function declareScopes_() {
  SpreadsheetApp.getActiveSpreadsheet(); SpreadsheetApp.getUi();
  UrlFetchApp.fetch('https://example.com');
  ScriptApp.getProjectTriggers(); ScriptApp.newTrigger('x'); ScriptApp.deleteTrigger(null); ScriptApp.getService();
  GmailApp.search('x'); GmailApp.getUserLabelByName('x'); GmailApp.createLabel('x');
  CalendarApp.getDefaultCalendar();
  MailApp.sendEmail('x', 'x', 'x');
  Session.getEffectiveUser();
}

function props_() { return PropertiesService.getScriptProperties(); }

function save_(code, ver, slot) {
  clear_(slot);
  const n = Math.ceil(code.length / FH_CHUNK), o = {};
  for (let i = 0; i < n; i++) o['FHE_' + slot + '_' + i] = code.slice(i * FH_CHUNK, (i + 1) * FH_CHUNK);
  o['FHE_' + slot + '_N'] = String(n);
  o['FHE_' + slot + '_VER'] = ver;
  props_().setProperties(o, false);
}
function read_(slot) {
  const p = props_(), n = Number(p.getProperty('FHE_' + slot + '_N') || 0);
  if (!n) return null;
  let s = '';
  for (let i = 0; i < n; i++) { const c = p.getProperty('FHE_' + slot + '_' + i); if (c === null) return null; s += c; }
  return { code: s, ver: p.getProperty('FHE_' + slot + '_VER') };
}
function clear_(slot) {
  const p = props_(), n = Number(p.getProperty('FHE_' + slot + '_N') || 0);
  for (let i = 0; i < n; i++) p.deleteProperty('FHE_' + slot + '_' + i);
  p.deleteProperty('FHE_' + slot + '_N'); p.deleteProperty('FHE_' + slot + '_VER');
}

// Turns text into an engine, and refuses anything that is not a complete one.
function compile_(code) {
  const eng = (0, eval)(code);
  if (!eng || typeof eng.version !== 'string' || typeof eng.doGet !== 'function' || typeof eng.doPost !== 'function' ||
      typeof eng.importEmails !== 'function' || typeof eng.setup !== 'function') throw new Error('the update is incomplete');
  return eng;
}

function hex_(bytes) { return bytes.map(b => ('0' + (b < 0 ? b + 256 : b).toString(16)).slice(-2)).join(''); }

// Downloads the published engine, checks it matches its published fingerprint, test-loads it, and only then replaces the current one.
function install_() {
  const t = Date.now();
  const m = UrlFetchApp.fetch(FRONTEND_URL + 'backend/engine.json?t=' + t, { muteHttpExceptions: true });
  if (m.getResponseCode() !== 200) throw new Error('could not reach the update (' + m.getResponseCode() + ')');
  const meta = JSON.parse(m.getContentText());
  const r = UrlFetchApp.fetch(FRONTEND_URL + 'backend/engine.js?v=' + encodeURIComponent(meta.version) + '&t=' + t, { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('could not download the update (' + r.getResponseCode() + ')');
  const code = r.getContentText();
  if (code.length < 1000 || code.length > 400000) throw new Error('the update has an unexpected size');
  if (hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, code, Utilities.Charset.UTF_8)) !== meta.sha256)
    throw new Error('the download was incomplete, please try again in a minute');
  const eng = compile_(code);                                  // throws, and nothing is replaced, if the code is broken
  if (eng.version !== meta.version) throw new Error('version mismatch, please try again in a minute');
  const cur = read_('CUR');
  if (cur) save_(cur.code, cur.ver, 'PREV');                  // keep the working version as a fallback
  save_(code, eng.version, 'CUR');
  ENG_ = eng;
  return eng.version;
}

function engine_() {
  if (ENG_) return ENG_;
  let cur = read_('CUR');
  if (!cur) { install_(); cur = read_('CUR'); }
  try { ENG_ = compile_(cur.code); }
  catch (e) {
    const prev = read_('PREV');
    if (!prev) throw e;
    ENG_ = compile_(prev.code);                                // the stored copy is damaged: use the previous good one
  }
  return ENG_;
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// The two requests the app can make of the loader itself (everything else goes to the engine).
function loaderAction_(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (x) { return null; }
  if (!d || (d.action !== 'engineInfo' && d.action !== 'updateEngine')) return null;
  if (d.secret !== props_().getProperty('SECRET')) return null;   // the engine answers 'unauthorized'
  try {
    const cur = read_('CUR');
    if (d.action === 'engineInfo') return out_({ ok: true, loader: LOADER_VERSION, engine: cur ? cur.ver : '' });
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return out_({ ok: false, error: 'an update is already running' });
    try { const from = cur ? cur.ver : ''; return out_({ ok: true, from: from, to: install_() }); }
    finally { lock.releaseLock(); }
  } catch (err) { return out_({ ok: false, error: String(err.message || err) }); }
}

/* ---- Entry points. Google calls these by name; each hands over to the engine. ---- */
function doGet(e) { return engine_().doGet(e); }
function doPost(e) { return loaderAction_(e) || engine_().doPost(e); }
function setup() { return engine_().setup(); }
function importEmails() { return engine_().importEmails(); }
function checkStatements() { return engine_().checkStatements(); }
function checkCardNews() { return engine_().checkCardNews(); }
function owedReminders() { return engine_().owedReminders(); }
function setupFromMenu() { return engine_().setupFromMenu(); }
function showPhoneLinkAgain() { return engine_().showPhoneLinkAgain(); }

function onOpen() {
  SpreadsheetApp.getUi().createMenu('FinancialHub')
    .addItem('1. Set up (first time)', 'setupFromMenu')
    .addItem('2. Show my phone link again', 'showPhoneLinkAgain')
    .addItem('Update FinancialHub now', 'updateFromMenu')
    .addToUi();
}
function updateFromMenu() {
  let msg;
  try { const cur = read_('CUR'), before = cur ? cur.ver : 'none', now = install_(); msg = now === before ? 'Already up to date (version ' + now + ').' : 'Updated from ' + before + ' to ' + now + '.'; }
  catch (e) { msg = 'Could not update: ' + (e.message || e); }
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}
