'use strict';
/* اختبار اللوبي الصوتي والزوار والمايك والربح والمزايا المتقدمة. */
const { spawn } = require('node:child_process');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const PORT = 3221;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-chat-lobby-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function request(method, pathname, body, cookie, rawBody, extraHeaders) {
  return new Promise((resolve, reject) => {
    const data = rawBody || (body ? JSON.stringify(body) : null);
    const req = http.request(BASE + pathname, {
      method,
      headers: {
        ...(data && !rawBody ? { 'Content-Type': 'application/json' } : {}),
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(extraHeaders || {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* ignore */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];

class WsClient {
  constructor(socket) {
    this.socket = socket; this.buffer = Buffer.alloc(0);
    this.messages = []; this.waiters = [];
    socket.on('data', (chunk) => this.onData(chunk));
  }
  static connect(cookie) {
    return new Promise((resolve, reject) => {
      const req = http.request(BASE + '/ws', { headers: {
        Connection: 'Upgrade', Upgrade: 'websocket',
        'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
        'Sec-WebSocket-Version': '13', Cookie: cookie,
      } });
      req.on('upgrade', (res, socket, head) => {
        const client = new WsClient(socket);
        if (head && head.length) client.onData(head);
        resolve(client);
      });
      req.on('response', (res) => reject(new Error(`WS ${res.statusCode}`)));
      req.on('error', reject);
      req.end();
    });
  }
  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      if (this.buffer.length < 2) return;
      const opcode = this.buffer[0] & 0x0f;
      let length = this.buffer[1] & 0x7f; let offset = 2;
      if (length === 126) { length = this.buffer.readUInt16BE(2); offset = 4; }
      else if (length === 127) { length = Number(this.buffer.readBigUInt64BE(2)); offset = 10; }
      if (this.buffer.length < offset + length) return;
      const payload = this.buffer.subarray(offset, offset + length);
      this.buffer = this.buffer.subarray(offset + length);
      if (opcode === 0x1) {
        const msg = JSON.parse(payload.toString('utf8'));
        this.messages.push(msg);
        this.waiters = this.waiters.filter(({ pred, resolve }) => {
          if (pred(msg)) { resolve(msg); return false; }
          return true;
        });
      } else if (opcode === 0x9) this.sendFrame(0xA, payload);
    }
  }
  sendFrame(opcode, payload) {
    const data = Buffer.from(String(payload));
    const mask = crypto.randomBytes(4);
    let header;
    if (data.length < 126) { header = Buffer.alloc(2); header[1] = 0x80 | data.length; }
    else if (data.length < 65536) {
      header = Buffer.alloc(4); header[1] = 0x80 | 126; header.writeUInt16BE(data.length, 2);
    } else {
      header = Buffer.alloc(10); header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(data.length), 2);
    }
    header[0] = 0x80 | opcode;
    const masked = Buffer.from(data);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }
  send(obj) { this.sendFrame(0x1, JSON.stringify(obj)); }
  waitFor(pred, label, timeoutMs = 6000) {
    const existing = this.messages.find(pred);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(
        `timeout ${label}; got ${JSON.stringify(this.messages.map((m) => m.type))}`)), timeoutMs);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(timer); resolve(m); } });
    });
  }
  async waitNew(pred, label) {
    const start = this.messages.length;
    for (let i = 0; i < 80; i++) {
      const found = this.messages.slice(start).find(pred);
      if (found) return found;
      await sleep(50);
    }
    throw new Error(`timeout new ${label}; got ${JSON.stringify(this.messages.slice(start).map((m) => m.type))}`);
  }
  close() { try { this.socket.destroy(); } catch { /* ignore */ } }
}

