// FinancialHub home-screen widget for the free Scriptable app.
// Shows your buddy, this month's spend, a category pie and your 5 latest payments, on a cartoon scene of the
// country you are in (Singapore, Malaysia, Japan, UK, US, France, Australia, or a generic city), by time of day.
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

// ---------------------------------------------------------------------------
// Scenery behind the widget. Drawn on the phone (no downloads), so it works offline.
// Set COUNTRY to a two-letter code such as "SG", "MY", "JP", "GB", "US", "FR", "AU" to fix it.
// Leave it empty to follow where you are. Home Screen widgets cannot animate, so the scene is a still picture
// that changes with the time of day.
const COUNTRY = "";
const NAVY = [27, 36, 71];
function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
function mix(a, b, t) { return a.map((v, i) => Math.round(v + (b[i] - v) * t)); }
function rgbHex(c) { return "#" + c.map(v => ("0" + v.toString(16)).slice(-2)).join(""); }

function skyFor(hour) {
  if (hour >= 7 && hour < 17) return { top: "#6cc4f5", bot: "#d9f2ff", night: 0, sun: { x: 0.18, y: 0.2, c: "#fff3b0" } };
  if (hour >= 17 && hour < 19.5) return { top: "#ff9a76", bot: "#ffe0a8", night: 0.15, sun: { x: 0.2, y: 0.55, c: "#fff0c2" } };
  if (hour >= 5.5 && hour < 7) return { top: "#f6a6c8", bot: "#ffe9c4", night: 0.1, sun: { x: 0.2, y: 0.55, c: "#fff0c2" } };
  return { top: "#16214f", bot: "#51619f", night: 0.55, moon: true };
}

function col(c) { return c.length === 9 ? new Color(c.slice(0, 7), parseInt(c.slice(7), 16) / 255) : new Color(c); }
function poly(dc, pts, color) {
  const p = new Path();
  p.addLines(pts.map(q => new Point(q[0], q[1])));
  p.closeSubpath();
  dc.addPath(p);
  dc.setFillColor(col(color));
  dc.fillPath();
}
function rect(dc, x, y, w, h, color) { dc.setFillColor(col(color)); dc.fillRect(new Rect(x, y, w, h)); }
function oval(dc, x, y, w, h, color) { dc.setFillColor(col(color)); dc.fillEllipse(new Rect(x - w / 2, y - h / 2, w, h)); }

