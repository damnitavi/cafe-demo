module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Set-Cookie",
    "adda_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"
  );
  return res.status(200).json({ ok: true });
};