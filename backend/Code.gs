/**
 * Auto expense tracker – backend (Google Apps Script, bound to a Google Sheet)
 * Run setup() once. Deploy as Web app: Execute as "Me", Access "Anyone".
 */
const TZ = 'Asia/Singapore';
const TX = 'Transactions';
const MC = 'Merchants';
const CATS = ['Food & Dining', 'Groceries', 'Transport', 'Shopping', 'Bills & Utilities',
  'Health', 'Entertainment', 'Subscriptions', 'Education', 'Travel', 'Personal Care', 'Transfers', 'Other'];

/* ---------- one-time setup ---------- */
// ---- Edit these two lines once if you host your own copy of the app ----
const FRONTEND_URL = 'https://elk-apps.github.io/FinancialHub/';   // the shared app everyone opens
const SHORTCUT_URL = 'https://www.icloud.com/shortcuts/0a401d05f0014a639e031e37ac6cd8f3';                                            // iCloud link to the shared "FinancialHub" shortcut
const BACKEND_VERSION = '2026.12.20.1';
const ST = 'Settings';
const IN = 'Incoming';

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const t = ss.getSheetByName(TX) || ss.insertSheet(TX);
  if (t.getLastRow() === 0) t.appendRow(['Date', 'Merchant', 'Amount', 'Category', 'Source', 'Note', 'Status', 'ID', 'My share', 'Paid back']);
  const m = ss.getSheetByName(MC) || ss.insertSheet(MC);
  if (m.getLastRow() === 0) m.appendRow(['Merchant key', 'Category']);
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('SECRET')) {
    p.setProperty('SECRET', Utilities.getUuid().replace(/-/g, ''));
    p.setProperty('LINK_OPEN_UNTIL', String(Date.now() + 48 * 3600000));   // first open of the web app shows the phone link
  }
  ScriptApp.getProjectTriggers().filter(x => x.getHandlerFunction() === 'importEmails')
    .forEach(x => ScriptApp.deleteTrigger(x));
  ScriptApp.newTrigger('importEmails').timeBased().everyHours(1).create();   // hourly, so alert emails are logged and tidied soon after they arrive
  if (!ss.getSheetByName(ST)) ss.insertSheet(ST).appendRow(['Key', 'Value (managed by the app)']);
  CalendarApp.getDefaultCalendar();   // asks for Calendar permission once (used for card due-date reminders)
  ScriptApp.getProjectTriggers().filter(x => x.getHandlerFunction() === 'owedReminders')
    .forEach(x => ScriptApp.deleteTrigger(x));
  ScriptApp.newTrigger('owedReminders').timeBased().everyDays(1).atHour(9).create();
  if (!ss.getSheetByName(IN)) ss.insertSheet(IN).appendRow(['Date', 'From', 'Amount', 'Source', 'Linked to (payment ID)', 'ID']);
  ScriptApp.getProjectTriggers().filter(x => x.getHandlerFunction() === 'checkCardNews')
    .forEach(x => ScriptApp.deleteTrigger(x));
  ScriptApp.newTrigger('checkCardNews').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(9).create();
  try { checkCardNews(); } catch (e) { Logger.log('News check: ' + e); }
  Logger.log('SECRET = ' + p.getProperty('SECRET'));
}

/* ---------- inbound: Apple Pay (Shortcut) + bank SMS/email text ---------- */
function doPost(e) {
  try {
    const raw = JSON.parse(e.postData.contents);
    const d = {};                                   // accept any capitalisation of field names
    Object.keys(raw).forEach(k => { d[String(k).toLowerCase().trim()] = raw[k]; });
    if (d.secret !== PropertiesService.getScriptProperties().getProperty('SECRET')) return out_({ error: 'unauthorized' });
    if (d.action) return out_(api_(d));                           // dashboard: edit / confirm / delete / month
    if (d.text) return out_(handleText_(d.text, 'SMS'));          // raw bank SMS
    const amt = parseAmount_(d.amount);                            // Apple Pay Transaction automation
    if (!amt) {
      const ss = SpreadsheetApp.getActiveSpreadsheet();           // keep what was sent so it can be fixed
      (ss.getSheetByName('Unparsed') || ss.insertSheet('Unparsed')).appendRow([new Date(), 'Apple Pay post: ' + JSON.stringify(raw).slice(0, 400)]);
      return out_({ error: 'bad amount' });
    }
    const source = d.card ? 'Apple Pay: ' + d.card : (d.source || 'Apple Pay');
    const r = addTransaction_(String(d.merchant || d.name || 'Unknown'), amt, source, new Date(), d.note || '', d.currency);
    return out_({ ok: true, result: r });
  } catch (err) {
    return out_({ error: String(err) });
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function parseAmount_(v) {
  const str = String(v);
  const m = str.match(/[\d,]*\d\.\d{1,2}/);          // prefer the first decimal number, e.g. 23.58
  const n = parseFloat((m ? m[0] : str).replace(/[^0-9.]/g, ''));
  return isNaN(n) ? 0 : n;
}

function cleanMerchant_(m) {
  return String(m).replace(/\s+/g, ' ')
    .replace(/,?\s*Singapore,?\s*SG$/i, '')
    .replace(/^AMAZE\*\s*/i, '')
    .replace(/\+?\d{8,}/g, ' ')
    .replace(/\s+\d{4,5}\s+[A-Z]{2}\s*$/, '')
    .replace(/\s+(SGP|USA|HKG|MYS|JPN|CHN|GBR|AUS|THA|IDN|KOR|TWN|VNM|PHL|IND|NZL|FRA|DEU|ARE|CAN)\s*$/i, '')
    .replace(/\s+/g, ' ').trim();
}

// Converts foreign amounts to SGD using a free, no-key rate feed (approximate)
function toSgd_(amount, cur) {
  cur = String(cur || 'SGD').toUpperCase();
  if (cur === 'SGD') return { sgd: amount, note: '' };
  const cache = CacheService.getScriptCache();
  let rate = parseFloat(cache.get('fx_' + cur));
  if (!rate) {
    try {
      const r = JSON.parse(UrlFetchApp.fetch('https://open.er-api.com/v6/latest/' + cur, { muteHttpExceptions: true }).getContentText());
      rate = r && r.rates && r.rates.SGD;
      if (rate) cache.put('fx_' + cur, String(rate), 21600);
    } catch (e) { rate = 0; }
  }
  if (!rate) return { sgd: amount, note: cur + ' ' + amount.toFixed(2) + ' (rate unavailable, shown unconverted)' };
  return { sgd: Math.round(amount * rate * 100) / 100, note: cur + ' ' + amount.toFixed(2) + ' @ ' + rate.toFixed(4) };
}

function addTransaction_(merchant, amount, source, date, note, currency) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    merchant = cleanMerchant_(merchant);
    const fx = toSgd_(amount, currency);
    if (fx.note) note = (note ? note + ' | ' : '') + fx.note;
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TX);
    // Skip duplicates: same amount, within 15 minutes, reported through a DIFFERENT channel
    // (e.g. an Apple Pay tap that also triggers a bank SMS).
    const grp = String(source).split(':')[0];
    const last = sh.getLastRow();
    if (last > 1) {
      const n = Math.min(200, last - 1);
      const rows = sh.getRange(last - n + 1, 1, n, 5).getValues();
      const when = date.getTime(), key = norm_(merchant);
      const dupIdx = rows.findIndex(r => {
        if (!(r[0] instanceof Date) || Math.abs(Number(r[2]) - fx.sgd) >= 0.011) return false;
        const gap = Math.abs(r[0].getTime() - when), rg = String(r[4]).split(':')[0];
        if (rg !== grp) return gap < 15 * 60000;                         // same purchase reported by another channel
        return grp !== 'Apple Pay' && gap < 5 * 60000 && norm_(String(r[1])) === key;   // same alert received twice
      });
      if (dupIdx >= 0) {
        // Same purchase seen twice (e.g. Apple Pay tap + bank SMS): keep one row, but remember both
        // "tapped with phone" and which card, so the miles insights know the card and the channel.
        const old = String(rows[dupIdx][4]);
        const isAP = s => /^Apple Pay/.test(s);
        if (isAP(old) !== isAP(String(source)) && !/:/.test(old)) {
          const merged = isAP(old) ? 'Apple Pay: ' + source : 'Apple Pay: ' + old;
          sh.getRange(last - n + 1 + dupIdx, 5).setValue(merged);
        }
        return 'duplicate skipped';
      }
    }
    const c = categorise_(merchant, source, date, fx.sgd);
    sh.appendRow([date, merchant, fx.sgd, c.cat, source, note, c.status, newId_()]);
    return 'added';
  } finally {
    lock.releaseLock();
  }
}

