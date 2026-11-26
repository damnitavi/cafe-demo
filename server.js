/* adda&co. — local site + admin server.
   Serves the static site, and an authenticated little API so /admin can edit
   prices, photos and menu copy. Node built-ins only.

   Run:  node server.js      →  http://127.0.0.1:4173
   The admin password lives in .admin-password (generated on first run). */

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const envPort = Number(process.env.PORT);
const PORT = Number.isInteger(envPort) && envPort > 0 ? envPort : 4173;
const HOST = "127.0.0.1";

const MENU_JSON = path.join(ROOT, "menu.json");
const MENU_JS = path.join(ROOT, "menu-data.js");
const PW_FILE = path.join(ROOT, ".admin-password");
const USER_FILE = path.join(ROOT, ".admin-user");
const DEFAULT_USER = "Avinabo Bhattacharya";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

const sessions = new Map();
const attempts = new Map();

function readUser() {
  try {
    const fromFile = fs.readFileSync(USER_FILE, "utf8").trim();
    if (fromFile) return fromFile;
  } catch (err) {
    /* no file — fall through to the default */
  }
  return DEFAULT_USER;
}

function readPassword() {
  try {
    return fs.readFileSync(PW_FILE, "utf8").trim();
  } catch (err) {
    return "";
  }
}

function sha(value) {
  return crypto.createHash("sha256").update(String(value)).digest();
}

