# Dance class register: build spec

Dec 19, 2026 · @Sarthak

## What we're building

A fee and class register for a dance teacher. It replaces the `Fees.xlsx` sheet she keeps now: one tick per student per month. You own and run it, and she uses it. It is private: no student or parent ever sees it.

It's the same machine as AS Bookings (AnchorAnnie), aimed at a different job:

- **The phone holds the data.** The app opens, reads and saves with no signal. Saves are local and instant.
- **The Sheet is the record.** Every change is pushed to a Google Sheet in your Drive as soon as there is signal.
- **Plain static PWA on GitHub Pages**, installed from Chrome as a WebAPK. Apps Script `doPost` is the sync endpoint. No framework, no build step.
- **Two passcodes**: owner (you) and user (her). Owner-only rules are enforced at the endpoint.

What it does, and nothing beyond it:

| # | Feature | Note |
| --- | --- | --- |
| 1 | Classes | Malhar - Odissi dance class (Mon, Thu 5:30 pm, ₹500), ABC Class Batch 2 (Tue, Fri 5:30–6:30 and 6:30–7:30, ₹1,200), CRRI, Individual students. Add more any time |
| 2 | Class schedule | Weekly slots per class ("Mon 17:00-18:30"). Individual students each have their own slots |
| 3 | Students per class | Add, edit, mark as left (kept in history), rejoin. Start month per student |
| 4 | Fee per class | Monthly fee and admission fee per class. A student can have their own fee instead |
| 5 | Monthly fee tracking | The main job. Per student per month: paid or due. One tap to mark paid |
| 6 | Call a student | `tel:` button on every student |
| 7 | WhatsApp a class group | Pick a template, fill it in, send it to WhatsApp, and pick the group there. Months are chosen as chips (last month and this one by default, any of the last six). The built-in "Who hasn't paid" message (and `{unpaid}` in any group template) lists unpaid students under "Fees of <month>"; months next to each other with the same people merge into one heading ("Fees of November and December 2026") |
| 8 | WhatsApp a student | Opens their own chat with the reminder already typed |
| 9 | Your share | ABC pays her ₹700 of each ₹1,200 fee. A class's `my_share` shows what she keeps |
| 11 | Class calendar | A month grid drawn from the weekly timetables plus that date's class changes. One colour per class, covers and changed classes marked, "no class" months empty. Tap a day for its classes; tap a class to move it, cancel it or ask another teacher |
| 12 | Class changes | One date at a time, the weekly timetable untouched: move a class to another day or time, cancel it (with a reason), or add an extra class. Individual students' classes are added this way, one by one. A change can be undone, and a group class change offers "Tell the group" with the message typed |
| 10 | Alternate teachers | Name and number. "Assign another teacher" (on any class on the calendar or Today) hands one class to them, or "Several days" hands over every class (or one class) from a first to a last day, for events. Either opens WhatsApp with the request typed; for several days it lists each class. The calendar and Today show "Taken by …" |

Out of scope, deliberately: attendance, automated or scheduled messages, the WhatsApp Business API, invoices or receipts, online payments, student logins, Google Calendar.

## Why the IDs are simpler than AS Bookings

Every record (class, student, payment, template) gets an 8-hex id **generated on the phone**. Nothing here needs a sequential number like `2026/NNN`, so a record created offline already has its final id. That means no `tmp-` ids, no remapping and no counter. Upsert by id, last write wins.

## Data model

Five tabs. Row 1 is a frozen header row. Code resolves columns by header name, never by position. Every tab also has `created_at`, `created_by`, `updated_at` and `updated_by`.

### Classes

