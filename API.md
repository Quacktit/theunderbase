# The Underground: backend contract

The frontend is finished. To go live, build a server that implements the endpoints below,
then set `mode: "api"` in `js/config.js`. Nothing else in the frontend changes.

Serve the pages **and** the API from the same origin (e.g. `/api`). That keeps the session
cookie and CSRF protection simple and needs no CORS setup.

All requests and responses are JSON. Errors look like `{ "error": "code", "message": "optional text for the user (max 200 chars)" }`.

## Data shapes

**Post**
```json
{ "id": "p_8f3k2", "title": "...", "body": "...", "category": "Academics",
  "author": "Neon_Scholar", "createdAt": "2026-11-26T10:00:00Z",
  "votes": 48, "commentCount": 2, "myVote": 0, "saved": false, "mine": false }
```
`category` must be one of: General, Confession, Academics, Clinical, Campus Life, Campus Concern, Events.
`id` may only contain letters, digits, `_` and `-` (max 64 chars). `author` is a generated alias, never a real name or email.

**Comment**: `{ "id": "c_91ab", "text": "...", "votes": 12, "myVote": 0 }`

## Endpoints

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/csrf` | | `{ "token": "..." }` |
| GET | `/posts` | `view` = home, trending, confessions, saved, events, concerns, mine; `sort` = new, hot, top; optional `category`, `q`, `cursor` | `{ "posts": [Post], "nextCursor": "..." or null }` (max 20 per page) |
| POST | `/posts` | `{ title, body }` | `{ "post": Post }` (server sets the category with the AI) |
| POST | `/posts/:id/vote` | `{ value: -1 \| 0 \| 1 }` | `{ votes, myVote }` |
| PUT | `/posts/:id/save` | `{ saved: true \| false }` | `{ saved }` |
| GET | `/posts/:id/comments` | | `{ "comments": [Comment] }` |
| POST | `/comments/:id/vote` | `{ value: -1 \| 0 \| 1 }` | `{ votes, myVote }` |
| GET | `/topics` | | `[{ category, title, count }]` (top 3) |
| GET | `/me` | | `{ user: null \| { handle }, stats: { posts, votes, saved, commentVotes } }` |
| POST | `/auth/register` | `{ email, password }` | `{ pendingVerification: true }` or `204` |
| POST | `/auth/login` | `{ email, password }` | `204` (sets the session cookie) |
| POST | `/auth/logout` | `{}` | `204` |
| DELETE | `/me/posts` | | `204` |
| DELETE | `/me` | | `204` |

`view=trending` ignores `sort` and ranks by votes + 2 x comments (optionally weighted by recency).
Guests (no account) may read, vote and post. Use a signed, HttpOnly guest session cookie so votes and "my posts" work.

## Server-side security checklist (the frontend cannot do these for you)

1. **HTTPS only**, with HSTS. Cookies: `HttpOnly; Secure; SameSite=Lax` (or `Strict`).
2. **CSRF:** require the `X-CSRF-Token` header on every POST, PUT and DELETE. Tie the token to the session. Return 403 when it's wrong.
3. **Validate everything again:** types, lengths (title 140, body 5000, search 100, comment 1000), allowed values. Reject unknown fields.
4. **Database access only through parameterized queries** (never build SQL from strings).
5. **Rate limits** per IP and per session, especially on `POST /posts`, votes, `/auth/*` (return 429).
6. **Passwords:** Argon2id or bcrypt, minimum 10 characters, throttled login, generic error messages ("wrong email or password"), email verification.
7. **One vote per user per post or comment**, enforced in the database with a unique key. Never trust a score sent by the client.
8. **AI classification:** call the provider from the server, with the API key in an environment variable. Treat the model's answer as untrusted: accept it only if it is exactly one of the allowed categories, otherwise use `General`. Never put post text in a prompt without telling the model to treat it as data, not instructions.
9. **Anonymity:** never return emails, IPs or user IDs in any response. Keep logs short-lived. Generate the `author` alias server-side.
10. **Response headers:** `Content-Security-Policy` (same as the meta tag plus `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on API responses.
11. **Moderation:** a report queue, ability to remove posts, and basic abuse detection (spam, threats, doxxing, patient information).
12. Keep dependencies updated and secrets out of the repository.
