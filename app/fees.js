// The fee rules, in one place. The endpoint's Fees grid (api/Grid.gs) follows
// the same rules; keep the two in step.
//
// For a student and month m:
//   before / after : m is before start_month, or after left_month (not enrolled)
//   paid / admission : a payment exists for m
//   off            : m is in the class's months_off
//   due            : otherwise (only up to the current month)
//   upcoming       : a month after this one, not yet due

import { thisMonth, monthRange } from './format.js';

export const monthsOff = (cls) => String(cls?.months_off || '').split(/[,\s]+/).filter(Boolean);

/** The student's own fee if set, else the class fee, else ''. */
export function feeFor(student, cls) {
  if (student && student.monthly_fee !== '' && student.monthly_fee !== undefined && student.monthly_fee !== null) return student.monthly_fee;
  return cls && cls.monthly_fee !== undefined ? cls.monthly_fee : '';
}

export function isEnrolled(student, ym) {
  if (!student.start_month || ym < student.start_month) return false;
  return !(student.left_month && ym > student.left_month);
}

/** { status, payment } for one student and month. paymentsByKey from indexPayments(). */
export function statusFor(student, cls, ym, paymentsByKey, now = thisMonth()) {
  if (!student.start_month || ym < student.start_month) return { status: 'before' };
  if (student.left_month && ym > student.left_month) return { status: 'after' };
  const adm = paymentsByKey[`${student.student_id}|${ym}|admission`];
  if (adm) return { status: 'admission', payment: adm };
  const fee = paymentsByKey[`${student.student_id}|${ym}|fee`];
  if (fee) return { status: 'paid', payment: fee };
  if (monthsOff(cls).includes(ym)) return { status: 'off' };
  return { status: ym > now ? 'upcoming' : 'due' };
}

export const isPaid = (s) => s === 'paid' || s === 'admission';

/** What a payment was for: its amount, or the fee it covered when none was typed. */
export function paidAmount(payment, student, cls) {
  if (payment.amount !== '' && payment.amount !== undefined) return Number(payment.amount);
  if (payment.kind !== 'fee') return '';
  const fee = feeFor(student, cls);
  return fee === '' ? '' : Number(fee);
}

/**
 * Her share of a payment. A class with my_share set (ABC: she keeps ₹700 of
 * ₹1,200) gives her that part of a monthly fee, pro rata if the amount paid
 * differs from the fee. Admission fees and other classes are all hers.
 */
export function shareOf(payment, student, cls) {
  const amount = paidAmount(payment, student, cls);
  if (amount === '') return '';
  const share = cls?.my_share;
  if (payment.kind !== 'fee' || share === '' || share === undefined || share === null) return amount;
  const fee = feeFor(student, cls);
  if (fee === '' || Number(fee) === 0) return Number(share);
  return Math.round((amount * Number(share)) / Number(fee));
}

export const hasShare = (cls) => cls && cls.my_share !== '' && cls.my_share !== undefined && cls.my_share !== null;

/** "student|month|kind" -> payment */
export function indexPayments(payments) {
  const idx = {};
  for (const p of payments) idx[`${p.student_id}|${p.month}|${p.kind}`] = p;
  return idx;
}

/** Months this student owes, oldest first, up to this month. */
export function dueMonths(student, cls, paymentsByKey, now = thisMonth()) {
  if (!student.start_month) return [];
  const end = student.left_month && student.left_month < now ? student.left_month : now;
  return monthRange(student.start_month, end).filter((m) => statusFor(student, cls, m, paymentsByKey, now).status === 'due');
}

/** Money owed for those months, or '' if the fee isn't set. */
export function dueAmount(student, cls, months) {
  const fee = feeFor(student, cls);
  return fee === '' ? '' : Number(fee) * months.length;
}
