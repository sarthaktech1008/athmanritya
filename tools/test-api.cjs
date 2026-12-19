// Runs the endpoint against the in-memory sheet: node tools/test-api.cjs
// Uses made-up names only.
const assert = require('assert/strict');
const { load } = require('./gas-harness.cjs');

const id = () => require('crypto').randomBytes(4).toString('hex');
let passed = 0;
function test(name, fn) {
  const h = load();
  try { fn(h); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name); throw e; }
}
const header = (sheet) => sheet._grid()[0];
const col = (sheet, name) => sheet._grid().slice(1).filter((r) => r.some((v) => v !== '')).map((r) => r[header(sheet).indexOf(name)]);

test('setup seeds four classes and templates, and is idempotent', (h) => {
  h.ctx.setupProject();
  const res = h.post({ op: 'pull', passcode: 'own' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.classes.map((c) => c.name), ['Malhar - Odissi dance class', 'ABC Class Batch 2', 'CRRI', 'Individual students']);
  assert.equal(res.classes[3].kind, 'individual');
  assert.equal(res.templates.length, 5);
  assert.equal(res.classes[0].monthly_fee, 500);
  assert.equal(res.classes[0].schedule, 'Mon 17:30-18:30, Thu 17:30-18:30');
  assert.equal(res.classes[1].my_share, 700);
  assert.equal(res.classes[2].monthly_fee, '', 'unknown fee stays blank');
  assert.ok(h.sheets['Fees grid']);
});

test('passcodes and roles', (h) => {
  assert.equal(h.post({ op: 'ping', passcode: 'nope' }).error, 'bad_passcode');
  assert.equal(h.post({ op: 'ping', passcode: 'own' }).role, 'owner');
  assert.equal(h.post({ op: 'ping', passcode: 'usr' }).role, 'user');
  assert.equal(h.post({ op: 'ping', passcode: '' }).error, 'bad_passcode');
});

test('add a student and a payment; phone survives; names filled in', (h) => {
  const cls = h.post({ op: 'pull', passcode: 'usr' }).classes[0];
  const sid = id();
  const res = h.post({ op: 'push', passcode: 'usr',
    classes: [{ ...cls, monthly_fee: '1,500', schedule: 'mon 5:00 - 6:30, Thu 17:00-18:30' }],
    students: [{ student_id: sid, name: 'Test Kid', class_id: cls.class_id, phone: '+91 0987654321', start_month: '2026-07' }],
    payments: [{ payment_id: id(), student_id: sid, month: '2026-07', kind: 'admission', amount: 1500, paid_on: '2026-07-03', mode: 'upi' }] });
  assert.equal(res.ok, true, res.message);
  assert.deepEqual(res.rejected, []);
  const c = res.classes.find((x) => x.class_id === cls.class_id);
  assert.equal(c.monthly_fee, 1500);
  assert.equal(c.schedule, 'Mon 05:00-06:30, Thu 17:00-18:30');
  assert.equal(res.students[0].phone, '+91 0987654321');
  assert.equal(res.payments[0].paid_on, '2026-07-03');
  assert.equal(res.payments[0].kind, 'admission');
  assert.deepEqual(col(h.sheets.Payments, 'student_name'), ['Test Kid']);
  assert.deepEqual(col(h.sheets.Students, 'class_name'), [cls.name]);
  assert.deepEqual(col(h.sheets.Students, 'created_by'), ['user']);
});

test('the same month marked twice keeps one payment', (h) => {
  const cls = h.post({ op: 'pull', passcode: 'own' }).classes[0];
  const sid = id();
  h.post({ op: 'push', passcode: 'own', students: [{ student_id: sid, name: 'A', class_id: cls.class_id, start_month: '2026-07' }] });
  h.post({ op: 'push', passcode: 'own', payments: [{ payment_id: id(), student_id: sid, month: '2026-08', kind: 'fee' }] });
  const res = h.post({ op: 'push', passcode: 'usr', payments: [{ payment_id: id(), student_id: sid, month: '2026-08', kind: 'fee' }] });
  assert.equal(res.payments.length, 1);
});

test('user cannot delete a student; owner can, and payments go too', (h) => {
  const cls = h.post({ op: 'pull', passcode: 'own' }).classes[0];
  const sid = id();
  h.post({ op: 'push', passcode: 'own', students: [{ student_id: sid, name: 'B', class_id: cls.class_id, start_month: '2026-07' }],
    payments: [{ payment_id: id(), student_id: sid, month: '2026-07', kind: 'fee' }] });
  let res = h.post({ op: 'push', passcode: 'usr', deleted: { students: [sid] } });
  assert.equal(res.students.length, 1);
  assert.match(res.rejected[0].message, /Only the owner/);
  res = h.post({ op: 'push', passcode: 'own', deleted: { students: [sid] } });
  assert.equal(res.students.length, 0);
  assert.equal(res.payments.length, 0);
});

test('user can remove a payment (undo a mis-tap)', (h) => {
  const cls = h.post({ op: 'pull', passcode: 'own' }).classes[0];
  const sid = id(), pid = id();
  h.post({ op: 'push', passcode: 'usr', students: [{ student_id: sid, name: 'C', class_id: cls.class_id, start_month: '2026-07' }],
    payments: [{ payment_id: pid, student_id: sid, month: '2026-07', kind: 'fee' }] });
  const res = h.post({ op: 'push', passcode: 'usr', deleted: { payments: [pid] } });
  assert.equal(res.payments.length, 0);
});

test('a class with students cannot be deleted', (h) => {
  const cls = h.post({ op: 'pull', passcode: 'own' }).classes[0];
  h.post({ op: 'push', passcode: 'own', students: [{ student_id: id(), name: 'D', class_id: cls.class_id, start_month: '2026-07' }] });
  const res = h.post({ op: 'push', passcode: 'own', deleted: { classes: [cls.class_id] } });
  assert.equal(res.classes.length, 4);
  assert.match(res.rejected[0].message, /cannot be deleted/);
});

test('bad values are rejected with a readable message, good ones in the same push still land', (h) => {
  const cls = h.post({ op: 'pull', passcode: 'own' }).classes[0];
  const res = h.post({ op: 'push', passcode: 'own', students: [
    { student_id: id(), name: 'Bad', class_id: cls.class_id, start_month: 'July' },
    { student_id: id(), name: 'Good', class_id: cls.class_id, start_month: '2026-09' },
    { student_id: id(), name: 'Orphan', class_id: 'deadbeef', start_month: '2026-09' }] });
  assert.deepEqual(res.students.map((s) => s.name), ['Good']);
  assert.equal(res.rejected.length, 2);
});

test('reordered columns and hand-typed rows still work', (h) => {
  const st = h.sheets.Students;
  // Swap two header columns by hand (and their empty bodies).
  const g = st._grid();
  const a = g[0].indexOf('name'), b = g[0].indexOf('phone');
  [g[0][a], g[0][b]] = [g[0][b], g[0][a]];
  // A row typed by hand: name + class_name only.
  const row = new Array(g[0].length).fill('');
  row[g[0].indexOf('name')] = 'Typed Kid';
  row[g[0].indexOf('class_name')] = 'CRRI';
  row[g[0].indexOf('start_month')] = '2026-11';
  g.push(row);
  const res = h.post({ op: 'pull', passcode: 'own' });
  const s = res.students.find((x) => x.name === 'Typed Kid');
  assert.ok(s && /^[0-9a-f]{8}$/.test(s.student_id));
  assert.equal(res.classes.find((c) => c.class_id === s.class_id).name, 'CRRI');
});

test('fees grid: paid, admission, off, due and left', (h) => {
  const cls = h.post({ op: 'pull', passcode: 'own' }).classes[1];
  const s1 = id(), s2 = id();
  h.post({ op: 'push', passcode: 'own',
    classes: [{ ...cls, months_off: '2026-08' }],
    students: [
      { student_id: s1, name: 'Zed', class_id: cls.class_id, start_month: '2026-06' },
      { student_id: s2, name: 'Amy', class_id: cls.class_id, start_month: '2026-06', left_month: '2026-07' }],
    payments: [{ payment_id: id(), student_id: s1, month: '2026-06', kind: 'admission' }, { payment_id: id(), student_id: s1, month: '2026-07', kind: 'fee' }] });
  const grid = h.sheets['Fees grid']._grid();
  assert.deepEqual(grid[0].slice(0, 7), ['Class', 'Student', 'Status', 'Months due', 'Jun 2026', 'Jul 2026', 'Aug 2026']);
  const zed = grid.find((r) => r[1] === 'Zed');
  const amy = grid.find((r) => r[1] === 'Amy');
  assert.deepEqual(zed.slice(4, 8), ['admission', 'paid', 'off', '']);
  assert.deepEqual(amy.slice(4, 7), ['', '', '–']);
  assert.equal(amy[2], 'left after Jul 2026');
  assert.equal(amy[3], 2);
  assert.ok(grid.indexOf(zed) < grid.indexOf(amy), 'studying before left');
});

test('teachers and covers', (h) => {
  const cls = h.post({ op: 'pull', passcode: 'usr' }).classes[0];
  const tid = id(), cid = id();
  let res = h.post({ op: 'push', passcode: 'usr',
    teachers: [{ teacher_id: tid, name: 'Sub Teacher', phone: '9000000009' }],
    covers: [{ cover_id: cid, date: '2026-12-21', start_time: '17:30', class_id: cls.class_id, teacher_id: tid, notes: '' }] });
  assert.deepEqual(res.rejected, []);
  assert.equal(res.covers[0].date, '2026-12-21');
  assert.equal(res.covers[0].teacher_name, 'Sub Teacher');
  assert.deepEqual(col(h.sheets.Covers, 'class_name'), [cls.name]);
  res = h.post({ op: 'push', passcode: 'usr', covers: [{ cover_id: id(), date: '2026-12-22', start_time: '', class_id: cls.class_id, teacher_id: 'deadbeef' }] });
  assert.match(res.rejected[0].message, /teacher no longer exists/);
  // Deleting the teacher keeps the old cover readable.
  res = h.post({ op: 'push', passcode: 'usr', deleted: { teachers: [tid] } });
  assert.equal(res.teachers.length, 0);
  assert.equal(res.covers[0].teacher_name, 'Sub Teacher');
  res = h.post({ op: 'push', passcode: 'usr', deleted: { covers: [cid] } });
  assert.equal(res.covers.length, 0);
});

test('migration from an _import tab', (h) => {
  const imp = h.makeSheet('_import');
  // Dates made inside the sandbox, as Sheets would hand them to Apps Script.
  const d = (y, m) => require('vm').runInContext(`new Date(${y}, ${m - 1}, 1)`, h.ctx);
  const rows = [
    ['Malhar', d(2026, 7), d(2026, 8), d(2026, 9)],
    ['', '', '', ''], // Fees.xlsx has a blank row under its first heading
    ['Kid One', 'paid', 'Paid ', ''],
    ['Kid Two', '', 'admission ', 'paid'],
    ['Kid Three', '', '', ''],
    ['', '', '', ''],
    ['ABC', '', '', ''],
    ['Kid Four', 'paid', '??', ''],
    ['', '', '', ''],
    ['New Batch', '', '', ''],
    ['Kid Five', '', '', 'paid'],
  ];
  imp.getRange(1, 1, rows.length, 4).setValues(rows);
  h.ctx.migrate_run();
  const res = h.post({ op: 'pull', passcode: 'own' });
  const cn = (s) => res.classes.find((c) => c.class_id === s.class_id).name;
  const by = Object.fromEntries(res.students.map((s) => [s.name, s]));
  assert.equal(cn(by['Kid One']), 'Malhar - Odissi dance class');
  assert.equal(cn(by['Kid Four']), 'ABC Class Batch 2');
  assert.equal(cn(by['Kid Five']), 'New Batch');
  assert.equal(by['Kid Two'].start_month, '2026-08');
  assert.equal(by['Kid Three'].start_month, '2026-07');
  // 6 from the sheet + October (missing column, everyone paid) for all 5 students.
  assert.equal(res.payments.length, 11);
  const oct = res.payments.filter((p) => p.month === '2026-10');
  assert.equal(oct.length, 5);
  assert.equal(res.payments.filter((p) => p.kind === 'admission').length, 1);
  assert.equal(res.payments.find((p) => p.kind === 'admission').amount, '', 'unknown admission amount stays blank, not 0');
  const one = res.payments.find((p) => p.student_id === by['Kid One'].student_id && p.month === '2026-07');
  assert.equal(one.amount, 500, 'paid months take the class fee');
  assert.equal(res.payments.find((p) => p.student_id === by['Kid Five'].student_id && p.month === '2026-10').amount, '', 'a new class has no fee yet');
  assert.ok(h.ctx._warnings.some((w) => /\?\?/.test(w)));
  assert.throws(() => h.ctx.migrate_run(), /runs once/);
});

test('repair_run fixes a register set up with the checkbox bug', (h) => {
  // The live state: Classes holds id-only rows with an unticked checkbox, and the
  // import's bare "Malhar" and "ABC" classes; fee payments have no amount.
  const sh = h.sheets.Classes;
  const hd = header(sh);
  const row = (o) => hd.map((k) => (k in o ? o[k] : ''));
  const junk = Array.from({ length: 5 }, () => row({ class_id: id(), active: false }));
  const malhar = id(), abc = id();
  const real = [row({ class_id: malhar, name: 'Malhar', kind: 'batch', active: true, sort: 1000 }),
    row({ class_id: abc, name: 'ABC', kind: 'batch', active: true, sort: 1001 })];
  sh.getRange(2, 1, 4, hd.length).clearContent();
  sh.getRange(2, 1, 7, hd.length).setValues(junk.concat(real));
  const s1 = id(), s2 = id(), p1 = id(), p2 = id(), p3 = id();
  const res0 = h.post({ op: 'push', passcode: 'own',
    students: [{ student_id: s1, name: 'Kid M', class_id: malhar, start_month: '2026-07' },
      { student_id: s2, name: 'Kid A', class_id: abc, start_month: '2026-07' }],
    payments: [{ payment_id: p1, student_id: s1, month: '2026-07', kind: 'fee', amount: '' },
      { payment_id: p2, student_id: s2, month: '2026-07', kind: 'fee', amount: '' },
      { payment_id: p3, student_id: s2, month: '2026-07', kind: 'admission', amount: '' }] });
  assert.equal(res0.classes.length, 7);

  h.ctx.repair_run();
  h.ctx.repair_run(); // a second run changes nothing
  const res = h.post({ op: 'pull', passcode: 'own' });
  assert.deepEqual(res.classes.map((c) => c.name), ['Malhar - Odissi dance class', 'ABC Class Batch 2', 'CRRI', 'Individual students']);
  const m = res.classes.find((c) => c.class_id === malhar), a = res.classes.find((c) => c.class_id === abc);
  assert.equal(m.monthly_fee, 500);
  assert.equal(m.schedule, 'Mon 17:30-18:30, Thu 17:30-18:30');
  assert.equal(a.monthly_fee, 1200);
  assert.equal(a.my_share, 700);
  assert.equal(a.schedule, 'Tue 17:30-18:30, Tue 18:30-19:30, Fri 17:30-18:30, Fri 18:30-19:30');
  assert.equal(res.classes[3].kind, 'individual');
  const amt = (pid) => res.payments.find((p) => p.payment_id === pid).amount;
  assert.equal(amt(p1), 500);
  assert.equal(amt(p2), 1200);
  assert.equal(amt(p3), '', 'admission amount stays unknown');
  assert.deepEqual(col(h.sheets.Students, 'class_name').sort(), ['ABC Class Batch 2', 'Malhar - Odissi dance class']);
});

test('class changes: extra, cancel, move; the tab is made on first use', (h) => {
  delete h.sheets.Sessions; // a register set up before class changes existed
  const res0 = h.post({ op: 'pull', passcode: 'usr' });
  assert.ok(h.sheets.Sessions, 'Sessions tab created on first sync');
  const [malhar, , , indiv] = res0.classes;
  const sid = id(), extra = id(), cancel = id(), move = id(), home = id();
  const res = h.post({ op: 'push', passcode: 'usr',
    students: [{ student_id: sid, name: 'Home Kid', class_id: indiv.class_id, start_month: '2026-12' }],
    sessions: [
      { session_id: extra, change: 'extra', class_id: malhar.class_id, student_id: '', date: '2026-12-20', start_time: '10:00', end_time: '11:00' },
      { session_id: cancel, change: 'cancel', class_id: malhar.class_id, from_date: '2026-12-21', from_time: '17:30' },
      { session_id: move, change: 'move', class_id: malhar.class_id, from_date: '2026-12-24', from_time: '17:30', date: '2026-12-26', start_time: '17:30', end_time: '18:30' },
      { session_id: home, change: 'extra', class_id: indiv.class_id, student_id: sid, date: '2026-12-22', start_time: '16:00', end_time: '17:00' },
    ] });
  assert.deepEqual(res.rejected, []);
  assert.equal(res.sessions.length, 4);
  const m = res.sessions.find((x) => x.session_id === move);
  assert.equal(m.from_date, '2026-12-24');
  assert.equal(m.date, '2026-12-26');
  assert.equal(m.student_id, '');
  assert.deepEqual(col(h.sheets.Sessions, 'student_name').filter(Boolean), ['Home Kid']);
  assert.ok(col(h.sheets.Sessions, 'class_name').includes(malhar.name));

  const bad = h.post({ op: 'push', passcode: 'usr', sessions: [{ session_id: id(), change: 'later', class_id: malhar.class_id, student_id: 'zz' }] });
  assert.equal(bad.rejected.length, 1);
  assert.equal(bad.sessions.length, 4);

  // The owner deletes the student: their classes go with them.
  const after = h.post({ op: 'push', passcode: 'own', deleted: { students: [sid] } });
  assert.equal(after.sessions.length, 3);
  // A class with class changes cannot be deleted.
  const del = h.post({ op: 'push', passcode: 'own', deleted: { classes: [malhar.class_id] } });
  assert.equal(del.rejected.length, 1);
  // Undo a change: just delete it (any role).
  assert.equal(h.post({ op: 'push', passcode: 'usr', deleted: { sessions: [cancel] } }).sessions.length, 2);
});

test('a teacher for several days: all classes, and a column added on first use', (h) => {
  // A register from before ranges: Covers has no end_date column.
  const cv = h.sheets.Covers;
  const hd = header(cv);
  const i = hd.indexOf('end_date');
  cv._grid()[0] = hd.filter((x) => x !== 'end_date').concat(['']);
  assert.ok(i > 0);
  const res0 = h.post({ op: 'pull', passcode: 'usr' });
  assert.ok(header(cv).includes('end_date'), 'end_date column appended');
  const tid = id(), all = id(), one = id();
  const res = h.post({ op: 'push', passcode: 'usr',
    teachers: [{ teacher_id: tid, name: 'Riya Sub', phone: '9000000003' }],
    covers: [{ cover_id: all, class_id: '', teacher_id: tid, date: '2026-12-22', end_date: '2026-12-28', start_time: '' },
      { cover_id: one, class_id: res0.classes[0].class_id, teacher_id: tid, date: '2027-01-04', end_date: '', start_time: '17:30' }] });
  assert.deepEqual(res.rejected, []);
  const r = res.covers.find((c) => c.cover_id === all);
  assert.equal(r.class_id, '');
  assert.equal(r.end_date, '2026-12-28');
  assert.ok(col(cv, 'class_name').includes('All classes'));
  assert.equal(res.covers.find((c) => c.cover_id === one).end_date, '');
});

console.log(`\n${passed} passed`);