// One landmark per country. (ox, gy) is the middle of its base; k scales it (about 70 units tall).
const LANDMARKS = {
  SG: (dc, ox, gy, k, C) => {
    const P = (x, y) => [ox + x * k, gy + y * k];
    [[-27, 3], [-6, 0], [15, -3]].forEach((t, i) => {
      poly(dc, [P(t[0], 0), P(t[0] + 12, 0), P(t[0] + 12 + t[1], -60), P(t[0] + t[1], -60)], C("#e9eef2"));
      poly(dc, [P(t[0] + 6, 0), P(t[0] + 12, 0), P(t[0] + 12 + t[1], -60), P(t[0] + 6 + t[1] / 2, -60)], C("#c9d4dc"));
    });
    poly(dc, [P(-36, -60), P(40, -60), P(48, -67), P(-28, -64)], C("#aebdc7"));
    poly(dc, [P(30, -63), P(48, -67), P(44, -62)], C("#8fa3b0"));
    [[-62, 34], [-50, 26], [-40, 30]].forEach(t => {
      rect(dc, ox + (t[0] - 1.5) * k, gy - t[1] * k, 3 * k, t[1] * k, C("#7b5a45"));
      oval(dc, ox + t[0] * k, gy - t[1] * k, 22 * k, 8 * k, C("#3fae7a"));
      oval(dc, ox + t[0] * k, gy - (t[1] - 2) * k, 14 * k, 5 * k, C("#e46b9b"));
    });
    poly(dc, [P(56, 0), P(60, -16), P(64, -22), P(62, -28), P(68, -26), P(66, -16), P(69, 0)], C("#f4f6f8"));
  },
  MY: (dc, ox, gy, k, C) => {
    const P = (x, y) => [ox + x * k, gy + y * k];
    [-14, 14].forEach(cx => {
      poly(dc, [P(cx - 9, 0), P(cx + 9, 0), P(cx + 7, -34), P(cx + 5, -50), P(cx + 3, -60), P(cx, -70), P(cx - 3, -60), P(cx - 5, -50), P(cx - 7, -34)], C("#dfe6ea"));
      poly(dc, [P(cx, -70), P(cx + 3, -60), P(cx + 5, -50), P(cx + 7, -34), P(cx + 9, 0), P(cx + 2, 0), P(cx + 1, -50)], C("#bfcad1"));
    });
    rect(dc, ox - 8 * k, gy - 34 * k, 16 * k, 3 * k, C("#aab8c1"));
  },
  JP: (dc, ox, gy, k, C) => {
    const P = (x, y) => [ox + x * k, gy + y * k];
    poly(dc, [P(-60, 0), P(-10, -66), P(10, -66), P(60, 0)], C("#7d93c9"));
    poly(dc, [P(-14, -58), P(-10, -66), P(10, -66), P(14, -58), P(6, -54), P(0, -60), P(-6, -53)], C("#ffffff"));
    rect(dc, ox + 40 * k, gy - 30 * k, 3 * k, 30 * k, C("#d6453d"));
    rect(dc, ox + 60 * k, gy - 30 * k, 3 * k, 30 * k, C("#d6453d"));
    poly(dc, [P(36, -30), P(67, -30), P(64, -35), P(39, -35)], C("#d6453d"));
    [[-70, -14], [-62, -22], [-54, -12]].forEach(t => oval(dc, ox + t[0] * k, gy + t[1] * k, 18 * k, 14 * k, C("#f7a8c4")));
  },
  GB: (dc, ox, gy, k, C) => {
    const P = (x, y) => [ox + x * k, gy + y * k];
    rect(dc, ox - 9 * k, gy - 52 * k, 18 * k, 52 * k, C("#d9b873"));
    rect(dc, ox - 6 * k, gy - 62 * k, 12 * k, 10 * k, C("#c9a55e"));
    poly(dc, [P(-7, -62), P(7, -62), P(0, -76)], C("#7f98a8"));
    oval(dc, ox, gy - 44 * k, 11 * k, 11 * k, C("#fffdf2"));
    rect(dc, ox - 0.8 * k, gy - 49 * k, 1.6 * k, 5.5 * k, C("#6d5530"));
    rect(dc, ox, gy - 44.5 * k, 4 * k, 1.4 * k, C("#6d5530"));
    dc.setStrokeColor(col(C("#e8eef2"))); dc.setLineWidth(2.2 * k);
    const ring = new Path(); ring.addEllipse(new Rect(ox + 26 * k, gy - 52 * k, 40 * k, 40 * k)); dc.addPath(ring); dc.strokePath();
    rect(dc, ox + 45 * k, gy - 32 * k, 2 * k, 32 * k, C("#e8eef2"));
  },
  US: (dc, ox, gy, k, C) => {
    const P = (x, y) => [ox + x * k, gy + y * k];
    [[-66, 26, 14], [-50, 40, 12], [-36, 30, 14], [30, 34, 14], [46, 24, 12], [58, 38, 12]].forEach((b, i) =>
      rect(dc, ox + b[0] * k, gy - b[1] * k, b[2] * k, b[1] * k, C(i % 2 ? "#c3ccd6" : "#d5dce4")));
    poly(dc, [P(-14, 0), P(-14, -40), P(-9, -40), P(-9, -50), P(-5, -50), P(-5, -58), P(-1, -58), P(-1, -70), P(1, -70), P(1, -58), P(5, -58), P(5, -50), P(9, -50), P(9, -40), P(14, -40), P(14, 0)], C("#e1e7ec"));
  },
  FR: (dc, ox, gy, k, C) => {
    const P = (x, y) => [ox + x * k, gy + y * k];
    poly(dc, [P(-22, 0), P(-14, -28), P(-8, -28), P(-12, 0), P(-6, 0), P(-3, -24), P(3, -24), P(6, 0), P(12, 0), P(8, -28), P(14, -28), P(22, 0), P(16, 0), P(0, -14), P(-16, 0)], C("#7a7f8f"));
    poly(dc, [P(-14, -28), P(14, -28), P(8, -52), P(-8, -52)], C("#8b91a3"));
    poly(dc, [P(-8, -52), P(8, -52), P(2, -72), P(-2, -72)], C("#7a7f8f"));
    rect(dc, ox - 1 * k, gy - 78 * k, 2 * k, 7 * k, C("#7a7f8f"));
  },
  AU: (dc, ox, gy, k, C) => {
    const P = (x, y) => [ox + x * k, gy + y * k];
    rect(dc, ox - 46 * k, gy - 8 * k, 92 * k, 8 * k, C("#d9cdb8"));
    [[-44, 26, 40], [-24, 36, 32], [-2, 30, 34], [20, 38, 30], [38, 24, 24]].forEach(s =>
      poly(dc, [P(s[0], -8), P(s[0] + s[2] * 0.2, -8 - s[1]), P(s[0] + s[2], -8)], C("#fbf6ec")));
  },
  XX: (dc, ox, gy, k, C) => {
    [[-64, 30, 14], [-50, 46, 12], [-37, 36, 14], [-22, 58, 12], [-8, 40, 16], [10, 52, 12], [24, 34, 14], [40, 48, 12], [54, 28, 14]].forEach((b, i) => {
      rect(dc, ox + b[0] * k, gy - b[1] * k, b[2] * k, b[1] * k, C(i % 2 ? "#c9d3dc" : "#dbe2e9"));
      for (let r = 1; r < b[1] / 9; r++) rect(dc, ox + (b[0] + 3) * k, gy - r * 9 * k, 2.5 * k, 3 * k, C("#fff3b0"));
    });
  }
};

