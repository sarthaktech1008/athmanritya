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
 * A class name matches the app's classes by prefix ("Malhar" -> "Malhar - Odissi
 * dance class"); one that matches nothing becomes a new class.
 */

const MIGRATE_TAB = '_import';

function migrate_run() {
  const ss = sheets_open();
  const tz = util_tz();
  const src = ss.getSheetByName(MIGRATE_TAB);
  if (!src) throw new Error('No "' + MIGRATE_TAB + '" tab. Copy Fees.xlsx Sheet1 in and name it ' + MIGRATE_TAB + '.');

  const tables = records_readAll(ss);
  if (tables.students.rows.length) {
    throw new Error('Students already has ' + tables.students.rows.length + ' rows. The import runs once, on an empty register.');
  }
  const existing = records_toJson(tables, tz).classes;

  const values = src.getDataRange().getValues();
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
      pays.push({ payment_id: util_shortId(), student_id: sid, month: m.ym, kind: cell === 'admission' ? 'admission' : 'fee', amount: '', paid_on: '', mode: '', notes: '' });
    });
    req.students.push({ student_id: sid, name: name, class_id: cls.class_id, start_month: start || months[0].ym });
    Array.prototype.push.apply(req.payments, pays);
  });

  const out = code_sync(req, 'owner');
  (out.rejected || []).forEach(function (x) { warnings.push(x.message); });
  console.log('Imported ' + req.students.length + ' students and ' + req.payments.length + ' payments into ' +
    (existing.length + req.classes.length) + ' classes.');
  warnings.forEach(function (w) { console.warn(w); });
  console.log('Now delete the "' + MIGRATE_TAB + '" tab.');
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
  const c = { class_id: util_shortId(), name: heading, kind: 'batch', active: true, sort: all.length + 1 };
  req.classes.push(c);
  console.log('"' + heading + '" -> new class');
  return c;
}
