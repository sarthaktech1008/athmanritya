/**
 * One-time import of the old Fees.xlsx. Run migrate_run() from the editor.
 *
 * 1. Open Fees.xlsx in Google Sheets, copy Sheet1 into the register as a tab
 *    named "_import" (exactly as it is: no edits needed).
 * 2. Run migrate_run(). It refuses if the Students tab already has rows.
 * 3. Delete the "_import" tab.
 *
 * Layout read: row 1 = first class name in A1, then month dates in B1, C1...
 * A blank row after a class's students is followed by the next class name (blank
 * rows straight under a class name are ignored). Every other row is a student:
 * name in column A, and under each month "paid" or "admission" (any case,
 * stray spaces ignored). Anything else in a month cell is reported and skipped.
 *
 * A "paid" month is recorded at the class's monthly fee (setupProject sets the
 * fees first); an admission's amount is unknown and stays blank.
 *
 * MIGRATE_ALL_PAID lists months the sheet has no column for although everyone
 * paid (October 2026 was left out by mistake): every student enrolled by then
 * gets that month marked paid.
 *
 * A class name matches the app's classes by prefix ("Malhar" -> "Malhar - Odissi
 * dance class"); one that matches nothing becomes a new class.
 */

const MIGRATE_TAB = '_import';
const MIGRATE_ALL_PAID = ['2026-10'];

function migrate_run() {
  const ss = sheets_open();
  const tz = util_tz();
  // The "_import" tab if there is one, else IMPORT_GRID from api/ImportData.gs
  // (git-ignored; clasp pushes it), made from Fees.xlsx on the owner's computer.
  const src = ss.getSheetByName(MIGRATE_TAB);
  const hasGrid = typeof IMPORT_GRID !== 'undefined' && Array.isArray(IMPORT_GRID) && IMPORT_GRID.length;
  if (!src && !hasGrid) throw new Error('No "' + MIGRATE_TAB + '" tab and no api/ImportData.gs. Copy Fees.xlsx Sheet1 in and name it ' + MIGRATE_TAB + '.');

  const tables = records_readAll(ss);
  if (tables.students.rows.length) {
    throw new Error('Students already has ' + tables.students.rows.length + ' rows. The import runs once, on an empty register.');
  }
  const existing = records_toJson(tables, tz).classes;

  const values = src ? src.getDataRange().getValues() : IMPORT_GRID;
  console.log('Reading from ' + (src ? 'the ' + MIGRATE_TAB + ' tab' : 'api/ImportData.gs'));
  const months = [];
  for (let c = 1; c < values[0].length; c++) {
    const v = values[0][c];
    const ym = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM') : util_monthCell(v, tz);
    if (!ym) break;
    months.push({ col: c, ym: ym });
  }
  if (!months.length) throw new Error('Row 1 of ' + MIGRATE_TAB + ' has no month dates after the class name.');
  console.log('Months found: ' + months.map(function (m) { return m.ym; }).join(', '));

  const req = { classes: [], students: [], payments: [] };
  const warnings = [];
  let cls = null;
  let expectClass = true;
  let inClass = 0; // students read under the current class name

  values.forEach(function (row, r) {
    const name = String(row[0] === null ? '' : row[0]).trim().replace(/\s+/g, ' ');
    if (!name) {
      if (inClass) expectClass = true;
      return;
    }
    if (expectClass) {
      cls = migrate_class(name, existing, req);
      expectClass = false;
      inClass = 0;
      return;
    }
    inClass += 1;
    const sid = util_shortId();
    let start = '';
    const pays = [];
    months.forEach(function (m) {
      const cell = String(row[m.col] === null ? '' : row[m.col]).trim().toLowerCase();
      if (!cell) return;
      if (cell !== 'paid' && cell !== 'admission') {
        warnings.push('Row ' + (r + 1) + ' ' + name + ', ' + m.ym + ': "' + cell + '" skipped');
        return;
      }
      if (cell === 'admission' && !start) start = m.ym;
      const adm = cell === 'admission';
      pays.push({ payment_id: util_shortId(), student_id: sid, month: m.ym, kind: adm ? 'admission' : 'fee', amount: adm ? '' : cls.monthly_fee, paid_on: '', mode: '', notes: 'imported' });
    });
    start = start || months[0].ym;
    MIGRATE_ALL_PAID.forEach(function (ym) {
      const inSheet = months.some(function (m) { return m.ym === ym; });
      if (inSheet || ym < start) return;
      pays.push({ payment_id: util_shortId(), student_id: sid, month: ym, kind: 'fee', amount: cls.monthly_fee, paid_on: '', mode: '', notes: 'imported: missing from the sheet, everyone paid' });
    });
    req.students.push({ student_id: sid, name: name, class_id: cls.class_id, start_month: start });
    Array.prototype.push.apply(req.payments, pays);
  });

  const out = code_sync(req, 'owner');
  (out.rejected || []).forEach(function (x) { warnings.push(x.message); });
  console.log('Imported ' + req.students.length + ' students and ' + req.payments.length + ' payments into ' +
    (existing.length + req.classes.length) + ' classes.');
  warnings.forEach(function (w) { console.warn(w); });
  if (src) console.log('Now delete the "' + MIGRATE_TAB + '" tab.');
}

/** The app class an import heading means, creating one if nothing matches. */
function migrate_class(heading, existing, req) {
  const h = heading.toLowerCase();
  const all = existing.concat(req.classes);
  const found = all.filter(function (c) { return String(c.name).toLowerCase().indexOf(h) === 0; });
  if (found.length === 1) {
    console.log('"' + heading + '" -> ' + found[0].name);
    return found[0];
  }
  if (found.length > 1) throw new Error('"' + heading + '" matches several classes: ' + found.map(function (c) { return c.name; }).join(', '));
  const c = { class_id: util_shortId(), name: heading, kind: 'batch', monthly_fee: '', active: true, sort: all.length + 1 };
  req.classes.push(c);
  console.log('"' + heading + '" -> new class');
  return c;
}
