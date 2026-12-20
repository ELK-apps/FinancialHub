(function () {
  const version = 'test-bad';
  function selfTest() { return ['this file has a typo on purpose'; }
  function tick() {}
  return { version: version, selfTest: selfTest, tick: tick };
})()
// padding so the size check passes ....................................................................................................
// padding so the size check passes ....................................................................................................
