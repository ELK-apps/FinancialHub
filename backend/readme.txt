FinancialHub backend

Loader.gs  - the only script a user ever pastes into their sheet (once). It downloads engine.js and keeps it up to date when the person taps Update in the app.
engine.js, engine.json - built files (do not edit): the engine and its version and SHA-256 fingerprint. The source is in ../engine/.
rules.json - data only: extra bank message patterns, sender domains and keywords, read by every script (cached 6 hours).