/* ---------- parse bank alert wording ---------- */
// Never log these as spending: OTPs, statements, instalment offers, refunds, failed payments.
const HARD_NOISE_RE = /\b(otp|one[- ]?time|password|verification code|do not (?:share|reveal)|to approve|stmt|statement|instal+ments?|flexibill|refund|reversal|declined|unsuccessful|failed|rejected)\b/i;
// Extra marketing words that block only the "best guess" parser below.
const SOFT_NOISE_RE = /\b(promo(?:tion)?|offer|voucher|cashback|rebate|points?|miles|expir\w*|credit limit|minimum payment|payment due|due date|apply now|t&cs?)\b/i;
const CCY = '(SGD|USD|EUR|GBP|JPY|CNY|RMB|HKD|MYR|AUD|NZD|THB|IDR|KRW|TWD|INR|VND|PHP|CAD|CHF|AED)';

function parseBankText_(raw, strict) {
  const t = String(raw || '').replace(/[\r\n]+/g, ' ');
  let m;
  // OCBC PayNow / Google Pay / Pay Anyone: "SGD 76.33 was sent to NAME using ..."
  if ((m = t.match(/\b([A-Z]{3})\s?([\d,]+\.\d{2}) was sent to (.+?) using/i)))
    return { cur: m[1], amount: m[2], merchant: m[3], source: /using UEN/i.test(t) ? 'OCBC PayNow UEN' : 'OCBC PayNow' };
  // OCBC fund transfer: "transferred SGD 500.00 from your ... to NAME using ..."
  if ((m = t.match(/transferred ([A-Z]{3})\s?([\d,]+\.\d{2}) from .+? to (.+?) using/i)))
    return { cur: m[1], amount: m[2], merchant: m[3], source: 'OCBC PayNow' };
  // OCBC card (debit/credit, incl. Express Transit): "SGD3.36 was charged at 05:09 on 18-Dec-26 to your card (-2207) at BUS/MRT SINGAPORE SG. If you did not..."
  if ((m = t.match(/\b([A-Z]{3})\s?([\d,]+\.\d{2}) was charged at [\d:]+ on \S+ to your card \(-?(\d{4})\) at (.+?)\.?\s*If you did not/i)))
    return { cur: m[1], amount: m[2], merchant: m[4], source: 'OCBC card ' + m[3] };
  // OCBC NETS QR: "A NETS QR payment of SGD 15.00 to CHUANG YI SEAFOOD was made ..."
  if ((m = t.match(/NETS QR payment of ([A-Z]{3})\s?([\d,]+\.\d{2}) to (.+?) was made/i)))
    return { cur: m[1], amount: m[2], merchant: m[3], source: 'OCBC NETS QR' };
  // UOB card: "A transaction of SGD 6.08 was made with your UOB Card ending 0254 on 17/12/26 at NTUC FairPrice. If unauthorised..."
  if ((m = t.match(/transaction of ([A-Z]{3})\s?([\d,]+\.\d{2}) was made with your .*?card ending (\d{4}) on [\d\/.\-]+ at (.+?)\.?\s*If unauthori[sz]ed/i)))
    return { cur: m[1], amount: m[2], merchant: m[4], source: 'UOB card ' + m[3] };
  // Citi card: "There was a charge of SGD650.00 on Citi Rewards Card ending 7458 by AMAZE* DIGIO BRIDAL +65... SGP on 19/07/23."
  if ((m = t.match(/charge of ([A-Z]{3})\s?([\d,]+\.\d{2}) on .*?card ending (?:with )?(\d{4}) by (.+?) on \d{1,2}\/\d{1,2}\/\d{2,4}/i)))
    return { cur: m[1], amount: m[2], merchant: m[4], source: 'Citi card ' + m[3] };
  // DBS/POSB card: "A card txn of SGD1149.75 from DBS/POSB card ending 9425 to AGODA.COM ... on 02 DEC ..."
  if ((m = t.match(/card txn of ([A-Z]{3})\s?([\d,]+\.\d{2}) from .*?card ending (\d{4}) to (.+?) on \d{1,2} [A-Za-z]{3}/i)))
    return { cur: m[1], amount: m[2], merchant: m[4].split(/\s{2,}/)[0], source: 'DBS card ' + m[3] };
  // Trust: "You've spent CNY 96.03 using Freedom credit card at WEIXIN*Panduo platform ... on 14 Dec"
  if ((m = t.match(/spent ([A-Z]{3}) ?([\d,]+\.\d{2}) using .*? at (.+?) on \d{1,2} [A-Za-z]{3}/i)))
    return { cur: m[1], amount: m[2], merchant: m[3], source: 'Trust card' };
  // NETS QR payment EMAIL: "The following NETS QR payment has been made: Date : ... Amount : SGD 15.00 ... To : CHUANG YI SEAFOOD NETS merchant ID : ..."
  if ((m = t.match(/NETS QR payment has been made.*?Amount\s*:\s*([A-Z]{3})\s?([\d,]+\.\d{2}).*?\bTo\s*:\s*(.+?)\s+NETS merchant/i)))
    return { cur: m[1], amount: m[2], merchant: m[3], source: 'OCBC NETS QR' };
  // Only now reject OTPs, statements, refunds etc. (known formats above can't be confused with these,
  // and long email footers mention "password" or "OTP", so this must not run first)
  if (HARD_NOISE_RE.test(t)) return { ignore: true };
  return strict ? null : parseGeneric_(t);
}

