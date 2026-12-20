// FinancialHub home-screen widget for the free Scriptable app.
// Shows your buddy, this month's spend, a category pie and your 5 latest payments.
// Tap the widget to open the live app (with your buddy) inside Scriptable.
//
// The easy way: in the app, Home > Add widget > Copy my widget. It fills in the two values below for you.
// Or paste them yourself (the same ones you used to set up the app).
// 2. In Scriptable press the play button once to preview and allow access.
// 3. Add a Scriptable widget to your Home Screen, long-press it, Edit Widget, choose this script.
//    Medium or Large works best. Large shows everything.

const WEB_APP_URL = "PASTE_YOUR_WEB_APP_URL_HERE";   // ends with /exec
const SECRET = "PASTE_YOUR_SECRET_HERE";
const APP_URL = "https://elk-apps.github.io/FinancialHub/";   // change only if you host the app yourself

// ---------------------------------------------------------------------------
const DARK = Device.isUsingDarkAppearance();
const BG = new Color(DARK ? "#16201f" : "#ffffff");
const INK = new Color(DARK ? "#f1f5f4" : "#10302c");
const INK2 = new Color(DARK ? "#a9b9b6" : "#5b6f6b");
const CAT = {
  "Food & Dining": "#e27b3f", "Groceries": "#4fb392", "Transport": "#3f7fdc", "Shopping": "#d9699a",
  "Bills & Utilities": "#e7a93a", "Travel": "#7a62d6", "Health": "#e0594f", "Entertainment": "#9b6bd1",
  "Subscriptions": "#5f8fd0", "Education": "#44a3b5", "Transfers": "#8e9ea4", "Other": "#8e9ea4"
};
const REST = "#8e9ea4";
const fm = FileManager.local();
const dir = fm.joinPath(fm.documentsDirectory(), "financialhub");
if (!fm.fileExists(dir)) fm.createDirectory(dir);