// Where are we? Uses your location when Scriptable is allowed to, and remembers the last answer.
async function countryCode() {
  if (COUNTRY) return COUNTRY.toUpperCase();
  const f = fm.joinPath(dir, "country.txt");
  const old = fm.fileExists(f) ? fm.readString(f) : "";
  try {
    const stamp = fm.fileExists(f) ? fm.modificationDate(f).getTime() : 0;
    if (old && Date.now() - stamp < 6 * 3600 * 1000) return old;
    Location.setAccuracyToThreeKilometers();
    const loc = await Location.current();
    const g = await Location.reverseGeocode(loc.latitude, loc.longitude);
    const cc = g && g[0] && g[0].isoCountryCode;
    if (cc) { fm.writeString(f, cc); return cc; }
  } catch (e) { /* no permission or offline */ }
  return old || "SG";
}

// W x H points; horizon is where the content panels start, so the landmark rises just above them.
function scene(W, H, horizon, cc, hour) {
  const s = skyFor(hour), night = s.night;
  const C = h => night ? rgbHex(mix(hexRgb(h), NAVY, night)) : h;
  const dc = new DrawContext();
  dc.size = new Size(W, H); dc.opaque = true; dc.respectScreenScale = true;
  const top = hexRgb(s.top), bot = hexRgb(s.bot), bands = 28;
  for (let i = 0; i < bands; i++) rect(dc, 0, H * i / bands, W, H / bands + 1, rgbHex(mix(top, bot, i / (bands - 1))));
  if (s.moon) {
    for (let i = 0; i < 26; i++) { const a = (i * 97 % 100) / 100, b = (i * 53 % 100) / 100; oval(dc, a * W, b * horizon * 0.9, 1.6, 1.6, "#ffffffcc"); }
    oval(dc, W * 0.16, horizon * 0.32, 20, 20, "#fff6cf"); oval(dc, W * 0.16 + 5, horizon * 0.32 - 3, 17, 17, rgbHex(mix(top, bot, 0.2)));
  } else {
    oval(dc, W * s.sun.x, horizon * s.sun.y, 24, 24, s.sun.c + "55"); oval(dc, W * s.sun.x, horizon * s.sun.y, 15, 15, s.sun.c);
  }
  const cl = night ? "#ffffff33" : "#ffffffcc";
  [[0.42, 0.22, 1], [0.86, 0.12, 0.8], [0.06, 0.5, 0.7]].forEach(c => {
    const x = W * c[0], y = horizon * c[1] + 6, z = c[2];
    oval(dc, x, y, 34 * z, 11 * z, cl); oval(dc, x - 9 * z, y - 4 * z, 18 * z, 12 * z, cl); oval(dc, x + 8 * z, y - 5 * z, 20 * z, 13 * z, cl);
  });
  const k = Math.min(1.25, Math.max(0.6, horizon / 78)), ox = W - 76 * k, gy = horizon + 4;
  (LANDMARKS[cc] || LANDMARKS.XX)(dc, ox, gy, k, C);
  const land = cc === "SG" || cc === "AU" ? C("#5fb7c9") : C("#6cc47f");
  oval(dc, W * 0.25, gy + 46, W * 1.1, 90, land);
  oval(dc, W * 0.85, gy + 52, W * 0.9, 80, rgbHex(mix(hexRgb(land), [255, 255, 255], night ? 0 : 0.12)));
  rect(dc, 0, gy + 20, W, H, land);
  return dc.getImage();
}

