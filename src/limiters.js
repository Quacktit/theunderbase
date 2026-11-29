"use strict";

const rateLimit = require("express-rate-limit");

function limiter(windowMs, max) {
  return rateLimit({
    windowMs, max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: "rate_limited" })
  });
}

module.exports = {
  api: limiter(60 * 1000, 300),            // everything under /api, per IP
  csrf: limiter(60 * 1000, 30),            // creating guest sessions
  write: limiter(60 * 1000, 120),          // votes, saves
  post: limiter(60 * 60 * 1000, 20),       // new posts per hour per IP
  auth: limiter(15 * 60 * 1000, 20)        // login/register per IP
};
