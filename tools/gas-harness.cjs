// Minimal in-memory Apps Script fakes, to run api/*.gs in Node with no Google account.
// Used by tools/test-api.js and tools/dev-server.cjs. Nothing here touches a real sheet.
const fs = require('fs'), vm = require('vm'), crypto = require('crypto'), path = require('path');

function makeSheet(name, registry) {
  let grid = [];
  let maxRows = 1000, maxCols = 26;
  const lastRow = () => { for (let r = grid.length - 1; r >= 0; r--) if ((grid[r] || []).some((v) => v !== '' && v !== null && v !== undefined)) return r + 1; return 0; };
  const lastCol = () => { let m = 0; grid.forEach((row) => (row || []).forEach((v, c) => { if (v !== '' && v !== undefined && v !== null) m = Math.max(m, c + 1); })); return m; };
  const cell = (r, c) => (grid[r] && grid[r][c] !== undefined ? grid[r][c] : '');
  const sheet = {
    getName: () => name,
    setName(n) { delete registry[name]; registry[n] = sheet; name = n; return sheet; },
    getLastRow: lastRow, getLastColumn: lastCol, getMaxRows: () => maxRows, getMaxColumns: () => maxCols,
    insertRowsAfter: (_, n) => { maxRows += n; }, insertColumnsAfter: (_, n) => { maxCols += n; },
    setFrozenRows() {}, clearContents() { grid = []; return sheet; }, _grid: () => grid,
    getDataRange: () => sheet.getRange(1, 1, Math.max(lastRow(), 1), Math.max(lastCol(), 1)),
    getRange(r, c, nr = 1, nc = 1) {
      if (r + nr - 1 > maxRows) throw new Error(`range beyond max rows ${r + nr - 1} > ${maxRows}`);
      if (c + nc - 1 > maxCols) throw new Error(`range beyond max cols ${c + nc - 1} > ${maxCols}`);
      const range = {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(r - 1 + i, c - 1 + j))),
        setValues(vals) {
          if (vals.length !== nr || vals.some((v) => v.length !== nc)) throw new Error('setValues dims mismatch');
          vals.forEach((row, i) => row.forEach((v, j) => {
            while (grid.length <= r - 1 + i) grid.push([]);
            if (v === undefined || v === null) throw new Error('setValues got undefined/null');
            grid[r - 1 + i][c - 1 + j] = v;
          }));
          return range;
        },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (grid[r - 1 + i]) grid[r - 1 + i][c - 1 + j] = ''; return range; },
        setNumberFormat() { return range; },
        // Like Sheets: a checkbox rule turns every empty cell in the range into an unticked FALSE.
        setDataValidation(rule) {
          if (rule && rule.checkbox) for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) {
            while (grid.length <= r - 1 + i) grid.push([]);
            if (cell(r - 1 + i, c - 1 + j) === '') grid[r - 1 + i][c - 1 + j] = false;
          }
          return range;
        }, setFontWeight() { return range; },
      };
      return range;
    },
  };
  registry[name] = sheet;
  return sheet;
}

function load(apiDir = path.join(__dirname, '..', 'api')) {
  const props = {};
  const sheets = {};
  let created = false;
  const ss = {
    getSheetByName: (n) => sheets[n] || null, getId: () => 'SHEET', getUrl: () => 'https://sheet', getName: () => 'DB',
    getSheets: () => Object.values(sheets),
    insertSheet: (n) => makeSheet(n, sheets),
    setSpreadsheetTimeZone() {},
  };
  const ctx = {
    console: { log() {}, warn: (...a) => ctx._warnings.push(a.join(' ')), error: (...a) => console.error('[gas error]', ...a) },
    _warnings: [],
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    SpreadsheetApp: {
      openById: () => { if (!created) throw new Error('no such sheet'); return ss; },
      create: () => { created = true; makeSheet('Sheet1', sheets); return ss; },
      newDataValidation: () => { const b = { requireValueInList: () => b, setAllowInvalid: () => b, requireCheckbox: () => { b.checkbox = true; return b; }, build: () => ({ checkbox: !!b.checkbox }) }; return b; },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType() { return this; }, getContent: () => s }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate(d, tz, fmt) {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
        return fmt.replace("yyyy-MM-dd'T'HH:mm:ssXXX", `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}+05:30`)
          .replace('yyyy-MM-dd', `${p.year}-${p.month}-${p.day}`).replace('yyyy-MM', `${p.year}-${p.month}`).replace('HH:mm', `${p.hour}:${p.minute}`);
      },
    },
  };
  vm.createContext(ctx);
  for (const f of fs.readdirSync(apiDir).filter((f) => f.endsWith('.gs'))) vm.runInContext(fs.readFileSync(path.join(apiDir, f), 'utf8'), ctx, { filename: f });
  ctx.setupProject();
  props.OWNER_PASSCODE = 'own';
  props.USER_PASSCODE = 'usr';
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  return { ctx, post, sheets, props, ss, makeSheet: (n) => makeSheet(n, sheets) };
}

module.exports = { load };