// Best guess for banks we haven't seen yet. Needs a spending word, a card hint, an amount and a merchant.
function parseGeneric_(t) {
  if (SOFT_NOISE_RE.test(t)) return null;
  if (!/\b(txn|transaction|charge|purchase|spent|debited|payment)\b/i.test(t)) return null;
  if (!/\b(card|ending)\b/i.test(t)) return null;
  const a = t.match(new RegExp('\\b' + CCY + '\\s?([\\d,]+\\.\\d{2})|S?\\$\\s?([\\d,]+\\.\\d{2})'));
  if (!a) return null;
  const rest = t.slice(a.index + a[0].length);
  const m = rest.match(/\b(?:at|by|to)\s+([A-Za-z0-9][^.]{2,60}?)(?=\s+on\s+\d|\s+with\s|\s+using\s|\.\s|\s+If\s|\s+View\s|$)/);
  if (!m || /^(your|my|the|a)\b/i.test(m[1])) return null;
  return { cur: a[1] || 'SGD', amount: a[2] || a[3], merchant: m[1], source: 'Auto-detected', generic: true };
}

function handleText_(text, channel, date, quiet, strict) {
  const inc = parseIncoming_(text);                 // money coming IN (e.g. a friend paying back)
  if (inc) return { ok: true, result: addIncoming_(inc.from, parseAmount_(inc.amount), channel + ': ' + inc.source, date || new Date()) };
  const p = parseBankText_(text, strict);
  if (p && p.ignore) return { ok: true, result: 'ignored (not a purchase)' };
  if (!p) {
    if (!quiet) {   // keep anything we couldn't read so nothing is lost
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const u = ss.getSheetByName('Unparsed') || ss.insertSheet('Unparsed');
      u.appendRow([new Date(), String(text).slice(0, 500)]);
    }
    return { ok: false, error: 'unparsed' };
  }
  const r = addTransaction_(p.merchant, parseAmount_(p.amount), channel + ': ' + p.source, date || new Date(),
    p.generic ? 'auto-detected, please check' : '', p.cur);
  return { ok: true, result: r };
}

/* ---------- optional: bank emails (daily) ---------- */
function importEmails() {
  const label = GmailApp.getUserLabelByName('expense-logged') || GmailApp.createLabel('expense-logged');
  const threads = GmailApp.search('((from:ocbc.com OR from:dbs.com OR from:uobgroup.com OR from:citibank.com OR from:trustbank.sg) ' +
    '(subject:transaction OR subject:alert OR subject:charge OR subject:payment) OR subject:"NETS QR payment" OR subject:"Overseas transaction" OR subject:"Deposit in your account") ' +
    '-label:expense-logged newer_than:2d');
  // Optional tidy-up (Money tab > Keep my inbox tidy): once every message in a thread is logged, archive or trash it.
  // Anything that could not be read, OTPs and statements ('ignored') stay in the inbox untouched.
  const mode = String(getSettings_().autoClean || 'off');
  threads.forEach(th => {
    let allLogged = true, failed = false;
    th.getMessages().forEach(msg => {
      try {
        const r = handleText_(msg.getPlainBody(), 'Email', msg.getDate(), true, true);  // strict: known formats only
        if (!r || !r.ok || /^ignored/.test(String(r.result || ''))) allLogged = false;
      } catch (e) { failed = true; }
    });
    if (failed) return;            // try again next hour
    th.addLabel(label);
    if (allLogged && mode !== 'off') {
      try { if (mode === 'trash') th.moveToTrash(); else { th.markRead(); th.moveToArchive(); } } catch (e) {}
    }
  });
}

/* ---------- auto-categorisation (free, no API) ---------- */
function norm_(s) {
  return s.toLowerCase().replace(/[^a-z0-9. ]/g, ' ').replace(/\s+/g, ' ').trim();
}

let COMPILED_ = null;
function compile_() {
  if (COMPILED_) return COMPILED_;
  const list = [];
  Object.keys(CODEBOOK).forEach(cat => CODEBOOK[cat].forEach(k => {
    const kw = norm_(k);
    if (!kw) return;
    const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    list.push({ cat: cat, len: kw.length, re: new RegExp('\\b' + esc + (kw.length <= 4 ? '\\b' : '')) });
  }));
  list.sort((x, y) => y.len - x.len);   // longest keyword wins
  return (COMPILED_ = list);
}

function hourSG_(date) {
  return Number(Utilities.formatDate(date, TZ, 'H')) + Number(Utilities.formatDate(date, TZ, 'm')) / 60;
}

function overrides_() {
  const out = {};
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MC).getDataRange().getValues().forEach(r => { if (r[0]) out[r[0]] = r[1]; });
  return out;
}

function setOverride_(key, cat) {
  const ms = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MC);
  const vals = ms.getDataRange().getValues();
  for (let i = 0; i < vals.length; i++) {
    if (vals[i][0] === key) { ms.getRange(i + 1, 2).setValue(cat); return; }
  }
  ms.appendRow([key, cat]);
}

// Returns { cat, status }. status 'auto' = confident (override or codebook match), 'guess' = shown in the dashboard's Review tab.
function categorise_(merchant, source, date, amount) {
  const key = norm_(merchant);
  // 1. Anything she has corrected before (Merchants sheet, written by the dashboard)
  const ov = overrides_()[key];
  if (ov) return { cat: ov, status: 'auto' };
  // 2. Codebook (Codebook.gs)
  const hit = compile_().find(e => e.re.test(key));
  if (hit) return { cat: hit.cat, status: 'auto' };
  // 3. Educated guesses for names the codebook doesn't know
  const src = String(source || '');
  const paynow = /paynow/i.test(src), business = /UEN/.test(src);
  const h = date ? hourSG_(date) : 12;
  const meal = (h >= 6.5 && h < 10.5) || (h >= 11 && h < 15) || (h >= 17.5 && h < 22);
  if (paynow && meal && amount <= 60) return { cat: 'Food & Dining', status: 'guess' };   // small PayNow at a meal time, to a person or a stall
  if (paynow && !business) return { cat: 'Transfers', status: 'guess' };
  return { cat: 'Other', status: 'guess' };
}

