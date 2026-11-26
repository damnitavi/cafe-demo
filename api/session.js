const { authed } = require("./_lib");

module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ authed: authed(req) });
};