/**
 * The four record types, generically: parse what the app sends, upsert it by
 * id, apply deletions, and turn the sheet back into JSON.
 *
 * Every id is an 8-hex string the PHONE generates, so a record made offline
 * already has its final id. No temporary ids, no counters. Last write wins.
 */

/**
 * Field types:
 *   name      required text
 *   text      optional text          longtext  optional, up to 2000 chars
 *   money     number or '' (blank is not zero)
 *   month     'yyyy-MM' or ''        month!    'yyyy-MM', required
 *   date      'yyyy-MM-dd' or ''     bool      true / false
 *   int       whole number or ''     schedule  "Mon 17:00-18:30, Thu 17:00"
 *   months    "2026-10, 2027-05"     link      https://… or ''
 *   ref       an 8-hex id that must exist in the type named in refs
 *   ref?      like ref, or '' for none
 *   time      'HH:mm' or ''
 *   enum:a|b  one of the listed values ('' allowed only if listed, as in enum:|a|b)
 */
const RECORDS_TYPES = {
  classes: {
    tab: 'Classes', key: 'class_id', label: 'class', ownerDelete: true,
    fields: {
      name: 'name', kind: 'enum:batch|individual', monthly_fee: 'money', my_share: 'money', admission_fee: 'money',
      schedule: 'schedule', place: 'text', whatsapp_link: 'link', months_off: 'months',
      active: 'bool', sort: 'int', notes: 'longtext'
    }
  },
  students: {
    tab: 'Students', key: 'student_id', label: 'student', ownerDelete: true, refs: { class_id: 'classes' },
    fields: {
      name: 'name', class_id: 'ref', phone: 'text', guardian: 'text', start_month: 'month!',
      left_month: 'month', monthly_fee: 'money', schedule: 'schedule', address: 'text', notes: 'longtext'
    }
  },
  payments: {
    tab: 'Payments', key: 'payment_id', label: 'payment', ownerDelete: false, refs: { student_id: 'students' },
    fields: {
      student_id: 'ref', month: 'month!', kind: 'enum:fee|admission', amount: 'money',
      paid_on: 'date', mode: 'enum:|cash|upi|other', notes: 'longtext'
    }
  },
  // Alternate teachers who take a class when she can't.
  teachers: {
    tab: 'Teachers', key: 'teacher_id', label: 'teacher', ownerDelete: false,
    fields: { name: 'name', phone: 'text', notes: 'longtext' }
  },
  // Classes handed to an alternate teacher: one class (date, start_time), or
  // every class from date to end_date (away at an event). A blank class_id
  // with an end_date means all classes.
  covers: {
    tab: 'Covers', key: 'cover_id', label: 'cover', ownerDelete: false, refs: { class_id: 'classes', teacher_id: 'teachers' },
    fields: { date: 'date', end_date: 'date', start_time: 'time', class_id: 'ref?', teacher_id: 'ref', notes: 'longtext' }
  },
  // A one-off change to the timetable. from_date/from_time name the regular
  // class it replaces (cancel, move); date/start_time/end_time say when it now
  // happens (move, extra). student_id is set for an individual student's class.
  sessions: {
    tab: 'Sessions', key: 'session_id', label: 'class change', ownerDelete: false, refs: { class_id: 'classes', student_id: 'students' },
    fields: {
      change: 'enum:extra|cancel|move', date: 'date', start_time: 'time', end_time: 'time', class_id: 'ref',
      student_id: 'ref?', from_date: 'date', from_time: 'time', notes: 'longtext'
    }
  },
  templates: {
    tab: 'Templates', key: 'template_id', label: 'template', ownerDelete: false,
    fields: { name: 'name', use: 'enum:group|student|teacher', text: 'longtext', sort: 'int' }
  }
};

/** Apply order matters: a record comes after anything its refs point at. */
const RECORDS_ORDER = ['classes', 'teachers', 'students', 'payments', 'covers', 'sessions', 'templates'];

// ---------- incoming values ----------

