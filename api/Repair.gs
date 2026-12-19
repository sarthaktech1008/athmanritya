/**
 * One-time repair of the live register. Run repair_run() from the editor.
 * Safe to run again: a second run finds nothing left to fix.
 *
 * Why: the "active" column's checkboxes made every empty row read as FALSE,
 * so setupProject saw the Classes tab as already filled and skipped the four
 * classes, the first sync gave each empty row an id (the nameless "not
 * running" classes), and the import made bare "Malhar" and "ABC" classes
 * with no fee, so imported fee payments have no amount.
 *
 * It:
 *  1. deletes nameless classes that no student or cover uses;
 *  2. makes each class in SETUP_CLASSES exist, matching an existing one by its
 *     first word ("Malhar", "ABC", "CRRI", "Individual"): name, kind, fee,
 *     share and timings are set from SETUP_CLASSES, the WhatsApp link from
 *     api/Private.gs if the class has none; place, notes and months off are kept;
 *  3. gives fee payments with no amount the fee of the student's class.
 */
function repair_run() {
  const ss = sheets_open();
  const data = records_toJson(records_readAll(ss), util_tz());
  const req = { classes: [], payments: [], deleted: { classes: [] } };

  const used = {};
  data.students.forEach(function (s) { used[s.class_id] = true; });
  data.covers.forEach(function (c) { used[c.class_id] = true; });
  data.classes.forEach(function (c) {
    if (!String(c.name).trim() && !used[c.class_id]) req.deleted.classes.push(c.class_id);
  });

  const named = data.classes.filter(function (c) { return String(c.name).trim(); });
  const fees = {};
  data.classes.forEach(function (c) { fees[c.class_id] = c.monthly_fee; });

  SETUP_CLASSES.forEach(function (want, i) {
    const word = want.name.split(/[\s-]+/)[0].toLowerCase();
    const found = named.filter(function (c) { return String(c.name).trim().toLowerCase().split(/[\s-]+/)[0] === word; });
    if (found.length > 1) {
      console.warn('Several classes start with "' + word + '": ' + found.map(function (c) { return c.name; }).join(', ') + '. Left alone; fix by hand.');
      return;
    }
    const cur = found[0] || { class_id: util_shortId(), place: '', months_off: '', admission_fee: '', notes: '' };
    const rec = Object.assign({}, cur, {
      name: want.name,
      kind: want.kind,
      monthly_fee: want.monthly_fee === undefined ? cur.monthly_fee : want.monthly_fee,
      my_share: want.my_share === undefined ? (cur.my_share === undefined ? '' : cur.my_share) : want.my_share,
      schedule: want.schedule || cur.schedule || '',
      whatsapp_link: cur.whatsapp_link || setup_groupLink(want.name),
      active: true,
      sort: i + 1
    });
    fees[rec.class_id] = rec.monthly_fee;
    req.classes.push(rec);
    console.log((found[0] ? 'Updated "' + cur.name + '" -> ' : 'Added ') + want.name);
  });

  const classOf = {};
  data.students.forEach(function (s) { classOf[s.student_id] = s.class_id; });
  data.payments.forEach(function (p) {
    if (p.kind !== 'fee' || (p.amount !== '' && p.amount !== null && p.amount !== undefined)) return;
    const fee = fees[classOf[p.student_id]];
    if (fee === '' || fee === undefined || fee === null) return;
    req.payments.push(Object.assign({}, p, { amount: fee }));
  });

  const out = code_sync(req, 'owner');
  (out.rejected || []).forEach(function (x) { console.warn(x.message); });
  console.log('Removed ' + req.deleted.classes.length + ' blank classes, set up ' + req.classes.length +
    ' classes, filled the amount on ' + req.payments.length + ' fee payments.');
}
