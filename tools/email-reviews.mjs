#!/usr/bin/env node
// tools/email-reviews.mjs — email the owner (leethint@gmail.com) about user
// reports whose hint PASSED the strict check (data/report-reviews.json,
// emailed:false): the hint stayed live, so a person should look. Confirmed
// failures are already handled (taken down, regenerated) and only listed.
// Run by tools/prefill-nightly.sh. Key: RESEND_API_KEY in backend/.dev.vars
// (never printed); without it nothing is sent and the entries wait.
//   node tools/email-reviews.mjs [--dry-run]

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sendMail } from '../backend/src/mail.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REVIEWS = join(ROOT, 'data', 'report-reviews.json');

// The email for the entries not sent yet → { subject, text, slugs } or null (pure, tested)
export function reviewEmail(reviews = {}) {
  const todo = Object.entries(reviews).filter(([, r]) => r && !r.emailed);
  if (!todo.length) return null;
  const passed = todo.filter(([, r]) => /^passed/.test(r.verdict || ''));
  const wrong = todo.filter(([, r]) => !/^passed/.test(r.verdict || ''));
  const block = ([slug, r]) => [
    `• ${slug} — https://leetcode.com/problems/${slug}/`,
    ...(r.reports || []).map(d => `    reported (${d.reason}): ${String(d.note || '(no details)').replace(/\s+/g, ' ').slice(0, 300)}`),
    r.why ? `    strict check: ${r.why}` : ''
  ].filter(Boolean).join('\n');
  const parts = [];
  if (passed.length) parts.push(`PLEASE REVIEW: ${passed.length} reported hint(s) passed every check, so they are still live.\nIf one really is wrong, run: node tools/prefill.mjs --only <slug> --force\n\n${passed.map(block).join('\n\n')}`);
  if (wrong.length) parts.push(`FYI: ${wrong.length} report(s) were CONFIRMED and taken down (they are being regenerated):\n\n${wrong.map(block).join('\n\n')}`);
  return {
    subject: passed.length ? `LeetHint: ${passed.length} reported hint(s) to review` : `LeetHint: ${wrong.length} confirmed wrong hint(s) taken down`,
    text: parts.join('\n\n────────\n\n') + '\n',
    slugs: todo.map(([s]) => s)
  };
}

async function main() {
  if (!existsSync(REVIEWS)) return console.log('No report reviews.');
  const reviews = JSON.parse(readFileSync(REVIEWS, 'utf8'));
  const mail = reviewEmail(reviews);
  if (!mail) return console.log('Nothing new to email.');
  if (process.argv.includes('--dry-run')) return console.log(`${mail.subject}\n\n${mail.text}`);
  const key = (readFileSync(join(ROOT, 'backend', '.dev.vars'), 'utf8').match(/^RESEND_API_KEY=(.+)$/m) || [])[1]?.trim();
  const r = await sendMail({ RESEND_API_KEY: key }, { subject: mail.subject, text: mail.text });
  if (!r.sent) return console.log(`Not emailed (${r.why}) — kept for the next run.`);
  for (const s of mail.slugs) reviews[s].emailed = true;
  writeFileSync(REVIEWS, JSON.stringify(reviews, null, 1) + '\n');
  console.log(`Emailed ${mail.slugs.length} report review(s).`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e.message); process.exit(1); });
