// WhatsApp messages: pick a template, see it filled in, edit it, send it.
//
// WhatsApp has no link that opens a GROUP with text typed in. It only has
// that for one phone number (wa.me/<number>?text=). So for a group:
//   - "Send on WhatsApp" opens wa.me/?text=…: WhatsApp's own chat picker with
//     the message in it. She taps the class group (it sits near the top).
//   - "Copy, then open the group" copies the text and opens the group's invite
//     link, which opens the group for a member. She long-presses and pastes.
// Nothing is ever sent without her pressing send inside WhatsApp.

import * as store from './store.js';
import { render, toast } from './views.js';
import { esc, rupees, thisMonth, monthAdd, monthLong, monthList, fillTemplate, waPicker, waToPerson } from './format.js';
import { feeFor, dueMonths, dueAmount, indexPayments } from './fees.js';

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.error('Clipboard failed', err);
    return false;
  }
}

function composer({ title, backHref, templates, chosen, values, monthPicker, month, buttons, note, preset }) {
  const tpl = preset ? null : templates.find((t) => t.template_id === chosen);
  const text = preset || (tpl ? fillTemplate(tpl.text, values) : '');
  const months = [-1, 0, 1].map((n) => monthAdd(thisMonth(), n));
  return `
    <a class="back" href="${backHref}">‹ Back</a>
    <h2 class="page-title">${esc(title)}</h2>
    <div class="template-chips" role="list">
      ${templates.map((t) => `<button type="button" class="chip-choice" data-tpl="${t.template_id}" aria-pressed="${t.template_id === chosen}">${esc(t.name)}</button>`).join('')}
      <button type="button" class="chip-choice" data-tpl="" aria-pressed="${!tpl}">Blank</button>
    </div>
    ${monthPicker ? `<label class="field inline-field">For <select name="month">${months.map((m) => `<option value="${m}"${m === month ? ' selected' : ''}>${esc(monthLong(m))}</option>`).join('')}</select></label>` : ''}
    <label class="field">Message <span class="hint">edit freely before sending</span><textarea name="text" rows="8">${esc(text)}</textarea></label>
    <div class="actions">${buttons}</div>
    ${note ? `<p class="hint">${note}</p>` : ''}
    <p class="center"><a href="#/templates">Edit templates</a></p>`;
}

function share(text) {
  if (navigator.share) navigator.share({ text }).catch(() => {});
}

// ---------- to a class group ----------

export function renderGroupMessage(classId, query) {
  const c = store.get('classes', classId);
  if (!c) return render('<p class="empty">That class is not on this phone.</p>');
  const templates = store.listTemplates('group');
  let chosen = query.get('t') ?? templates[0]?.template_id ?? '';
  let month = query.get('m') || thisMonth();
  // ?text= : a ready message (a class cancelled or moved), until she picks a template.
  let preset = query.get('text') || '';

  const draw = () => {
    const values = { class: c.name, month: monthLong(month), fee: rupees(c.monthly_fee) };
    render(composer({
      title: `Message · ${c.name}`,
      backHref: `#/class/${classId}`,
      templates, chosen, values, monthPicker: !preset, month, preset,
      buttons: `
        <button type="button" data-act="send">Send on WhatsApp</button>
        ${c.whatsapp_link ? '<button type="button" class="secondary" data-act="open-group">Copy, then open the group</button>' : ''}
        ${navigator.share ? '<button type="button" class="secondary" data-act="share">Share…</button>' : ''}`,
      note: `“Send on WhatsApp” opens WhatsApp with the message ready: choose the <strong>${esc(c.name)}</strong> group and press send.${c.whatsapp_link ? '' : ' Add the group’s invite link in Edit class to also open the group directly.'}`,
    }), {
      click: onClick,
      change(e) {
        if (e.target.name === 'month') { month = e.target.value; keepEdits = false; draw(); }
      },
      input(e) { if (e.target.name === 'text') keepEdits = true; },
    });
  };

  let keepEdits = false;
  async function onClick(e) {
    const t = e.target.closest('[data-tpl]');
    if (t) {
      if (keepEdits && !confirm('Replace the message you edited?')) return;
      chosen = t.dataset.tpl;
      preset = '';
      keepEdits = false;
      draw();
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    const text = document.querySelector('main textarea[name=text]').value.trim();
    if (!act) return;
    if (!text) { toast('Write a message first.'); return; }
    if (act === 'send') window.open(waPicker(text), '_blank', 'noopener');
    if (act === 'share') share(text);
    if (act === 'open-group') {
      const ok = await copy(text);
      toast(ok ? 'Message copied. In the group, long-press the message box and Paste.' : 'Could not copy. Use “Send on WhatsApp” instead.');
      if (ok) window.open(c.whatsapp_link, '_blank', 'noopener');
    }
  }
  draw();
}

// ---------- to one student ----------

export function renderStudentMessage(studentId, query) {
  const s = store.get('students', studentId);
  if (!s) return render('<p class="empty">That student is not on this phone.</p>');
  const c = store.get('classes', s.class_id);
  const templates = store.listTemplates('student');
  const wanted = query.get('t');
  // ?t=fee picks the first student template whose name mentions "fee".
  let chosen = wanted === 'fee'
    ? (templates.find((t) => /fee/i.test(t.name)) || templates[0])?.template_id ?? ''
    : wanted ?? templates[0]?.template_id ?? '';
  const owed = dueMonths(s, c, indexPayments(store.list('payments')));
  // Nothing owed yet: a reminder is about this month, at their fee.
  const months = owed.length ? owed : [thisMonth()];
  const values = {
    name: s.name.split(' ')[0], class: c?.name || '', month: monthLong(thisMonth()), fee: rupees(feeFor(s, c)),
    months: monthList(months), due: rupees(dueAmount(s, c, months)),
  };
  let keepEdits = false;

  const draw = () => render(composer({
    title: `WhatsApp · ${s.name}`,
    backHref: `#/student/${studentId}`,
    templates, chosen, values, monthPicker: false,
    buttons: `
      ${s.phone ? `<button type="button" data-act="send">Send to ${esc(s.name.split(' ')[0])} on WhatsApp</button>` : `<a class="button secondary" href="#/student-edit/${studentId}">+ Add a phone number first</a>`}
      ${navigator.share ? '<button type="button" class="secondary" data-act="share">Share…</button>' : ''}`,
    note: owed.length ? '' : `${esc(s.name)} has no fees due right now.`,
  }), {
    input(e) { if (e.target.name === 'text') keepEdits = true; },
    click(e) {
      const t = e.target.closest('[data-tpl]');
      if (t) {
        if (keepEdits && !confirm('Replace the message you edited?')) return;
        chosen = t.dataset.tpl;
        keepEdits = false;
        draw();
        return;
      }
      const act = e.target.closest('[data-act]')?.dataset.act;
      const text = document.querySelector('main textarea[name=text]').value.trim();
      if (act === 'send') {
        const url = waToPerson(s.phone, text);
        if (!url) toast('That phone number does not look right. Edit the student to fix it.');
        else window.open(url, '_blank', 'noopener');
      }
      if (act === 'share' && text) share(text);
    },
  });
  draw();
}