/** One incoming value -> { value } or { error }. */
function records_parseValue(kind, v) {
  if (kind === 'name') {
    const s = util_text(v, 200);
    return s ? { value: s } : { error: 'a name is required' };
  }
  if (kind === 'text') return { value: util_text(v, 500) };
  if (kind === 'longtext') return { value: util_text(v, 2000) };
  if (kind === 'money') {
    const n = util_money(v);
    return n === null ? { error: 'an amount is not a valid number' } : { value: n };
  }
  if (kind === 'month' || kind === 'month!') {
    const s = util_text(v, 7);
    if (!s) return kind === 'month!' ? { error: 'a month is required' } : { value: '' };
    return UTIL_MONTH.test(s) ? { value: s } : { error: 'a month is not in yyyy-MM form' };
  }
  if (kind === 'date') {
    const s = util_text(v, 10);
    if (!s) return { value: '' };
    const d = util_dateFromIso(s);
    return d ? { value: d } : { error: 'a date is not valid' };
  }
  if (kind === 'bool') return { value: v === true || v === 'true' || v === 'TRUE' };
  if (kind === 'int') {
    if (v === '' || v === null || v === undefined) return { value: '' };
    const n = Number(v);
    return isFinite(n) ? { value: Math.round(n) } : { error: 'a number is not valid' };
  }
  if (kind === 'schedule') {
    const s = util_schedule(v);
    return s === null ? { error: 'the schedule must read like "Mon 17:00-18:30, Thu 17:00-18:30"' } : { value: s };
  }
  if (kind === 'months') {
    const s = util_months(v);
    return s === null ? { error: 'months off must read like "2026-10, 2027-05"' } : { value: s };
  }
  if (kind === 'link') {
    const s = util_text(v, 500);
    return !s || /^https:\/\/\S+$/i.test(s) ? { value: s } : { error: 'the link must start with https://' };
  }
  if (kind === 'time') {
    const s = util_text(v, 5);
    return !s || /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? { value: s } : { error: 'a time is not in HH:mm form' };
  }
  if (kind === 'ref?' && !util_text(v, 8)) return { value: '' };
  if (kind === 'ref' || kind === 'ref?') {
    const s = util_text(v, 8);
    return UTIL_ID8.test(s) ? { value: s } : { error: 'it points at nothing' };
  }
  if (kind.indexOf('enum:') === 0) {
    const allowed = kind.slice(5).split('|');
    const s = util_text(v, 40).toLowerCase();
    return allowed.indexOf(s) >= 0 ? { value: s } : { error: '"' + s + '" is not one of ' + allowed.filter(Boolean).join(', ') };
  }
  throw new Error('Unknown field kind ' + kind);
}

/**
 * Parses the push envelope into { items: {type: [record]}, deleted: {type: [id]},
 * rejected: [{type, id, message}] }. Owner-only deletions from the user role
 * are refused here, with a notice, rather than failing the whole push.
 */
function records_parse(req, role) {
  const out = { items: {}, deleted: {}, rejected: [] };
  RECORDS_ORDER.forEach(function (type) {
    const spec = RECORDS_TYPES[type];
    out.items[type] = [];
    const list = Array.isArray(req[type]) ? req[type] : [];
    list.slice(0, 2000).forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      const id = util_text(raw[spec.key], 8);
      if (!UTIL_ID8.test(id)) {
        out.rejected.push({ type: type, id: id, message: 'A ' + spec.label + ' had no valid id and was not saved.' });
        return;
      }
      const rec = {};
      rec[spec.key] = id;
      const errors = [];
      Object.keys(spec.fields).forEach(function (field) {
        const r = records_parseValue(spec.fields[field], raw[field]);
        if (r.error) errors.push(field + ': ' + r.error);
        else rec[field] = r.value;
      });
      if (errors.length) {
        const what = util_text(raw.name, 60) || spec.label;
        out.rejected.push({ type: type, id: id, message: 'Not saved, ' + what + ': ' + errors.join('; ') + '.' });
        return;
      }
      out.items[type].push(rec);
    });

    const del = req.deleted && Array.isArray(req.deleted[type]) ? req.deleted[type] : [];
    out.deleted[type] = [];
    del.forEach(function (raw) {
      const id = util_text(raw, 8);
      if (!UTIL_ID8.test(id)) return;
      if (spec.ownerDelete && role !== 'owner') {
        out.rejected.push({ type: type, id: id, message: 'Only the owner can delete a ' + spec.label + '. Mark a student as left instead.' });
        return;
      }
      out.deleted[type].push(id);
    });
  });
  return out;
}

