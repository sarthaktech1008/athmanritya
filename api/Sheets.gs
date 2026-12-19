/**
 * Sheet access and the schema. Columns are always resolved by header name;
 * nothing in this project may hardcode a column index or letter, because
 * columns get reordered by hand.
 */

const SHEETS_AUDIT = ['created_at', 'created_by', 'updated_at', 'updated_by'];

/** Header names per tab, in the order a fresh sheet gets them. */
const SHEETS_SCHEMA = {
  'Classes': ['class_id', 'name', 'kind', 'monthly_fee', 'my_share', 'admission_fee', 'schedule', 'place',
    'whatsapp_link', 'months_off', 'active', 'sort', 'notes'].concat(SHEETS_AUDIT),
  'Students': ['student_id', 'name', 'class_id', 'class_name', 'phone', 'guardian', 'start_month',
    'left_month', 'monthly_fee', 'schedule', 'address', 'notes'].concat(SHEETS_AUDIT),
  'Payments': ['payment_id', 'student_id', 'student_name', 'class_name', 'month', 'kind', 'amount',
    'paid_on', 'mode', 'notes'].concat(SHEETS_AUDIT),
  'Teachers': ['teacher_id', 'name', 'phone', 'notes'].concat(SHEETS_AUDIT),
  'Covers': ['cover_id', 'date', 'end_date', 'start_time', 'class_id', 'class_name', 'teacher_id', 'teacher_name', 'notes'].concat(SHEETS_AUDIT),
  // One-off changes to the timetable: an extra class, a cancelled one, or one moved to another day.
  'Sessions': ['session_id', 'change', 'date', 'start_time', 'end_time', 'class_id', 'class_name', 'student_id',
    'student_name', 'from_date', 'from_time', 'notes'].concat(SHEETS_AUDIT),
  'Templates': ['template_id', 'name', 'use', 'text', 'sort'].concat(SHEETS_AUDIT)
};

/** The generated, read-only view laid out like the old Fees.xlsx. */
const SHEETS_TAB_GRID = 'Fees grid';

/**
 * Number formats by header name. '@' is plain text: it stops Sheets turning
 * "2026-07" into a date, "+91…" or "0…" phones into numbers, and hex ids like
 * "12e45678" into scientific notation.
 */
const SHEETS_FORMATS = {
  '@': ['class_id', 'student_id', 'payment_id', 'template_id', 'name', 'kind', 'schedule', 'place',
        'whatsapp_link', 'months_off', 'notes', 'class_name', 'student_name', 'phone', 'guardian',
        'start_month', 'left_month', 'month', 'address', 'mode', 'use', 'text', 'created_by', 'updated_by',
        'teacher_id', 'teacher_name', 'cover_id', 'start_time', 'session_id', 'change', 'end_time', 'from_time'],
  'yyyy-mm-dd': ['paid_on', 'date', 'from_date', 'end_date'],
  'yyyy-mm-dd hh:mm:ss': ['created_at', 'updated_at'],
  '#,##0': ['monthly_fee', 'my_share', 'admission_fee', 'amount']
};

/** The register Spreadsheet, from the SHEET_ID Script Property. */
function sheets_open() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('SHEET_ID is not set. Run setupProject() from the editor first.');
  return SpreadsheetApp.openById(id);
}

/** A tab by name, or a clear error if someone renamed or deleted it. */
function sheets_tab(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (sheet) return sheet;
  // A tab added in a later version is made on first use, so an update needs no setup run.
  if (name in SHEETS_SCHEMA && SHEETS_SCHEMA[name].length) {
    const made = setup_tab(ss, name);
    setup_headers(made, SHEETS_SCHEMA[name]);
    setup_formats(made);
    return made;
  }
  throw new Error('The "' + name + '" tab is missing from the Spreadsheet. Run setupProject().');
}

/**
 * Reads a whole tab with one getValues(): { sheet, map, width, rows, count }.
 * rows are raw arrays (every column, including ones we don't know about), so
 * writing them back preserves anything added by hand.
 */
function sheets_readTable(sheet, required) {
  const width = sheet.getLastColumn();
  if (!width) throw new Error('The "' + sheet.getName() + '" tab has no header row. Run setupProject().');
  const height = Math.max(sheet.getLastRow(), 1);
  const values = sheet.getRange(1, 1, height, width).getValues();
  const map = {};
  values[0].forEach(function (h, i) {
    const name = String(h).trim();
    if (name && !(name in map)) map[name] = i;
  });
  const missing = (required || []).filter(function (name) { return !(name in map); });
  if (missing.length) {
    // A column added in a later version is appended on first use (once), so an update needs no setup run.
    if (!sheets_readTable.adding) {
      sheets_readTable.adding = true;
      try {
        setup_headers(sheet, required);
        setup_formats(sheet);
      } finally {
        sheets_readTable.adding = false;
      }
      return sheets_readTable(sheet, required);
    }
    throw new Error('The "' + sheet.getName() + '" tab has no "' + missing[0] + '" column. Run setupProject().');
  }
  // Drop blank rows (left behind when someone clears a row by hand). An unticked
  // checkbox reads as FALSE, and the "active" column has one on every row, so a
  // row holding nothing but FALSE is blank too.
  const rows = values.slice(1).filter(function (row) {
    return row.some(function (v) { return v !== '' && v !== null && v !== false; });
  });
  return { sheet: sheet, map: map, width: width, rows: rows, count: values.length - 1 };
}

/** Cell value by header name. */
function sheets_get(table, row, name) {
  return name in table.map ? row[table.map[name]] : '';
}

/** Sets a cell by header name; ignores names the tab doesn't have. */
function sheets_set(table, row, name, value) {
  if (name in table.map) row[table.map[name]] = value;
}

/** A blank row the width of the tab. */
function sheets_blankRow(table) {
  return new Array(table.width).fill('');
}

/**
 * Writes table.rows back over the body in one setValues(), and clears any
 * rows left over from a longer previous version.
 */
function sheets_writeTable(table) {
  const sheet = table.sheet;
  const needed = table.rows.length + 1;
  if (needed > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), needed - sheet.getMaxRows() + 100);
    setup_formats(sheet);
  }
  if (table.rows.length) {
    sheet.getRange(2, 1, table.rows.length, table.width).setValues(table.rows);
  }
  if (table.count > table.rows.length) {
    sheet.getRange(2 + table.rows.length, 1, table.count - table.rows.length, table.width).clearContent();
  }
  table.count = table.rows.length;
}

/**
 * Reads row 1 into { header_name: zeroBasedIndex }. Call on every read and
 * write: never cache it, since columns may have moved since the last call.
 */
function sheets_headerMap(sheet) {
  const lastCol = sheet.getLastColumn();
  const map = {};
  if (lastCol === 0) return map;
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  headers.forEach(function (h, i) {
    const name = String(h).trim();
    if (name && !(name in map)) map[name] = i;
  });
  return map;
}
