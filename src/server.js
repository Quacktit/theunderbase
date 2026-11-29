"use strict";

const config = require("./config");
const { open } = require("./db");
const { createApp } = require("./app");

const db = open(config.dbFile);
const app = createApp(db);

// Remove expired sessions every hour
setInterval(() => {
  try { db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now()); } catch (_) { /* ignore */ }
}, 3600 * 1000).unref();

const server = app.listen(config.port, config.host, () => {
  console.log(`The Underground is running on http://${config.host}:${config.port}`);
  if (!config.prod) console.log("Development mode: cookies are not Secure and a built-in dev secret is used. Do not expose this to the internet.");
  console.log(`Category AI: ${config.ai.provider === "none" ? "keyword fallback (no AI provider set)" : config.ai.provider}`);
});

function shutdown() {
  server.close(() => { try { db.close(); } catch (_) { /* ignore */ } process.exit(0); });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