function money(n) {
  return Number(n).toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function summarise(j) {
  const d = j.data, mine = r => (r.sh == null ? r.a : r.sh);
  let total = 0; const cat = {};
  d.rows.forEach(r => { total += mine(r); cat[r.c] = (cat[r.c] || 0) + mine(r); });
  const cats = Object.keys(cat).map(k => ({ c: k, a: cat[k] })).sort((x, y) => y.a - x.a);
  const b = (d.settings && d.settings.buddy) || {};
  return {
    label: String(d.label || "").split(" ")[0], total: total, prev: d.prevTotal || 0, dim: d.dim || 30,
    day: Math.max(1, Math.ceil(((d.nowMs || Date.now()) - d.monthStart) / 864e5)),
    cats: cats, recent: d.rows.slice(0, 5).map(r => ({ m: r.m, a: mine(r), c: r.c, t: r.t })),
    buddy: { pet: b.hatched === false ? "" : (b.pet || ""), nick: b.nick || "" }
  };
}

async function loadData() {
  const cache = fm.joinPath(dir, "widget.json");
  try {
    const req = new Request(WEB_APP_URL + "?k=" + encodeURIComponent(SECRET) + "&format=json&o=0");
    req.timeoutInterval = 25;
    const j = await req.loadJSON();
    if (j && j.data) { const w = summarise(j); fm.writeString(cache, JSON.stringify(w)); return { w: w, stale: false }; }
  } catch (e) { /* offline: fall back to the last copy */ }
  if (fm.fileExists(cache)) return { w: JSON.parse(fm.readString(cache)), stale: true };
  return null;
}

async function loadPet(key) {
  const k = key || "egg";
  const f = fm.joinPath(dir, "pet-" + k + ".png");
  if (fm.fileExists(f)) return fm.readImage(f);
  try {
    const img = await new Request(APP_URL + "pet-" + k + ".png").loadImage();
    fm.writeImage(f, img);
    return img;
  } catch (e) { return null; }
}

function pace(w) {
  if (!(w.prev > 0) || w.day < 4) return { mood: "ok", line: "Looking good so far." };
  const r = w.total / (w.prev * w.day / w.dim);
  if (r > 1.15) return { mood: "rain", line: "Spending is running ahead of last month." };
  if (r < 0.85) return { mood: "good", line: "Nicely under last month's pace!" };
  return { mood: "ok", line: "Right on track this month." };
}

function donut(cats, total, size) {
  const dc = new DrawContext();
  dc.size = new Size(size, size);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const cx = size / 2, cy = size / 2, R = size / 2 - 1, r = R * 0.6;
  const list = cats.slice(0, 5);
  const rest = cats.slice(5).reduce((s, c) => s + c.a, 0);
  if (rest > 0) list.push({ c: "Everything else", a: rest });
  let a0 = -Math.PI / 2;
  if (!(total > 0)) {
    dc.setFillColor(new Color(DARK ? "#26332f" : "#e8eeec"));
    dc.fillEllipse(new Rect(cx - R, cy - R, 2 * R, 2 * R));
  } else {
    list.forEach(c => {
      const sweep = 2 * Math.PI * c.a / total;
      const steps = Math.max(2, Math.ceil(sweep / 0.05));
      const pts = [new Point(cx, cy)];
      for (let i = 0; i <= steps; i++) {
        const t = a0 + sweep * i / steps;
        pts.push(new Point(cx + R * Math.cos(t), cy + R * Math.sin(t)));
      }
      const path = new Path();
      path.addLines(pts);
      path.closeSubpath();
      dc.addPath(path);
      dc.setFillColor(new Color(CAT[c.c] || REST));
      dc.fillPath();
      dc.addPath(path);
      dc.setStrokeColor(BG);
      dc.setLineWidth(2);
      dc.strokePath();
      a0 += sweep;
    });
  }
  dc.setFillColor(BG);
  dc.fillEllipse(new Rect(cx - r, cy - r, 2 * r, 2 * r));
  dc.setFont(Font.boldRoundedSystemFont(size * 0.13));
  dc.setTextColor(INK);
  dc.setTextAlignedCenter();
  dc.drawTextInRect("S$" + Math.round(total).toLocaleString("en-SG"), new Rect(cx - r, cy - size * 0.08, 2 * r, size * 0.18));
  return { img: dc.getImage(), list: list };
}

function dayLabel(t) {
  const d = new Date(t), n = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  const y = new Date(n.getTime() - 864e5);
  const time = d.toLocaleTimeString("en-SG", { hour: "numeric", minute: "2-digit" });
  if (same(d, n)) return "Today, " + time;
  if (same(d, y)) return "Yesterday, " + time;
  return d.toLocaleDateString("en-SG", { day: "numeric", month: "short" });
}

function text(stack, s, size, color, bold, lines) {
  const t = stack.addText(String(s));
  t.font = bold ? Font.boldRoundedSystemFont(size) : Font.mediumRoundedSystemFont(size);
  t.textColor = color;
  if (lines) t.lineLimit = lines;
  return t;
}

function payRow(parent, r, big) {
  const row = parent.addStack(); row.centerAlignContent();
  const dot = row.addText("\u25CF"); dot.font = Font.systemFont(big ? 11 : 9); dot.textColor = new Color(CAT[r.c] || REST);
  row.addSpacer(6);
  const mid = row.addStack(); mid.layoutVertically();
  text(mid, r.m, big ? 12.5 : 11.5, INK, true, 1);
  text(mid, dayLabel(r.t), big ? 9.5 : 9, INK2, false, 1);
  row.addSpacer();
  text(row, "S$" + money(r.a), big ? 12.5 : 11.5, INK, true, 1);
}

async function build(family, d) {
  const w = new ListWidget();
  w.backgroundColor = BG;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  w.url = "scriptable:///run?scriptName=" + encodeURIComponent(Script.name()) + "&open=1";
  const data = d && d.w;
  if (!data) {
    w.setPadding(16, 16, 16, 16);
    text(w, "FinancialHub", 16, INK, true);
    w.addSpacer(6);
    text(w, "Could not load. Check the web app link and secret at the top of this script, then run it once.", 12, INK2, false, 6);
    return w;
  }
  const pet = await loadPet(data.buddy.pet);
  const nick = data.buddy.nick || (data.buddy.pet ? "Your buddy" : "Your egg");
  const pc = pace(data);
  const diff = data.prev > 0 ? data.total - data.prev : null;
  const offline = () => { if (d.stale) { w.addSpacer(); text(w, "Offline, showing the last update", 9, INK2, false, 1); } };

  if (family === "small") {
    w.setPadding(12, 12, 10, 12);
    const top = w.addStack(); top.centerAlignContent();
    if (pet) { const im = top.addImage(pet); im.imageSize = new Size(46, 46); }
    top.addSpacer(8);
    const t = top.addStack(); t.layoutVertically();
    text(t, data.label, 11, INK2, false, 1);
    text(t, "S$" + Math.round(data.total).toLocaleString("en-SG"), 17, INK, true, 1).minimumScaleFactor = 0.6;
    w.addSpacer(8);
    if (data.recent.length) { text(w, "Latest", 9.5, INK2, true, 1); w.addSpacer(2); payRow(w, data.recent[0], false); }
    else text(w, "No payments yet", 11, INK2, false, 1);
    offline();
    return w;
  }

  if (family === "medium") {
    w.setPadding(12, 14, 12, 14);
    const row = w.addStack();
    const left = row.addStack(); left.layoutVertically(); left.size = new Size(104, 0);
    if (pet) { const im = left.addImage(pet); im.imageSize = new Size(58, 58); }
    left.addSpacer(4);
    text(left, "S$" + money(data.total), 15, INK, true, 1).minimumScaleFactor = 0.6;
    text(left, "in " + data.label, 10.5, INK2, false, 1);
    if (diff !== null) text(left, (diff >= 0 ? "+S$" + money(diff) : "-S$" + money(-diff)) + " vs last month", 9, diff >= 0 ? new Color("#d9534f") : new Color("#2f9e63"), false, 2);
    row.addSpacer(12);
    const right = row.addStack(); right.layoutVertically();
    text(right, "Latest payments", 10.5, INK2, true, 1);
    right.addSpacer(5);
    const list = data.recent.slice(0, 3);
    if (!list.length) text(right, "Nothing yet this month", 11, INK2, false, 1);
    list.forEach(r => { payRow(right, r, false); right.addSpacer(5); });
    offline();
    return w;
  }

  // large
  const dn = donut(data.cats, data.total, 320);
  w.setPadding(14, 14, 12, 14);
  const head = w.addStack(); head.centerAlignContent();
  if (pet) { const im = head.addImage(pet); im.imageSize = new Size(64, 64); }
  head.addSpacer(10);
  const info = head.addStack(); info.layoutVertically();
  text(info, nick + " says", 11, INK2, false, 1);
  text(info, pc.line, 12.5, INK, true, 2);
  info.addSpacer(3);
  text(info, "S$" + money(data.total) + " in " + data.label, 15, INK, true, 1).minimumScaleFactor = 0.7;
  if (diff !== null) text(info, (diff >= 0 ? "S$" + money(diff) + " more" : "S$" + money(-diff) + " less") + " than last month", 10.5, diff >= 0 ? new Color("#d9534f") : new Color("#2f9e63"), false, 1);
  head.addSpacer();
  w.addSpacer(8);
  const body = w.addStack(); body.centerAlignContent();
  const di = body.addImage(dn.img); di.imageSize = new Size(108, 108);
  body.addSpacer(12);
  const lg = body.addStack(); lg.layoutVertically();
  dn.list.slice(0, 5).forEach(c => {
    const r2 = lg.addStack(); r2.centerAlignContent();
    const dot = r2.addText("\u25CF"); dot.font = Font.systemFont(9); dot.textColor = new Color(CAT[c.c] || REST);
    r2.addSpacer(5);
    text(r2, c.c, 11.5, INK, false, 1);
    r2.addSpacer();
    text(r2, data.total > 0 ? Math.round(c.a / data.total * 100) + "%" : "0%", 11.5, INK2, true, 1);
    lg.addSpacer(3);
  });
  body.addSpacer();
  w.addSpacer(8);
  text(w, "Latest payments", 11, INK2, true, 1);
  w.addSpacer(4);
  data.recent.slice(0, 5).forEach(r => { payRow(w, r, true); w.addSpacer(4); });
  offline();
  return w;
}

// ---------------------------------------------------------------------------
if (args.queryParameters && args.queryParameters.open) {
  // Tapped from the Home Screen: open the live app so you can poke your buddy.
  const wv = new WebView();
  await wv.loadURL(APP_URL + "#u=" + encodeURIComponent(WEB_APP_URL) + "&k=" + encodeURIComponent(SECRET));
  await wv.present(true);
} else {
  const d = await loadData();
  const family = config.runsInWidget ? (config.widgetFamily || "medium") : "large";
  const w = await build(family, d);
  if (config.runsInWidget) Script.setWidget(w);
  else await w.presentLarge();
}
Script.complete();
