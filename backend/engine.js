(function () {
/**
 * FinancialHub engine. This file is NOT pasted by users: build.py wraps it (with Codebook.gs) into backend/engine.js,
 * which the small loader in each user's sheet downloads and runs (see backend/Loader.gs).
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
const BACKEND_VERSION = '2027.01.03';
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
    p.setProperty('LINK_OPEN_UNTIL', String(Date.now() + 6 * 3600000));   // for 6 hours the web app link shows the phone setup page (any number of opens, so a wrong first open does no harm)
  }
  setImportTrigger_('10');   // alert emails are read every 10 minutes (see pace_)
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
    if (!/^Added by hand/.test(String(source))) noteChannel_(source);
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

/* ---------- remote rules (data, not code) ----------
   backend/rules.json on GitHub can add bank message formats, merchant keywords, noise words and sender domains.
   Only patterns and words are read from it, never code. It is cached for 6 hours; if the download fails or the
   file is invalid the built-in rules below are used on their own. */
const RULES_URL = FRONTEND_URL + 'backend/rules.json';
let RULES_ = null;
function getRules_() {
  if (RULES_) return RULES_;
  let txt = '';
  try {
    const cache = CacheService.getScriptCache();
    const hit = cache.get('rules_v1');
    if (hit !== null) txt = hit;
    else {
      const r = UrlFetchApp.fetch(RULES_URL + '?t=' + Math.floor(Date.now() / 3600000), { muteHttpExceptions: true });
      txt = r.getResponseCode() === 200 ? r.getContentText() : '';
      try { cache.put('rules_v1', txt, txt ? 21600 : 600); } catch (e) { /* too large to cache: fine */ }
    }
  } catch (e) { txt = ''; }
  RULES_ = sanitiseRules_(txt);
  let h = 7; for (let i = 0; i < txt.length; i++) h = (h * 31 + txt.charCodeAt(i)) % 1000000007;
  RULES_.sig = h + ':' + txt.length;
  return RULES_;
}

function sanitiseRules_(txt) {
  const out = { spend: [], incoming: [], statement: [], noiseExtra: null, extraFrom: [], extraSubjects: [], codebook: {} };
  let j = null;
  try { j = JSON.parse(txt); } catch (e) { return out; }
  if (!j || typeof j !== 'object') return out;
  const idx = v => (Number.isInteger(v) && v >= 0 && v <= 9) ? v : null;
  const compile = x => {
    if (!x || typeof x.re !== 'string' || x.re.length > 500) return null;
    const flags = String(x.flags || 'i').replace(/[^ims]/g, '');
    let re; try { re = new RegExp(x.re, flags); } catch (e) { return null; }
    return re;
  };
  (Array.isArray(j.spend) ? j.spend : []).slice(0, 80).forEach(x => {
    const re = compile(x), amount = idx(x && x.amount), merchant = idx(x && x.merchant), cur = idx(x && x.cur);
    if (!re || amount === null || merchant === null) return;
    out.spend.push({ re: re, amount: amount, merchant: merchant, cur: cur, source: String(x.source || 'Bank').slice(0, 60) });
  });
  (Array.isArray(j.incoming) ? j.incoming : []).slice(0, 40).forEach(x => {
    const re = compile(x), amount = idx(x && x.amount);
    if (!re || amount === null) return;
    out.incoming.push({ re: re, amount: amount, from: idx(x.from), cur: idx(x.cur), source: String(x.source || 'Incoming transfer').slice(0, 60) });
  });
  (Array.isArray(j.statement) ? j.statement : []).slice(0, 40).forEach(x => {
    const re = compile(x);
    if (!re) return;
    out.statement.push({ re: re, total: idx(x.total), min: idx(x.min), due: idx(x.due), stmt: idx(x.stmt), last4: idx(x.last4) });
  });
  if (typeof j.noiseExtra === 'string' && j.noiseExtra.trim() && j.noiseExtra.length <= 300) { try { out.noiseExtra = new RegExp(j.noiseExtra, 'i'); } catch (e) {} }
  (Array.isArray(j.extraFrom) ? j.extraFrom : []).slice(0, 30).forEach(d => { if (/^[a-z0-9][a-z0-9.-]{2,60}$/i.test(String(d))) out.extraFrom.push(String(d)); });
  (Array.isArray(j.extraSubjects) ? j.extraSubjects : []).slice(0, 20).forEach(w => { if (/^[a-z0-9][a-z0-9 :'-]{2,60}$/i.test(String(w))) out.extraSubjects.push(String(w)); });
  if (j.codebook && typeof j.codebook === 'object') {
    Object.keys(j.codebook).forEach(cat => {
      if (CATS.indexOf(cat) < 0 || !Array.isArray(j.codebook[cat])) return;
      out.codebook[cat] = j.codebook[cat].slice(0, 500).map(k => String(k).slice(0, 60)).filter(k => k.trim());
    });
  }
  return out;
}

/* ---------- parse bank alert wording ---------- */
// Never log these as spending: OTPs, statements, instalment offers, refunds, failed payments.
const HARD_NOISE_RE = /\b(otp|one[- ]?time|password|verification code|do not (?:share|reveal)|to approve|stmt|statement|instal+ments?|flexibill|refund|reversal|declined|unsuccessful|failed|rejected)\b/i;
// Extra marketing words that block only the "best guess" parser below.
const SOFT_NOISE_RE = /\b(promo(?:tion)?|offer|voucher|cashback|rebate|points?|miles|expir\w*|credit limit|minimum payment|payment due|due date|apply now|t&cs?)\b/i;
const CCY = '(SGD|USD|EUR|GBP|JPY|CNY|RMB|HKD|MYR|AUD|NZD|THB|IDR|KRW|TWD|INR|VND|PHP|CAD|CHF|AED)';

function parseBankText_(raw, strict) {
  const t = String(raw || '').replace(/\s+/g, ' ');   // one plain space: emails use line breaks, double and non-breaking spaces
  let m;
  const R = getRules_();
  for (const x of R.spend) {   // formats shipped from GitHub are tried first
    if ((m = t.match(x.re)) && m[x.amount] && m[x.merchant])
      return { cur: x.cur === null ? 'SGD' : (m[x.cur] || 'SGD'), amount: m[x.amount], merchant: m[x.merchant], source: x.source.replace(/\$(\d)/g, (_, n) => m[n] || '').trim() };
  }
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
  if (HARD_NOISE_RE.test(t) || (R.noiseExtra && R.noiseExtra.test(t))) return { ignore: true };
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
  const re = /\b(?:at|by|to)\s+([A-Za-z0-9][^.]{2,60}?)(?=\s+on\s+\d|\s+with\s|\s+using\s|\.\s|\s+If\s|\s+Did not\s|\s+View\s|$)/g;
  let m;
  while ((m = re.exec(rest))) {
    if (/^\d/.test(m[1]) || /^(your|my|the|a)\b/i.test(m[1])) continue;   // "at 05:26", "to your card": not a merchant
    break;
  }
  if (!m) return null;
  return { cur: a[1] || 'SGD', amount: a[2] || a[3], merchant: m[1], source: 'Auto-detected', generic: true };
}

function handleText_(text, channel, date, quiet, strict) {
  const inc = parseIncoming_(text);                 // money coming IN (e.g. a friend paying back)
  if (inc) return { ok: true, result: addIncoming_(inc.from, parseAmount_(inc.amount), channel + ': ' + inc.source, date || new Date()) };
  const p = parseBankText_(text, strict);
  if (p && p.ignore) {
    try { const sm = parseStatement_(text, '', '', date); if (sm) { saveStatement_(sm); return { ok: true, result: 'ignored (statement saved)' }; } } catch (e) { /* ignore */ }
    return { ok: true, result: 'ignored (not a purchase)' };
  }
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

/* ---------- card statements: amount due and dates, read from the bank's own emails and texts ---------- */
// Looks for labels such as "Total amount due", "Minimum payment", "Payment due date" and "Statement date" and reads the
// amount or date next to them. Banks word these differently, so formats that do not match can be added to
// rules.json (statement patterns) with no script update. Anything not found is simply left for the user to fill in.
const MON_ = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function ymd_(y, m, d) {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return '';
  return y + '-' + ('0' + (m + 1)).slice(-2) + '-' + ('0' + d).slice(-2);
}
function parseDate_(s) {
  s = String(s || '');
  let m;
  if ((m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[ \-\/.]+([A-Za-z]{3,9})[ \-\/.,]+(\d{2,4})/)) && MON_[m[2].slice(0, 3).toLowerCase()] !== undefined)
    return ymd_(Number(m[3]), MON_[m[2].slice(0, 3).toLowerCase()], Number(m[1]));
  if ((m = s.match(/([A-Za-z]{3,9})\.? +(\d{1,2})(?:st|nd|rd|th)?,? +(\d{4})/)) && MON_[m[1].slice(0, 3).toLowerCase()] !== undefined)
    return ymd_(Number(m[3]), MON_[m[1].slice(0, 3).toLowerCase()], Number(m[2]));
  if ((m = s.match(/(\d{4})-(\d{2})-(\d{2})/))) return ymd_(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if ((m = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/))) return ymd_(Number(m[3]), Number(m[2]) - 1, Number(m[1]));   // day first, as in Singapore
  return '';
}
function bankOf_(from) {
  const f = String(from || '').toLowerCase();
  return /ocbc/.test(f) ? 'OCBC' : /dbs|posb/.test(f) ? 'DBS' : /uob/.test(f) ? 'UOB' : /citi/.test(f) ? 'Citi' : /trust/.test(f) ? 'Trust' : '';
}
function amountAfter_(t, labelRe, span) {
  const m = t.match(labelRe);
  if (!m) return null;
  const seg = t.slice(m.index + m[0].length, m.index + m[0].length + (span || 70));
  const a = seg.match(/(?:S?\$|SGD)\s*([\d,]+(?:\.\d{1,2})?)|\b([\d,]+\.\d{2})\b/);
  const v = a ? Number((a[1] || a[2]).replace(/,/g, '')) : NaN;
  return isFinite(v) ? v : null;
}
function dateAfter_(t, labelRes) {   // labels are tried most specific first
  for (const re of [].concat(labelRes)) {
    const m = t.match(re);
    if (!m) continue;
    const d = parseDate_(t.slice(m.index + m[0].length, m.index + m[0].length + 60));
    if (d) return d;
  }
  return '';
}
function parseStatement_(raw, from, subject, date) {
  const t = String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ');
  const head = String(subject || '') + ' ' + t.slice(0, 4000);
  if (!/statement|payment due|amount due|due date/i.test(head) || !/card/i.test(head)) return null;
  const R = getRules_();
  let s = null;
  for (const x of R.statement) {
    const m = t.match(x.re);
    if (!m) continue;
    const num = i => (i !== null && m[i]) ? Number(String(m[i]).replace(/[^\d.]/g, '')) : null;
    s = { total: num(x.total), min: num(x.min), due: x.due !== null ? parseDate_(m[x.due]) : '', stmt: x.stmt !== null ? parseDate_(m[x.stmt]) : '', last4: x.last4 !== null ? String(m[x.last4] || '') : '' };
    break;
  }
  if (!s) {
    const total = amountAfter_(t, /\b(?:total\s+(?:amount\s+)?(?:due|payable|outstanding)|total\s+amount\s+to\s+pay|statement\s+balance|new\s+balance|amount\s+(?:due|payable)|outstanding\s+balance)\b/i);
    const min = amountAfter_(t, /\bminimum\s+(?:payment|amount|due)(?:\s+due)?\b/i);
    const due = dateAfter_(t, [/\bpayment\s+due\s+date\b/i, /\bdue\s+date\b/i, /\b(?:please\s+)?pay\s+by\b/i, /\bpayment\s+is\s+due(?:\s+on|\s+by)?\b/i, /\bpayment\s+due(?:\s+on|\s+by)?\b/i]);
    const stmt = dateAfter_(t, [/\bstatement\s+date\b/i, /\bdate\s+of\s+statement\b/i, /\bstatement\s+(?:period\s+)?end(?:ed|ing)?\b/i]);
    const l = t.match(/(?:[x*\u2022\u00B7]{2,}[\s\-]*)+(\d{4})\b/i) || t.match(/ending\s*(?:in|with)?\s*(\d{4})\b/i);
    s = { total: total, min: min, due: due, stmt: stmt, last4: l ? l[1] : '' };
  }
  if (!s.due && date) {   // reminders often say 'due in 7 days' instead of giving a date
    const rel = t.match(/\bdue\s+in\s+(\d{1,2})\s+days?\b/i);
    if (rel) s.due = Utilities.formatDate(new Date(date.getTime() + Number(rel[1]) * 864e5), TZ, 'yyyy-MM-dd');
  }
  if (!s.due && !(s.total > 0 && /statement/i.test(head))) {
    // 'Your statement is ready' emails carry no figures, but the day they arrive tells us the statement date.
    if (date && /statement/i.test(head) && /credit card/i.test(head) && /(is|are) (now )?(ready|available|in)\b|ready for viewing/i.test(head))
      return { bank: bankOf_(from), last4: s.last4 || '', stmt: Utilities.formatDate(date, TZ, 'yyyy-MM-dd'), due: '', total: 0, min: 0, msg: Utilities.formatDate(date, TZ, 'yyyy-MM-dd'), ready: true };
    return null;   // nothing useful found
  }
  return { bank: bankOf_(from), last4: s.last4 || '', stmt: s.stmt || '', due: s.due || '', total: s.total === null ? 0 : s.total, min: s.min === null ? 0 : s.min, msg: date ? Utilities.formatDate(date, TZ, 'yyyy-MM-dd') : '' };
}
function saveStatement_(s) {
  const list = getSettings_().statements || [];
  const key = [s.bank, s.last4, s.due || s.stmt || s.msg, s.total].join('|');
  if (list.some(x => x.key === key)) return false;
  s.key = key; s.at = Date.now();
  list.push(s);
  list.sort((a, b) => (a.due || a.msg || '') < (b.due || b.msg || '') ? -1 : 1);
  setSetting_('statements', list.slice(-30));
  return true;
}
// Hourly with the other email checks. The first run also looks back about 2 1/2 months so the current bill is found.
const STMT_SENDERS = 'from:ocbc.com OR from:dbs.com OR from:uobgroup.com OR from:citibank.com OR from:trustbank.sg OR from:citibank OR from:ocbc OR from:uob OR from:posb';
function importStatements_() {
  const first = getSettings_().stmtBackfilled !== BACKEND_VERSION;   // every new script version re-reads the last 75 days once (duplicates are skipped)
  const label = GmailApp.getUserLabelByName('fh-statement') || GmailApp.createLabel('fh-statement');
  const threads = GmailApp.search('(' + STMT_SENDERS +
    getRules_().extraFrom.map(d => ' OR from:' + d).join('') + ') (subject:statement OR subject:"payment due" OR subject:"payment reminder" OR subject:"amount due") ' +
    '-label:fh-statement newer_than:' + (first ? '75d' : '3d'));
  threads.forEach(th => {
    let found = false;
    th.getMessages().forEach(msg => {
      try {
        const s = parseStatement_(msg.getPlainBody(), msg.getFrom(), msg.getSubject(), msg.getDate());
        if (s) { saveStatement_(s); found = true; }
      } catch (e) { /* try again next hour */ }
    });
    if (found) th.addLabel(label);
  });
  if (first) setSetting_('stmtBackfilled', BACKEND_VERSION);
}

// Run this by hand from the Apps Script editor (choose checkStatements, Run, then View > Logs) to see what the script finds.
// It lists each recent bank email whose subject mentions a statement or payment due, and what was read from it.
function checkStatements() {
  const th = GmailApp.search('(' + STMT_SENDERS + getRules_().extraFrom.map(d => ' OR from:' + d).join('') + ') (subject:statement OR subject:"payment due" OR subject:"payment reminder" OR subject:"amount due") newer_than:75d', 0, 15);
  Logger.log('Bank emails found: ' + th.length + '. Statements saved so far: ' + (getSettings_().statements || []).length);
  th.forEach(t => t.getMessages().forEach(m => {
    let r = null;
    try { r = parseStatement_(m.getPlainBody(), m.getFrom(), m.getSubject(), m.getDate()); } catch (e) { r = 'error: ' + e; }
    Logger.log(Utilities.formatDate(m.getDate(), TZ, 'd MMM') + ' | ' + m.getFrom().replace(/<.*>/, '').trim() + ' | ' + m.getSubject() + ' | ' + (r ? JSON.stringify(r) : 'nothing readable found'));
  }));
}

/* ---------- optional: bank emails (daily) ---------- */
// Reads alert emails every 10 minutes. If one day's runs add up to more than 55 minutes (Google allows about 90 for a free account),
// it drops to hourly until the next day, so the other timers never run out of allowance.
function importEmails() {
  const t0 = Date.now();
  try { importEmailsRun_(); } finally { try { pace_(Date.now() - t0); } catch (e) { /* pacing is optional */ } }
}
function pace_(ms) {
  const p = PropertiesService.getScriptProperties();
  const day = Utilities.formatDate(new Date(), TZ, 'yyyyMMdd');
  const used = (p.getProperty('RUN_DAY') === day ? Number(p.getProperty('RUN_MS') || 0) : 0) + ms;
  p.setProperty('RUN_DAY', day); p.setProperty('RUN_MS', String(used));
  const want = used > 55 * 60000 ? '60' : '10';
  if (p.getProperty('IMPORT_EVERY') !== want) setImportTrigger_(want);
}
function setImportTrigger_(every) {
  ScriptApp.getProjectTriggers().filter(x => x.getHandlerFunction() === 'importEmails').forEach(x => ScriptApp.deleteTrigger(x));
  const b = ScriptApp.newTrigger('importEmails').timeBased();
  (every === '10' ? b.everyMinutes(10) : b.everyHours(1)).create();
  PropertiesService.getScriptProperties().setProperty('IMPORT_EVERY', every);
}
function importEmailsRun_() {
  const label = GmailApp.getUserLabelByName('expense-logged') || GmailApp.createLabel('expense-logged');   // every message in it was logged
  const checked = GmailApp.getUserLabelByName('fh-checked') || GmailApp.createLabel('fh-checked');         // looked at, nothing to log: left alone
  // Whenever the script or its bank formats change, alerts that could not be read before get a fresh look (last 30 days).
  // Anything already logged is skipped as a duplicate, so this is safe to repeat.
  const sig = BACKEND_VERSION + '|' + getRules_().sig;
  let win = '5d';
  if (getSettings_().rulesSig !== sig) {
    win = '30d';
    try {
      GmailApp.search('label:fh-checked -label:expense-logged in:anywhere -in:spam newer_than:30d', 0, 100).forEach(th => th.removeLabel(checked));
      setSetting_('rulesSig', sig);
    } catch (e) { win = '5d'; }
  }
  const threads = GmailApp.search('((from:ocbc.com OR from:dbs.com OR from:uobgroup.com OR from:citibank.com OR from:trustbank.sg' +
    getRules_().extraFrom.map(d => ' OR from:' + d).join('') + ') ' +
    '(subject:transaction OR subject:alert OR subject:charge OR subject:payment) OR subject:"NETS QR payment" OR subject:"Overseas transaction" OR subject:"Deposit in your account" OR subject:"funds transfer"' +
    getRules_().extraSubjects.map(w => ' OR subject:"' + w + '"').join('') + ') ' +
    '-label:expense-logged -label:fh-checked in:anywhere -in:spam newer_than:' + win, 0, 100);
  // Optional tidy-up (Money tab > Keep my inbox tidy): once every message in a thread is logged, archive or trash it.
  // Anything that could not be read, OTPs and statements ('ignored') stay in the inbox untouched.
  const mode = String(getSettings_().autoClean || 'trash');
  threads.forEach(th => {
    let allLogged = true, failed = false;
    th.getMessages().forEach(msg => {
      try {
        const body = msg.getPlainBody();
        const r = handleText_(body, 'Email', msg.getDate(), true, true);  // strict: known formats only
        let ok = !!(r && r.ok && !/^ignored/.test(String(r.result || '')));
        if (!ok && r && r.error === 'unparsed') {
          const lr = learnAlert_(msg, body);                 // new wording from a known bank: work it out and log it for checking
          if (lr && lr.ok) ok = true; else rememberUnread_(msg, body);   // still unclear: shown in the app to add by hand
        }
        if (ok) forgetUnread_(msg.getId()); else allLogged = false;
      } catch (e) { failed = true; }
    });
    if (failed) return;            // try again next hour
    if (!allLogged) { th.addLabel(checked); return; }
    th.addLabel(label);
    if (mode !== 'off') tidyThread_(th, mode);
  });
  // Emails logged by an earlier version were labelled but left in the inbox: clear those too (read-only check, nothing is logged twice).
  if (mode !== 'off') {
    GmailApp.search('label:expense-logged in:inbox -label:fh-checked newer_than:30d', 0, 60).forEach(th => {
      let ok = true;
      th.getMessages().forEach(msg => { try { if (!isLoggable_(msg.getPlainBody())) ok = false; } catch (e) { ok = false; } });
      if (ok) tidyThread_(th, mode); else th.addLabel(checked);
    });
  }
  try { importStatements_(); } catch (e) { /* statements are optional */ }
}

// A bank changed the wording of its alert. When the sender is a known bank and the message plainly reads like a card payment
// (spending word, card hint, amount, merchant), log it as 'auto-detected, please check' instead of dropping it. It lands in
// Review, and the person confirms or corrects it once. Anything less clear goes to the "not read" card instead.
function learnAlert_(msg, body) {
  const from = String(msg.getFrom() || '').toLowerCase();
  const known = bankOf_(from) || getRules_().extraFrom.some(d => from.indexOf(String(d).toLowerCase()) >= 0);
  if (!known) return null;
  const flat = String(body || '').replace(/\s+/g, ' ').trim();
  if (HARD_NOISE_RE.test(flat)) return null;
  const p = parseGeneric_(flat);
  if (!p) return null;
  const amt = parseAmount_(p.amount);
  if (!(amt > 0) || amt > 100000) return null;
  const r = addTransaction_(p.merchant, amt, 'Email: ' + (bankOf_(from) || 'bank') + ' (new format)', msg.getDate(), 'auto-detected, please check', p.cur);
  return { ok: true, result: r };
}

/* ---------- alerts the app could not read: kept in the person's own sheet settings, shown in the app ---------- */
function rememberUnread_(msg, body) {
  const flat = String(body || '').replace(/\s+/g, ' ').trim();
  if (!/(?:SGD|S\$|\$|USD|EUR|MYR|HKD|GBP|JPY)\s?[\d,]+\.\d{2}/i.test(flat) || SOFT_NOISE_RE.test(flat)) return;     // no amount in it: not a payment alert
  if (HARD_NOISE_RE.test(flat)) return;                                       // passcodes, statements and the like
  const id = msg.getId(), list = getSettings_().unread || [];
  if (list.some(x => x.id === id)) return;
  const a = flat.match(/(?:SGD|S\$|\$)\s?([\d,]+\.\d{2})/i);
  list.push({ id: id, t: msg.getDate().getTime(), bank: bankOf_(msg.getFrom()), amt: a ? parseAmount_(a[1]) : 0, text: flat.slice(0, 700) });
  setSetting_('unread', list.slice(-20));
}
function forgetUnread_(id) {
  const list = getSettings_().unread || [];
  if (list.some(x => x.id === id)) setSetting_('unread', list.filter(x => x.id !== id));
}

function tidyThread_(th, mode) {
  try { if (mode === 'trash') th.moveToTrash(); else { th.markRead(); th.moveToArchive(); } } catch (e) { /* leave it */ }
}
// True when an alert is one the app reads as a payment or money in (used to clear old emails without logging them again).
function isLoggable_(text) {
  if (parseIncoming_(text)) return true;
  const p = parseBankText_(text, true);
  return !!(p && !p.ignore);
}

// Remembers which channel (Email, SMS, Apple Pay) reported payments for which card, even when the payment was a duplicate,
// so Settings can show where notifications can be turned off. One small write per channel per day.
function noteChannel_(source) {
  try {
    const grp = String(source).split(':')[0].trim();
    const rest = String(source).slice(String(source).indexOf(':') + 1).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40);
    const key = grp + '|' + rest, today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    const cache = CacheService.getScriptCache();
    if (cache.get('ch_' + key) === today) return;
    const ch = getSettings_().channels || {};
    ch[key] = { first: (ch[key] && ch[key].first) || today, last: today };
    const keys = Object.keys(ch);
    if (keys.length > 40) keys.sort((a, b) => String(ch[a].last).localeCompare(String(ch[b].last))).slice(0, keys.length - 40).forEach(k => delete ch[k]);
    setSetting_('channels', ch);
    cache.put('ch_' + key, today, 21600);
  } catch (e) { /* optional */ }
}

/* ---------- auto-categorisation (free, no API) ---------- */
function norm_(s) {
  return s.toLowerCase().replace(/[^a-z0-9. ]/g, ' ').replace(/\s+/g, ' ').trim();
}

let COMPILED_ = null;
function compile_() {
  if (COMPILED_) return COMPILED_;
  const list = [];
  const add = (cat, k) => {
    const kw = norm_(k);
    if (!kw) return;
    const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    list.push({ cat: cat, len: kw.length, re: new RegExp('\\b' + esc + (kw.length <= 4 ? '\\b' : '')) });
  };
  Object.keys(CODEBOOK).forEach(cat => CODEBOOK[cat].forEach(k => add(cat, k)));
  const rc = getRules_().codebook;   // extra keywords shipped from GitHub
  Object.keys(rc).forEach(cat => rc[cat].forEach(k => add(cat, k)));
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
    return welcomePage_(ScriptApp.getService().getUrl(), secret);
  }
  if (!e.parameter.k && e.parameter.format !== 'json') {   // a person pasted the bare link into a browser: explain instead of a bare error (no link or secret shown)
    return HtmlService.createHtmlOutput('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px -apple-system,Segoe UI,Roboto,sans-serif;max-width:460px;margin:12vh auto;padding:0 20px;color:#222">' +
      '<h2 style="margin:0 0 8px">Not authorised</h2><p>This link is private. It only works together with your secret, so opening it on its own shows this page.</p>' +
      '<p><b>To open your app:</b> use the FinancialHub icon on your iPhone Home Screen.</p>' +
      '<p><b>Setting up, or lost the setup page?</b> In your Google Sheet choose <b>FinancialHub</b>, then <b>2. Show my phone link again</b>. Then open your Web app link in <b>Safari on your iPhone</b> within the hour.</p></body>')
      .setTitle('FinancialHub').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  if ((e.parameter.k || '') !== secret) return ContentService.createTextOutput('Not authorised');
  const offset = parseInt(e.parameter.o, 10) || 0;
  let data = null, error = '';
  try { data = getDashboardData(offset); } catch (ex) { error = String(ex); }
  if (e.parameter.format === 'json') {   // used by the home-screen app (index.html hosted outside Google)
    return ContentService.createTextOutput(JSON.stringify({ data: data, error: error, offset: offset, cats: CATS, v: BACKEND_VERSION }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  // Opened in a browser: send the person to the shared app, signed in with this sheet's link and secret.
  const link = FRONTEND_URL + '#u=' + encodeURIComponent(ScriptApp.getService().getUrl()) + '&k=' + encodeURIComponent(secret);
  return HtmlService.createHtmlOutput('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_top">' +
    '<script>window.top.location.replace(' + JSON.stringify(link) + ');</script><a href="' + link.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '">Open FinancialHub</a>')
    .setTitle('FinancialHub').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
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
    if (d.action === 'autoClean') {
      const m = ['off', 'archive', 'trash'].indexOf(d.mode) >= 0 ? d.mode : 'off';
      setSetting_('autoClean', m);
      return { ok: true };
    }
    if (d.action === 'cards') return { ok: true, cards: saveCards_(d.cards || []) };
    if (d.action === 'income') { setSetting_('income', d.income || {}); return { ok: true }; }
    if (d.action === 'buddy') { setSetting_('buddy', d.buddy || {}); return { ok: true }; }
    if (d.action === 'pax') {            // shared spending: who the person covers, answered questions, covered payments
      const x = d.pax || {}, ids = v => (Array.isArray(v) ? v : []).map(i => String(i).slice(0, 40)).slice(-600);
      const out = { n: String(x.n || '').slice(0, 30), off: !!x.off, c: ids(x.c).slice(-400), a: ids(x.a) };
      if (x.lc === true || x.lc === false) out.lc = x.lc;
      if (x.pc && typeof x.pc === 'object' && !Array.isArray(x.pc)) {      // part of a bill covered for someone, by payment id
        out.pc = {};
        Object.keys(x.pc).slice(-400).forEach(k => { const a = Number(x.pc[k]); if (a > 0 && a < 1000000) out.pc[String(k).slice(0, 40)] = Math.round(a * 100) / 100; });
      }
      setSetting_('pax', out);
      return { ok: true };
    }
    if (d.action === 'addManual' || d.action === 'unreadAdd') {     // a payment typed in by the person, or one the app could not read
      const amt = parseAmount_(d.amount);
      if (!(amt > 0) || amt > 1000000) return { ok: false, error: 'Enter an amount above 0' };
      const merchant = String(d.merchant || '').trim().slice(0, 60);
      if (!merchant) return { ok: false, error: 'Enter who you paid' };
      let when = new Date(Number(d.t));
      if (isNaN(when.getTime()) || when.getTime() > Date.now() + 864e5) when = new Date();
      const r = addTransaction_(merchant, amt, d.source ? String(d.source).slice(0, 40) : 'Added by hand', when, '', 'SGD');
      if (d.action === 'unreadAdd') setSetting_('unread', (getSettings_().unread || []).filter(x => x.id !== String(d.id)));
      return { ok: true, result: r };
    }
    if (d.action === 'unreadDismiss') {
      setSetting_('unread', (getSettings_().unread || []).filter(x => x.id !== String(d.id)));
      return { ok: true };
    }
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
    if (c.product !== 'none') a.push(String(c.name || '').toLowerCase().replace(/\u2019/g, "'"));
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
      const low = title.toLowerCase().replace(/\u2019/g, "'");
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
  const t = String(raw || '').replace(/\r/g, '').replace(/[\u00a0\u2007\u202f]/g, ' ');
  let m;
  for (const x of getRules_().incoming) {   // formats shipped from GitHub are tried first
    if ((m = t.replace(/\n+/g, ' ').match(x.re)) && m[x.amount])
      return { cur: x.cur === null ? 'SGD' : (m[x.cur] || 'SGD'), amount: m[x.amount], from: x.from === null ? '' : String(m[x.from] || '').trim(), source: x.source };
  }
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
  if ((m = flat.match(/\b(?:you(?:'ve|\u2019ve| have)? received|incoming (?:paynow|transfer|fund transfer) of)\s+(?:a (?:paynow |transfer )?of\s+)?([A-Z]{3}|S\$|\$)\s?([\d,]+\.\d{2})\s+from\s+(.+?)(?:\s+(?:via|on|at|to|into|ref)\b|[.,;!]|$)/i)))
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
    // Two payments of the same amount at the same time from DIFFERENT people are two deposits, not a duplicate.
    const nm = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const sameWho = (a, b) => { a = nm(a); b = nm(b); return !a || !b || a.indexOf(b) === 0 || b.indexOf(a) === 0; };
    const dup = loadIncoming_().find(x => Math.abs(x.a - amount) < 0.011 && Math.abs(x.t - date.getTime()) < 20 * 60000 && sameWho(x.from, from));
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
function setupFromMenu() {
  setup();
  SpreadsheetApp.getUi().alert('Set up done.\n\nNext: Extensions > Apps Script > Deploy > New deployment > type Web app, ' +
    'Execute as Me, Who has access Anyone > Deploy. Then open the Web app link it shows, on her iPhone.');
}

// Lets the web app link show the phone setup page again (for 1 hour).
function showPhoneLinkAgain() {
  PropertiesService.getScriptProperties().setProperty('LINK_OPEN_UNTIL', String(Date.now() + 60 * 60000));
  const msg = 'For the next hour, opening your web app link (Apps Script > Deploy > Manage deployments) shows the phone setup page again.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

function welcomePage_(url, secret) {
  const link = FRONTEND_URL + '#u=' + encodeURIComponent(url) + '&k=' + encodeURIComponent(secret);
  const esc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_top">' +
    '<style>body{font:16px/1.45 -apple-system,system-ui,sans-serif;margin:0;background:#eef2f3;color:#10282c}main{max-width:520px;margin:0 auto;padding:28px 20px}' +
    'h1{font-size:26px;margin:0 0 6px}.c{background:#fff;border-radius:18px;padding:18px;margin:16px 0;box-shadow:0 6px 20px -12px rgba(16,40,44,.3)}' +
    'a.b{display:block;text-align:center;background:#0b7a75;color:#fff;text-decoration:none;font-weight:600;padding:14px;border-radius:14px;margin-top:10px}' +
    'code{display:block;word-break:break-all;background:#eef2f3;border-radius:10px;padding:10px;font-size:13px;margin-top:6px;-webkit-user-select:all;user-select:all}small{color:#4d6468}</style>' +
    '<main><h1>FinancialHub is ready</h1><small>This page stays available for a few hours after setup. Keep your link and secret private.</small>' +
    '<div class="c"><b>Guide step 2: the app</b><br><small>On your iPhone, in Safari:</small><a class="b" href="' + esc(link) + '">Open FinancialHub</a>' +
    '<small>Then tap the Share button (square with an up arrow; on newer iPhones tap <b>...</b> at the bottom right, then Share), scroll down and tap Add to Home Screen.</small></div>' +
    '<div class="c"><b>Guide step 3: automatic tracking</b><br><small>' + (SHORTCUT_URL ? 'Install the shortcut and paste these two when it asks. Then create the 3 automations in the guide.' : 'The Shortcuts automations need these two:') + '</small>' +
    (SHORTCUT_URL ? '<a class="b" href="' + esc(SHORTCUT_URL) + '">Install the Financial Hub shortcut</a>' : '') +
    '<p><small>Web app link</small><code>' + esc(url) + '</code></p><p><small>Secret</small><code>' + esc(secret) + '</code></p>' +
    '<small>To copy one, tap its box once, then tap Copy. Keep these private: anyone with both can see the spending.</small></div>' +
    '<p><small>Full guide: <a href="' + FRONTEND_URL + 'setup.html">' + FRONTEND_URL + 'setup.html</a></small></p></main>';
  return HtmlService.createHtmlOutput(html).setTitle('FinancialHub setup')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Merchant codebook. Each category lists keywords found in merchant names.
 * Matching ignores case/punctuation and the LONGEST matching keyword wins,
 * so "grabfood" (Food) beats "grab" (Transport) and "ntuc income" (Bills) beats "ntuc" (Groceries).
 * Keywords of 4 letters or fewer must match a whole word. Add your own any time.
 */
const CODEBOOK = {
  'Food & Dining': [
    'qlub', 'cai fan', 'qashier', 'economic rice', 'chuang yi',
    // fast food & chains
    'mcdonald', 'kfc', 'burger king', 'subway', 'jollibee', 'popeyes', 'mos burger', "carl's jr", 'shake shack', 'fatburger',
    'wendy', 'texas chicken', 'long john silver', 'pizza hut', 'domino', 'canadian pizza', 'pastamania', 'saizeriya',
    'astons', 'ayam penyet', 'ayam', 'a&w', 'old chang kee', 'mr bean', 'soya', 'yong tau foo', 'ya kun', 'toast box',
    'killiney', 'kopitiam', 'koufu', 'food republic', 'food junction', 'foodfare', 'rasapura', 'bakery', 'bread talk',
    'breadtalk', 'paris baguette', 'four leaves', 'delifrance', 'cedele', 'tiong bahru bakery', 'bengawan solo', 'bacha coffee',
    'starbucks', 'coffee bean', 'arabica', 'costa coffee', 'tim hortons', 'kopi', 'fun toast', 'the kopi',
    // bubble tea & drinks
    'gong cha', 'liho', 'koi the', 'koi cafe', 'each a cup', 'playmade', 'chicha san chen', 'tiger sugar', 'heytea', 'hey tea',
    'chagee', 'luckin', 'tealive', 'bubble tea', 'boba', 'juice', 'fruit tea', 'milk tea', 'mixue', 'r&b tea',
    // restaurants
    'din tai fung', 'paradise', 'crystal jade', 'putien', 'imperial treasure', 'tim ho wan', 'swee choon', 'jumbo seafood',
    'song fa', 'hawker chan', 'liao fan', 'haidilao', 'hai di lao', 'wok hey', 'sushi express', 'genki', 'sushiro', 'ichiban',
    'yoshinoya', 'ootoya', 'ajisen', 'ippudo', 'marutama', 'tonkotsu', 'kimbap', 'bonchon', 'seoul garden', 'sambal', 'zam zam',
    'nando', 'fish & co', 'swensen', 'ponderosa', 'tony roma', 'outback', 'hard rock cafe', 'wild honey', 'summer pavilion',
    'ding tai', 'dian xiao er', 'tai er', 'xiang xiang', 'lau pa sat', 'maxwell', 'newton food', 'chomp chomp', 'geylang',
    // delivery / dining platforms
    'foodpanda', 'deliveroo', 'grabfood', 'grab food', 'shopeefood', 'shopee food', 'oddle', 'burpple', 'chope', 'eatigo',
    'tablecheck', 'capitaland dine', 'dine in', 'beyond the vines', 'foodline', 'fooddelivery',
    // generic words
    'restaurant', 'cafe', 'caffe', 'coffee', 'bistro', 'kitchen', 'bbq', 'grill', 'eatery', 'canteen', 'food court', 'foodcourt',
    'hawker', 'catering', 'dessert', 'gelato', 'ice cream', 'pasta', 'pizza', 'sushi', 'ramen', 'noodle', 'prata', 'laksa',
    'hotpot', 'steamboat', 'dim sum', 'bak kut teh', 'satay', 'mala', 'nasi', 'curry', 'seafood', 'dumpling', 'bar & grill',
    'brewery', 'taproom', 'wine bar', 'tavern', 'gastro', 'diner', 'roti', 'kebab', 'teppanyaki', 'izakaya', 'yakiniku',
    'burger', 'chicken rice', 'wanton', 'porridge', 'congee', 'popiah', 'rojak', 'char kway', 'fishball', 'minced meat'
  ],

  'Groceries': [
    'ntuc fairprice', 'fairprice', 'fair price', 'ntuc fp', 'fp xtra', 'fpxtra', 'ntuc finest', 'cold storage', 'sheng siong', 'giant',
    'don don donki', 'donki', 'redmart', 'mustafa', 'meidi-ya', 'meidiya', 'marketplace', 'market place', "jasons", 'little farms',
    'huber', "ryan's grocery", 'fresh fruit', 'fruit', 'vegetable', 'butcher', '7-eleven', '7 eleven', 'cheers', 'dairy farm',
    'supermarket', 'hypermarket', 'minimart', 'mini mart', 'provision', 'wet market', 'happyfresh', 'happy fresh', 'amazon fresh',
    'frozen', 'seafood market', 'fish monger', 'sinsin', 'bee cheng hiang', 'bengawan', 'tesco', 'mydin', 'aeon big', 'lotus',
    'prime supermarket', 'hao mart', 'jaya grocer', 'village grocer', 'ntuc'
  ],

  'Transport': [
    'grab', 'grabtaxi', 'grab ride', 'gojek', 'tada', 'ryde', 'comfortdelgro', 'comfort delgro', 'cdg', 'cdg zig', 'trans-cab', 'trans cab',
    'premier taxi', 'strides', 'simplygo', 'simply go', 'sbs transit', 'smrt', 'ez-link', 'ezlink', 'ez link', 'transitlink', 'lta',
    'bluesg', 'blue sg', 'getgo', 'shariot', 'tribecar', 'carpark', 'car park', 'parking', 'parking.sg', 'erp', 'toll', 'shell',
    'esso', 'caltex', 'spc', 'sinopec', 'petrol', 'fuel', 'onemotoring', 'one motoring', 'motorist', 'tyre', 'autocare', 'car wash',
    'taxi', 'cab', 'bus', 'mrt', 'lrt', 'train', 'ferry', 'bike', 'scooter', 'beam', 'causeway link', 'cw1', 'transtar', 'aeroline'
  ],

  'Shopping': [
    'bridal', 'wedding', 'best-electri', 'best electri',
    'panduo', 'pinduoduo', 'weixin', 'wechat', 'tmall', 'jd.com', 'xianyu', '1688', 'alipay',
    'shopee', 'lazada', 'lazmall', 'amazon', 'taobao', 'qoo10', 'temu', 'shein', 'zalora', 'aliexpress', 'ebay', 'carousell', 'fave',
    'ikea', 'courts', 'harvey norman', 'challenger', 'best denki', 'gain city', 'uniqlo', 'zara', 'h&m', 'cotton on', 'muji', 'daiso',
    'miniso', 'typo', 'mango', 'massimo dutti', 'charles & keith', 'charles and keith', 'pedro', 'love bonito', 'in good company',
    'adidas', 'nike', 'decathlon', 'sports direct', 'running lab', 'puma', 'new balance', 'skechers', 'crocs', 'birkenstock',
    'kinokuniya', 'popular bookstore', 'popular book', 'times bookstore', 'mph', 'art friend', 'spotlight', 'apple store',
    'apple retail', 'samsung', 'toys r us', 'toys', 'lego', 'mothercare', 'baby kingdom', 'motherswork', 'pet lovers', 'pet lover',
    'pets', 'florist', 'flowers', 'tangs', 'isetan', 'robinsons', 'takashimaya', 'sephora', 'bookstore', 'boutique',
    'fashion', 'jewel', 'jewellery', 'goldheart', 'poh heng', 'lee hwa', 'pandora', 'swarovski', 'tiffany', 'cartier', 'gucci',
    'louis vuitton', 'prada', 'coach', 'michael kors', 'kate spade', 'mall', 'department store', 'iherb', 'optics',
    'gift', 'stationery', 'hardware', 'furniture', 'lighting', 'mattress', 'laundry', 'dry clean', 'tailor', 'camera', 'phone shop'
  ],

  'Bills & Utilities': [
    'singtel', 'starhub', 'm1', 'simba', 'circles.life', 'circles life', 'giga', 'myrepublic', 'whizcomms', 'viewqwest', 'sp services',
    'sp group', 'spgroup', 'pub', 'city energy', 'senoko', 'geneco', 'keppel electric', 'union power', 'tuas power', 'iras', 'cpf',
    'town council', 'hdb', 'condo', 'mcst', 'management corporation', 'property management', 'aia', 'prudential', 'great eastern',
    'ntuc income', 'income insurance', 'manulife', 'fwd', 'allianz', 'axa', 'china life', 'singlife', 'hsbc life', 'insurance',
    'assurance', 'giro', 'bill payment', 'utilities', 'electricity', 'broadband', 'telco', 'property tax', 'road tax', 'season parking',
    'sp mobile', 'mobile plan', 'gomo', 'redone', 'rent', 'rental', 'maintenance fee', 'conservancy'
  ],

  'Health': [
    'guardian', 'watsons', 'unity', 'raffles medical', 'parkway', 'mount elizabeth', 'gleneagles', 'mount alvernia', 'sgh', 'ttsh',
    'nuh', 'kkh', 'polyclinic', 'healthway', 'clinic', 'pharmacy', 'dental', 'dentist', 'physio', 'chiropractic', 'tcm', 'eu yan sang',
    'optical', 'optometrist', 'medical', 'hospital', 'doctor', 'vitamin', 'gnc', 'wellness', 'fitness first', 'anytime fitness',
    'activesg', 'active sg', 'gym', 'yoga', 'pilates', 'virgin active', 'f45', 'barry', 'crossfit', 'vet', 'veterinary', 'animal clinic',
    'health', 'medicine', 'diagnostic', 'screening', 'specialist', 'orthodontic', 'eye centre', 'swimming', 'sports hall'
  ],

  'Entertainment': [
    'golden village', 'gv', 'shaw', 'cathay cineplex', 'filmgarde', 'cinema', 'movie', 'sistic', 'ticketmaster', 'timezone',
    'bowling', 'karaoke', 'k box', 'teo heng', 'sentosa', 'universal studios', 'rws', 'resorts world', 'aquarium', 'zoo',
    'bird paradise', 'gardens by the bay', 'science centre', 'artscience', 'escape room', 'trampoline', 'arcade', 'playstation',
    'nintendo', 'xbox', 'steam', 'epic games', 'blizzard', 'riot games', 'google play', 'app store', 'mobile legends', 'concert',
    'theatre', 'museum', 'attraction', 'amusement', 'billiard', 'laser tag', 'go kart', 'paintball', 'nightclub'
  ],

  'Subscriptions': [
    'netflix', 'spotify', 'disney', 'youtube premium', 'youtube', 'apple.com/bill', 'apple music', 'apple tv', 'icloud', 'google one',
    'google storage', 'dropbox', 'chatgpt', 'openai', 'anthropic', 'claude.ai', 'microsoft', 'adobe', 'canva', 'notion', 'hbo',
    'viu', 'iqiyi', 'amazon prime', 'prime video', 'kindle', 'audible', 'tidal', 'straits times', 'business times', 'bloomberg',
    'linkedin', 'duolingo', 'headspace', 'strava', 'zoom', 'github', 'nordvpn', 'expressvpn', 'subscription', 'membership', 'patreon',
    'onlyfans', 'medium.com', 'substack', 'masterclass', 'grammarly', 'lastpass', '1password'
  ],

  'Education': [
    'school', 'tuition', 'enrichment', 'kumon', 'mindchamps', 'tutor', 'coursera', 'udemy', 'skillsfuture', 'university', 'nus', 'ntu',
    'smu', 'sim', 'polytechnic', 'kindergarten', 'childcare', 'preschool', 'my first skool', 'pcf', 'moe', 'learning', 'academy',
    'college', 'institute', 'education', 'lesson', 'workshop', 'course', 'seminar', 'training', 'exam', 'ielts', 'toefl'
  ],

  'Travel': [
    'singapore airlines', 'sia', 'scoot', 'flyscoot', 'jetstar', 'airasia', 'tigerair', 'cathay pacific', 'emirates', 'qantas',
    'airline', 'airways', 'airlines', 'agoda', 'booking.com', 'expedia', 'trip.com', 'ctrip', 'airbnb', 'klook', 'kkday', 'traveloka',
    'hotels.com', 'marriott', 'hilton', 'hyatt', 'accor', 'ibis', 'novotel', 'shangri-la', 'fullerton', 'mandarin oriental', 'hotel',
    'resort', 'hostel', 'changi', 'visa', 'immigration', 'travelex', 'forex', 'money changer', 'moneychanger', 'luggage', 'tour',
    'holiday', 'travel agency', 'cruise', 'royal caribbean', 'genting', 'dream cruise', 'star cruise'
  ],

  'Personal Care': [
    'salon', 'hair', 'barber', 'spa', 'massage', 'nail', 'lash', 'brow', 'beauty', 'facial', 'waxing', 'sasa', 'innisfree', 'mac cosmetics',
    'the body shop', 'bath & body', 'kiehl', 'laneige', 'shiseido', 'lush', 'toni & guy', 'toni guy', 'toni&guy', 'shunji matsuo',
    'hairdresser', 'aesthetic', 'skincare', 'cosmetic', 'perfume', 'fragrance', 'reflexology', 'foot massage', 'threading', 'tattoo'
  ],

  'Transfers': [
    'paynow', 'atm', 'cash withdrawal', 'cash advance', 'transfer', 'remittance', 'western union', 'wise', 'instarem', 'revolut',
    'paypal', 'top up', 'topup', 'nets', 'grabpay', 'paylah', 'genie', 'gpay', 'google pay', 'venmo', 'cash'
  ]
};

return { version: BACKEND_VERSION, doGet: doGet, doPost: doPost, setup: setup, importEmails: importEmails, checkStatements: checkStatements, checkCardNews: checkCardNews, owedReminders: owedReminders, setupFromMenu: setupFromMenu, showPhoneLinkAgain: showPhoneLinkAgain };
})()
