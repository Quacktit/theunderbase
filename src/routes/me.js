"use strict";

const express = require("express");
const limiters = require("../limiters");
const { deleteActor } = require("../db");
const { requireSession, destroySession, clearCookie } = require("../session");

module.exports = function meRouter(db) {
  const router = express.Router();

  router.get("/me", (req, res) => {
    const empty = { user: null, stats: { posts: 0, votes: 0, saved: 0, commentVotes: 0 } };
    if (!req.sess) return res.json(empty);
    const id = req.sess.actorId;
    const actor = db.prepare("SELECT handle, user_id FROM actors WHERE id = ?").get(id);
    if (!actor) return res.json(empty);
    const posts = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(score), 0) AS votes FROM posts WHERE actor_id = ? AND hidden = 0").get(id);
    const saved = db.prepare("SELECT COUNT(*) AS n FROM saves s JOIN posts p ON p.id = s.post_id WHERE s.actor_id = ? AND p.hidden = 0").get(id).n;
    const cv = db.prepare("SELECT COUNT(*) AS n FROM comment_votes WHERE actor_id = ?").get(id).n;
    res.json({
      user: actor.user_id ? { handle: actor.handle } : null,
      stats: { posts: posts.n, votes: posts.votes, saved, commentVotes: cv }
    });
  });

  router.delete("/me/posts", limiters.write, requireSession, (req, res) => {
    db.prepare("DELETE FROM posts WHERE actor_id = ?").run(req.sess.actorId);
    res.status(204).end();
  });

  router.delete("/me", limiters.auth, requireSession, (req, res) => {
    const actor = db.prepare("SELECT user_id FROM actors WHERE id = ?").get(req.sess.actorId);
    destroySession(db, req);
    db.transaction(() => {
      deleteActor(db, req.sess.actorId);
      if (actor && actor.user_id) db.prepare("DELETE FROM users WHERE id = ?").run(actor.user_id);
    })();
    clearCookie(res);
    res.status(204).end();
  });

  return router;
};