// ---------- the sheet ----------

/** Reads all four tabs. Rows typed by hand without an id get one (and are marked to write). */
function records_readAll(ss) {
  const tables = {};
  RECORDS_ORDER.forEach(function (type) {
    const spec = RECORDS_TYPES[type];
    const table = sheets_readTable(sheets_tab(ss, spec.tab), SHEETS_SCHEMA[spec.tab]);
    table.dirty = false;
    table.rows.forEach(function (row) {
      if (!String(sheets_get(table, row, spec.key)).trim()) {
        sheets_set(table, row, spec.key, util_shortId());
        table.dirty = true;
      }
    });
    tables[type] = table;
  });
  records_fillHandTyped(tables);
  return tables;
}

/** Hand-typed students may name their class instead of giving class_id; same for payments. */
function records_fillHandTyped(tables) {
  const byName = function (type, nameField) {
    const t = tables[type];
    const idx = {};
    t.rows.forEach(function (row) {
      const n = String(sheets_get(t, row, nameField)).trim().toLowerCase();
      if (n) idx[n] = idx[n] === undefined ? String(sheets_get(t, row, RECORDS_TYPES[type].key)) : null; // null: ambiguous
    });
    return idx;
  };
  const classes = byName('classes', 'name');
  const st = tables.students;
  st.rows.forEach(function (row) {
    if (String(sheets_get(st, row, 'class_id')).trim()) return;
    const id = classes[String(sheets_get(st, row, 'class_name')).trim().toLowerCase()];
    if (id) { sheets_set(st, row, 'class_id', id); st.dirty = true; }
  });
  const students = byName('students', 'name');
  const pt = tables.payments;
  pt.rows.forEach(function (row) {
    if (String(sheets_get(pt, row, 'student_id')).trim()) return;
    const id = students[String(sheets_get(pt, row, 'student_name')).trim().toLowerCase()];
    if (id) { sheets_set(pt, row, 'student_id', id); pt.dirty = true; }
  });
}

/** { id: rowIndex } for a table. */
function records_index(type, table) {
  const key = RECORDS_TYPES[type].key;
  const idx = {};
  table.rows.forEach(function (row, i) { idx[String(sheets_get(table, row, key)).trim()] = i; });
  return idx;
}

/**
 * Applies parsed items and deletions to the in-memory tables. Returns the
 * rejections it found (dangling references, duplicate payments are merged).
 */
