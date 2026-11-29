"use strict";

// Moderation from the command line. The owner can fix categories by hand and hide or delete content.
//   node scripts/admin.js list [count]
//   node scripts/admin.js recategorize <post-id> <Category>
//   node scripts/admin.js hide <post-id>        node scripts/admin.js unhide <post-id>
//   node scripts/admin.js delete <post-id>
//   node scripts/admin.js hide-comment <comment-id>   node scripts/admin.js delete-comment <comment-id>
//   node scripts/admin.js stats
const config = require("../src/config");
const { open } = require("../src/db");

const db = open(config.dbFile);
const [cmd, arg, ...rest] = process.argv.slice(2);

function done(result, what) {
  console.log(result.changes ? `OK: ${what}` : "Nothing matched that id.");
}

switch (cmd) {
  case "list": {
    const n = Math.min(Math.max(Number.parseInt(arg, 10) || 20, 1), 200);
    for (const p of db.prepare("SELECT id, category, hidden, score, comment_count AS c, title FROM posts ORDER BY created_at DESC LIMIT ?").all(n)) {
      console.log(`${p.id}  [${p.category}]${p.hidden ? " (hidden)" : ""}  score ${p.score}, ${p.c} comments  ${p.title.slice(0, 60)}`);
    }
    break;
  }
  case "recategorize": {
    const category = rest.join(" ");
    if (!config.categories.includes(category)) { console.log("Category must be one of: " + config.categories.join(", ")); process.exitCode = 1; break; }
    done(db.prepare("UPDATE posts SET category = ? WHERE id = ?").run(category, arg), `post ${arg} is now "${category}"`);
    break;
  }
  case "hide": done(db.prepare("UPDATE posts SET hidden = 1 WHERE id = ?").run(arg), `post ${arg} hidden`); break;
  case "unhide": done(db.prepare("UPDATE posts SET hidden = 0 WHERE id = ?").run(arg), `post ${arg} visible again`); break;
  case "delete": done(db.prepare("DELETE FROM posts WHERE id = ?").run(arg), `post ${arg} deleted`); break;
  case "hide-comment": done(db.prepare("UPDATE comments SET hidden = 1 WHERE id = ?").run(arg), `comment ${arg} hidden`); break;
  case "delete-comment": done(db.prepare("DELETE FROM comments WHERE id = ?").run(arg), `comment ${arg} deleted`); break;
  case "stats": {
    const n = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    console.log(`posts ${n("posts")}, comments ${n("comments")}, accounts ${n("users")}, active sessions ${db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?").get(Date.now()).n}`);
    break;
  }
  default:
    console.log("Commands: list [count] | recategorize <id> <Category> | hide <id> | unhide <id> | delete <id> | hide-comment <id> | delete-comment <id> | stats");
}
db.close();
