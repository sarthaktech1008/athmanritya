/**
 * The sync endpoint: one doPost.
 *
 * The app sends Content-Type text/plain;charset=utf-8 with a JSON string
 * body, so the browser never sends a CORS preflight (Apps Script cannot
 * answer one). Parse e.postData.contents; never expect application/json.
 *
 * ops: ping (validate passcode, return role), pull (everything), push
 * (upsert, delete, return everything).
 */
function doPost(e) {
  try {
    let req;
    try {
      req = JSON.parse(e && e.postData ? e.postData.contents : '');
    } catch (err) {
      return util_error('bad_request', 'The request body was not valid JSON.');
    }
    if (!req || typeof req !== 'object') {
      return util_error('bad_request', 'The request body was not a JSON object.');
    }

    // Reject a bad passcode before anything else happens.
    const role = util_requireAccess(req.passcode);
    if (!role) {
      return util_error('bad_passcode', 'That passcode was not recognised.');
    }

    switch (req.op) {
      case 'ping':
        return util_json({ ok: true, role: role });
      case 'pull':
        return util_json(code_sync({}, role));
      case 'push':
        return util_json(code_sync(req, role));
      default:
        return util_error('bad_op', 'Unknown operation: ' + String(req.op));
    }
  } catch (err) {
    if (err && err.code) return util_error(err.code, err.message);
    console.error('doPost failed', err && err.stack ? err.stack : err);
    return util_error('server_error', 'The server hit an error: ' + (err && err.message ? err.message : err));
  }
}

/** Runs fn while holding the script lock, always releasing it. */
function code_withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) util_fail('busy', 'The register is busy. Try again in a moment.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/**
 * pull is a push with nothing in it: both read everything under the lock,
 * write what changed (including ids given to rows typed by hand), rebuild
 * the Fees grid if anything changed, and return the whole register.
 */
function code_sync(req, role) {
  const parsed = records_parse(req, role); // validate before taking the lock
  const tz = util_tz();
  return code_withLock(function () {
    const ss = sheets_open();
    const tables = records_readAll(ss);
    const rejected = parsed.rejected.concat(records_apply(tables, parsed, role, new Date()));
    records_refreshNames(tables);
    const wrote = records_writeDirty(tables);
    const data = records_toJson(tables, tz);
    if (wrote || !ss.getSheetByName(SHEETS_TAB_GRID)) grid_write(ss, data, tz);
    return Object.assign({ ok: true, role: role, rejected: rejected }, data);
  });
}

/**
 * Run from the editor after a push. Grants authorisation and confirms the
 * passcode properties resolve. Logs roles only, never the passcodes.
 */
function code_selfTest() {
  const props = PropertiesService.getScriptProperties();
  const tryPing = function (passcode) {
    const out = doPost({ postData: { contents: JSON.stringify({ op: 'ping', passcode: passcode }) } });
    return JSON.parse(out.getContent());
  };
  console.log('owner passcode ->', JSON.stringify(tryPing(props.getProperty('OWNER_PASSCODE') || '')));
  console.log('user passcode  ->', JSON.stringify(tryPing(props.getProperty('USER_PASSCODE') || '')));
  console.log('wrong passcode ->', JSON.stringify(tryPing('definitely-wrong')));
}
