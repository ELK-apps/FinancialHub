// FinancialHub home-screen widget for the free Scriptable app.
// Shows your buddy, this month's spend, a category pie and your 5 latest payments.
// Tap the widget to open the live app (with your buddy) inside Scriptable.
//
// 1. Paste your two values below (the same ones you used to set up the app).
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

async function loadData() {
  const cache = fm.joinPath(dir, "widget.json");
  try {
    const req = new Request(WEB_APP_URL + "?k=" + encodeURIComponent(SECRET) + "&format=widget");
    req.timeoutInterval = 25;
    const j = await req.loadJSON();
    if (j && j.w) { fm.writeString(cache, JSON.stringify(j.w)); return { w: j.w, stale: false }; }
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
  const dn = donut(data.cats, data.total, family === "large" ? 320 : 260);
  const diff = data.prev > 0 ? data.total - data.prev : null;

  if (family === "small") {
    w.setPadding(12, 12, 12, 12);
    const top = w.addStack(); top.centerAlignContent();
    if (pet) { const im = top.addImage(pet); im.imageSize = new Size(54, 54); }
    top.addSpacer();
    w.addSpacer(6);
    text(w, "S$" + money(data.total), 18, INK, true, 1).minimumScaleFactor = 0.6;
    text(w, "spent in " + data.label, 11, INK2, false, 1);
    w.addSpacer(4);
    text(w, pc.line, 10.5, INK2, false, 2);
    return w;
  }

  w.setPadding(14, 14, 12, 14);
  const head = w.addStack(); head.centerAlignContent();
  if (pet) { const im = head.addImage(pet); im.imageSize = new Size(family === "large" ? 64 : 56, family === "large" ? 64 : 56); }
  head.addSpacer(10);
  const info = head.addStack(); info.layoutVertically();
  text(info, nick + " says", 11, INK2, false, 1);
  text(info, pc.line, 12.5, INK, true, 2);
  info.addSpacer(3);
  const sp = text(info, "S$" + money(data.total) + " in " + data.label, 15, INK, true, 1);
  sp.minimumScaleFactor = 0.7;
  if (diff !== null) text(info, (diff >= 0 ? "S$" + money(diff) + " more" : "S$" + money(-diff) + " less") + " than last month", 10.5, diff >= 0 ? new Color("#d9534f") : new Color("#2f9e63"), false, 1);
  head.addSpacer();

  w.addSpacer(8);
  const body = w.addStack(); body.centerAlignContent();
  const isz = family === "large" ? 112 : 96;
  const di = body.addImage(dn.img); di.imageSize = new Size(isz, isz);
  body.addSpacer(12);
  const lg = body.addStack(); lg.layoutVertically();
  dn.list.slice(0, family === "large" ? 5 : 4).forEach(c => {
    const row = lg.addStack(); row.centerAlignContent();
    const dot = row.addText("●"); dot.font = Font.systemFont(9); dot.textColor = new Color(CAT[c.c] || REST);
    row.addSpacer(5);
    const nm = text(row, c.c, 11.5, INK, false, 1);
    row.addSpacer();
    text(row, data.total > 0 ? Math.round(c.a / data.total * 100) + "%" : "0%", 11.5, INK2, true, 1);
    lg.addSpacer(3);
  });
  body.addSpacer();

  if (family === "large") {
    w.addSpacer(8);
    text(w, "Latest payments", 11, INK2, true, 1);
    w.addSpacer(4);
    data.recent.slice(0, 5).forEach(r => {
      const row = w.addStack(); row.centerAlignContent();
      const col = new Color(CAT[r.c] || REST);
      const dot = row.addText("●"); dot.font = Font.systemFont(11); dot.textColor = col;
      row.addSpacer(6);
      const mid = row.addStack(); mid.layoutVertically();
      text(mid, r.m, 12.5, INK, true, 1);
      text(mid, dayLabel(r.t) + ", " + r.c, 9.5, INK2, false, 1);
      row.addSpacer();
      text(row, "S$" + money(r.a), 12.5, INK, true, 1);
      w.addSpacer(4);
    });
  }
  if (d.stale) { w.addSpacer(); text(w, "Offline, showing the last update", 9, INK2, false, 1); }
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
