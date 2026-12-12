'use strict';
/* اختبار آلي: مستخدم عادي يفتح غرفة، ومالك المنصة يدخلها ويمارس صلاحياته العالمية. */
const { spawn } = require('node:child_process');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const PORT = 3217;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-chat-test-'));
const dataFile = path.join(tmpDir, 'state.json');

function request(method, pathname, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(BASE + pathname, {
      method,
      headers: {
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* html */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
function cookieOf(res) {
  const set = res.headers['set-cookie'] || [];
  assert.ok(set.length, 'expected session cookie');
  return set[0].split(';')[0];
}

/* عميل WebSocket خام بسيط للاختبار */
class WsClient {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.messages = [];
    this.waiters = [];
    socket.on('data', (chunk) => this.onData(chunk));
  }
  static connect(cookie) {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const req = http.request(BASE + '/ws', {
        headers: {
          Connection: 'Upgrade', Upgrade: 'websocket',
          'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13', Cookie: cookie,
        },
      });
      req.on('upgrade', (res, socket, head) => {
        const client = new WsClient(socket);
        if (head && head.length) client.onData(head);
        resolve(client);
      });
      req.on('response', (res) => reject(new Error(`WS upgrade failed: ${res.statusCode}`)));
      req.on('error', reject);
      req.end();
    });
  }
  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      if (this.buffer.length < 2) return;
      const opcode = this.buffer[0] & 0x0f;
      let length = this.buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2); offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        length = Number(this.buffer.readBigUInt64BE(2)); offset = 10;
      }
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
      } else if (opcode === 0x9) {
        this.sendFrame(0xA, payload);
      }
    }
  }
  sendFrame(opcode, payload) {
    const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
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
  waitFor(pred, label, timeoutMs = 5000) {
    const existing = this.messages.find(pred);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}; got: ${JSON.stringify(this.messages.map((m) => m.type))}`)), timeoutMs);
      this.waiters.push({ pred, resolve: (msg) => { clearTimeout(timer); resolve(msg); } });
    });
  }
  close() { try { this.socket.destroy(); } catch { /* ignore */ } }
}

/* خادم LiveKit وهمي لاختبار رموز الدخول واستدعاءات RoomService */
const lkCalls = [];
const lkMock = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { /* ignore */ }
    lkCalls.push({ url: req.url, auth: req.headers.authorization || '', body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url.endsWith('/ListParticipants')) {
      res.end(JSON.stringify({ participants: [{
        identity: 'alice', name: 'alice',
        tracks: [{ sid: 'TR_audio1', type: 0, source: 2, muted: false }],
      }] }));
    } else res.end(JSON.stringify({}));
  });
});
function decodeJwt(token) {
  const [head, payload, signature] = token.split('.');
  return {
    header: JSON.parse(Buffer.from(head, 'base64url').toString('utf8')),
    payload: JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    signature, unsigned: `${head}.${payload}`,
  };
}
async function waitForLk(method, label) {
  for (let i = 0; i < 50; i++) {
    const call = lkCalls.find((c) => c.url.endsWith('/' + method));
    if (call) return call;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timeout waiting for LiveKit ${label}; calls: ${JSON.stringify(lkCalls.map((c) => c.url))}`);
}