function panel(parent, vertical, pad) {
  const p = parent.addStack();
  if (vertical) p.layoutVertically();
  p.backgroundColor = new Color(DARK ? "#16201f" : "#ffffff", 0.86);
  p.cornerRadius = 14;
  const q = pad || 8;
  p.setPadding(q, q + 2, q, q + 2);
  return p;
}
// ---------------------------------------------------------------------------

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

  const cc = await countryCode();
  const hr = new Date().getHours() + new Date().getMinutes() / 60;
  const dims = { small: [158, 158, 70], medium: [338, 158, 52], large: [338, 354, 66] }[family] || [338, 158, 52];
  w.backgroundImage = scene(dims[0], dims[1], dims[2], cc, hr);
  const up = new Color("#d9534f"), dn = new Color("#2f9e63");
  const note = () => { if (d.stale) { const o = text(w, "Offline, last update", 8.5, new Color("#ffffff"), false, 1); o.shadowColor = new Color("#00000066"); o.shadowRadius = 2; } };

  if (family === "small") {
    w.setPadding(8, 8, 8, 8);
    const top = w.addStack(); top.centerAlignContent();
    if (pet) { const im = top.addImage(pet); im.imageSize = new Size(44, 44); }
    top.addSpacer(5);
    const pill = panel(top, true, 5);
    text(pill, data.label, 9.5, INK2, false, 1);
    text(pill, "S$" + Math.round(data.total).toLocaleString("en-SG"), 15, INK, true, 1).minimumScaleFactor = 0.6;
    w.addSpacer();
    const pn = panel(w, true, 6);
    if (data.recent.length) { text(pn, "Latest", 8.5, INK2, true, 1); payRow(pn, data.recent[0], false); }
    else text(pn, "No payments yet", 10.5, INK2, false, 1);
    note();
    return w;
  }

  if (family === "medium") {
    w.setPadding(8, 8, 8, 8);
    const top = w.addStack(); top.centerAlignContent();
    if (pet) { const im = top.addImage(pet); im.imageSize = new Size(40, 40); }
    top.addSpacer(6);
    const pill = panel(top, true, 5);
    const l1 = pill.addStack(); l1.centerAlignContent();
    text(l1, "S$" + money(data.total), 15, INK, true, 1).minimumScaleFactor = 0.6;
    l1.addSpacer(5);
    text(l1, "in " + data.label, 10, INK2, false, 1);
    if (diff !== null) text(pill, (diff >= 0 ? "+S$" + money(diff) : "-S$" + money(-diff)) + " vs last month", 8.5, diff >= 0 ? up : dn, true, 1);
    top.addSpacer();
    w.addSpacer(6);
    const pn = panel(w, true, 6);
    const list = data.recent.slice(0, 3);
    if (!list.length) text(pn, "Nothing yet this month", 11, INK2, false, 1);
    list.forEach((r, i) => { if (i) pn.addSpacer(3); payRow(pn, r, false); });
    note();
    return w;
  }

  // large
  const dn2 = donut(data.cats, data.total, 320);
  w.setPadding(8, 8, 8, 8);
  const head = w.addStack(); head.centerAlignContent();
  if (pet) { const im = head.addImage(pet); im.imageSize = new Size(52, 52); }
  head.addSpacer(6);
  const pill = panel(head, true, 6);
  text(pill, nick + ": " + pc.line, 10.5, INK, true, 2);
  text(pill, "S$" + money(data.total) + " in " + data.label + (diff !== null ? "  (" + (diff >= 0 ? "+" : "-") + "S$" + money(Math.abs(diff)) + ")" : ""), 11.5, INK, true, 1).minimumScaleFactor = 0.7;
  head.addSpacer();
  w.addSpacer(6);
  const body = panel(w, false, 7); body.centerAlignContent();
  const di = body.addImage(dn2.img); di.imageSize = new Size(92, 92);
  body.addSpacer(12);
  const lg = body.addStack(); lg.layoutVertically();
  dn2.list.slice(0, 5).forEach(c => {
    const r2 = lg.addStack(); r2.centerAlignContent();
    const dot = r2.addText("\u25CF"); dot.font = Font.systemFont(9); dot.textColor = new Color(CAT[c.c] || REST);
    r2.addSpacer(5);
    text(r2, c.c, 11, INK, false, 1);
    r2.addSpacer();
    text(r2, data.total > 0 ? Math.round(c.a / data.total * 100) + "%" : "0%", 11, INK2, true, 1);
    lg.addSpacer(2);
  });
  body.addSpacer();
  w.addSpacer(6);
  const pn = panel(w, true, 7);
  text(pn, "Latest payments", 10, INK2, true, 1);
  pn.addSpacer(3);
  data.recent.slice(0, 5).forEach((r, i) => { if (i) pn.addSpacer(3); payRow(pn, r, false); });
  w.addSpacer();
  note();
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