function safeEqual(a, b) {
  const bufA = sha(a);
  const bufB = sha(b);
  return crypto.timingSafeEqual(bufA, bufB);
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
  const token = cookies(req).adda_admin;
  if (!token) return false;
  const expires = sessions.get(token);
  if (!expires || expires < Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function json(res, status, data, extraHeaders) {
  const body = JSON.stringify(data);
  res.writeHead(status, Object.assign({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  }, extraHeaders || {}));
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/* ---------------------------------------------------------------- data */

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
  if (!/^assets\/img\/(menu|bg)\/[a-z0-9._\/-]+\.(jpg|jpeg|png|webp)$/i.test(raw)) return "";
  return raw;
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

function writeMenu(menu) {
  const tmpJson = MENU_JSON + ".tmp";
  const tmpJs = MENU_JS + ".tmp";
  fs.writeFileSync(tmpJson, JSON.stringify(menu, null, 2));
  fs.renameSync(tmpJson, MENU_JSON);
  fs.writeFileSync(
    tmpJs,
    "/* Menu data — maintained through /admin. This file is generated; edit menu.json instead. */\n" +
      "window.MENU = " + JSON.stringify(menu, null, 2) + ";\n"
  );
  fs.renameSync(tmpJs, MENU_JS);
}

/* ------------------------------------------------------------- handlers */

async function handleApi(req, res, url) {
  const route = url.pathname.replace(/\/+$/, "");

  if (route === "/api/health") {
    return json(res, 200, { ok: true });
  }

  if (route === "/api/session") {
    return json(res, 200, { authed: authed(req) });
  }

  if (route === "/api/login" && req.method === "POST") {
    const ip = req.socket.remoteAddress || "local";
    const record = attempts.get(ip) || { count: 0, reset: 0 };
    if (Date.now() > record.reset) {
      record.count = 0;
      record.reset = Date.now() + 60000;
    }
    if (record.count >= 6) {
      return json(res, 429, { error: "Too many attempts. Wait a minute." });
    }
    let payload = {};
    try {
      payload = JSON.parse((await readBody(req, 4096)).toString("utf8") || "{}");
    } catch (err) {
      return json(res, 400, { error: "Bad request" });
    }
    const expected = readPassword();
    if (!expected) {
      return json(res, 500, { error: "No .admin-password file on the server." });
    }
    const wantedUser = readUser().trim().toLowerCase();
    const givenUser = String(payload.user || "").trim().toLowerCase();
    if (!payload.password || givenUser !== wantedUser || !safeEqual(payload.password, expected)) {
      record.count += 1;
      attempts.set(ip, record);
      return json(res, 401, { error: "Wrong username or password." });
    }
    const token = crypto.randomBytes(24).toString("hex");
    sessions.set(token, Date.now() + 1000 * 60 * 60 * 8);
    return json(res, 200, { ok: true }, {
      "set-cookie": "adda_admin=" + token + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800"
    });
  }

  if (route === "/api/logout" && req.method === "POST") {
    const token = cookies(req).adda_admin;
    if (token) sessions.delete(token);
    return json(res, 200, { ok: true }, {
      "set-cookie": "adda_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
    });
  }

  if (route === "/api/menu" && req.method === "GET") {
    if (!authed(req)) return json(res, 401, { error: "Sign in first." });
    try {
      return json(res, 200, JSON.parse(fs.readFileSync(MENU_JSON, "utf8")));
    } catch (err) {
      return json(res, 500, { error: "Could not read menu.json" });
    }
  }

  if (route === "/api/menu" && req.method === "PUT") {
    if (!authed(req)) return json(res, 401, { error: "Sign in first." });
    if (req.headers["x-requested-with"] !== "adda-admin") {
      return json(res, 403, { error: "Missing request header." });
    }
    let body;
    try {
      body = JSON.parse((await readBody(req, 3 * 1024 * 1024)).toString("utf8"));
    } catch (err) {
      return json(res, 400, { error: "Bad JSON" });
    }
    try {
      const menu = sanitizeMenu(body);
      writeMenu(menu);
      return json(res, 200, { ok: true, items: menu.categories.reduce((n, c) => n + c.items.length, 0) });
    } catch (err) {
      return json(res, 422, { error: err.message });
    }
  }

  if (route === "/api/upload" && req.method === "POST") {
    if (!authed(req)) return json(res, 401, { error: "Sign in first." });
    if (req.headers["x-requested-with"] !== "adda-admin") {
      return json(res, 403, { error: "Missing request header." });
    }
    const type = String(req.headers["content-type"] || "").split(";")[0];
    const ext = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" }[type];
    if (!ext) return json(res, 415, { error: "Use a JPG, PNG or WebP image." });

    let base = slug(url.searchParams.get("name") || "dish").slice(0, 60) || "dish";
    base = base.replace(/\.(jpg|jpeg|png|webp)$/, "");
    const dir = path.join(ROOT, "assets", "img", "menu");
    const filename = base + ext;
    const target = path.join(dir, filename);

    try {
      const body = await readBody(req, 8 * 1024 * 1024);
      if (!body.length) return json(res, 400, { error: "Empty upload." });
      fs.writeFileSync(target, body);
      return json(res, 200, { path: "assets/img/menu/" + filename, bytes: body.length });
    } catch (err) {
      return json(res, 413, { error: err.message || "Upload failed." });
    }
  }

  return json(res, 404, { error: "Unknown API route" });
}

const BLOCKED = new Set(["menu.json", "server.js"]);

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/" || pathname === "") pathname = "/index.html";
  if (pathname === "/admin" || pathname === "/admin/") pathname = "/admin.html";

  const file = path.join(ROOT, pathname);
  const relative = path.relative(ROOT, file);

  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  const segments = relative.split(path.sep);
  if (segments.some((part) => part.startsWith(".")) || BLOCKED.has(relative)) {
    res.writeHead(404).end("Not found");
    return;
  }

  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
      return;
    }
    res.writeHead(200, {
      "content-type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-store"
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://" + (req.headers.host || HOST));
  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url).catch(() => {
      if (!res.headersSent) json(res, 500, { error: "Server error" });
    });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405).end("Method not allowed");
    return;
  }
  serveStatic(req, res, url);
});

server.listen(PORT, HOST, () => {
  const hasPassword = Boolean(readPassword());
  console.log("adda&co. running on http://" + HOST + ":" + PORT);
  console.log("admin: http://" + HOST + ":" + PORT + "/admin");
  console.log("admin user: " + readUser());
  console.log(hasPassword ? "admin password read from .admin-password" : "WARNING: .admin-password is missing");
});
