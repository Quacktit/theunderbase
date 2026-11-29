"use strict";

const express = require("express");
const config = require("../config");
const limiters = require("../limiters");
const { classify } = require("../classify");
const { newId } = require("../db");
const { requireSession } = require("../session");
const { HttpError, cleanText, assertKeys, requireString, paramId, voteValue, personalInfoProblem } = require("../util");

const VIEWS = new Set(["home", "trending", "confessions", "saved", "events", "concerns", "mine"]);
const SORTS = new Set(["new", "hot", "top"]);
const VIEW_CATEGORY = { confessions: "Confession", events: "Events", concerns: "Campus Concern" };

const first = v => (typeof v === "string" ? v : "");
const likeEscape = s => s.replace(/[\\%_]/g, m => "\\" + m);

function toPost(row) {
  return {
    id: row.id, title: row.title, body: row.body, category: row.category, author: row.handle,
    createdAt: new Date(row.created_at).toISOString(),
    votes: row.score, commentCount: row.comment_count,
    myVote: row.my_vote || 0, saved: !!row.saved, mine: !!row.mine
  };
}

function decodeCursor(value) {
  if (!value) return 0;
  if (!/^[A-Za-z0-9_-]{1,12}$/.test(value)) throw new HttpError(400, "bad_cursor");
  const n = Number.parseInt(Buffer.from(value, "base64url").toString(), 10);
  if (!Number.isInteger(n) || n < 0 || n > 2000) throw new HttpError(400, "bad_cursor");
  return n;
}
const encodeCursor = n => Buffer.from(String(n)).toString("base64url");

