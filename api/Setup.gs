/**
 * setupProject(): run from the editor. Safe to run any number of times.
 *
 * - Creates the register Spreadsheet once, and reuses it after that via SHEET_ID.
 * - Ensures every tab in SHEETS_SCHEMA exists, never duplicating.
 * - Writes missing headers to the right of existing ones. It never reorders
 *   or renames columns, so hand-reordered columns survive a re-run.
 * - Freezes row 1, sets column formats and dropdowns.
 * - Seeds the four classes and the message templates, only when those tabs are empty.
 * - Writes SHEET_ID and APP_TIMEZONE. Generates OWNER_PASSCODE and USER_PASSCODE
 *   if they are not set yet (read them in Project Settings > Script Properties).
 */

const SETUP_SPREADSHEET_NAME = 'Athmanritya Register';
const SETUP_TIMEZONE = 'Asia/Kolkata';

// my_share: what she keeps per student per month when the venue takes a cut
// (ABC: ₹700 of ₹1,200). Blank means she keeps the whole fee.
const SETUP_CLASSES = [
  { name: 'Malhar - Odissi dance class', kind: 'batch', monthly_fee: 500, schedule: 'Mon 17:30-18:30, Thu 17:30-18:30' },
  { name: 'ABC Class Batch 2', kind: 'batch', monthly_fee: 1200, my_share: 700,
    schedule: 'Tue 17:30-18:30, Tue 18:30-19:30, Fri 17:30-18:30, Fri 18:30-19:30' },
  { name: 'CRRI', kind: 'batch' },
  { name: 'Individual students', kind: 'individual' }
];

const SETUP_TEMPLATES = [
  { name: 'Fee reminder', use: 'group',
    text: 'Namaste 🙏\nA gentle reminder that the {class} fees for {month} are due. Kindly pay at the earliest.\nThank you!' },
  { name: 'No class today', use: 'group',
    text: 'Namaste 🙏\nThere will be no {class} class today. See you all at the next class.' },
  { name: 'Class reminder', use: 'group',
    text: 'Namaste 🙏\nReminder: {class} class today. Please be on time.' },
  { name: 'Fee reminder', use: 'student',
    text: 'Namaste 🙏\nA gentle reminder that the dance class fees for {name} are pending for {months} ({due}). Kindly pay at the earliest.\nThank you!' },
  { name: 'Take my class', use: 'teacher',
    text: 'Namaste {teacher} 🙏\nCould you please take my class ({class}) on {date} at {time}?\nPlace: {place}\nPlease let me know. Thank you!' }
];

const SETUP_DROPDOWNS = {
  kind: ['batch', 'individual', 'fee', 'admission'],
  mode: ['cash', 'upi', 'other'],
  use: ['group', 'student', 'teacher']
};

function setupProject() {
  const props = PropertiesService.getScriptProperties();
  const ss = setup_spreadsheet(props);
  ss.setSpreadsheetTimeZone(SETUP_TIMEZONE);

  Object.keys(SHEETS_SCHEMA).forEach(function (name) {
    const sheet = setup_tab(ss, name);
    setup_headers(sheet, SHEETS_SCHEMA[name]);
    setup_formats(sheet);
  });

  setup_seed(ss, 'Classes', SETUP_CLASSES.map(function (c, i) {
    return Object.assign({ class_id: util_shortId(), active: true, sort: i + 1, whatsapp_link: setup_groupLink(c.name) }, c);
  }));
  setup_seed(ss, 'Templates', SETUP_TEMPLATES.map(function (t, i) {
    return { template_id: util_shortId(), name: t.name, use: t.use, text: t.text, sort: i + 1 };
  }));

  if (!props.getProperty('APP_TIMEZONE')) props.setProperty('APP_TIMEZONE', SETUP_TIMEZONE);
  ['OWNER_PASSCODE', 'USER_PASSCODE'].forEach(function (key) {
    if (!props.getProperty(key)) {
      props.setProperty(key, setup_passcode());
      console.log(key + ' generated. Read it in Project Settings > Script Properties.');
    }
  });

  // Build the Fees grid once so the tab exists from day one.
  code_sync({}, 'owner');
  console.log('Setup complete: ' + ss.getUrl());
}