/* ---------- dashboard ---------- */
function newId_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 10); }

function doGet(e) {
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!e.parameter.k && Number(PropertiesService.getScriptProperties().getProperty('LINK_OPEN_UNTIL') || 0) > Date.now()) {
    PropertiesService.getScriptProperties().deleteProperty('LINK_OPEN_UNTIL');   // works once only
    return welcomePage_(ScriptApp.getService().getUrl(), secret);
  }
  if ((e.parameter.k || '') !== secret) return ContentService.createTextOutput('Not authorised');
  const offset = parseInt(e.parameter.o, 10) || 0;
  let data = null, error = '';
  if (e.parameter.format !== 'widget') { try { data = getDashboardData(offset); } catch (ex) { error = String(ex); } }
  if (e.parameter.format === 'widget') {   // small summary for the optional iPhone widget (Scriptable)
    let w = null, werr = '';
    try { w = widgetData_(); } catch (ex) { werr = String(ex); }
    return ContentService.createTextOutput(JSON.stringify({ w: w, error: werr, v: BACKEND_VERSION })).setMimeType(ContentService.MimeType.JSON);
  }
  if (e.parameter.format === 'json') {   // used by the home-screen app (index.html hosted outside Google)
    return ContentService.createTextOutput(JSON.stringify({ data: data, error: error, offset: offset, cats: CATS, v: BACKEND_VERSION }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  const api = ScriptApp.getService().getUrl();
  const payload = JSON.stringify({
    data: data, error: error, offset: offset, secret: secret, api: api, cats: CATS,
    reload: api + '?k=' + encodeURIComponent(secret)
  }).replace(/</g, '\\u003c');
  const html = HtmlService.createHtmlOutputFromFile('Dashboard').getContent()
    .replace('__PAYLOAD__', () => payload);
  return HtmlService.createHtmlOutput(html)
    .setTitle('Spending')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Reads every transaction; fills in missing Status/ID cells for older rows (one-off migration).
function loadRows_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TX);
  if (sh.getRange(1, 9).getValue() !== 'My share') sh.getRange(1, 7, 1, 4).setValues([['Status', 'ID', 'My share', 'Paid back']]);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const vals = sh.getRange(2, 1, last - 1, 10).getValues();
  let dirty = false;
  const rows = [];
  vals.forEach((r, i) => {
    if (!(r[0] instanceof Date)) return;
    if (!r[7]) { r[7] = newId_(); dirty = true; }
    if (!r[6]) { r[6] = (r[3] === 'Other' || r[3] === 'Transfers') ? 'guess' : 'auto'; dirty = true; }
    rows.push({ i: i + 2, date: r[0], merchant: String(r[1]), amount: Number(r[2]) || 0, cat: String(r[3]),
      src: String(r[4]), note: String(r[5] || ''), status: String(r[6]), id: String(r[7]),
      share: (r[8] === '' || r[8] === null) ? null : Number(r[8]), settled: r[9] === true || r[9] === 'TRUE' });
  });
  if (dirty) sh.getRange(2, 7, vals.length, 2).setValues(vals.map(r => [r[6], r[7]]));
  return rows;
}

// Compact numbers for the home-screen widget: this month's spend, category split, last 5 payments, buddy.
function widgetData_() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const pstart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const rows = loadRows_();
  const mine = r => (r.share == null ? r.amount : r.share);
  let total = 0, prev = 0;
  const cat = {};
  rows.forEach(r => {
    if (r.date >= start) { total += mine(r); cat[r.cat] = (cat[r.cat] || 0) + mine(r); }
    else if (r.date >= pstart) prev += mine(r);
  });
  const cats = Object.keys(cat).map(k => ({ c: k, a: Math.round(cat[k] * 100) / 100 })).sort((a, b) => b.a - a.a);
  const recent = rows.slice().sort((a, b) => b.date - a.date).slice(0, 5)
    .map(r => ({ m: r.merchant, a: r.amount, c: r.cat, t: r.date.getTime() }));
  const b = getSettings_().buddy || {};
  return {
    label: Utilities.formatDate(now, TZ, 'MMMM'), total: Math.round(total * 100) / 100, prev: Math.round(prev * 100) / 100,
    day: Number(Utilities.formatDate(now, TZ, 'd')), dim: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(),
    cats: cats, recent: recent, buddy: { pet: b.pet || '', nick: b.nick || '' }
  };
}

function getDashboardData(offset) {
  offset = offset || 0;
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  const pstart = new Date(now.getFullYear(), now.getMonth() + offset - 1, 1);
  const rows = loadRows_();
  const shape = r => ({ id: r.id, t: r.date.getTime(), m: r.merchant, a: r.amount, c: r.cat, s: r.src, st: r.status, n: r.note, sh: r.share, se: r.settled });
  let prevTotal = 0;
  rows.forEach(r => { if (r.date >= pstart && r.date < start) prevTotal += (r.share == null ? r.amount : r.share); });
  const inMonth = rows.filter(r => r.date >= start && r.date < end).sort((a, b) => b.date - a.date);
  const extStart = new Date(now.getFullYear(), now.getMonth() - 2, 1);   // last two + this calendar month, for card statement cycles
  const openSince = new Date(now.getTime() - 90 * 864e5);
  const ext = rows.filter(r => r.date >= extStart || (r.share != null && !r.settled && r.date >= openSince)).sort((a, b) => a.date - b.date);
  const review = rows.filter(r => r.status === 'guess').sort((a, b) => b.date - a.date).slice(0, 100);
  return {
    label: Utilities.formatDate(start, TZ, 'MMMM yyyy'), prevLabel: Utilities.formatDate(pstart, TZ, 'MMMM'),
    monthStart: start.getTime(), monthEnd: end.getTime(), nowMs: now.getTime(),
    dim: new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate(),
    prevTotal: prevTotal, offset: offset, rows: inMonth.map(shape), review: review.map(shape),
    ext: ext.map(shape), settings: getSettings_(), incoming: loadIncoming_().filter(x => x.t >= extStart.getTime() - 31 * 864e5)
  };
}