async function main() {
  const env = { ...process.env };
  delete env.LIVEKIT_API_KEY; delete env.LIVEKIT_API_SECRET; delete env.STRIPE_SECRET_KEY;
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...env, PORT: String(PORT), HOST: '127.0.0.1',
      DATA_FILE: path.join(tmpDir, 'state.json'),
      OWNER_USERNAME: 'Yons', OWNER_PASSWORD: 'test-owner-password-123',
      STRIPE_WEBHOOK_SECRET: 'test-webhook-secret' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  const clients = [];
  try {
    let health = null;
    for (let i = 0; i < 50 && !health; i++) {
      try {
        const res = await request('GET', '/healthz');
        if (res.status === 200) health = res.json;
      } catch { await sleep(100); }
    }
    assert.ok(health && health.ok, log);

    const guestRes = await request('POST', '/api/guest', { username: 'زائر تجريبي' });
    assert.strictEqual(guestRes.status, 201, JSON.stringify(guestRes.json));
    assert.strictEqual(guestRes.json.user.role, 'guest');
    const aliceRes = await request('POST', '/api/register', { username: 'alice', password: 'alice-password-1' });
    const bobRes = await request('POST', '/api/register', { username: 'bob', password: 'bob-password-123' });
    const ownerRes = await request('POST', '/api/login', { username: 'Yons', password: 'test-owner-password-123' });
    const guest = await WsClient.connect(cookieOf(guestRes)); clients.push(guest);
    const alice = await WsClient.connect(cookieOf(aliceRes)); clients.push(alice);
    const bob = await WsClient.connect(cookieOf(bobRes)); clients.push(bob);
    const owner = await WsClient.connect(cookieOf(ownerRes)); clients.push(owner);
    const guestHello = await guest.waitFor((m) => m.type === 'hello', 'guest hello');
    assert.strictEqual(guestHello.self.role, 'guest');
    assert.ok(guestHello.categories.some((c) => c.id === 'countries'));
    assert.ok(guestHello.rooms.some((r) => r.name === 'العراق' && r.category === 'countries'));
    assert.ok(guestHello.rooms.some((r) => r.featured && r.speakerCount === 0));
    guest.send({ type: 'createRoom', name: 'غرفة زائر' });
    await guest.waitFor((m) => m.type === 'error' && m.error.includes('زائر'), 'guest cannot create');
    console.log('✓ guest entry, lobby categories, seeded rooms, guest limits');

    alice.send({ type: 'createRoom', name: 'مجلس أليس', category: 'countries',
      topic: 'سوالف وموسيقى', capacity: 2, password: 'room-pass' });
    const pendingDash = await owner.waitFor((m) => m.type === 'dashboard' && m.pendingRooms && m.pendingRooms.length, 'pending room');
    owner.send({ type: 'roomApprove', requestId: pendingDash.pendingRooms[0].id });
    const approvedRooms = await alice.waitFor((m) => m.type === 'rooms' && m.rooms.some((r) => r.name === pendingDash.pendingRooms[0].name), 'approved room listed');
    alice.send({ type: 'joinRoom', roomId: approvedRooms.rooms.find((r) => r.name === pendingDash.pendingRooms[0].name).id, password: 'room-pass' });
    const aliceJoined = await alice.waitFor((m) => m.type === 'joined', 'alice joined');
    const roomId = aliceJoined.room.id;
    const voiceRoomId = aliceJoined.room.voiceRooms[0].id;
    const channelId = aliceJoined.room.channels[0].id;
    assert.strictEqual(aliceJoined.room.category, 'countries');
    assert.strictEqual(aliceJoined.room.hasPassword, true);
    bob.send({ type: 'joinRoom', roomId, password: 'wrong' });
    await bob.waitFor((m) => m.type === 'roomPasswordRequired', 'password required');
    bob.send({ type: 'joinRoom', roomId, password: 'room-pass' });
    await bob.waitFor((m) => m.type === 'joined' && m.room.id === roomId, 'bob joined with password');
    guest.messages.length = 0;
    guest.send({ type: 'joinRoom', roomId, password: 'room-pass' });
    await guest.waitFor((m) => m.type === 'error' && m.error.includes('ممتلئة'), 'capacity enforced');
    owner.send({ type: 'joinRoom', roomId });
    const ownerJoined = await owner.waitFor((m) => m.type === 'joined' && m.room.id === roomId, 'owner bypass');
    assert.strictEqual(ownerJoined.room.selfRole, 'owner');
    console.log('✓ room category/topic/password/capacity + owner enters user room');

    alice.send({ type: 'joinVoice', voiceRoomId });
    const aliceVoice = await alice.waitFor((m) => m.type === 'voiceJoined', 'alice voice');
    assert.strictEqual(aliceVoice.micGranted, true, 'room owner gets mic seat');
    bob.send({ type: 'joinVoice', voiceRoomId });
    const bobVoice = await bob.waitFor((m) => m.type === 'voiceJoined', 'bob voice');
    assert.strictEqual(bobVoice.micGranted, false, 'member starts listener');
    bob.send({ type: 'mediaState', mic: true, cam: true });
    await sleep(150);
    let snap = alice.messages.filter((m) => m.type === 'room').at(-1).room;
    assert.strictEqual(snap.users.find((u) => u.username === 'bob').mic, false);
    bob.send({ type: 'requestMic' });
    snap = (await alice.waitNew((m) => m.type === 'room' && m.room.micQueue.some((q) => q.username === 'bob'),
      'mic queue')).room;
    const bobMember = snap.users.find((u) => u.username === 'bob');
    alice.send({ type: 'admin', action: 'grantMic', roomId, targetId: bobMember.id });
    await bob.waitFor((m) => m.type === 'micPermission' && m.granted === true, 'mic granted');
    bob.send({ type: 'mediaState', mic: true, cam: false });
    snap = (await alice.waitNew((m) => m.type === 'room' &&
      m.room.users.some((u) => u.username === 'bob' && u.mic === true), 'bob mic on')).room;
    alice.send({ type: 'admin', action: 'revokeMic', roomId, targetId: bobMember.id });
    await bob.waitFor((m) => m.type === 'micPermission' && m.granted === false, 'mic revoked');
    console.log('✓ mic queue, grant, revoke, listener enforcement');

    bob.send({ type: 'privateMessage', toId: snap.users.find((u) => u.username === 'alice').id, text: 'قبل الفتح' });
    await bob.waitFor((m) => m.type === 'error' && m.error.includes('الرسائل الخاصة مقفلة'), 'private locked by default');
    alice.send({ type: 'privateToggle', enabled: true });
    await alice.waitFor((m) => m.type === 'room' && m.room.privateEnabled, 'private opened by room owner');
    alice.send({ type: 'privateMessage', toId: bobMember.id, text: 'رسالة خاصة سرية' });
    const dm = await bob.waitFor((m) => m.type === 'privateMessage', 'dm');
    assert.strictEqual(dm.message.text, 'رسالة خاصة سرية');
    console.log('✓ private message');

    // ربح: طلب VIP يدوي لا يُفعّل قبل موافقة المالك
    const vipOrderRes = await request('POST', '/api/orders', { planId: 'vip30' }, cookieOf(aliceRes));
    assert.strictEqual(vipOrderRes.status, 201, JSON.stringify(vipOrderRes.json));
    assert.strictEqual(vipOrderRes.json.order.status, 'pending_manual');
    assert.strictEqual(vipOrderRes.json.manual, true);
    let commerce = (await request('GET', '/api/commerce', null, cookieOf(aliceRes))).json;
    assert.strictEqual(commerce.vip, false, 'manual order must not auto-activate');
    bob.messages.length = 0;
    bob.send({ type: 'commerceAdmin', action: 'approveOrder', orderId: vipOrderRes.json.order.id });
    await bob.waitFor((m) => m.type === 'error' && m.error.includes('مالك المنصة'), 'non-owner commerce denied');
    owner.send({ type: 'commerceAdmin', action: 'approveOrder', orderId: vipOrderRes.json.order.id });
    await sleep(250);
    commerce = (await request('GET', '/api/commerce', null, cookieOf(aliceRes))).json;
    assert.strictEqual(commerce.vip, true);
    assert.strictEqual(commerce.balance, 500);
    console.log('✓ VIP manual order, owner-only approval, activation + coins');

    alice.send({ type: 'gift', giftId: 'rose', toId: bobMember.id });
    await bob.waitFor((m) => m.type === 'gift' && m.gift.gift.id === 'rose', 'gift delivered');
    commerce = (await request('GET', '/api/commerce', null, cookieOf(aliceRes))).json;
    assert.strictEqual(commerce.balance, 490);
    owner.send({ type: 'commerceAdmin', action: 'grantCoins', targetUsername: 'alice', amount: -450 });
    await sleep(200);
    alice.messages.length = 0;
    alice.send({ type: 'gift', giftId: 'crown', toId: bobMember.id });
    await alice.waitFor((m) => m.type === 'error' && m.error.includes('غير كافٍ'), 'insufficient coins');
    commerce = (await request('GET', '/api/commerce', null, cookieOf(aliceRes))).json;
    assert.strictEqual(commerce.balance, 40, 'balance never negative / no deduction on failure');
    console.log('✓ gift deduction + insufficient balance rejected');

    const premiumOrder = await request('POST', '/api/orders',
      { planId: 'room30', newRoom: { name: 'غرفة بوب المميزة', category: 'general', topic: 'VIP' } },
      cookieOf(bobRes));
    assert.strictEqual(premiumOrder.status, 201, JSON.stringify(premiumOrder.json));
    owner.send({ type: 'commerceAdmin', action: 'approveOrder', orderId: premiumOrder.json.order.id });
    const dashPremium = await owner.waitNew((m) => m.type === 'dashboard' &&
      m.rooms.some((r) => r.name === 'غرفة بوب المميزة' && r.premium), 'premium room in lobby');
    const premiumRoom = dashPremium.rooms.find((r) => r.name === 'غرفة بوب المميزة');
    const promoOrder = await request('POST', '/api/orders',
      { planId: 'promotion7', roomId: premiumRoom.id }, cookieOf(bobRes));
    owner.send({ type: 'commerceAdmin', action: 'approveOrder', orderId: promoOrder.json.order.id });
    await owner.waitNew((m) => m.type === 'dashboard' &&
      m.rooms.some((r) => r.id === premiumRoom.id && r.promoted), 'room promoted');
    console.log('✓ premium paid room + promotion');

    // انتهاء VIP تلقائيًا بمدة قصيرة جدًا يضبطها المالك للاختبار
    const carolRes = await request('POST', '/api/register', { username: 'carol', password: 'carol-password-1' });
    owner.send({ type: 'commerceAdmin', action: 'updateSettings',
      settings: { plans: { vip30: { days: 0.000001 } } } });
    await sleep(200);
    const carolOrder = await request('POST', '/api/orders', { planId: 'vip30' }, cookieOf(carolRes));
    owner.send({ type: 'commerceAdmin', action: 'approveOrder', orderId: carolOrder.json.order.id });
    await sleep(350);
    commerce = (await request('GET', '/api/commerce', null, cookieOf(carolRes))).json;
    assert.strictEqual(commerce.vip, false, 'VIP expires automatically');
    owner.send({ type: 'commerceAdmin', action: 'updateSettings',
      settings: { plans: { vip30: { days: 30 } } } });
    console.log('✓ VIP expiry');

    // Webhook: توقيع خاطئ لا يفعّل، وتوقيع صحيح يفعّل
    const daveRes = await request('POST', '/api/register', { username: 'dave', password: 'dave-password-123' });
    const coinsOrder = await request('POST', '/api/orders', { planId: 'coins100' }, cookieOf(daveRes));
    const event = { type: 'checkout.session.completed', data: { object: {
      payment_status: 'paid', amount_total: coinsOrder.json.order.amountCents,
      currency: coinsOrder.json.order.currency.toLowerCase(),
      metadata: { orderId: coinsOrder.json.order.id },
    } } };
    const raw = JSON.stringify(event);
    const bad = await request('POST', '/api/payments/stripe/webhook', null, null, raw,
      { 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=${'00'.repeat(32)}` });
    assert.strictEqual(bad.status, 400);
    commerce = (await request('GET', '/api/commerce', null, cookieOf(daveRes))).json;
    assert.strictEqual(commerce.balance, 0, 'unverified payment must not activate');
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac('sha256', 'test-webhook-secret').update(`${ts}.${raw}`).digest('hex');
    const good = await request('POST', '/api/payments/stripe/webhook', null, null, raw,
      { 'stripe-signature': `t=${ts},v1=${sig}` });
    assert.strictEqual(good.status, 200, JSON.stringify(good.json));
    commerce = (await request('GET', '/api/commerce', null, cookieOf(daveRes))).json;
    assert.strictEqual(commerce.balance, 100);
    console.log('✓ Stripe webhook signature verification gates activation');

    // مزايا متقدمة
    alice.send({ type: 'eventCreate', title: 'سهرة الجمعة', description: 'مسابقة وموسيقى', startsAt: Date.now() + 86400000 });
    alice.send({ type: 'pollCreate', question: 'شنو نسمع؟', options: ['طرب', 'شعبي'] });
    alice.send({ type: 'quizCreate', question: 'عاصمة العراق؟', options: ['بغداد', 'البصرة'], correctIndex: 0 });
    alice.send({ type: 'nowPlaying', title: 'كاريوكي تجريبي', url: 'https://example.com/song.mp3' });
    snap = (await bob.waitNew((m) => m.type === 'room' && m.room.quiz && m.room.poll &&
      m.room.events.length && m.room.nowPlaying, 'stage features')).room;
    assert.strictEqual(snap.quiz.correctIndex, undefined, 'quiz answer hidden before close');
    bob.send({ type: 'pollVote', optionIndex: 1 });
    bob.send({ type: 'quizAnswer', optionIndex: 0 });
    await bob.waitFor((m) => m.type === 'quizResult' && m.correct === true, 'quiz correct');
    snap = (await alice.waitNew((m) => m.type === 'room' &&
      m.room.quizLeaderboard.some((x) => x.username === 'bob' && x.points === 10), 'quiz leaderboard')).room;
    assert.strictEqual(snap.poll.counts[1], 1);
    console.log('✓ events, poll, quiz, leaderboard, music/karaoke link');

    bob.send({ type: 'follow', targetUsername: 'alice' });
    bob.send({ type: 'friendRequest', targetUsername: 'alice' });
    alice.send({ type: 'profile', bio: 'مضيفة المجلس', frame: 'gold' });
    const profileMsg = await alice.waitFor((m) => m.type === 'profile' && m.profile.frame === 'gold', 'vip frame');
    assert.strictEqual(profileMsg.profile.bio, 'مضيفة المجلس');
    alice.send({ type: 'friendAccept', targetUsername: 'bob' });
    await sleep(200);
    console.log('✓ profile, VIP frame, follow, friends');

    owner.send({ type: 'commerceAdmin', action: 'grantCoins', targetUsername: 'bob', amount: 100 });
    await sleep(200);
    bob.send({ type: 'tipHost', amount: 10, targetUsername: 'alice' });
    await alice.waitFor((m) => m.type === 'tip' && m.amount === 10, 'tip delivered');
    commerce = (await request('GET', '/api/commerce', null, cookieOf(aliceRes))).json;
    assert.strictEqual(commerce.earningsCoins, 7, 'creator share 70%');
    alice.send({ type: 'payoutRequest', amount: 7, note: 'سحب تجريبي' });
    const payoutMsg = await alice.waitFor((m) => m.type === 'payoutRequested', 'payout requested');
    owner.send({ type: 'commerceAdmin', action: 'approvePayout', requestId: payoutMsg.request.id });
    await sleep(250);
    commerce = (await request('GET', '/api/commerce', null, cookieOf(aliceRes))).json;
    assert.strictEqual(commerce.earningsCoins, 0);
    console.log('✓ creator tips, revenue share, manual payout review');

    owner.send({ type: 'safetyAdmin', blockedWords: ['كلمةممنوعة'], creatorSharePercent: 70 });
    await sleep(200);
    bob.send({ type: 'chat', channelId, text: 'هذه كلمةممنوعة هنا' });
    const filtered = await alice.waitNew((m) => m.type === 'message' && m.message.text.includes('***'),
      'word filter');
    assert.ok(!filtered.message.text.includes('كلمةممنوعة'));
    bob.send({ type: 'report', targetId: snap.users.find((u) => u.username === 'alice').id, reason: 'بلاغ تجريبي' });
    await bob.waitFor((m) => m.type === 'reportReceived', 'report received');
    const dash = await owner.waitNew((m) => m.type === 'dashboard' && m.analytics &&
      m.reports.length && m.commerce.revenueCents > 0, 'owner analytics/reports/revenue');
    assert.ok(dash.analytics.topRooms.length);
    const reportId = dash.reports.at(-1).id;
    owner.send({ type: 'reportResolve', reportId });
    await sleep(200);
    console.log('✓ word filter, reports, owner analytics + revenue');

    // المالك يحذف غرفة مستخدم عادي بعد كل ذلك
    owner.send({ type: 'admin', action: 'deleteRoom', roomId });
    await alice.waitFor((m) => m.type === 'roomClosed' && m.roomId === roomId, 'owner deletes user room');
    console.log('✓ owner deletes user room after lobby/commerce flow');

    console.log('\nLOBBY + COMMERCE + ADVANCED TESTS PASSED');
  } finally {
    for (const c of clients) c.close();
    server.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
main().catch((err) => { console.error('TEST FAILED:', err.message); process.exit(1); });
