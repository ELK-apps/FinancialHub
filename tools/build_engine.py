"""Builds the downloadable engine. Run from the repo root (build.py runs it too):  python3 tools/build_engine.py
Wraps engine/Code.gs + engine/Codebook.gs into backend/engine.js and writes backend/engine.json (version + SHA-256 fingerprint)."""
import re, hashlib, json
code = open('engine/Code.gs', encoding='utf-8').read()
book = open('engine/Codebook.gs', encoding='utf-8').read()
loader = open('backend/Loader.gs', encoding='utf-8').read()
version = re.search(r"const BACKEND_VERSION = '([^']+)'", code).group(1)
EXPORTS = ['doGet', 'doPost', 'setup', 'importEmails', 'checkStatements', 'checkCardNews', 'owedReminders', 'setupFromMenu', 'showPhoneLinkAgain']
src = code + '\n' + book
for n in EXPORTS:
    assert re.search(r'^function ' + n + r'\(', src, re.M), 'engine is missing ' + n
# every Google service that needs permission must be named in the loader's declareScopes_, or the engine would fail at run time
SCOPED = ['GmailApp', 'CalendarApp', 'DriveApp', 'MailApp', 'SpreadsheetApp', 'UrlFetchApp', 'ScriptApp', 'Session', 'DocumentApp', 'SlidesApp', 'FormApp', 'ContactsApp', 'GroupsApp']
block = loader[loader.index('function declareScopes_'):loader.index('function props_')]
for s in SCOPED:
    if re.search(r'\b' + s + r'\b', src):
        assert re.search(r'\b' + s + r'\b', block), 'Loader.gs declareScopes_ must mention ' + s
# every distinct method of those services used by the engine must appear too, so the permissions match what the engine really needs
for s, meth in sorted(set(re.findall(r'\b(' + '|'.join(SCOPED) + r')\.(\w+)', src))):
    if meth[0].isupper(): continue
    assert re.search(r'\b' + s + r'\.' + meth + r'\b', block), 'Loader.gs declareScopes_ should call %s.%s' % (s, meth)
engine = '(function () {\n' + src + '\nreturn { version: BACKEND_VERSION, ' + ', '.join(n + ': ' + n for n in EXPORTS) + ' };\n})()\n'
# plain ASCII only, so the fingerprint cannot depend on how Google decodes the download
assert all(ord(ch) < 0x10000 for ch in engine), 'characters beyond the basic plane are not supported'
engine = ''.join(ch if ord(ch) < 128 else '\\u%04x' % ord(ch) for ch in engine)
open('backend/engine.js', 'w', encoding='utf-8', newline='\n').write(engine)
sha = hashlib.sha256(engine.encode('utf-8')).hexdigest()
open('backend/engine.json', 'w').write(json.dumps({'version': version, 'sha256': sha, 'bytes': len(engine.encode('utf-8'))}) + '\n')
print('built backend/engine.js', version, sha[:12], len(engine), 'characters')
