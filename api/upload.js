const { authed } = require("./_lib");

module.exports = function handler(req, res) {
  if (!authed(req)) return res.status(401).json({ error: "Sign in first." });
  return res.status(501).json({
    error: "Direct file upload is disabled on Vercel. Paste an image URL or existing assets/img/menu/... path in the Image Path field."
  });
};