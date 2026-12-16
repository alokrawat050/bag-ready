// Bag Ready · 持ち物チェック: server for Render.
// Serves the PWA, stores menus, reads menu photos with Claude, sends web push reminders.
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as webpush from "web-push";
import Anthropic from "@anthropic-ai/sdk";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const PASSCODE = process.env.APP_PASSCODE || "";
const CRON_SECRET = process.env.CRON_SECRET || "";
const PUBLIC_URL = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || "https://example.com";

// ---------- storage: Postgres when DATABASE_URL is set, else a local JSON file ----------
const store = await (async () => {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query("create table if not exists kv (k text primary key, v jsonb not null, updated timestamptz default now())");
    return {
      kind: "postgres",
      get: async k => (await pool.query("select v from kv where k=$1", [k])).rows[0]?.v ?? null,
      set: async (k, v) => { await pool.query("insert into kv(k,v) values($1,$2) on conflict(k) do update set v=excluded.v, updated=now()", [k, JSON.stringify(v)]); },
      del: async k => { await pool.query("delete from kv where k=$1", [k]); },
      list: async prefix => (await pool.query("select k,v from kv where k like $1 order by k", [prefix + "%"])).rows.map(r => ({ k: r.k, v: r.v })),
    };
  }
  const file = path.join(DIR, ".data", "store.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  let data = {};
  try { data = JSON.parse(await fs.readFile(file, "utf8")); } catch {}
  const flush = () => fs.writeFile(file, JSON.stringify(data));
  console.warn("DATABASE_URL not set: using a local file. Data is lost when the server is redeployed.");
  return {
    kind: "file",
    get: async k => data[k] ?? null,
    set: async (k, v) => { data[k] = v; await flush(); },
    del: async k => { delete data[k]; await flush(); },
    list: async prefix => Object.keys(data).filter(k => k.startsWith(prefix)).sort().map(k => ({ k, v: data[k] })),
  };
})();

// Seed months shipped in data/*.json the first time only.
for (const f of await fs.readdir(path.join(DIR, "data")).catch(() => [])) {
  const m = f.match(/^(\d{4}-\d{2})\.json$/);
  if (m && !(await store.get("menu:" + m[1]))) {
    await store.set("menu:" + m[1], JSON.parse(await fs.readFile(path.join(DIR, "data", f), "utf8")));
  }
}

// VAPID keys for web push. They must stay the same across restarts, or phones stop getting
// notifications. Order: env keys, else derived from CRON_SECRET (stable without storage),
// else generated once and stored.
function vapidFromSeed(seed) {
  const priv = crypto.createHash("sha256").update("bag-ready-vapid:" + seed).digest();
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(priv);
  return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: priv.toString("base64url") };
}
let vapid = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
  ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY }
  : CRON_SECRET ? vapidFromSeed(CRON_SECRET) : await store.get("vapid");
if (!vapid) { vapid = webpush.generateVAPIDKeys(); await store.set("vapid", vapid); }
webpush.setVapidDetails(PUBLIC_URL, vapid.publicKey, vapid.privateKey);

const DEFAULT_SETTINGS = { enabled: true, remindAt: process.env.REMIND_AT || "19:45", tz: process.env.REMIND_TZ || "Asia/Tokyo", lastSent: "", saved: false };
const getSettings = async () => ({ ...DEFAULT_SETTINGS, ...(await store.get("settings")) });

// ---------- helpers ----------
const U = { spoon: { en: "SPOON 🥄", ja: "スプーン" }, fork: { en: "FORK 🍴", ja: "フォーク" }, both: { en: "SPOON + FORK 🥄🍴", ja: "スプーンとフォーク" } };
const WD_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], WD_JA = ["日", "月", "火", "水", "木", "金", "土"];

function zoned(tz, date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(date).map(x => [x.type, x.value]));
  return { ymd: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}
