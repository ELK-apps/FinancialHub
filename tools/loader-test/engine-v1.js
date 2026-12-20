(function () {
  const version = 'test-1';
  function selfTest() {
    const p = PropertiesService.getScriptProperties();
    p.setProperty('FHT_HELLO', 'written by ' + version);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    return [
      'script property read back: ' + p.getProperty('FHT_HELLO'),
      'spreadsheet: ' + (ss ? ss.getName() : 'NOT FOUND')
    ];
  }
  function tick() {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName('Loader test') || ss.insertSheet('Loader test');
    sh.appendRow([new Date(), version, 'timer ran']);
  }
  return { version: version, selfTest: selfTest, tick: tick };
})()
