'use strict';
/* اختبار وضع Render: بلا متغيرات LiveKit يعمل mesh، والملكية العالمية كما هي. */
const { spawn } = require('node:child_process');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const PORT = 3219;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-chat-render-test-'));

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
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];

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
      const req = http.request(BASE + '/ws', {
        headers: {
          Connection: 'Upgrade', Upgrade: 'websocket',
          'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
          'Sec-WebSocket-Version': '13', Cookie: cookie,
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
  waitFor(pred, label, timeoutMs = 5000) {
    const existing = this.messages.find(pred);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(
        `timeout waiting for ${label}; got: ${JSON.stringify(this.messages.map((m) => m.type))}`)), timeoutMs);
      this.waiters.push({ pred, resolve: (msg) => { clearTimeout(timer); resolve(msg); } });
    });
  }
  close() { try { this.socket.destroy(); } catch { /* ignore */ } }
}

async function main() {
  const env = { ...process.env };
  delete env.LIVEKIT_API_KEY;
  delete env.LIVEKIT_API_SECRET;
  delete env.LIVEKIT_PUBLIC_URL;
  delete env.LIVEKIT_INTERNAL_URL;
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...env, PORT: String(PORT), HOST: '127.0.0.1',
      DATA_FILE: path.join(tmpDir, 'state.json'),
      OWNER_USERNAME: 'Yons', OWNER_PASSWORD: 'test-owner-password-123',
      STUN_URLS: 'stun:stun.example.com:19302', MESH_VOICE_LIMIT: '12',
    },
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
      } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    assert.ok(health && health.ok, `healthz failed. log: ${log}`);
    assert.strictEqual(health.mediaMode, 'mesh', 'no LiveKit vars must select mesh mode');
    assert.strictEqual(health.sfuConfigured, false);
    console.log('✓ Render mode: mesh selected automatically without LiveKit vars');

    const aliceRes = await request('POST', '/api/register', { username: 'alice', password: 'alice-password-1' });
    assert.strictEqual(aliceRes.status, 201, JSON.stringify(aliceRes.json));
    const bobRes = await request('POST', '/api/register', { username: 'bob', password: 'bob-password-123' });
    assert.strictEqual(bobRes.status, 201, JSON.stringify(bobRes.json));
    const ownerRes = await request('POST', '/api/login', { username: 'Yons', password: 'test-owner-password-123' });
    assert.strictEqual(ownerRes.status, 200, JSON.stringify(ownerRes.json));
    assert.strictEqual(ownerRes.json.user.role, 'owner');
    console.log('✓ owner login in mesh mode');

    const alice = await WsClient.connect(cookieOf(aliceRes)); clients.push(alice);
    const bob = await WsClient.connect(cookieOf(bobRes)); clients.push(bob);
    const owner = await WsClient.connect(cookieOf(ownerRes)); clients.push(owner);
    const aliceHello = await alice.waitFor((m) => m.type === 'hello', 'alice hello');
    assert.strictEqual(aliceHello.mediaMode, 'mesh');
    assert.deepStrictEqual(aliceHello.iceServers, [{ urls: ['stun:stun.example.com:19302'] }]);
    const ownerHello = await owner.waitFor((m) => m.type === 'hello', 'owner hello');
    assert.strictEqual(ownerHello.self.role, 'owner');

    // أليس تنشئ غرفتها؛ المالك يدخلها مشرفًا عامًا كما في وضع SFU
    alice.send({ type: 'createRoom', name: 'غرفة أليس' });
    const pendingDash = await owner.waitFor((m) => m.type === 'dashboard' && m.pendingRooms && m.pendingRooms.length, 'pending room');
    owner.send({ type: 'roomApprove', requestId: pendingDash.pendingRooms[0].id });
    const approvedRooms = await alice.waitFor((m) => m.type === 'rooms' && m.rooms.some((r) => r.name === pendingDash.pendingRooms[0].name), 'approved room listed');
    alice.send({ type: 'joinRoom', roomId: approvedRooms.rooms.find((r) => r.name === pendingDash.pendingRooms[0].name).id, password: 'room-pass' });
    const aliceJoined = await alice.waitFor((m) => m.type === 'joined', 'alice joined');
    const roomId = aliceJoined.room.id;
    const voiceRoomId = aliceJoined.room.voiceRooms[0].id;
    bob.send({ type: 'joinRoom', roomId });
    await bob.waitFor((m) => m.type === 'joined', 'bob joined');
    owner.send({ type: 'joinRoom', roomId });
    const ownerJoined = await owner.waitFor((m) => m.type === 'joined' && m.room.id === roomId, 'owner joined');
    assert.strictEqual(ownerJoined.room.selfRole, 'owner');
    console.log('✓ global owner authority unchanged in mesh mode');

    // رمز LiveKit غير مطلوب في وضع mesh
    const tokenRes = await request('POST', '/api/livekit/token',
      { roomId, voiceRoomId }, cookieOf(aliceRes));
    assert.strictEqual(tokenRes.status, 409, 'mesh mode must not require a LiveKit token');
    console.log('✓ no LiveKit token needed in mesh mode');

    // دخول الصوت وإشارات mesh: عرض وجواب وICE عبر WebSocket السيرفر
    alice.send({ type: 'joinVoice', voiceRoomId });
    const aliceVoice = await alice.waitFor((m) => m.type === 'voiceJoined', 'alice voiceJoined');
    assert.strictEqual(aliceVoice.mediaMode, 'mesh');
    bob.send({ type: 'joinVoice', voiceRoomId });
    await bob.waitFor((m) => m.type === 'voiceJoined', 'bob voiceJoined');
    const bobId = (await bob.waitFor((m) => m.type === 'hello', 'bob hello')).self.id;
    const aliceId = aliceHello.self.id;

    alice.send({ type: 'rtcSignal', to: bobId, signal: { kind: 'offer', sdp: 'v=0 fake-offer' } });
    const offer = await bob.waitFor((m) => m.type === 'rtcSignal' && m.signal.kind === 'offer', 'offer relay');
    assert.strictEqual(offer.from, aliceId);
    assert.strictEqual(offer.fromUsername, 'alice');
    assert.strictEqual(offer.voiceRoomId, voiceRoomId);
    assert.strictEqual(offer.signal.sdp, 'v=0 fake-offer');

    bob.send({ type: 'rtcSignal', to: aliceId, signal: { kind: 'answer', sdp: 'v=0 fake-answer' } });
    const answer = await alice.waitFor((m) => m.type === 'rtcSignal' && m.signal.kind === 'answer', 'answer relay');
    assert.strictEqual(answer.from, bobId);

    alice.send({ type: 'rtcSignal', to: bobId, signal: { kind: 'ice', candidate: { candidate: 'candidate:1 1 udp 1 192.0.2.1 5000 typ host', sdpMid: '0' } } });
    const ice = await bob.waitFor((m) => m.type === 'rtcSignal' && m.signal.kind === 'ice', 'ice relay');
    assert.strictEqual(ice.signal.candidate.sdpMid, '0');
    console.log('✓ mesh signaling relayed offer/answer/ICE via chat server WebSocket');

    // إشارة لمن ليس في الغرفة الصوتية نفسها تُرفض ولا تصل
    const ownerId = ownerHello.self.id;
    alice.messages.length = 0;
    alice.send({ type: 'rtcSignal', to: ownerId, signal: { kind: 'offer', sdp: 'v=0 nope' } });
    await alice.waitFor((m) => m.type === 'error', 'signal to non-voice user rejected');
    assert.ok(!owner.messages.some((m) => m.type === 'rtcSignal'), 'rejected signal must not be delivered');
    console.log('✓ mesh signaling restricted to same voice room');

    // المالك يحذف غرفة غيره في وضع mesh أيضًا
    owner.send({ type: 'admin', action: 'deleteRoom', roomId });
    await alice.waitFor((m) => m.type === 'roomClosed' && m.roomId === roomId, 'room closed by owner');
    console.log('✓ owner deletes someone else\'s room in mesh mode');

    console.log('\nRENDER MESH TESTS PASSED');
  } finally {
    for (const c of clients) c.close();
    server.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('RENDER MESH TEST FAILED:', err.message);
  process.exit(1);
});
