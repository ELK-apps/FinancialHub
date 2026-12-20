# FinancialHub: instructions for Claude sessions working in this repo

FinancialHub is a free expense tracker and dashboard. The owner is a lawyer in Singapore and builds it for himself first; other people copy a template Google Sheet.
This repo is published with GitHub Pages at https://elk-apps.github.io/FinancialHub/ and is PUBLIC. Never commit secrets, web app links, personal data or screenshots of real spending.

## Layout
- `source/Dashboard.html`: the master source of the app screen. Edit this, never `index.html` directly.
- `tools/build.py`, `tools/build_engine.py` and `tools/loader.html`: build step. Run `python3 tools/build.py` from the repo root. It writes `index.html` (what the phone loads), and runs `build_engine.py`, which wraps `engine/Code.gs` + `engine/Codebook.gs` into `backend/engine.js` and writes `backend/engine.json` (version + SHA-256). Never edit `backend/engine.js` or `engine.json` by hand.
- `engine/Code.gs`, `engine/Codebook.gs`: the Google Apps Script engine (the server). Users do NOT paste these. Each user's sheet holds only `backend/Loader.gs` (pasted once, never changes): it downloads `backend/engine.js` from Pages, checks the fingerprint, test-loads it, stores it in script properties (previous version kept as fallback) and runs it. The app shows "Update available" (Settings and Home) when `BOOT.bv` is behind the engine version built into the app; the Update button calls the loader actions `engineInfo` / `updateEngine`. A new engine therefore reaches a user only when they tap Update.
- `backend/Loader.gs`: the permanent loader. Change it only if unavoidable, because changing it means a manual paste for everyone. Its `declareScopes_()` must name every Google service method the engine uses (the build fails if one is missing); new permissions need the loader pasted again and re-authorising, and triggers cannot ask for permission, so avoid new scopes.
- `backend/rules.json`: DATA ONLY, fetched by every user's script (cached 6 hours): extra bank message patterns (`spend`, `incoming`), `noiseExtra`, `extraFrom` sender domains, `codebook` keyword additions. Edit this for new bank formats; no script update needed. Invalid entries are skipped and the built-in rules always remain.
- `setup.html`, `manifest.json`, `icon-*.png`, `pet-*.png`, `apple-touch-icon.png`: static files. `FinancialHub-widget.js` is the optional Scriptable widget.

## Making a change
1. Edit `source/Dashboard.html` (app) and/or `engine/Code.gs` (script).
2. If the engine changed, raise `BACKEND_VERSION` in `engine/Code.gs` (format `YYYY.MM.DD`, add `.N` for same-day changes). If the app now needs the new script, raise `MIN_BACKEND` in `source/Dashboard.html` too.
3. Run `python3 tools/build.py`.
4. Check syntax: extract each `<script>` from `index.html` and run `node --check`; run `node --check` on `backend/engine.js` and a copy of `backend/Loader.gs`; run the engine under the mock harness before pushing.
5. Test the screen with Playwright (Chromium is usually installed) using mock data at 390x844 before pushing.
6. Commit with a plain message and push to the default branch. Pages publishes within about a minute and the app reloads itself on the next open.

## Rules
- Package installs may be blocked; use what is installed.
- Do not put the web app URL or SECRET anywhere in the repo. They live only in each user's Google script properties and phone.
- Engine changes reach users when they tap Update in the app, so keep the engine backwards compatible with the previous app version, and prefer changing the app or `rules.json` when possible.
- Never delete a user's data or change the sheet layout without a migration.