async function main() {
  await new Promise((r) => lkMock.listen(3218, '127.0.0.1', r));
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_FILE: dataFile,
      OWNER_USERNAME: 'Yons', OWNER_PASSWORD: 'test-owner-password-123',
      LIVEKIT_API_KEY: 'test-key', LIVEKIT_API_SECRET: 'test-livekit-secret-1234567890abcdef',
      LIVEKIT_INTERNAL_URL: 'http://127.0.0.1:3218',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  const clients = [];
  try {
    // الصحة والواجهة
    let health = null;
    for (let i = 0; i < 50 && !health; i++) {
      try {
        const res = await request('GET', '/healthz');
        if (res.status === 200) health = res.json;
      } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    assert.ok(health && health.ok, `healthz failed. log: ${serverLog}`);
    assert.strictEqual(health.ownerConfigured, true);
    const home = await request('GET', '/');
    assert.strictEqual(home.status, 200);
    assert.ok(home.text.includes('شاتي'), 'UI should render Arabic title');
    console.log('✓ healthz + UI');

    // حسابان عاديان + دخول المالك
    const aliceRes = await request('POST', '/api/register', { username: 'alice', password: 'alice-password-1' });
    assert.strictEqual(aliceRes.status, 201, JSON.stringify(aliceRes.json));
    const bobRes = await request('POST', '/api/register', { username: 'bob', password: 'bob-password-123' });
    assert.strictEqual(bobRes.status, 201, JSON.stringify(bobRes.json));
    const reserved = await request('POST', '/api/register', { username: 'Yons', password: 'whatever-12345' });
    assert.strictEqual(reserved.status, 403, 'owner username must be reserved');
    const ownerRes = await request('POST', '/api/login', { username: 'Yons', password: 'test-owner-password-123' });
    assert.strictEqual(ownerRes.status, 200, JSON.stringify(ownerRes.json));
    assert.strictEqual(ownerRes.json.user.role, 'owner');
    console.log('✓ accounts + owner login + reserved owner name');

    const alice = await WsClient.connect(cookieOf(aliceRes)); clients.push(alice);
    const bob = await WsClient.connect(cookieOf(bobRes)); clients.push(bob);
    const owner = await WsClient.connect(cookieOf(ownerRes)); clients.push(owner);
    const aliceHello = await alice.waitFor((m) => m.type === 'hello', 'alice hello');
    assert.strictEqual(aliceHello.self.role, 'user');
    const ownerHello = await owner.waitFor((m) => m.type === 'hello', 'owner hello');
    assert.strictEqual(ownerHello.self.role, 'owner');
    await owner.waitFor((m) => m.type === 'dashboard', 'owner dashboard');
    console.log('✓ websocket hello + owner dashboard');

    // أليس تنشئ غرفتها وترسل رسالة، وبوب يدخلها
    alice.send({ type: 'createRoom', name: 'غرفة أليس' });
    const pendingDash = await owner.waitFor((m) => m.type === 'dashboard' && m.pendingRooms && m.pendingRooms.length, 'pending room');
    owner.send({ type: 'roomApprove', requestId: pendingDash.pendingRooms[0].id });
    const approvedRooms = await alice.waitFor((m) => m.type === 'rooms' && m.rooms.some((r) => r.name === pendingDash.pendingRooms[0].name), 'approved room listed');
    alice.send({ type: 'joinRoom', roomId: approvedRooms.rooms.find((r) => r.name === pendingDash.pendingRooms[0].name).id });
    const aliceJoined = await alice.waitFor((m) => m.type === 'joined', 'alice joined own room');
    const roomId = aliceJoined.room.id;
    assert.strictEqual(aliceJoined.room.selfRole, 'roomOwner');
    assert.strictEqual(aliceJoined.room.ownerUsername, 'alice');
    const channelId = aliceJoined.room.channels[0].id;
    alice.send({ type: 'chat', channelId, text: 'مرحبًا من أليس' });
    const aliceMsg = await alice.waitFor((m) => m.type === 'message', 'alice message');
    bob.send({ type: 'joinRoom', roomId });
    const bobJoined = await bob.waitFor((m) => m.type === 'joined', 'bob joined');
    assert.strictEqual(bobJoined.room.selfRole, 'member');
    console.log('✓ user-created room + chat');

    // رمز LiveKit: يُولّد من سيرفر الشات بعد التحقق من الجلسة فقط
    const voiceRoomId = aliceJoined.room.voiceRooms[0].id;
    const noAuthToken = await request('POST', '/api/livekit/token', { roomId, voiceRoomId });
    assert.strictEqual(noAuthToken.status, 401, 'SFU token requires a session');
    const tokenRes = await request('POST', '/api/livekit/token',
      { roomId, voiceRoomId }, cookieOf(aliceRes));
    assert.strictEqual(tokenRes.status, 200, JSON.stringify(tokenRes.json));
    assert.ok(tokenRes.json.url.endsWith('/livekit'), 'public SFU url derived from host');
    const decoded = decodeJwt(tokenRes.json.token);
    assert.strictEqual(decoded.header.alg, 'HS256');
    assert.strictEqual(decoded.payload.iss, 'test-key');
    assert.strictEqual(decoded.payload.sub, 'alice');
    assert.strictEqual(decoded.payload.video.roomJoin, true);
    assert.strictEqual(decoded.payload.video.room, `chat:${roomId}:voice:${voiceRoomId}`);
    assert.strictEqual(decoded.payload.video.canPublish, true);
    assert.ok(!decoded.payload.video.roomAdmin, 'browser token must never carry roomAdmin');
    assert.ok(!decoded.payload.video.roomCreate, 'browser token must never carry roomCreate');
    const expectedSig = crypto.createHmac('sha256', 'test-livekit-secret-1234567890abcdef')
      .update(decoded.unsigned).digest('base64url');
    assert.strictEqual(decoded.signature, expectedSig, 'SFU token signature must verify');
    assert.ok(decoded.payload.exp > Math.floor(Date.now() / 1000), 'SFU token must not be expired');
    console.log('✓ LiveKit token minted server-side, signed, least-privilege grants');

    // المالك يرى غرفة غيره في لوحته ويدخلها مشرفًا عامًا
    const dash = await owner.waitFor(
      (m) => m.type === 'dashboard' && m.rooms.some((r) => r.id === roomId), 'dashboard sees alice room');
    assert.ok(dash.online.some((u) => u.username === 'alice'));
    owner.send({ type: 'joinRoom', roomId });
    const ownerJoined = await owner.waitFor((m) => m.type === 'joined' && m.room.id === roomId, 'owner joins alice room');
    assert.strictEqual(ownerJoined.room.selfRole, 'owner', 'platform owner must be global admin in others rooms');
    assert.ok(ownerJoined.room.users.some((u) => u.username === 'alice' && u.role === 'roomOwner'));
    console.log('✓ owner enters a room created by someone else as global admin');

    // المالك يحذف رسالة في غرفة غيره
    owner.send({ type: 'deleteMessage', roomId, channelId, messageId: aliceMsg.message.id });
    await alice.waitFor((m) => m.type === 'messageDeleted', 'message deleted by owner');
    console.log('✓ owner deletes a message in someone else\'s room');

    // المالك يكتم أليس من جهة SFU نفسه (RoomService API)
    owner.send({ type: 'admin', action: 'mute', roomId, targetUsername: 'alice' });
    const muteCall = await waitForLk('MutePublishedTrack', 'mute alice');
    assert.strictEqual(muteCall.body.identity, 'alice');
    assert.strictEqual(muteCall.body.track_sid, 'TR_audio1');
    assert.strictEqual(muteCall.body.muted, true);
    const muteAdmin = decodeJwt(muteCall.auth.replace('Bearer ', ''));
    assert.strictEqual(muteAdmin.payload.video.roomAdmin, true, 'server API token carries roomAdmin');
    owner.send({ type: 'admin', action: 'unmute', roomId, targetUsername: 'alice' });
    await new Promise((r) => setTimeout(r, 300));
    console.log('✓ owner mute enforced via LiveKit RoomService API');

    // مستخدم عادي لا يقدر على صلاحيات المالك
    bob.messages.length = 0;
    bob.send({ type: 'admin', action: 'deleteRoom', roomId });
    const bobError = await bob.waitFor((m) => m.type === 'error', 'bob denied deleteRoom');
    assert.ok(bobError.error.length > 0);
    bob.send({ type: 'admin', action: 'globalBan', targetUsername: 'alice' });
    await bob.waitFor((m) => m.type === 'error' && m.error.includes('مالك المنصة'), 'bob denied globalBan');
    console.log('✓ regular user denied owner powers');

    // المالك يحظر بوب عالميًا ثم يفك الحظر
    owner.send({ type: 'admin', action: 'globalBan', targetUsername: 'bob' });
    await bob.waitFor((m) => m.type === 'kicked' && m.global === true, 'bob globally banned');
    const bobLoginBanned = await request('POST', '/api/login', { username: 'bob', password: 'bob-password-123' });
    assert.strictEqual(bobLoginBanned.status, 403, 'globally banned user must not log in');
    owner.send({ type: 'admin', action: 'globalUnban', targetUsername: 'bob' });
    await owner.waitFor(
      (m) => m.type === 'dashboard' && !m.globalBans.some((b) => b.username === 'bob'), 'global unban');
    const bobLoginOk = await request('POST', '/api/login', { username: 'bob', password: 'bob-password-123' });
    assert.strictEqual(bobLoginOk.status, 200);
    const removeCall = await waitForLk('RemoveParticipant', 'remove bob from SFU');
    assert.strictEqual(removeCall.body.identity, 'bob');
    console.log('✓ owner global ban + unban enforced server-side');

    // المالك يحذف غرفة أليس
    owner.send({ type: 'admin', action: 'deleteRoom', roomId });
    await alice.waitFor((m) => m.type === 'roomClosed' && m.roomId === roomId, 'alice room closed by owner');
    const healthAfter = await request('GET', '/healthz');
    assert.ok(healthAfter.json.rooms >= 1, 'default room remains');
    const deleteCall = await waitForLk('DeleteRoom', 'delete SFU room');
    assert.ok(String(deleteCall.body.room).startsWith(`chat:${roomId}:voice:`));
    console.log('✓ owner deletes someone else\'s room');

    // الحفظ الدائم: ملف البيانات فيه الحسابات
    await new Promise((r) => setTimeout(r, 400));
    const saved = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    assert.ok(saved.users.alice && saved.users.alice.passHash.startsWith('scrypt:'));
    assert.ok(!JSON.stringify(saved).includes('alice-password-1'), 'no plaintext passwords stored');
    console.log('✓ persistence + hashed passwords');

    console.log('\nALL TESTS PASSED');
  } finally {
    for (const c of clients) c.close();
    server.kill('SIGTERM');
    lkMock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('TEST FAILED:', err.message);
  process.exit(1);
});
