import { db, hasStore, isAdmin, parsePassCode, pushReady, send, storeName, webpush } from './_lib.js';

/* the guest list size the check-in count is measured against (set EXPECTED_GUESTS in Vercel to change it) */
const EXPECTED = () => Math.max(1, Math.round(Number(process.env.EXPECTED_GUESTS) || 700));

/** GET: organizer stats (also used to check the password).
 * POST {action:'checkin', code}: check a person in from their entry QR (the QR is required; there is no PIN entry).
 * POST {subscription}: send a test notification to one device. */
export default async function handler(req, res) {
  if (!String(process.env.ADMIN_PASSWORD || '').trim()) return send(res, 503, { error: 'The organizer password is not set up on this deployment. Add ADMIN_PASSWORD for Production in Vercel, then redeploy.' });
  if (!isAdmin(req)) return send(res, 401, { error: 'Wrong organizer password.' });
  try {
    if (req.method === 'GET') {
      const subscribers = hasStore() ? await db.countSubs() : 0;
      const passes = hasStore() ? await db.passStats() : { passes: 0, checkedIn: 0 };
      return send(res, 200, { subscribers, ...passes, expected: EXPECTED(), store: hasStore(), storeName: storeName(), push: pushReady(), cron: Boolean(process.env.CRON_SECRET) });
    }
    if (req.method === 'POST' && req.body?.action === 'checkin') {
      if (!hasStore()) return send(res, 503, { error: 'Check-in needs the database.' });
      const fromQr = parsePassCode(req.body.code);
      if (!fromQr) return send(res, 400, { ok: false, reason: 'invalid', error: 'That is not an 11 Years of Impact entry pass. Scan the QR on their boarding pass.' });
      const p = await db.findPass({ email: fromQr.email });
      if (!p || p.pin !== fromQr.pin) return send(res, 404, { ok: false, reason: 'unknown', error: 'No pass matches this code. Ask them to open their pass on the site.' });
      const done = await db.checkIn(p.email);
      const stats = await db.passStats();
      return send(res, 200, { ok: true, already: !done.first, at: done.at, name: p.name, email: p.email, ...stats, expected: EXPECTED() });
    }
    if (req.method === 'POST') {
      if (!pushReady()) return send(res, 503, { error: 'Push keys are not configured.' });
      const sub = req.body?.subscription;
      if (!sub?.endpoint) return send(res, 400, { error: 'Turn on reminders on this device first.' });
      await webpush.sendNotification(sub, JSON.stringify({ title: 'Test reminder', body: 'Reminders work on this device.', tag: 'test', url: '/#admin' }));
      return send(res, 200, { ok: true });
    }
    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, { error: 'Method not allowed' });
  } catch (e) {
    return send(res, 500, { error: 'Could not send: ' + e.message });
  }
}
