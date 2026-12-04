// Run: deno test -A supabase/functions/tests/
import { strict as nodeAssert } from 'node:assert';
// Small local helpers (jsr.io is not reachable from every CI sandbox).
const assert = (v: unknown, msg?: string) => nodeAssert.ok(v, msg);
const assertEquals = (a: unknown, b: unknown) => nodeAssert.deepStrictEqual(a, b);
const assertStringIncludes = (s: string, sub: string) => nodeAssert.ok(s.includes(sub), `expected "${s}" to include "${sub}"`);
import webpush from 'npm:web-push@3.6.7';
import { render, taka } from '../_shared/format.ts';
import { sendTelegram } from '../_shared/telegram.ts';
import { configurePush, sendPush } from '../_shared/webpush.ts';

Deno.test('money formatting uses integer paisa', () => {
  assertEquals(taka(200000), '৳2,000');
  assertEquals(taka(1850050), '৳18,500.50');
  assertEquals(taka(-30000), '-৳300');
  assertEquals(taka(0), '৳0');
});

Deno.test('payment message matches the specified Telegram format', () => {
  const m = render('payment_confirmed', { tour_name: "ST. MARTIN '26", member: 'Pushpita', amount_paisa: 200000, method: 'bkash', total_collected_paisa: 2400000, available_fund_paisa: 1850000 });
  assertEquals(m.telegram.replace(/<\/?b>/g, ''),
    "💰 PAYMENT RECEIVED\n\nMember: Pushpita\nAmount: ৳2,000\nMethod: bKash\nStatus: Confirmed\n\nTotal collected: ৳24,000\nAvailable fund: ৳18,500\n\nST. MARTIN '26 🌴");
});

Deno.test('expense message matches the specified Telegram format', () => {
  const m = render('expense_approved', { tour_name: "ST. MARTIN '26", title: 'Hotel Booking', category: 'Accommodation', amount_paisa: 800000, payment_source: 'group_fund', recorded_by: 'Joy', available_fund_paisa: 1050000 });
  assertEquals(m.telegram.replace(/<\/?b>/g, ''),
    "🧾 NEW TOUR EXPENSE\n\nExpense: Hotel Booking\nCategory: Accommodation\nAmount: ৳8,000\nRecorded by: Joy\n\nRemaining group fund: ৳10,500\n\nST. MARTIN '26 🌊");
});

Deno.test('user text is HTML-escaped for Telegram', () => {
  const m = render('announcement', { title: '<script>x</script>', body: 'a & b', priority: 'normal' });
  assert(!m.telegram.includes('<script>'));
  assertStringIncludes(m.telegram, '&lt;script&gt;');
  assertStringIncludes(m.telegram, 'a &amp; b');
});

Deno.test('every event kind renders title, body and a deep link', () => {
  for (const k of ['payment_confirmed', 'expense_approved', 'expense_corrected', 'refund_processed', 'payment_reversed', 'budget_threshold', 'payment_reminder', 'announcement', 'schedule_change', 'settlement', 'test']) {
    const r = render(k, { members: [{ name: 'Al', outstanding_paisa: 100 }], plan: [], summary: {}, title: 'x', body: 'y', scope: 'food', threshold: 80 });
    assert(r.title && r.body && r.url.startsWith('/') && r.telegram, k);
  }
});

Deno.test('telegram: success, rate limit (retryable) and forbidden (not retryable)', async () => {
  let mode = 200;
  const seen: unknown[] = [];
  const server = Deno.serve({ port: 0, onListen() {} }, async (req) => {
    seen.push(await req.json());
    if (mode === 200) return Response.json({ ok: true, result: { message_id: 7 } });
    if (mode === 429) return Response.json({ ok: false, description: 'Too Many Requests: retry after 3' }, { status: 429 });
    return Response.json({ ok: false, description: 'Forbidden: bot was kicked from the group chat' }, { status: 403 });
  });
  const base = `http://127.0.0.1:${server.addr.port}`;
  const ok = await sendTelegram('TOKEN', '-100123', '<b>hi</b>', base);
  assert(ok.ok);
  assertEquals((seen[0] as any).parse_mode, 'HTML');
  assertEquals((seen[0] as any).chat_id, '-100123');
  mode = 429;
  const rl = await sendTelegram('TOKEN', '-100123', 'x', base);
  assert(!rl.ok && rl.retryable);
  mode = 403;
  const fb = await sendTelegram('TOKEN', '-100123', 'x', base);
  assert(!fb.ok && !fb.retryable);
  await server.shutdown();
});

Deno.test('web push: encrypted aes128gcm request with VAPID auth; 410 marks subscription gone', async () => {
  const vapid = webpush.generateVAPIDKeys();
  configurePush(vapid.publicKey, vapid.privateKey, 'mailto:test@example.com');
  // A real browser-style subscription key pair.
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const sub = { p256dh: b64u(raw), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
  let status = 201;
  const got: { headers: Headers; size: number }[] = [];
  // web-push always uses HTTPS, like real push services: serve a throwaway self-signed cert.
  const dir = await Deno.makeTempDir();
  await new Deno.Command('openssl', { args: ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '1', '-subj', '/CN=127.0.0.1'], stderr: 'null', stdout: 'null' }).output();
  const server = Deno.serve({ port: 0, onListen() {}, cert: await Deno.readTextFile(`${dir}/c.pem`), key: await Deno.readTextFile(`${dir}/k.pem`) }, async (req) => {
    got.push({ headers: req.headers, size: (await req.arrayBuffer()).byteLength });
    return new Response(null, { status });
  });
  const endpoint = `https://127.0.0.1:${server.addr.port}/push/abc`;
  const r = await sendPush({ endpoint, ...sub }, { title: 'Payment received', body: 'Pushpita paid ৳2,000' });
  assert(r.ok, r.detail);
  assertEquals(got[0].headers.get('content-encoding'), 'aes128gcm');
  assertStringIncludes(got[0].headers.get('authorization') ?? '', 'vapid t=');
  assert(got[0].size > 80, 'payload is encrypted, not plaintext');
  status = 410;
  const gone = await sendPush({ endpoint, ...sub }, { title: 'x', body: 'y' });
  assert(!gone.ok && gone.gone);
  await server.shutdown();
});