| Column | Notes |
| --- | --- |
| `class_id` | 8-hex |
| `name` | |
| `kind` | `batch` (a group class with a WhatsApp group) or `individual` (taught at students' homes) |
| `monthly_fee` | Number, or blank if not set yet |
| `my_share` | What she keeps per student per month when the venue takes a cut (ABC: 700 of 1200). Blank means the whole fee |
| `admission_fee` | Number or blank |
| `schedule` | `Mon 17:00-18:30, Thu 17:00-18:30`. Text, parsed by the app. Blank for `individual` |
| `place` | Free text |
| `whatsapp_link` | Optional group invite link, `https://chat.whatsapp.com/...` |
| `months_off` | `2026-10, 2027-05`: months with no class, so no fee is due |
| `active` | TRUE / FALSE |
| `sort` | Order on screen |
| `notes` | |

### Students

| Column | Notes |
| --- | --- |
| `student_id` | 8-hex |
| `name` | |
| `class_id` | Points at Classes |
| `class_name` | Written by the endpoint for readability. Never read except to match rows typed by hand |
| `phone` | Plain text. Mobile numbers get added later |
| `guardian` | Parent's name, optional |
| `start_month` | `2026-07`. Fees are due from this month |
| `left_month` | Blank while studying. Last month they attended once they leave |
| `monthly_fee` | Blank uses the class fee |
| `schedule` | Same format as Classes. Used for individual students |
| `address` | For individual students taught at home |
| `notes` | |

### Payments

One row per student per month paid. Its presence means paid. Removing the row means not paid.

| Column | Notes |
| --- | --- |
| `payment_id` | 8-hex |
| `student_id` | Points at Students |
| `student_name`, `class_name` | Written by the endpoint for readability |
| `month` | `2026-12`: the month the fee is for, not when it was paid |
| `kind` | `fee` or `admission`. Admission covers the joining month, as in Fees.xlsx |
| `amount` | Blank when not known (every imported row) |
| `paid_on` | Date or blank |
| `mode` | `cash`, `upi`, `other` or blank |
| `notes` | |

At most one payment per student, month and kind. If both phones mark the same month, the endpoint keeps the first.

### Teachers

`teacher_id`, `name`, `phone`, `notes`: alternate teachers.

### Covers

`cover_id`, `date`, `end_date`, `start_time` (blank means every class that day), `class_id`, `teacher_id`, plus `class_name` and `teacher_name` for readability. One class handed to an alternate teacher, or, with `end_date`, every class from `date` to `end_date` (blank `class_id` means all classes, including individual students'). The `end_date` column is added to an older sheet on first sync. Deleting a teacher keeps their name on old covers.

### Sessions (class changes)

`session_id`, `change` (`extra`, `cancel` or `move`), `date`, `start_time`, `end_time`, `class_id`, `student_id` (an individual student's class, else blank), `from_date`, `from_time`, `notes`, plus `class_name` and `student_name` for readability. `from_*` name the regular class a cancel or move replaces; `date`/`start_time`/`end_time` say when a move or extra happens. Deleting the record undoes the change. Deleting a student deletes their class changes; a class with any cannot be deleted. The tab is created on first sync.

### Templates

`template_id`, `name`, `use` (`group`, `student` or `teacher`), `text`, `sort`. Placeholders: `{class}`, `{month}` (the chosen months, e.g. "November and December 2026"), `{unpaid}`, `{fee}`, `{name}`, `{months}`, `{due}`, `{teacher}`, `{date}`, `{time}`, `{place}`.

### Fees grid (generated, read-only)

A view laid out like Fees.xlsx: class, student, then one column per month holding `paid`, `admission`, `off` or blank for due. The endpoint rebuilds it on every change. Never edit it, because the next sync overwrites it.

## Fee rules

For a student, month `m` is:

| Status | When |
| --- | --- |
| not enrolled | `m` is before `start_month`, or after `left_month` |
| paid / admission | a payment row exists for `m` |
| off | `m` is in the class's `months_off` |
| due | otherwise, up to and including the current month |

A student's fee is their own `monthly_fee`, else the class fee. "Mark paid" records that fee as the amount, with today's date. Both can be changed.

## WhatsApp

There is no way to message a group from a link with the text already in it. WhatsApp only supports that for a single phone number. So:

- **Send to group**: opens `https://wa.me/?text=<message>`. WhatsApp opens its chat picker with the message filled in. She picks the class group, which sits near the top because she uses it. "Share…" (the Android share sheet) does the same thing.
- **Copy and open group**: if the class has an invite link, the app copies the message and opens the group. She pastes it.
- **A student**: `https://wa.me/91XXXXXXXXXX?text=...` opens that one chat with the message typed.

Nothing is sent without her pressing send in WhatsApp.

## Access

| | Owner (you) | User (her) |
| --- | --- | --- |
| Classes, students, fees, templates | Add and edit | Add and edit |
| Mark a student as left | Yes | Yes |
| Delete a student or class outright | Yes | No, the endpoint refuses |

## Importing Fees.xlsx

1. Open `Fees.xlsx` in Google Sheets, copy Sheet1 into the register Spreadsheet, and rename the tab to `_import`.
2. Run `migrate_run()` from the editor. It refuses to run if Students already has rows.
3. Delete the `_import` tab.

Layout it reads: row 1 is the first class name, then the months as dates. A blank row is followed by the next class name. `paid` becomes a fee payment and `admission` an admission payment, case- and space-insensitive. A student's start month is their admission month, else the first month in the sheet. Import class names match the app's classes by prefix ("Malhar" → "Malhar - Odissi dance class", "ABC" → "ABC Class Batch 2").

Student names never go in the repo. It is public for GitHub Pages.

## Build phases

1. Scaffold, `ping` round trip. 2. `setupProject()`: tabs, headers, formats, the four classes, default templates. 3. Import. 4. The app. 5. Offline, sync queue, indicator. 6. Polish, icons, README.

## Acceptance tests

- [ ] Airplane mode: the app opens, a payment can be marked, and the header shows "1 pending". Back online, it syncs unasked
- [ ] Marking paid on two phones for the same student and month leaves one Payments row
- [ ] The user passcode cannot delete a student (endpoint refuses)
- [ ] A student who left in Sep shows no dues for Oct onwards
- [ ] A month in `months_off` shows "off", not due, for the whole class
- [ ] A phone starting `+91` or `0` survives a round trip
- [ ] "Send to group" opens WhatsApp with the message filled in
- [ ] "WhatsApp" on a student opens that student's chat with pending months listed
- [ ] Reordering a column in Students does not break sync
- [ ] The Fees grid tab matches what the app shows
- [ ] Bumping `CACHE_VERSION` updates the installed app