function addDay(ymd, n) {
  const d = new Date(ymd + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return { ymd: d.toISOString().slice(0, 10), y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() };
}

// What to send for the day after `todayYmd`. Returns null when there is nothing to say.
async function reminderFor(todayYmd) {
  const t = addDay(todayYmd, 1);
  const menu = await store.get("menu:" + t.ymd.slice(0, 7));
  const when = { en: `${WD_EN[t.wd]} ${t.d}`, ja: `${t.m}月${t.d}日・${WD_JA[t.wd]}` };
  if (!menu) {
    if (t.wd === 0) return null;
    return { title: "Add next month's menu · 献立を追加", body: `No menu saved for ${t.ymd.slice(0, 7)} yet. Upload the photo in Bag Ready.\n${t.m}月の献立がまだ登録されていません。写真をアップロードしてください。` };
  }
  const day = (menu.days || []).find(x => x.d === t.d);
  if (!day) return null;
  if (day.utensil === "none" || !U[day.utensil]) {
    if (!day.event) return null;
    return { title: `Tomorrow (${when.en}): ${day.event.en}`, body: `Nothing to pack for lunch.\n明日（${when.ja}）は${day.event.ja}。給食の持ち物はありません。` };
  }
  const u = U[day.utensil];
  const dish = (x) => [day.staple && day.staple.ja !== "ご飯" ? day.staple[x] : "", day.main?.[x]].filter(Boolean).join(" + ");
  return {
    title: `Tomorrow (${when.en}): pack a ${u.en}`,
    body: `${dish("en")}\n明日（${when.ja}）は${u.ja}を持たせてください — ${dish("ja")}`,
  };
}

async function sendToAll(msg) {
  const subs = await store.list("sub:");
  let sent = 0;
  await Promise.all(subs.map(async ({ k, v }) => {
    try { await webpush.sendNotification(v, JSON.stringify(msg), { TTL: 6 * 3600 }); sent++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await store.del(k); else console.error("push failed", e.statusCode, e.body); }
  }));
  return { sent, subscribers: subs.length };
}

// ---------- menu photo reading with Claude ----------
const anthropic = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
const TEXT = { type: "object", additionalProperties: false, required: ["ja", "en"], properties: { ja: { type: "string" }, en: { type: "string" } } };
const TEXT_OR_NULL = { anyOf: [TEXT, { type: "null" }] };
const MENU_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["ym", "school", "days", "notes", "nutrition", "letter"],
  properties: {
    ym: { type: "string", description: "YYYY-MM" },
    school: { type: "string" },
    days: {
      type: "array", items: {
        type: "object", additionalProperties: false,
        required: ["d", "event", "staple", "main", "side", "soup", "drink", "snack", "utensil"],
        properties: {
          d: { type: "integer" }, event: TEXT_OR_NULL, staple: TEXT_OR_NULL, main: TEXT_OR_NULL,
          side: TEXT_OR_NULL, soup: TEXT_OR_NULL, drink: TEXT_OR_NULL, snack: TEXT_OR_NULL,
          utensil: { type: "string", enum: ["spoon", "fork", "both", "none"] },
        },
      },
    },
    notes: { type: "array", items: TEXT },
    nutrition: { type: "object", additionalProperties: false, required: ["kcal", "protein", "fat", "salt"], properties: { kcal: { type: "string" }, protein: { type: "string" }, fat: { type: "string" }, salt: { type: "string" } } },
    letter: TEXT_OR_NULL,
  },
};

async function readMenuPhoto(base64Jpeg) {
  const prefs = [];
  for (const { v } of await store.list("menu:")) for (const x of v.days || []) if (x.main) prefs.push(`${x.main.ja} → ${x.utensil}`);
  const prompt = `This photo is a Japanese nursery school (保育園) monthly lunch menu (予定献立表). Extract every day into the JSON schema.
Year: the sheet may show 令和N年度 (a fiscal year). For months April–December the year is 2018+N; for January–March it is 2019+N.
A day with an event and no meals: set "event", leave the meal fields null and utensil "none". When the staple and main share one merged cell (e.g. ラーメン, 丼, パスタ), staple is null and the dish goes in main. Days without an event have event null.
Copy the Japanese exactly as printed. English: short, natural dish names a parent understands; keep brand snack names with a description, e.g. "Cream biscuits (Bisco)". Nutrition numbers as strings without units, "" if absent. letter is the short newsletter text (給食だより), or null.
Utensil: spoon for curry, rice bowls (丼), mapo tofu, mixed rice, soft or crumbly dishes eaten with rice, stews; fork for noodles, pasta, ramen, udon, yakisoba, meatballs, fried or grilled meat or fish pieces, nuggets, bread-roll meals; both when the day's staple needs a spoon and the main needs a fork.
This parent's earlier choices; follow them for the same or similar dishes:
${prefs.slice(-80).join("\n")}`;

  const msg = await anthropic.beta.messages.stream({
    model: "claude-opus-5-5",
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: MENU_SCHEMA } },
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64Jpeg } },
      { type: "text", text: prompt },
    ] }],
  }).finalMessage();

  if (msg.stop_reason === "refusal") throw Object.assign(new Error("Claude declined to read this image."), { status: 422 });
  if (msg.stop_reason === "max_tokens") throw Object.assign(new Error("The menu was too long to read in one go."), { status: 422 });
  const text = msg.content.filter(b => b.type === "text").map(b => b.text).join("");
  const v = JSON.parse(text);
  // Drop null fields so saved months look like hand-made ones.
  v.days = v.days.map(x => Object.fromEntries(Object.entries(x).filter(([, val]) => val !== null))).sort((a, b) => a.d - b.d);
  if (!v.letter) delete v.letter;
  return v;
}