// Edits made from the dashboard. Called by doPost (fetch) and, as a fallback, by google.script.run via apiCall().
function api_(d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (d.action === 'month') return { ok: true, data: getDashboardData(parseInt(d.offset, 10) || 0) };
    if (d.action === 'linkIncoming') return linkIncoming_(String(d.id), String(d.txid || ''), !!d.remember);
    if (d.action === 'selfUpdate') {   // tapped in the app after the user confirms
      const box = { msg: '' };
      runUpdate_('web', box);
      return { ok: /^Updated to|up to date/.test(box.msg), msg: box.msg };
    }
    if (d.action === 'autoClean') {
      const m = ['off', 'archive', 'trash'].indexOf(d.mode) >= 0 ? d.mode : 'off';
      setSetting_('autoClean', m);
      return { ok: true };
    }
    if (d.action === 'cards') return { ok: true, cards: saveCards_(d.cards || []) };
    if (d.action === 'income') { setSetting_('income', d.income || {}); return { ok: true }; }
    if (d.action === 'buddy') { setSetting_('buddy', d.buddy || {}); return { ok: true }; }
    if (d.action === 'dismissAlert') {
      const al = getSettings_().alerts || [];
      al.forEach(a => { if (a.id === d.id) a.dismissed = true; });
      setSetting_('alerts', al);
      return { ok: true };
    }
    if (d.action === 'ignoreCard') {
      const ig = getSettings_().ignoredCards || [];
      if (ig.indexOf(d.key) < 0) ig.push(String(d.key));
      setSetting_('ignoredCards', ig);
      return { ok: true };
    }
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TX);
    const rows = loadRows_();
    const row = rows.find(r => r.id === d.id);
    if (!row) return { ok: false, error: 'That payment no longer exists. Reload the page.' };
    if (d.action === 'delete') { sh.deleteRow(row.i); return { ok: true, deleted: [row.id] }; }
    if (d.action === 'split') {          // her share of a bill she paid in full; '' clears the split
      const v = d.share === '' || d.share == null ? '' : Math.round(Number(d.share) * 100) / 100;
      if (v !== '' && (isNaN(v) || v < 0 || v > row.amount)) return { ok: false, error: 'Share must be between 0 and the bill amount' };
      sh.getRange(row.i, 9, 1, 2).setValues([[v, v === '' ? '' : (row.settled || false)]]);
      return { ok: true };
    }
    if (d.action === 'settle') { sh.getRange(row.i, 10).setValue(!!d.settled); return { ok: true }; }
    if (d.action === 'edit' || d.action === 'confirm') {
      const cat = d.action === 'confirm' ? row.cat : String(d.category);
      if (CATS.indexOf(cat) < 0) return { ok: false, error: 'Unknown category' };
      const apply = d.action === 'confirm' ? true : !!(d.applyall || d.applyAll);
      const key = norm_(row.merchant);
      const changed = [];
      rows.forEach(r => {
        const same = apply && norm_(r.merchant) === key;
        // Confirming never overwrites a payment she already set by hand; an explicit edit with "apply to all" does.
        const hit = r.id === row.id || (same && (d.action === 'edit' || r.status !== 'user'));
        if (!hit) return;
        sh.getRange(r.i, 4).setValue(cat);
        sh.getRange(r.i, 7).setValue('user');
        changed.push(r.id);
      });
      if (apply) setOverride_(key, cat);
      return { ok: true, changed: changed };
    }
    return { ok: false, error: 'Unknown action' };
  } finally {
    lock.releaseLock();
  }
}

function apiCall(bodyStr) {   // google.script.run entry point
  const d = JSON.parse(bodyStr);
  if (d.secret !== PropertiesService.getScriptProperties().getProperty('SECRET')) return { ok: false, error: 'unauthorized' };
  return api_(d);
}

/* ---------- settings: cards, income (stored as JSON in the Settings sheet) ---------- */
function settingsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(ST);
  if (!sh) { sh = ss.insertSheet(ST); sh.appendRow(['Key', 'Value (managed by the app)']); }
  return sh;
}

function getSettings_() {
  const out = {};
  settingsSheet_().getDataRange().getValues().slice(1).forEach(r => {
    if (!r[0]) return;
    try { out[r[0]] = JSON.parse(r[1]); } catch (e) { /* ignore a hand-edited cell */ }
  });
  return out;
}

function setSetting_(key, value) {
  const sh = settingsSheet_();
  const vals = sh.getDataRange().getValues();
  const json = JSON.stringify(value);
  for (let i = 1; i < vals.length; i++) {
    if (vals[i][0] === key) { sh.getRange(i + 1, 2).setValue(json); return; }
  }
  sh.appendRow([key, json]);
}

// Saves the card list and keeps one Google Calendar reminder per unpaid statement.
function saveCards_(cards) {
  let cal = null;
  try { cal = CalendarApp.getDefaultCalendar(); } catch (e) { /* calendar not authorised yet: run setup */ }
  cards.forEach(c => {
    const st = c.stmt || {};
    const wantEvent = cal && st.due && !st.paid;
    const title = 'Pay ' + c.name + (st.amount ? ' (S$' + Number(st.amount).toFixed(2) + ')' : '');
    let ev = null;
    if (cal && st.eventId) { try { ev = cal.getEventById(st.eventId); } catch (e) { ev = null; } }
    if (!wantEvent) {
      if (ev) { try { ev.deleteEvent(); } catch (e) {} }
      if (st.eventId) delete st.eventId;
    } else {
      const p = String(st.due).split('-').map(Number);
      const day = new Date(p[0], p[1] - 1, p[2]);
      if (ev && (ev.getAllDayStartDate().getTime() !== day.getTime())) { try { ev.deleteEvent(); } catch (e) {} ev = null; }
      if (!ev) {
        ev = cal.createAllDayEvent(title, day, { description: 'Card payment reminder from FinancialHub. Mark it paid in the app to remove this.' });
        ev.removeAllReminders();
        ev.addPopupReminder(3 * 1440 - 540);   // 3 days before, 9am
        ev.addPopupReminder(1440 - 540);       // day before, 9am
      } else {
        ev.setTitle(title);
      }
      st.eventId = ev.getId();
    }
    c.stmt = st;
  });
  setSetting_('cards', cards);
  return cards;
}

/* ---------- weekly check for card rule changes (free: public article feeds) ---------- */
const NEWS_FEEDS = ['https://milelion.com/feed/', 'https://mainlymiles.com/feed/'];
const CHANGE_RE = /nerf|devalu|\bcuts?\b|\bcaps?\b|changes?|reduc|revis|discontinu|\baxe|scrap|exclu|no longer|goodbye|rebrand|renam|increase|\bfees?\b|ends?\b/i;
const CARD_ALIASES = {
  uob_ladies: ["lady's", 'ladys'], uob_pref: ['preferred visa', 'preferred platinum', 'ppv'],
  dbs_wwmc: ["woman's world", 'womans world', 'wwmc'], citi_rewards: ['citi rewards']
};

