# Calibre

**Find out how right you really are.** Calibre is a private forecasting journal. You write down what you expect to happen, say how sure you are (1–99%), and resolve it after the deadline. Calibre then scores you with the Brier score and draws a calibration chart that shows whether your confidence matches reality.

> Prior art: forecasting platforms like Metaculus and Good Judgment Open, and older tools like PredictionBook, exist. Calibre differs by being a single-user, self-hosted journal with no dependencies, no social layer and no scoring against other people. It is meant for personal decision hygiene.

## Features
- Accounts with scrypt-hashed passwords and hashed, expiring, HttpOnly session cookies
- Log predictions with confidence, deadline, tags and reasoning (validated on client and server)
- "Due now" queue, one-click resolve, delete
- Search, filter by status and tag, sort by newest, deadline or confidence
- Dashboard: Brier score, hit rate, average confidence, over/underconfidence insight, SVG calibration chart
- CSV export (spreadsheet-formula safe)
- Loading, empty and error states; keyboard accessible; responsive; respects reduced motion

## Stack
Node.js 18+ (built-ins only, **no npm install needed**), JSON-file storage with atomic writes, vanilla JS front end, hand-written CSS.

## Structure
```
server.js        HTTP server, routes, static files, security headers
lib/store.js     JSON database      lib/auth.js      passwords + sessions
lib/validate.js  input validation   lib/stats.js     Brier + calibration buckets
public/          index.html, styles.css, app.js, favicon.svg
test/api.test.js API tests (node:test)
```

## Run locally
```bash
git clone <your-repo-url> calibre && cd calibre
npm start            # or: node server.js
# open http://localhost:3000
npm test             # run the test suite
```
Configuration is via environment variables (see `.env.example`): `PORT`, `DATA_FILE`, `NODE_ENV`, `TRUST_PROXY`. Data is stored in `data/calibre.json` (git-ignored).

## API
`POST /api/register|login|logout`, `GET /api/me`, `GET|POST /api/predictions`, `PATCH|DELETE /api/predictions/:id`, `GET /api/stats`, `GET /api/export.csv`.

## Deploy
Any host that runs Node works (Render, Railway, Fly.io, a VPS). Set `NODE_ENV=production`, serve over HTTPS, and put `DATA_FILE` on a persistent disk or volume. Behind a reverse proxy, set `TRUST_PROXY=1`. The JSON store suits one process and personal-scale data; for many concurrent users, swap `lib/store.js` for a real database.

## Publish on GitHub
```bash
git init && git add . && git commit -m "Initial commit: Calibre"
git branch -M main
git remote add origin https://github.com/<you>/calibre.git
git push -u origin main
```
License: MIT (see `LICENSE`).

## Screenshots
### Dashboard
![Calibre dashboard showing the Brier score and calibration chart](docs/dashboard.png)

### New prediction
![Form for logging a prediction with a confidence slider](docs/new-prediction.png)

## Security notes
Scrypt password hashing, session tokens stored only as SHA-256 hashes, `SameSite=Strict` cookies plus same-origin checks on writes, strict CSP, request size limit, login rate limiting, per-user data isolation, no `innerHTML` in the front end, CSV formula neutralisation.

## Known limitations
No password reset or email verification, rate limiter is in-memory, single-process storage.