module.exports = function postsRouter(db) {
  const router = express.Router();

  /* ---------------------------- List posts ---------------------------- */
  router.get("/posts", (req, res) => {
    const me = req.sess ? req.sess.actorId : null;
    const view = VIEWS.has(first(req.query.view)) ? req.query.view : "home";
    const sort = SORTS.has(first(req.query.sort)) ? req.query.sort : "new";
    const category = config.categories.includes(first(req.query.category)) ? req.query.category : "";
    const q = cleanText(first(req.query.q), config.limits.search);
    const offset = decodeCursor(first(req.query.cursor));

    if ((view === "saved" || view === "mine") && !me) return res.json({ posts: [], nextCursor: null });

    const where = ["p.hidden = 0"];
    const params = { me, now: Date.now(), limit: config.pageSize + 1, offset };
    if (VIEW_CATEGORY[view]) { where.push("p.category = @viewCat"); params.viewCat = VIEW_CATEGORY[view]; }
    if (view === "saved") where.push("s.post_id IS NOT NULL");
    if (view === "mine") where.push("p.actor_id = @me");
    if (category) { where.push("p.category = @cat"); params.cat = category; }
    if (q) { where.push("(p.title LIKE @q ESCAPE '\\' OR p.body LIKE @q ESCAPE '\\')"); params.q = `%${likeEscape(q)}%`; }

    let order = "p.created_at DESC, p.id";
    if (view === "trending") order = "(p.score + p.comment_count * 2) DESC, p.created_at DESC";
    else if (sort === "top") order = "p.score DESC, p.created_at DESC";
    else if (sort === "hot") order = "((p.score + p.comment_count * 2 + 1) / ug_pow(((@now - p.created_at) / 3600000.0) + 2, 1.3)) DESC";

    const rows = db.prepare(`
      SELECT p.*, a.handle,
             COALESCE(v.value, 0) AS my_vote,
             (s.post_id IS NOT NULL) AS saved,
             COALESCE(p.actor_id = @me, 0) AS mine
      FROM posts p
      JOIN actors a ON a.id = p.actor_id
      LEFT JOIN post_votes v ON v.post_id = p.id AND v.actor_id = @me
      LEFT JOIN saves s ON s.post_id = p.id AND s.actor_id = @me
      WHERE ${where.join(" AND ")}
      ORDER BY ${order}
      LIMIT @limit OFFSET @offset`).all(params);

    const hasMore = rows.length > config.pageSize;
    res.json({
      posts: rows.slice(0, config.pageSize).map(toPost),
      nextCursor: hasMore && offset + config.pageSize <= 2000 ? encodeCursor(offset + config.pageSize) : null
    });
  });

  /* ---------------------------- Topics (right-hand card) ---------------------------- */
  router.get("/topics", (req, res) => {
    const rows = db.prepare(`
      SELECT category, COUNT(*) AS count,
             (SELECT title FROM posts p2 WHERE p2.category = posts.category AND p2.hidden = 0 ORDER BY p2.score DESC, p2.created_at DESC LIMIT 1) AS title
      FROM posts WHERE hidden = 0
      GROUP BY category ORDER BY count DESC LIMIT 3`).all();
    res.json(rows.map(r => ({ category: r.category, title: r.title, count: r.count })));
  });

  /* ---------------------------- Create post ---------------------------- */
  const insertPost = db.transaction((actorId, title, body, category) => {
    const now = Date.now();
    const recent = db.prepare("SELECT COUNT(*) AS c FROM posts WHERE actor_id = ? AND created_at > ?").get(actorId, now - 15000).c;
    if (recent > 0) throw new HttpError(429, "cooldown");
    const today = db.prepare("SELECT COUNT(*) AS c FROM posts WHERE actor_id = ? AND created_at > ?").get(actorId, now - 86400000).c;
    if (today >= 30) throw new HttpError(429, "daily_limit");
    const id = newId("p");
    db.prepare("INSERT INTO posts (id, actor_id, title, body, category, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, actorId, title, body, category, now);
    return id;
  });

  router.post("/posts", limiters.post, requireSession, async (req, res) => {
    assertKeys(req.body, ["title", "body"]);
    const title = requireString(req.body, "title", config.limits.title, "a title");
    const body = requireString(req.body, "body", config.limits.body, "post content");
    const problem = personalInfoProblem(`${title}\n${body}`);
    if (problem) throw new HttpError(400, "personal_info", problem);

    const category = await classify(title, body);
    const id = insertPost(req.sess.actorId, title, body, category);   // rate checks re-run atomically here

    const row = db.prepare(`SELECT p.*, a.handle, 0 AS my_vote, 0 AS saved, 1 AS mine
                            FROM posts p JOIN actors a ON a.id = p.actor_id WHERE p.id = ?`).get(id);
    res.status(201).json({ post: toPost(row) });
  });

  /* ---------------------------- Vote / save ---------------------------- */
  const applyPostVote = db.transaction((postId, actorId, value) => {
    const post = db.prepare("SELECT id FROM posts WHERE id = ? AND hidden = 0").get(postId);
    if (!post) throw new HttpError(404, "not_found");
    const old = db.prepare("SELECT value FROM post_votes WHERE post_id = ? AND actor_id = ?").get(postId, actorId);
    const oldValue = old ? old.value : 0;
    if (value === 0) db.prepare("DELETE FROM post_votes WHERE post_id = ? AND actor_id = ?").run(postId, actorId);
    else db.prepare("INSERT INTO post_votes (post_id, actor_id, value) VALUES (?, ?, ?) ON CONFLICT(post_id, actor_id) DO UPDATE SET value = excluded.value").run(postId, actorId, value);
    db.prepare("UPDATE posts SET score = score + ? WHERE id = ?").run(value - oldValue, postId);
    return db.prepare("SELECT score FROM posts WHERE id = ?").get(postId).score;
  });

  router.post("/posts/:id/vote", limiters.write, requireSession, (req, res) => {
    const value = voteValue(req.body);
    const votes = applyPostVote(paramId(req.params.id), req.sess.actorId, value);
    res.json({ votes, myVote: value });
  });

  router.put("/posts/:id/save", limiters.write, requireSession, (req, res) => {
    assertKeys(req.body, ["saved"]);
    if (typeof req.body.saved !== "boolean") throw new HttpError(400, "bad_saved");
    const id = paramId(req.params.id);
    if (!db.prepare("SELECT 1 FROM posts WHERE id = ? AND hidden = 0").get(id)) throw new HttpError(404, "not_found");
    if (req.body.saved) {
      db.prepare("INSERT OR IGNORE INTO saves (post_id, actor_id, created_at) VALUES (?, ?, ?)").run(id, req.sess.actorId, Date.now());
    } else {
      db.prepare("DELETE FROM saves WHERE post_id = ? AND actor_id = ?").run(id, req.sess.actorId);
    }
    res.json({ saved: req.body.saved });
  });

  /* ---------------------------- Comments ---------------------------- */
  router.get("/posts/:id/comments", (req, res) => {
    const id = paramId(req.params.id);
    if (!db.prepare("SELECT 1 FROM posts WHERE id = ? AND hidden = 0").get(id)) throw new HttpError(404, "not_found");
    const me = req.sess ? req.sess.actorId : null;
    const rows = db.prepare(`
      SELECT c.id, c.text, c.score, COALESCE(v.value, 0) AS my_vote
      FROM comments c LEFT JOIN comment_votes v ON v.comment_id = c.id AND v.actor_id = ?
      WHERE c.post_id = ? AND c.hidden = 0
      ORDER BY c.score DESC, c.created_at ASC LIMIT 200`).all(me, id);
    res.json({ comments: rows.map(r => ({ id: r.id, text: r.text, votes: r.score, myVote: r.my_vote })) });
  });

  const applyCommentVote = db.transaction((commentId, actorId, value) => {
    const c = db.prepare("SELECT id FROM comments WHERE id = ? AND hidden = 0").get(commentId);
    if (!c) throw new HttpError(404, "not_found");
    const old = db.prepare("SELECT value FROM comment_votes WHERE comment_id = ? AND actor_id = ?").get(commentId, actorId);
    const oldValue = old ? old.value : 0;
    if (value === 0) db.prepare("DELETE FROM comment_votes WHERE comment_id = ? AND actor_id = ?").run(commentId, actorId);
    else db.prepare("INSERT INTO comment_votes (comment_id, actor_id, value) VALUES (?, ?, ?) ON CONFLICT(comment_id, actor_id) DO UPDATE SET value = excluded.value").run(commentId, actorId, value);
    db.prepare("UPDATE comments SET score = score + ? WHERE id = ?").run(value - oldValue, commentId);
    return db.prepare("SELECT score FROM comments WHERE id = ?").get(commentId).score;
  });

  router.post("/comments/:id/vote", limiters.write, requireSession, (req, res) => {
    const value = voteValue(req.body);
    const votes = applyCommentVote(paramId(req.params.id), req.sess.actorId, value);
    res.json({ votes, myVote: value });
  });

  return router;
};