function records_apply(tables, parsed, role, now) {
  const rejected = [];

  RECORDS_ORDER.forEach(function (type) {
    const spec = RECORDS_TYPES[type];
    const table = tables[type];

    // Deletions first, so a delete and a re-add in one push behave.
    const gone = parsed.deleted[type];
    if (gone.length) {
      if (type === 'classes') {
        // Never orphan students: refuse to delete a class that still has any.
        const used = {};
        tables.students.rows.forEach(function (r) { used[String(sheets_get(tables.students, r, 'class_id'))] = true; });
        tables.covers.rows.forEach(function (r) { used[String(sheets_get(tables.covers, r, 'class_id'))] = true; });
        tables.sessions.rows.forEach(function (r) { used[String(sheets_get(tables.sessions, r, 'class_id'))] = true; });
        gone.slice().forEach(function (id) {
          if (used[id]) {
            rejected.push({ type: type, id: id, message: 'A class with students, covers or class changes cannot be deleted. Untick "Class is running" to hide it instead.' });
            gone.splice(gone.indexOf(id), 1);
          }
        });
      }
      if (type === 'students') {
        // A deleted student takes their payments with them.
        const pay = tables.payments;
        const before = pay.rows.length;
        pay.rows = pay.rows.filter(function (r) { return gone.indexOf(String(sheets_get(pay, r, 'student_id'))) < 0; });
        if (pay.rows.length !== before) pay.dirty = true;
        // ...and their extra or changed classes.
        const ses = tables.sessions;
        const n = ses.rows.length;
        ses.rows = ses.rows.filter(function (r) { return gone.indexOf(String(sheets_get(ses, r, 'student_id'))) < 0; });
        if (ses.rows.length !== n) ses.dirty = true;
      }
      const before = table.rows.length;
      table.rows = table.rows.filter(function (r) { return gone.indexOf(String(sheets_get(table, r, spec.key))) < 0; });
      if (table.rows.length !== before) table.dirty = true;
    }

    let idx = records_index(type, table);
    const refIdx = {};
    Object.keys(spec.refs || {}).forEach(function (field) { refIdx[field] = records_index(spec.refs[field], tables[spec.refs[field]]); });
    // One payment per student, month and kind: the first one stays.
    const payKey = function (r) { return [r.student_id, r.month, r.kind].join('|'); };
    const payIdx = {};
    if (type === 'payments') {
      table.rows.forEach(function (row, i) {
        payIdx[payKey({ student_id: sheets_get(table, row, 'student_id'), month: sheets_get(table, row, 'month'), kind: sheets_get(table, row, 'kind') })] = i;
      });
    }

    parsed.items[type].forEach(function (rec) {
      const id = rec[spec.key];
      const dangling = Object.keys(refIdx).filter(function (field) {
        if (rec[field] === '' && spec.fields[field] === 'ref?') return false;
        return !(rec[field] in refIdx[field]);
      });
      if (dangling.length) {
        const what = rec.name ? spec.label + ' ' + rec.name : 'A ' + spec.label;
        rejected.push({ type: type, id: id, message: what + ' was not saved: its ' + dangling.map(function (f) { return RECORDS_TYPES[spec.refs[f]].label; }).join(' and ') + ' no longer exists.' });
        return;
      }
      let i = idx[id];
      if (type === 'payments' && i === undefined && payIdx[payKey(rec)] !== undefined) {
        return; // already marked (from the other phone): keep the first, drop this one silently
      }
      let row;
      if (i === undefined) {
        row = sheets_blankRow(table);
        sheets_set(table, row, spec.key, id);
        sheets_set(table, row, 'created_at', now);
        sheets_set(table, row, 'created_by', role);
        table.rows.push(row);
        i = table.rows.length - 1;
        idx[id] = i;
        if (type === 'payments') payIdx[payKey(rec)] = i;
      } else {
        row = table.rows[i];
      }
      Object.keys(spec.fields).forEach(function (field) { sheets_set(table, row, field, rec[field]); });
      sheets_set(table, row, 'updated_at', now);
      sheets_set(table, row, 'updated_by', role);
      table.dirty = true;
    });
  });

  return rejected;
}

