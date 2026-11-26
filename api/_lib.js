const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
const MENU_KEY = "adda:menu";

async function redis(cmd, ...args) {
  if (!REDIS_URL || !REDIS_TOKEN) {
    throw new Error("Upstash Redis environment variables are missing.");
  }
  const res = await fetch(REDIS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify([cmd, ...args])
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || "Redis request failed");
  }
  return data.result;
}

function getSecret() {
  return process.env.ADMIN_PASSWORD || "";
}

function getUser() {
  return (process.env.ADMIN_USER || "Avinabo Bhattacharya").trim();
}

function signToken(exp) {
  const payload = String(exp);
  const sig = crypto.createHmac("sha256", getSecret()).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  const secret = getSecret();
  if (!token || !secret) return false;
  const parts = String(token).split(".");
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest("hex");
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function cookies(req) {
  const out = {};
  (req.headers.cookie || "").split(";").forEach((part) => {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function authed(req) {
  return verifyToken(cookies(req).adda_admin);
}

function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const slug = (value) =>
  String(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanText(value, max) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanImage(value) {
  const raw = String(value || "").trim();
  if (/^https?:\/\/.+/i.test(raw)) return raw.slice(0, 500);
  if (/^assets\/img\/(menu|bg)\/[a-z0-9._\/-]+\.(jpg|jpeg|png|webp)$/i.test(raw)) return raw;
  return "";
}

function sanitizeMenu(input) {
  if (!input || !Array.isArray(input.categories)) throw new Error("Menu must have categories");

  const seen = new Set();
  const categories = input.categories.slice(0, 24).map((cat) => {
    const name = cleanText(cat && cat.name, 80) || "Untitled section";
    let id = slug(cat && cat.id ? cat.id : name) || "section";
    while (seen.has(id)) id += "-2";
    seen.add(id);
    const items = (Array.isArray(cat.items) ? cat.items : []).slice(0, 150).map((item) => {
      const n = cleanText(item && item.n, 90) || "Untitled dish";
      return {
        n,
        d: cleanText(item && item.d, 400),
        p: Math.round(clampNumber(item && item.p, 0, 1000000, 0)),
        r: Number(clampNumber(item && item.r, 0, 5, 4.5).toFixed(1)),
        reviews: Math.round(clampNumber(item && item.reviews, 0, 99999, 0)),
        veg: item && item.veg === true ? true : item && item.veg === false ? false : null,
        spice: Math.round(clampNumber(item && item.spice, 0, 3, 0)),
        star: Boolean(item && item.star),
        isNew: Boolean(item && item.isNew),
        vegan: Boolean(item && item.vegan),
        soldOut: Boolean(item && item.soldOut),
        hidden: Boolean(item && item.hidden),
        prep: Math.round(clampNumber(item && item.prep, 0, 240, 10)),
        kcal: Math.round(clampNumber(item && item.kcal, 0, 5000, 300)),
        serves: Math.round(clampNumber(item && item.serves, 1, 20, 1)),
        img: cleanImage(item && item.img) || "assets/img/menu/" + slug(n) + ".jpg"
      };
    });
    return { id, name, note: cleanText(cat && cat.note, 400), items };
  });

  const s = (input.settings && typeof input.settings === "object") ? input.settings : {};
  const settings = {
    currency: cleanText(s.currency, 3) || "₹",
    avgForTwo: Math.round(clampNumber(s.avgForTwo, 0, 1000000, 800)),
    gstPercent: Number(clampNumber(s.gstPercent, 0, 50, 5).toFixed(1)),
    offersStrip: cleanText(s.offersStrip, 300)
  };

  return { categories, settings };
}

async function getMenu() {
  const stored = await redis("GET", MENU_KEY);
  if (stored) {
    return typeof stored === "string" ? JSON.parse(stored) : stored;
  }
  // Seed Redis from bundled menu.json on very first request
  const seedPath = path.join(process.cwd(), "menu.json");
  const initial = JSON.parse(fs.readFileSync(seedPath, "utf8"));
  await redis("SET", MENU_KEY, JSON.stringify(initial));
  return initial;
}

async function saveMenu(menu) {
  await redis("SET", MENU_KEY, JSON.stringify(menu));
}

module.exports = {
  getSecret,
  getUser,
  signToken,
  authed,
  safeEqual,
  sanitizeMenu,
  getMenu,
  saveMenu
};