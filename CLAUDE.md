# FinancialHub: instructions for Claude sessions working in this repo

FinancialHub is a free expense tracker and dashboard. The owner is a lawyer in Singapore and builds it for himself first; other people copy a template Google Sheet.
This repo is published with GitHub Pages at https://elk-apps.github.io/FinancialHub/ and is PUBLIC. Never commit secrets, web app links, personal data or screenshots of real spending.

## Layout
- `source/Dashboard.html`: the master source of the app screen. Edit this, never `index.html` directly.
- `tools/build.py` and `tools/loader.html`: build step. Run `python3 tools/build.py` from the repo root. It writes `index.html` (what the phone loads) and copies the source to `backend/Dashboard.html`.
- `backend/Code.gs`, `backend/Codebook.gs`: the Google Apps Script (the server, a stable engine). Users paste new versions by hand, rarely (steps in `setup.html#update`). Scripts cannot update themselves: the Apps Script API is not available to the default Cloud project.
- `backend/rules.json`: DATA ONLY, fetched by every user's script (cached 6 hours): extra bank message patterns (`spend`, `incoming`), `noiseExtra`, `extraFrom` sender domains, `codebook` keyword additions. Edit this for new bank formats; no script update needed. Invalid entries are skipped and the built-in rules always remain.
- `setup.html`, `manifest.json`, `icon-*.png`, `pet-*.png`, `apple-touch-icon.png`: static files. `FinancialHub-widget.js` is the optional Scriptable widget.

## Making a change
1. Edit `source/Dashboard.html` (app) and/or `backend/Code.gs` (script).
2. If `Code.gs` changed, raise `BACKEND_VERSION` (format `YYYY.MM.DD`, add `.N` for same-day changes). If the app now needs the new script, raise `MIN_BACKEND` in `source/Dashboard.html` too.
3. Run `python3 tools/build.py`.
4. Check syntax: extract each `<script>` from `index.html` and run `node --check`; run `node --check` on a copy of `Code.gs`.
5. Test the screen with Playwright (Chromium is usually installed) using mock data at 390x844 before pushing.
6. Commit with a plain message and push to the default branch. Pages publishes within about a minute and the app reloads itself on the next open.

## Rules
- Package installs may be blocked; use what is installed.
- Do not put the web app URL or SECRET anywhere in the repo. They live only in each user's Google script properties and phone.
- Script changes reach users only when they paste the new Code.gs, so prefer changing the app or `rules.json`, and keep `Code.gs` backwards compatible with the previous app version where possible.
- Never delete a user's data or change the sheet layout without a migration.
