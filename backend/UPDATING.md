# One-time setup for Update now (per Google account)

The sheet menu **FinancialHub > Update now (one tap)** installs the latest script from GitHub and updates your web app. Your web app link, secret and data stay the same. It needs two one-time steps:

1. Open https://script.google.com/home/usersettings and switch **Google Apps Script API** on.
2. In your sheet: Extensions > Apps Script > Project Settings (gear) > tick **Show "appsscript.json" manifest file in editor**. Open `appsscript.json` and add this line inside the top-level braces, after the other settings (add a comma where needed):

```
"oauthScopes": ["https://www.googleapis.com/auth/spreadsheets","https://mail.google.com/","https://www.googleapis.com/auth/calendar","https://www.googleapis.com/auth/script.external_request","https://www.googleapis.com/auth/script.send_mail","https://www.googleapis.com/auth/script.scriptapp","https://www.googleapis.com/auth/script.container.ui","https://www.googleapis.com/auth/userinfo.email","https://www.googleapis.com/auth/script.projects","https://www.googleapis.com/auth/script.deployments"]
```

Save, then run any function once (for example `setup`) and approve the new permissions.

After that, use the menu. **Turn automatic updates on or off** installs new versions each night. Leave it off unless you trust whoever controls the GitHub page, because that person then controls the code running in your Gmail and Sheet.

If an update ever breaks something: Deploy > Manage deployments > pencil > pick the previous version > Deploy.