// ---------- app ----------
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "12mb" }));

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const auth = (req, res, next) => (!PASSCODE || safeEq(req.get("x-passcode") || "", PASSCODE)) ? next() : res.status(401).json({ error: "Passcode needed" });
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(e.status || 500).json({ error: e.message || "Server error" }); });
const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

app.get("/api/health", (req, res) => res.json({ ok: true, passcode: !!PASSCODE, ai: !!anthropic, storage: store.kind }));

app.get("/api/menus", auth, wrap(async (req, res) => res.json((await store.list("menu:")).map(r => r.v))));

app.put("/api/menus/:ym", auth, wrap(async (req, res) => {
  const m = req.body;
  if (!isMonth(req.params.ym) || m?.ym !== req.params.ym || !Array.isArray(m.days)) return res.status(400).json({ error: "Bad menu" });
  await store.set("menu:" + m.ym, m);
  res.json({ ok: true });
}));

app.delete("/api/menus/:ym", auth, wrap(async (req, res) => { await store.del("menu:" + req.params.ym); res.json({ ok: true }); }));

app.post("/api/parse", auth, wrap(async (req, res) => {
  if (!anthropic) return res.status(503).json({ error: "ANTHROPIC_API_KEY is not set on the server." });
  const img = String(req.body?.image || "").replace(/^data:image\/\w+;base64,/, "");
  if (!img || img.length > 11_000_000) return res.status(400).json({ error: "Send one JPEG image." });
  res.json(await readMenuPhoto(img));
}));

app.get("/api/settings", auth, wrap(async (req, res) => { const s = await getSettings(); res.json({ ...s, publicKey: vapid.publicKey }); }));

app.put("/api/settings", auth, wrap(async (req, res) => {
  const s = await getSettings(), b = req.body || {};
  if (b.remindAt !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.remindAt)) return res.status(400).json({ error: "Time must be HH:MM" }); s.remindAt = b.remindAt; s.lastSent = ""; }
  if (b.tz !== undefined) { try { new Intl.DateTimeFormat("en", { timeZone: b.tz }); s.tz = b.tz; } catch { return res.status(400).json({ error: "Unknown time zone" }); } }
  if (b.enabled !== undefined) s.enabled = !!b.enabled;
  s.saved = true;
  await store.set("settings", s);
  res.json(s);
}));

app.post("/api/push/subscribe", auth, wrap(async (req, res) => {
  const sub = req.body?.subscription;
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint)) return res.status(400).json({ error: "Bad subscription" });
  await store.set("sub:" + crypto.createHash("sha256").update(sub.endpoint).digest("hex").slice(0, 32), sub);
  res.json({ ok: true });
}));

app.post("/api/push/unsubscribe", auth, wrap(async (req, res) => {
  const ep = req.body?.endpoint || "";
  await store.del("sub:" + crypto.createHash("sha256").update(ep).digest("hex").slice(0, 32));
  res.json({ ok: true });
}));

app.post("/api/push/test", auth, wrap(async (req, res) => {
  const s = await getSettings();
  const msg = (await reminderFor(zoned(s.tz).ymd)) || { title: "Bag Ready test · テスト通知", body: "No lunch tomorrow · 明日は給食なし" };
  res.json({ ...(await sendToAll(msg)), msg });
}));

// Called every ~15 minutes by the scheduler (GitHub Actions or any cron). Sends once per day, at or after the set time.
app.all("/api/cron/tick", wrap(async (req, res) => {
  if (!CRON_SECRET || !safeEq((req.get("authorization") || "").replace(/^Bearer /, ""), CRON_SECRET)) return res.status(401).json({ error: "Bad cron secret" });
  const s = await getSettings();
  const now = zoned(s.tz), [h, m] = s.remindAt.split(":").map(Number), at = h * 60 + m;
  if (!s.enabled || s.lastSent === now.ymd || now.minutes < at || now.minutes > at + 180) return res.json({ due: false, now, remindAt: s.remindAt });
  const msg = await reminderFor(now.ymd);
  s.lastSent = now.ymd; await store.set("settings", s);
  res.json({ due: true, msg, ...(msg ? await sendToAll(msg) : { sent: 0 }) });
}));

app.use(express.static(path.join(DIR, "public"), {
  setHeaders: (res, p) => { if (/(index\.html|sw\.js|manifest\.webmanifest)$/.test(p)) res.setHeader("Cache-Control", "no-cache"); },
}));

app.listen(PORT, () => console.log(`Bag Ready on :${PORT} (storage: ${store.kind}, ai: ${!!anthropic}, passcode: ${!!PASSCODE})`));
