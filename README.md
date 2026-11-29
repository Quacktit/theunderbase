# The Underground: server

Node.js + Express + SQLite. It serves the website (`public/`) **and** the API (`/api`) from one address, as described in `API.md`.

## Folder map
- `public/` is the website (HTML, CSS and the `js/` folder with one script per page).
- `src/` is the backend. `scripts/` holds the seed and admin tools. `test/` holds the automated tests.
- `API.md` lists every endpoint the website uses.

To try the website with no server at all, open `public/js/config.js`, change `mode: "api"` to `mode: "demo"`, and open `public/index.html` in your browser. Change it back to `"api"` before using the server.

## What you need
- Node.js 20.12 or newer (22 recommended)
- A domain and a server for going live (a small VPS is enough)

## Run it on your computer (testing)
```bash
cd underground-server
npm install
cp .env.example .env        # Windows: copy .env.example .env
```
Open `.env` and change `NODE_ENV=production` to `NODE_ENV=development` (so cookies work over plain http), then:
```bash
npm run seed                # optional: adds the sample posts
npm start                   # then open http://localhost:3000
npm test                    # runs the automated security and API tests
```

## Put it on the internet
1. Point your domain at the server and put a reverse proxy with HTTPS in front. Caddy does this automatically:
   ```
   your-domain.example {
       reverse_proxy 127.0.0.1:3000
   }
   ```
2. In `.env` set:
   - `NODE_ENV=production`
   - `APP_ORIGIN=https://your-domain.example` (exact address, no slash at the end)
   - `SESSION_SECRET=` a random string of 32+ characters:
     `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
   - `TRUST_PROXY=1` (one proxy in front)
3. `npm install --omit=dev`, then keep it running with a process manager (for example `pm2 start src/server.js --name underground`, or a systemd service).
4. Back up `data/underground.db` regularly.

The server refuses to start in production if the secret is missing or the address isn't https.

## AI categories
In `.env`:
```
AI_PROVIDER=anthropic        # or openai
AI_API_KEY=your-key
AI_MODEL=model-name-from-your-provider
```
The key stays on the server. If the AI is off, slow or returns anything that isn't exactly one of the seven categories, the built-in keyword matcher is used instead.

## Fixing categories by hand
```bash
npm run admin -- list                         # shows post ids
npm run admin -- recategorize p_abc123 Events
npm run admin -- hide p_abc123                # hide a post (unhide to restore)
npm run admin -- delete p_abc123
npm run admin -- stats
```

## What is protected, and how
| Risk | Protection |
|---|---|
| Stolen or guessed sessions | 256-bit random token in an `HttpOnly`, `SameSite=Lax`, `Secure` cookie (`__Host-` prefix in production). Only a hash of the token is stored. A new token is issued on login and register. |
| Cross-site request forgery | Per-session CSRF token required on every write, plus an `Origin` check. |
| Script injection (XSS) | Strict Content-Security-Policy (no inline scripts, no outside scripts), all text escaped by the frontend, server returns JSON only. |
| SQL injection | Every query is parameterized. The search text is escaped for `LIKE`. |
| Clickjacking | `frame-ancestors 'none'` and `X-Frame-Options: DENY`. |
| Password theft | Passwords hashed with scrypt (salted). Email addresses are **not stored**: only a keyed hash, so a leaked database does not reveal emails. Unknown emails take the same time and give the same error as wrong passwords. |
| Guessing passwords | Per-IP limits, plus a lock after 8 failures per email for 15 minutes. |
| Spam and floods | Per-IP rate limits, 1 post per 15 s and 30 per day per person, 20 KB request cap, strict field checks (unknown fields are rejected). |
| Vote cheating | One vote per person per item, enforced by the database. The server calculates scores; the client can only say -1, 0 or 1. |
| Identity leaks | No emails, IPs or internal ids in any response. Posts and comments only show a generated alias. Posts containing emails, phone numbers or links are rejected. |
| Path tricks | Only files inside `public/` are served; `.env`, the database and source code are not reachable (tested). |
| Leaked files | The database file is created with owner-only permissions; `.env` and the database are in `.gitignore`. |

## Things this version does not do yet (be aware)
- **No email verification or "forgot password".** Because emails aren't stored, there's nothing to send a reset to. If you want those, add them together and store the email encrypted.
- **No comment writing.** Reading and voting on comments works; the website has no comment form yet.
- **Because accounts attach to a person's anonymous alias, someone with full access to the database could connect an email hash to that alias** (they would need to already know the email to test it). Keep the server and `SESSION_SECRET` private.
- Login lockouts and rate limits live in memory, which is fine for one server. Running several servers needs a shared store such as Redis.
- Keep dependencies updated (`npm audit`, `npm update`) and the server's operating system patched.
- Moderation is manual (`npm run admin`). Consider adding a report button.