function decodeXml_(t) {
  return String(t || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&#8217;|&#039;|&#39;|&rsquo;/g, "'")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, '-').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#\d+;/g, '').trim();
}

function checkCardNews() {
  const st = getSettings_();
  const cards = st.cards || [];
  const names = cards.map(c => {
    const a = (CARD_ALIASES[c.product] || []).slice();
    if (c.product !== 'none') a.push(String(c.name || '').toLowerCase().replace(/’/g, "'"));
    return { name: c.name, aliases: a.filter(x => x && x.length > 3) };
  }).filter(c => c.aliases.length);
  if (!cards.length) {   // app not opened yet: watch the default miles cards
    Object.keys(CARD_ALIASES).forEach(k => names.push({ name: k, aliases: CARD_ALIASES[k] }));
  }
  const seen = st.newsSeen || [], alerts = st.alerts || [], fresh = [];
  const cutoff = Date.now() - 45 * 864e5;
  NEWS_FEEDS.forEach(url => {
    let xml = '';
    try { xml = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }).getContentText(); } catch (e) { return; }
    (xml.match(/<item>[\s\S]*?<\/item>/g) || []).forEach(it => {
      const title = decodeXml_((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
      const link = decodeXml_((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
      const pub = Date.parse(decodeXml_((it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1])) || Date.now();
      if (!link || seen.indexOf(link) >= 0) return;
      seen.push(link);
      if (pub < cutoff) return;
      const low = title.toLowerCase().replace(/’/g, "'");
      const hit = names.find(c => c.aliases.some(a => low.indexOf(a) >= 0));
      if (!hit || !CHANGE_RE.test(low)) return;
      const a = { id: Utilities.getUuid().slice(0, 8), title: title, link: link, card: hit.name,
        date: Utilities.formatDate(new Date(pub), TZ, 'd MMM yyyy'), site: url.split('/')[2] };
      alerts.push(a); fresh.push(a);
    });
  });
  setSetting_('newsSeen', seen.slice(-400));
  setSetting_('alerts', alerts.slice(-30));
  if (fresh.length) {
    const body = 'These articles may mean a change to cards in FinancialHub:\n\n' +
      fresh.map(a => '- ' + a.title + ' (' + a.site + ', ' + a.date + ')\n  ' + a.link).join('\n\n') +
      '\n\nIf caps or miles rates changed, open the app, go to Money, tap the card and update it. ' +
      'If what qualifies for bonus miles changed, send the link to Claude to update the rules.';
    try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'FinancialHub: possible change to your cards', body); } catch (e) {}
  }
  return fresh.length;
}

/* ---------- money coming in (friends paying back) ---------- */
function parseIncoming_(raw) {
  const t = String(raw || '').replace(/\r/g, '');
  let m;
  // OCBC email: "A deposit was made in your account ... Amount: SGD 2.00 ... Reference: from NAME"
  if ((m = t.match(/deposit was made in your account[\s\S]*?Amount:\s*([A-Z]{3})\s?([\d,]+\.\d{2})/i))) {
    const ref = (t.match(/Reference:\s*(?:from\s+)?([^\n]+)/i) || [])[1] || '';
    return { cur: m[1], amount: m[2], from: ref.trim(), source: 'OCBC deposit' };
  }
  const flat = t.replace(/\n+/g, ' ');
  // OCBC SMS: "SGD 2.00 was deposited in your account (-836001) at 3:00 PM on 18 Dec 2026."
  if ((m = flat.match(/\b([A-Z]{3})\s?([\d,]+\.\d{2}) was deposited in your account/i)))
    return { cur: m[1], amount: m[2], from: '', source: 'OCBC deposit' };
  // Common wording at other banks: "You have received SGD 10.00 from NAME"
  // Common wording at other banks / PayLah notifications: "You've received S$10.00 from NAME", "NAME sent you SGD 10.00"
  if ((m = flat.match(/\b(?:you(?:'ve|’ve| have)? received|incoming (?:paynow|transfer|fund transfer) of)\s+(?:a (?:paynow |transfer )?of\s+)?([A-Z]{3}|S\$|\$)\s?([\d,]+\.\d{2})\s+from\s+(.+?)(?:\s+(?:via|on|at|to|into|ref)\b|[.,;!]|$)/i)))
    return { cur: 'SGD', amount: m[2], from: m[3].trim(), source: /paylah/i.test(flat) ? 'PayLah' : 'Incoming transfer' };
  if ((m = flat.match(/\b([A-Z][A-Za-z .'-]{1,40}?) (?:has )?(?:sent|transferred|paid) you\s+([A-Z]{3}|S\$|\$)\s?([\d,]+\.\d{2})/)))
    return { cur: 'SGD', amount: m[3], from: m[1].trim(), source: /paylah/i.test(flat) ? 'PayLah' : 'Incoming transfer' };
  return null;
}

function incomingSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(IN);
  if (!sh) { sh = ss.insertSheet(IN); sh.appendRow(['Date', 'From', 'Amount', 'Source', 'Linked to (payment ID)', 'ID']); }
  return sh;
}

function loadIncoming_() {
  const sh = incomingSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 6).getValues().map((r, i) => ({
    i: i + 2, t: r[0] instanceof Date ? r[0].getTime() : 0, from: String(r[1] || ''), a: Number(r[2]) || 0,
    src: String(r[3] || ''), link: String(r[4] || ''), id: String(r[5] || '')
  })).filter(x => x.t);
}

function addIncoming_(from, amount, source, date) {
  if (!amount) return 'bad amount';
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = incomingSheet_();
    // Same deposit from SMS and email: keep one, and keep the sender's name from the email.
    const dup = loadIncoming_().find(x => Math.abs(x.a - amount) < 0.011 && Math.abs(x.t - date.getTime()) < 20 * 60000);
    if (dup) {
      if (from && !dup.from) sh.getRange(dup.i, 2).setValue(from);
      return 'duplicate skipped';
    }
    const id = newId_();
    sh.appendRow([date, from, amount, source, '', id]);
    autoMatchIncoming_(id);
    return 'added';
  } finally {
    lock.releaseLock();
  }
}

// Paid-back totals per split payment, from the Incoming sheet.
function receivedBy_() {
  const out = {};
  loadIncoming_().forEach(x => { if (x.link && x.link !== 'ignore' && x.link !== 'income') out[x.link] = (out[x.link] || 0) + x.a; });
  return out;
}

function refreshSettled_(txId) {
  const tx = loadRows_().find(r => r.id === txId);
  if (!tx || tx.share == null) return;
  const owed = tx.amount - tx.share, got = receivedBy_()[txId] || 0;
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TX).getRange(tx.i, 10).setValue(got >= owed - 0.011);
}

// Links a deposit to an open split only when the amount clearly fits (one person's share, or everything left).
function autoMatchIncoming_(incId) {
  const inc = loadIncoming_().find(x => x.id === incId);
  if (!inc) return;
  // Income: a sender she marked as income before (e.g. her employer), or a reference that says salary.
  const senders = (getSettings_().incomeSenders || []).map(x => String(x).toLowerCase());
  if ((inc.from && senders.indexOf(inc.from.toLowerCase()) >= 0) || /salary|payroll|sal/i.test(inc.from)) {
    incomingSheet_().getRange(inc.i, 5).setValue('income');
    return;
  }
  const got = receivedBy_();
  const open = loadRows_().filter(r => r.share != null && !r.settled && r.date.getTime() <= inc.t + 3600000 &&
    inc.t - r.date.getTime() < 60 * 864e5).map(r => ({ r: r, left: r.amount - r.share - (got[r.id] || 0) }))
    .filter(o => o.left >= inc.a - 0.011);
  const fits = open.filter(o => Math.abs(o.r.share - inc.a) < 0.011 || Math.abs(o.left - inc.a) < 0.011)
    .sort((a, b) => b.r.date - a.r.date);
  if (fits.length === 0) return;
  incomingSheet_().getRange(inc.i, 5).setValue(fits[0].r.id);
  refreshSettled_(fits[0].r.id);
}

function linkIncoming_(incId, txId, remember) {
  const all = loadIncoming_(), inc = all.find(x => x.id === incId);
  if (!inc) return { ok: false, error: 'That deposit no longer exists. Reload the page.' };
  if (txId === 'income' && remember && inc.from) {
    const st = getSettings_(), list = st.incomeSenders || [];
    if (list.map(x => x.toLowerCase()).indexOf(inc.from.toLowerCase()) < 0) list.push(inc.from);
    setSetting_('incomeSenders', list);
    all.forEach(x => { if (!x.link && x.id !== inc.id && x.from.toLowerCase() === inc.from.toLowerCase()) incomingSheet_().getRange(x.i, 5).setValue('income'); });
  }
  const before = inc.link;
  incomingSheet_().getRange(inc.i, 5).setValue(txId);
  if (before && before !== 'ignore' && before !== 'income') refreshSettled_(before);
  if (txId && txId !== 'ignore' && txId !== 'income') refreshSettled_(txId);
  return { ok: true };
}

// Daily 9am: email her about splits not yet paid back (after 3, 7 and 14 days).
function owedReminders() {
  const got = receivedBy_(), nudged = getSettings_().owedNudged || {}, now = Date.now(), due = [];
  loadRows_().forEach(r => {
    if (r.share == null || r.settled) return;
    const left = r.amount - r.share - (got[r.id] || 0);
    if (left < 0.01) return;
    const days = Math.floor((now - r.date.getTime()) / 864e5);
    const level = days >= 14 ? 3 : days >= 7 ? 2 : days >= 3 ? 1 : 0;
    if (level > (nudged[r.id] || 0) && level > 0) {
      nudged[r.id] = level;
      due.push('- S$' + left.toFixed(2) + ' for ' + r.merchant + ' on ' + Utilities.formatDate(r.date, TZ, 'd MMM') + ' (' + days + ' days ago)');
    }
  });
  setSetting_('owedNudged', nudged);
  if (due.length) {
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'FinancialHub: money not paid back yet',
        'These split bills have not been paid back yet:\n\n' + due.join('\n') +
        '\n\nPayNow transfers into OCBC are matched automatically. For anything else, tap Paid back in the Money tab.');
    } catch (e) {}
  }
}

/* ---------- easy setup for a new person ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('FinancialHub')
    .addItem('1. Set up (first time)', 'setupFromMenu')
    .addItem('2. Show my phone link again', 'showPhoneLinkAgain')
    .addItem('Check for updates', 'checkForUpdates')
    .addItem('Update now (one tap)', 'updateScript')
    .addItem('Turn automatic updates on or off', 'toggleAutoUpdate')
    .addToUi();
}

function setupFromMenu() {
  setup();
  SpreadsheetApp.getUi().alert('Set up done.\n\nNext: Extensions > Apps Script > Deploy > New deployment > type Web app, ' +
    'Execute as Me, Who has access Anyone > Deploy. Then open the Web app link it shows, on her iPhone.');
}

// Lets the web app link show the phone setup page once more (for 15 minutes).
function showPhoneLinkAgain() {
  PropertiesService.getScriptProperties().setProperty('LINK_OPEN_UNTIL', String(Date.now() + 15 * 60000));
  const msg = 'For the next 15 minutes, opening your web app link (Apps Script > Deploy > Manage deployments) shows the phone setup page again.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

function welcomePage_(url, secret) {
  const link = FRONTEND_URL + '#u=' + encodeURIComponent(url) + '&k=' + encodeURIComponent(secret);
  const esc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_top">' +
    '<style>body{font:16px/1.45 -apple-system,system-ui,sans-serif;margin:0;background:#eef2f3;color:#10282c}main{max-width:520px;margin:0 auto;padding:28px 20px}' +
    'h1{font-size:26px;margin:0 0 6px}.c{background:#fff;border-radius:18px;padding:18px;margin:16px 0;box-shadow:0 6px 20px -12px rgba(16,40,44,.3)}' +
    'a.b{display:block;text-align:center;background:#0b7a75;color:#fff;text-decoration:none;font-weight:600;padding:14px;border-radius:14px;margin-top:10px}' +
    'code{display:block;word-break:break-all;background:#eef2f3;border-radius:10px;padding:10px;font-size:13px;margin-top:6px}small{color:#4d6468}</style>' +
    '<main><h1>FinancialHub is ready</h1><small>This page shows once. Keep it open until you finish the steps below.</small>' +
    '<div class="c"><b>Step 1: the app</b><br><small>On her iPhone, in Safari:</small><a class="b" href="' + esc(link) + '">Open FinancialHub</a>' +
    '<small>Then tap Share, then Add to Home Screen.</small></div>' +
    '<div class="c"><b>Step 2: automatic tracking</b><br><small>' + (SHORTCUT_URL ? 'Install the shortcut and paste these two when it asks. Then create the 3 automations in the guide.' : 'The Shortcuts automations need these two:') + '</small>' +
    (SHORTCUT_URL ? '<a class="b" href="' + esc(SHORTCUT_URL) + '">Install the Financial Hub shortcut</a>' : '') +
    '<p><small>Web app link</small><code>' + esc(url) + '</code></p><p><small>Secret</small><code>' + esc(secret) + '</code></p>' +
    '<small>Keep these private. Anyone with both can see the spending.</small></div>' +
    '<p><small>Full guide: <a href="' + FRONTEND_URL + 'setup.html">' + FRONTEND_URL + 'setup.html</a></small></p></main>';
  return HtmlService.createHtmlOutput(html).setTitle('FinancialHub setup')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Compares this script with the latest one published next to the app.
function checkForUpdates() {
  let latest = '';
  try {
    const txt = UrlFetchApp.fetch(FRONTEND_URL + 'backend/Code.gs', { muteHttpExceptions: true }).getContentText();
    latest = (txt.match(/BACKEND_VERSION = '([^']+)'/) || [])[1] || '';
  } catch (e) {}
  const msg = !latest ? 'Could not check right now. Try again later.' :
    latest <= BACKEND_VERSION ? 'You are up to date (version ' + BACKEND_VERSION + ').' :
    'A newer version (' + latest + ') is available. You have ' + BACKEND_VERSION + '.\n\nTo update: open Extensions > Apps Script and replace ' +
    'Code.gs, Codebook.gs and Dashboard.html with the files at\n' + FRONTEND_URL + 'backend/\n\nThen Deploy > Manage deployments > pencil > New version > Deploy.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}


/* ---------- one-tap and automatic script updates ----------
   Needs a one-time setup (see backend/UPDATING.md): turn on the Apps Script API at
   https://script.googleapis.com/ (your Google settings) and add two permissions to appsscript.json.
   It only ever installs the files published at FRONTEND_URL + 'backend/', and only when they are newer. */
function updateScript() { runUpdate_(true); }
function autoUpdateScript() { runUpdate_(false); }

function toggleAutoUpdate() {
  const ex = ScriptApp.getProjectTriggers().filter(x => x.getHandlerFunction() === 'autoUpdateScript');
  let msg;
  if (ex.length) { ex.forEach(x => ScriptApp.deleteTrigger(x)); msg = 'Automatic updates are now OFF. Use Update now when you want a new version.'; }
  else {
    ScriptApp.newTrigger('autoUpdateScript').timeBased().everyDays(1).atHour(4).create();
    msg = 'Automatic updates are now ON. Each night the script installs any newer version published by the FinancialHub maintainer.\n\n' +
      'This means whoever controls that GitHub page controls the code that runs in your Gmail and Sheet. Turn it off if you do not trust that.';
  }
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

function scriptApi_(method, path, body) {
  const r = UrlFetchApp.fetch('https://script.googleapis.com/v1/' + path, {
    method: method, contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    payload: body ? JSON.stringify(body) : undefined
  });
  const code = r.getResponseCode(), txt = r.getContentText();
  if (code >= 300) {
    if (code === 403 && /not been used|disabled|PERMISSION_DENIED|insufficient/i.test(txt))
      throw new Error('Google has not allowed this yet. Turn on the Apps Script API at https://script.google.com/home/usersettings, and add the two permissions listed in UPDATING.md.');
    throw new Error('Google said ' + code + ': ' + txt.slice(0, 300));
  }
  return JSON.parse(txt || '{}');
}

function runUpdate_(interactive, box) {
  const say = m => { if (box) box.msg = m; try { if (interactive === true) { SpreadsheetApp.getUi().alert(m); return; } } catch (e) {} Logger.log(m); };
  try {
    const base = FRONTEND_URL + 'backend/', bust = '?t=' + Date.now();
    const get = name => {
      const r = UrlFetchApp.fetch(base + name + bust, { muteHttpExceptions: true });
      if (r.getResponseCode() !== 200) throw new Error('Could not download ' + name + ' (' + r.getResponseCode() + ').');
      return r.getContentText();
    };
    const code = get('Code.gs');
    const latest = (code.match(/BACKEND_VERSION = '([^']+)'/) || [])[1] || '';
    if (!latest || code.indexOf('function doGet') < 0 || code.indexOf('function runUpdate_') < 0)
      throw new Error('The published Code.gs does not look right, so nothing was changed.');
    if (latest <= BACKEND_VERSION) { say('You are up to date (version ' + BACKEND_VERSION + ').'); return; }
    if (interactive === true) {
      const ui = SpreadsheetApp.getUi();
      if (ui.alert('Update to ' + latest + '?', 'You have ' + BACKEND_VERSION + '. This installs the new script and updates your web app. Your link, secret and data stay the same.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
    }
    const codebook = get('Codebook.gs'), dash = get('Dashboard.html');
    const id = ScriptApp.getScriptId();
    const cur = scriptApi_('get', 'projects/' + id + '/content').files || [];
    const put = (name, type, src) => { const f = cur.filter(x => x.name === name)[0]; if (f) f.source = src; else cur.push({ name: name, type: type, source: src }); };
    put('Code', 'SERVER_JS', code); put('Codebook', 'SERVER_JS', codebook); put('Dashboard', 'HTML', dash);
    if (!cur.some(x => x.name === 'appsscript')) throw new Error('Could not find the project settings file, so nothing was changed.');
    scriptApi_('put', 'projects/' + id + '/content', { files: cur });
    const v = scriptApi_('post', 'projects/' + id + '/versions', { description: 'Update ' + latest });
    const deps = (scriptApi_('get', 'projects/' + id + '/deployments').deployments || [])
      .filter(d => (d.entryPoints || []).some(e => e.entryPointType === 'WEB_APP') && d.deploymentConfig && d.deploymentConfig.versionNumber);
    if (!deps.length) { say('Installed ' + latest + ', but I could not find your web app deployment. Open Deploy > Manage deployments > pencil > New version > Deploy.'); return; }
    deps.forEach(d => scriptApi_('put', 'projects/' + id + '/deployments/' + d.deploymentId,
      { deploymentConfig: { scriptId: id, versionNumber: v.versionNumber, manifestFileName: 'appsscript', description: 'Update ' + latest } }));
    say('Updated to ' + latest + '. Your web app link stays the same. Reopen the app to use it.');
  } catch (e) {
    say('Update did not finish: ' + e.message);
    if (!interactive) {   // (menu and app taps are shown to the person instead) email once per distinct problem, not every night
      const pp = PropertiesService.getScriptProperties();
      if (pp.getProperty('UPDATE_ERR') !== String(e.message)) {
        pp.setProperty('UPDATE_ERR', String(e.message));
        try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'FinancialHub: automatic update did not finish', String(e.message)); } catch (x) {}
      }
    }
  }
}