/** A group invite link from api/Private.gs (kept out of git), if that file exists. */
function setup_groupLink(name) {
  const links = typeof PRIVATE_GROUP_LINKS === 'undefined' ? {} : PRIVATE_GROUP_LINKS;
  const key = Object.keys(links).filter(function (k) { return name.toLowerCase().indexOf(k.toLowerCase()) === 0; })[0];
  return key ? links[key] : '';
}

/** 16 characters, no look-alikes (0/O, 1/l/I): typed once per phone. */
function setup_passcode() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  const bytes = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  for (let i = 0; i < 16; i++) out += alphabet[parseInt(bytes.substr(i * 2, 2), 16) % alphabet.length];
  return out;
}

/** Writes rows into a tab only if it has no data rows yet. */
function setup_seed(ss, tab, records) {
  const table = sheets_readTable(ss.getSheetByName(tab), SHEETS_SCHEMA[tab]);
  if (table.rows.length) return;
  const now = new Date();
  records.forEach(function (rec) {
    const row = sheets_blankRow(table);
    Object.keys(rec).forEach(function (k) { sheets_set(table, row, k, rec[k]); });
    sheets_set(table, row, 'created_at', now);
    sheets_set(table, row, 'created_by', 'setup');
    sheets_set(table, row, 'updated_at', now);
    sheets_set(table, row, 'updated_by', 'setup');
    table.rows.push(row);
  });
  sheets_writeTable(table);
  console.log(tab + ': added ' + records.length + ' rows');
}

/** Opens the existing register, or creates it on the very first run. */
function setup_spreadsheet(props) {
  const id = props.getProperty('SHEET_ID');
  if (id) {
    try {
      const existing = SpreadsheetApp.openById(id);
      console.log('Using existing Spreadsheet "' + existing.getName() + '"');
      return existing;
    } catch (err) {
      // Never quietly make a second register: the app would sync into an empty one.
      throw new Error('SHEET_ID is set to ' + id + ' but that Spreadsheet cannot be opened (' +
        err.message + '). Fix or delete the SHEET_ID property deliberately, then re-run.');
    }
  }
  const ss = SpreadsheetApp.create(SETUP_SPREADSHEET_NAME);
  ss.getSheets()[0].setName('Classes');
  props.setProperty('SHEET_ID', ss.getId());
  console.log('Created Spreadsheet "' + SETUP_SPREADSHEET_NAME + '"');
  return ss;
}

function setup_tab(ss, name) {
  const existing = ss.getSheetByName(name);
  if (existing) return existing;
  console.log('Creating tab "' + name + '"');
  return ss.insertSheet(name);
}

/** Appends any missing headers after the last existing one, then freezes row 1. */
function setup_headers(sheet, wanted) {
  const map = sheets_headerMap(sheet);
  const missing = wanted.filter(function (h) { return !(h in map); });

  if (missing.length) {
    const lastCol = sheet.getLastColumn();
    const row1 = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
    let lastHeader = 0;
    row1.forEach(function (h, i) { if (String(h).trim()) lastHeader = i + 1; });

    const startCol = lastHeader + 1;
    const needCols = startCol + missing.length - 1;
    if (needCols > sheet.getMaxColumns()) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), needCols - sheet.getMaxColumns());
    }
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
    console.log(sheet.getName() + ': added headers ' + missing.join(', '));
  }

  sheet.getRange(1, 1, 1, sheet.getLastColumn()).setFontWeight('bold');
  sheet.setFrozenRows(1);
}

/** Applies number formats and dropdowns to whole columns, located by header name. */
function setup_formats(sheet) {
  const map = sheets_headerMap(sheet);
  const bodyRows = sheet.getMaxRows() - 1;
  if (bodyRows < 1) return;

  const column = function (header) {
    return sheet.getRange(2, map[header] + 1, bodyRows, 1);
  };

  Object.keys(SHEETS_FORMATS).forEach(function (format) {
    SHEETS_FORMATS[format].forEach(function (header) {
      if (header in map) column(header).setNumberFormat(format);
    });
  });

  const tab = sheet.getName();
  Object.keys(SETUP_DROPDOWNS).forEach(function (header) {
    if (!(header in map)) return;
    let values = SETUP_DROPDOWNS[header];
    if (header === 'kind') values = tab === 'Payments' ? ['fee', 'admission'] : ['batch', 'individual'];
    column(header).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(false).build());
  });
  if ('active' in map) {
    column('active').setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  }
}
