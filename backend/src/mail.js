// backend/src/mail.js — email to the LeetHint owner through Resend
// (https://resend.com, free tier). Secret: RESEND_API_KEY (wrangler secret put).
// Without a key nothing is sent; the message is still stored in D1.
// FEEDBACK_TO (var) = where it goes; MAIL_FROM = the sender Resend allows
// (onboarding@resend.dev only sends to the Resend account's own address).

export const DEFAULT_TO = 'leethint@gmail.com';
export const DEFAULT_FROM = 'LeetHint <onboarding@resend.dev>';

export async function sendMail(env, { subject, text, replyTo = '' }, fetchFn = fetch) {
  if (!env.RESEND_API_KEY) return { sent: false, why: 'no RESEND_API_KEY' };
  const res = await fetchFn('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM || DEFAULT_FROM, to: [env.FEEDBACK_TO || DEFAULT_TO],
      subject: String(subject).slice(0, 150), text: String(text).slice(0, 10000),
      ...(replyTo ? { reply_to: replyTo } : {})
    })
  });
  return { sent: res.ok, why: res.ok ? '' : `HTTP ${res.status}` };
}
