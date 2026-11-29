"use strict";

class HttpError extends Error {
  constructor(status, code, userMessage) {
    super(code);
    this.status = status;
    this.code = code;
    this.userMessage = userMessage || "";
  }
}

// Strips control characters and invisible / bidi-override characters (text spoofing)
function cleanText(value, max) {
  return String(value == null ? "" : value)
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .trim()
    .slice(0, max);
}

// Body must be a plain object containing only the allowed keys.
function assertKeys(obj, allowed) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new HttpError(400, "bad_body");
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw new HttpError(400, "unknown_field");
  }
}

function requireString(obj, key, max, label) {
  if (typeof obj[key] !== "string") throw new HttpError(400, "bad_" + key, `Please enter ${label}.`);
  const value = cleanText(obj[key], Infinity);
  if (!value) throw new HttpError(400, "empty_" + key, `Please enter ${label}.`);
  if (value.length > max) throw new HttpError(400, "too_long_" + key, `That is too long (maximum ${max} characters).`);
  return value;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
function paramId(value) {
  if (typeof value !== "string" || !ID_RE.test(value)) throw new HttpError(400, "bad_id");
  return value;
}

function voteValue(body) {
  assertKeys(body, ["value"]);
  if (body.value !== -1 && body.value !== 0 && body.value !== 1) throw new HttpError(400, "bad_vote");
  return body.value;
}

// Keeps anonymity: no contact details, ID numbers or links in public text.
function personalInfoProblem(text) {
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) return "Please remove email addresses.";
  if (/(?:\+?\d[\s\-().]*){10,}/.test(text)) return "Please remove phone numbers and ID numbers.";
  if (/\b(?:https?:\/\/|www\.)\S+/i.test(text) || /\b[a-z0-9-]{2,}\.(?:com|in|org|net|io|me|co|xyz|link|ly)\b/i.test(text)) return "Links aren't allowed.";
  return "";
}

module.exports = { HttpError, cleanText, assertKeys, requireString, paramId, voteValue, personalInfoProblem };
