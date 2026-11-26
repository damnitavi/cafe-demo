const { getSecret, getUser, signToken, safeEqual } = require("./_lib");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const secret = getSecret();
  if (!secret) return res.status(500).json({ error: "ADMIN_PASSWORD is not set on Vercel." });

  const payload = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const wantedUser = getUser().toLowerCase();
  const givenUser = String(payload.user || "").trim().toLowerCase();

  if (!payload.password || givenUser !== wantedUser || !safeEqual(payload.password, secret)) {
    return res.status(401).json({ error: "Wrong username or password." });
  }

  const token = signToken(Date.now() + 1000 * 60 * 60 * 8);
  res.setHeader(
    "Set-Cookie",
    `adda_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`
  );
  return res.status(200).json({ ok: true });
};