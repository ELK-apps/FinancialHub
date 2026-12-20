// FinancialHub loader TEST. Paste into a SPARE Google Sheet's Apps Script only (not your real sheet, not the template).
// It proves that a small loader can download engine code from GitHub, store it in the script, run it, update it and survive a bad update.
const FH_BASE = 'https://elk-apps.github.io/FinancialHub/tools/loader-test/';
const FH_CHUNK = 8000;   // a script property holds at most about 9 KB

let ENG_ = null;

// The editor works out which Google permissions a script needs by reading its code. Code that is only downloaded is invisible to it,
// so everything the engine may ever use is named here once (this function is never called).
function declareScopes_() {
  SpreadsheetApp.getActiveSpreadsheet();
  UrlFetchApp.fetch('https://example.com');
  ScriptApp.getProjectTriggers();
  LockService.getScriptLock();
  CacheService.getScriptCache();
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

// Turns downloaded text into an engine and refuses anything that is not a complete one.
function compile_(code) {
  const eng = (0, eval)(code);
  if (!eng || typeof eng.version !== 'string' || typeof eng.tick !== 'function' || typeof eng.selfTest !== 'function') throw new Error('engine is incomplete');
  return eng;
}

function install_(file) {
  const r = UrlFetchApp.fetch(FH_BASE + file + '?t=' + Date.now(), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('download failed (' + r.getResponseCode() + ')');
  const code = r.getContentText();
  if (code.length < 200 || code.length > 300000) throw new Error('unexpected size ' + code.length);
  const eng = compile_(code);                       // throws before anything is saved if the code is broken
  const cur = read_('CUR');
  if (cur) save_(cur.code, cur.ver, 'PREV');        // keep the working version as a fallback
  save_(code, eng.version, 'CUR');
  ENG_ = eng;
  return eng.version + ' (' + code.length + ' characters, ' + Math.ceil(code.length / FH_CHUNK) + ' stored pieces)';
}

function engine_() {
  if (ENG_) return ENG_;
  let cur = read_('CUR');
  if (!cur) { install_('engine-v1.js'); cur = read_('CUR'); }
  try { ENG_ = compile_(cur.code); }
  catch (e) {
    const prev = read_('PREV');
    if (!prev) throw e;
    ENG_ = compile_(prev.code);
  }
  return ENG_;
}

/* ---- Steps you run from the editor (pick the function, press Run) ---- */
function step1_testEngine() {
  const e = engine_();
  Logger.log('Running engine: ' + e.version);
  Logger.log(e.selfTest().join('\n'));
}
function step2_updateToV2() {
  Logger.log('Installed ' + install_('engine-v2.js'));
  Logger.log(engine_().selfTest().join('\n'));
}
function step3_tryBrokenUpdate() {
  const before = engine_().version;
  ['engine-bad.js', 'engine-nofn.js'].forEach(function (f) {
    try { install_(f); Logger.log('FAIL: ' + f + ' was accepted'); }
    catch (e) { Logger.log('OK: ' + f + ' was refused (' + e.message + ')'); }
  });
  ENG_ = null;
  Logger.log('Still running: ' + engine_().version + (engine_().version === before ? '   OK' : '   FAIL, it changed'));
}
function step4_startTimer() {
  stopTimer();
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(1).create();
  Logger.log('Timer on. Wait 2 minutes, then look at the "Loader test" tab in the sheet.');
}
function step5_updateWhileTimerRuns() { Logger.log('Installed ' + install_('engine-v1.js') + ' (going back to v1; the timer should now log v1)'); }
function stopTimer() { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'tick') ScriptApp.deleteTrigger(t); }); }
function reset_all() { clear_('CUR'); clear_('PREV'); stopTimer(); Logger.log('Cleared'); }

/* ---- Entry points the engine is called through ---- */
function tick() { engine_().tick(); }
function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, engine: engine_().version })).setMimeType(ContentService.MimeType.JSON);
}
