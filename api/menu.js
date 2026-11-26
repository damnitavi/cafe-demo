const { authed, sanitizeMenu, getMenu, saveMenu } = require("./_lib");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  // Public GET so both index.html and admin.html always load the latest menu
  if (req.method === "GET") {
    try {
      const menu = await getMenu();
      return res.status(200).json(menu);
    } catch (err) {
      return res.status(500).json({ error: err.message || "Could not load menu." });
    }
  }

  // Protected PUT so only logged-in admin can save edits
  if (req.method === "PUT") {
    if (!authed(req)) return res.status(401).json({ error: "Sign in first." });
    if (req.headers["x-requested-with"] !== "adda-admin") {
      return res.status(403).json({ error: "Missing request header." });
    }
    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const menu = sanitizeMenu(body);
      await saveMenu(menu);
      return res.status(200).json({
        ok: true,
        items: menu.categories.reduce((n, c) => n + c.items.length, 0)
      });
    } catch (err) {
      return res.status(422).json({ error: err.message || "Invalid menu data." });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
};