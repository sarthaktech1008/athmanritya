/**
 * The "Fees grid" tab: a read-only view laid out like the old Fees.xlsx, one
 * row per student, one column per month. Rebuilt from the records on every
 * change; never read back. Edit Students and Payments, not this.
 */

const GRID_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function grid_label(ym) {
  return GRID_MONTHS[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4);
}

function grid_next(ym) {
  let y = Number(ym.slice(0, 4));
  let m = Number(ym.slice(5, 7)) + 1;
  if (m > 12) { m = 1; y += 1; }
  return y + '-' + (m < 10 ? '0' : '') + m;
}

/** The grid as a 2D array, from the JSON form of the records. */
function grid_build(data, thisMonth) {
  let first = thisMonth;
  let last = thisMonth;
  data.students.forEach(function (s) { if (s.start_month && s.start_month < first) first = s.start_month; });
  data.payments.forEach(function (p) {
    if (p.month && p.month < first) first = p.month;
    if (p.month && p.month > last) last = p.month;
  });
  const months = [];
  for (let m = first; m <= last && months.length < 240; m = grid_next(m)) months.push(m);

  const paid = {};
  data.payments.forEach(function (p) {
    const k = p.student_id + '|' + p.month;
    if (p.kind === 'admission' || !paid[k]) paid[k] = p.kind === 'admission' ? 'admission' : 'paid';
  });

  const out = [['Class', 'Student', 'Status', 'Months due'].concat(months.map(grid_label))];
  const classes = data.classes.slice().sort(function (a, b) {
    return (Number(a.sort) || 0) - (Number(b.sort) || 0) || String(a.name).localeCompare(String(b.name));
  });
  classes.forEach(function (c) {
    const off = String(c.months_off || '').split(/[,\s]+/).filter(Boolean);
    const students = data.students.filter(function (s) { return s.class_id === c.class_id; }).sort(function (a, b) {
      return (a.left_month ? 1 : 0) - (b.left_month ? 1 : 0) || String(a.name).localeCompare(String(b.name));
    });
    students.forEach(function (s) {
      let due = 0;
      const cells = months.map(function (m) {
        if (!s.start_month || m < s.start_month || (s.left_month && m > s.left_month)) return '–';
        const p = paid[s.student_id + '|' + m];
        if (p) return p;
        if (off.indexOf(m) >= 0) return 'off';
        if (m <= thisMonth) due += 1;
        return '';
      });
      const status = s.left_month ? 'left after ' + grid_label(s.left_month) : 'studying';
      out.push([c.name, s.name, status, due || ''].concat(cells));
    });
  });
  return out;
}

/** Rebuilds the tab. Creates it if missing. */
function grid_write(ss, data, tz) {
  const values = grid_build(data, Utilities.formatDate(new Date(), tz, 'yyyy-MM'));
  let sheet = ss.getSheetByName(SHEETS_TAB_GRID);
  if (!sheet) sheet = ss.insertSheet(SHEETS_TAB_GRID);
  sheet.clearContents();
  const width = values[0].length;
  if (width > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
  if (values.length > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), values.length - sheet.getMaxRows());
  sheet.getRange(1, 1, values.length, width).setNumberFormat('@').setValues(values);
  sheet.getRange(1, 1, 1, width).setFontWeight('bold');
  sheet.setFrozenRows(1);
}
