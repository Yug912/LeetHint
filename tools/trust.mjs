// tools/trust.mjs — may a static hint file go live? (accuracy first)
//
// A file is published only when it passed EVERY check:
//   • the strict check (tools/strict-check.mjs): two independent AI-written stress
//     tests against a brute force, a maximum-size timing test, and an
//     optimality review by a different model — verified.strict.ok, or
//   • the normal pre-fill checks: compiled, ALL of LeetCode's examples passed,
//     and the optimality review at the current REVIEW_VERSION.
// Everything else (examples that could not be run — design classes, in-place,
// "any valid answer" — or no optimality review) waits for the strict check.

import { REVIEW_VERSION } from './prefill-review.mjs';

export function trustReason(file) {
  const v = file?.verified || {};
  if (v.strict?.ok === true) return '';
  if (v.strict?.ok === false) return `failed the strict check after a report: ${v.strict.why || ''}`.trim();
  const [passed, total] = String(v.examples || '').split('/').map(Number);
  if (!(total > 0 && passed === total)) return 'LeetCode examples not run';
  if (v.reviewed !== REVIEW_VERSION) return 'no optimality review';
  return '';
}

export const isTrusted = file => trustReason(file) === '';