/** Refreshes the readability columns (class_name, student_name) on every row. */
function records_refreshNames(tables) {
  const classNames = {};
  tables.classes.rows.forEach(function (r) { classNames[String(sheets_get(tables.classes, r, 'class_id'))] = sheets_get(tables.classes, r, 'name'); });
  const st = tables.students;
  const students = {};
  st.rows.forEach(function (r) {
    const cn = classNames[String(sheets_get(st, r, 'class_id'))] || '';
    if (sheets_get(st, r, 'class_name') !== cn) { sheets_set(st, r, 'class_name', cn); st.dirty = true; }
    students[String(sheets_get(st, r, 'student_id'))] = { name: sheets_get(st, r, 'name'), cls: cn };
  });
  const teachers = {};
  tables.teachers.rows.forEach(function (r) { teachers[String(sheets_get(tables.teachers, r, 'teacher_id'))] = sheets_get(tables.teachers, r, 'name'); });
  const cv = tables.covers;
  cv.rows.forEach(function (r) {
    const cid = String(sheets_get(cv, r, 'class_id'));
    const cn = cid ? classNames[cid] : 'All classes';
    const tn = teachers[String(sheets_get(cv, r, 'teacher_id'))];
    // A deleted teacher keeps their name on old covers.
    if (cn !== undefined && sheets_get(cv, r, 'class_name') !== cn) { sheets_set(cv, r, 'class_name', cn); cv.dirty = true; }
    if (tn !== undefined && sheets_get(cv, r, 'teacher_name') !== tn) { sheets_set(cv, r, 'teacher_name', tn); cv.dirty = true; }
  });
  const se = tables.sessions;
  se.rows.forEach(function (r) {
    const cn = classNames[String(sheets_get(se, r, 'class_id'))];
    const sid = String(sheets_get(se, r, 'student_id'));
    const sn = sid ? (students[sid] ? students[sid].name : undefined) : '';
    if (cn !== undefined && sheets_get(se, r, 'class_name') !== cn) { sheets_set(se, r, 'class_name', cn); se.dirty = true; }
    if (sn !== undefined && sheets_get(se, r, 'student_name') !== sn) { sheets_set(se, r, 'student_name', sn); se.dirty = true; }
  });
  const pt = tables.payments;
  pt.rows.forEach(function (r) {
    const s = students[String(sheets_get(pt, r, 'student_id'))] || { name: sheets_get(pt, r, 'student_name'), cls: sheets_get(pt, r, 'class_name') };
    if (sheets_get(pt, r, 'student_name') !== s.name) { sheets_set(pt, r, 'student_name', s.name); pt.dirty = true; }
    if (sheets_get(pt, r, 'class_name') !== s.cls) { sheets_set(pt, r, 'class_name', s.cls); pt.dirty = true; }
  });
}

/** Writes every table that changed. Returns true if anything was written. */
function records_writeDirty(tables) {
  let any = false;
  RECORDS_ORDER.forEach(function (type) {
    if (tables[type].dirty) {
      sheets_writeTable(tables[type]);
      tables[type].dirty = false;
      any = true;
    }
  });
  return any;
}

// ---------- out to the app ----------

/** A cell -> the JSON value for its field kind. */
function records_cellOut(kind, v, tz) {
  if (kind === 'money') return util_numberCell(v);
  if (kind === 'int') return util_numberCell(v);
  if (kind === 'bool') return util_boolCell(v);
  if (kind === 'date') return util_isoDate(v, tz);
  if (kind === 'time') return v instanceof Date ? Utilities.formatDate(v, tz, 'HH:mm') : String(v || '').trim();
  if (kind === 'month' || kind === 'month!') return util_monthCell(v, tz);
  if (kind === 'schedule') { const s = util_schedule(v); return s === null ? String(v) : s; }
  if (kind === 'months') { const s = util_months(v); return s === null ? '' : s; }
  if (kind.indexOf('enum:') === 0) return String(v || '').trim().toLowerCase();
  return v instanceof Date ? util_isoDate(v, tz) : String(v === null || v === undefined ? '' : v).trim();
}

/** The whole register as JSON: { classes: [...], students: [...], payments: [...], templates: [...] }. */
function records_toJson(tables, tz) {
  const out = {};
  RECORDS_ORDER.forEach(function (type) {
    const spec = RECORDS_TYPES[type];
    const table = tables[type];
    out[type] = table.rows.map(function (row) {
      const rec = {};
      rec[spec.key] = String(sheets_get(table, row, spec.key)).trim();
      Object.keys(spec.fields).forEach(function (field) {
        rec[field] = records_cellOut(spec.fields[field], sheets_get(table, row, field), tz);
      });
      rec.updated_at = util_isoTimestamp(sheets_get(table, row, 'updated_at'), tz);
      if (type === 'covers') rec.teacher_name = String(sheets_get(table, row, 'teacher_name') || '');
      return rec;
    });
  });
  // A class typed by hand with no kind is a batch; a blank active means active.
  out.classes.forEach(function (c, i) {
    if (!c.kind) c.kind = 'batch';
    const raw = sheets_get(tables.classes, tables.classes.rows[i], 'active');
    if (raw === '' || raw === null) c.active = true;
  });
  out.payments.forEach(function (p) { if (!p.kind) p.kind = 'fee'; });
  out.templates.forEach(function (t) { if (!t.use) t.use = 'group'; });
  return out;
}
