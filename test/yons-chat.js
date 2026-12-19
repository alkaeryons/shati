'use strict';
/* Yons Chat: page loads, matching, messages, gifts, signals, block. */
const { spawn } = require('node:child_process');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const PORT = 3227;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yons-chat-test-'));
const dataFile = path.join(tmpDir, 'state.json');

function request(pathname) {
  return new Promise((resolve, reject) => {
    http.get(BASE + pathname, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject);
  });
}

class WsClient {
  constructor(socket) {
    this.socket = socket; this.buffer = Buffer.alloc(0);
    this.messages = []; this.waiters = [];
    socket.on('data', (chunk) => this.onData(chunk));
  }
  static connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const req = http.request(BASE + '/ws-yons-chat', {
        headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' },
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
      let length = this.buffer[1] & 0x7f; let offset = 2;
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
    else if (data.length < 65536) { header = Buffer.alloc(4); header[1] = 0x80 | 126; header.writeUInt16BE(data.length, 2); }
    else { header = Buffer.alloc(10); header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(data.length), 2); }
    header[0] = 0x80 | opcode;
    const masked = Buffer.from(data);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }
  send(type, payload) { this.sendFrame(0x1, JSON.stringify({ type, payload })); }
  waitFor(type, label, timeoutMs = 5000) {
    const existing = this.messages.find((m) => m.type === type);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout ${label}; got ${this.messages.map((m) => m.type)}`)), timeoutMs);
      this.waiters.push({ pred: (m) => m.type === type, resolve: (m) => { clearTimeout(timer); resolve(m); } });
    });
  }
  clear() { this.messages = []; }
  close() { try { this.socket.destroy(); } catch { /* ignore */ } }
}

async function main() {
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_FILE: dataFile, OWNER_USERNAME: 'Yons', OWNER_PASSWORD: 'test-owner-password-123' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  const clients = [];
  try {
    let health = null;
    for (let i = 0; i < 50 && !health; i++) {
      try { const r = await request('/healthz'); if (r.status === 200) health = JSON.parse(r.text); }
      catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    assert.ok(health && health.ok, `healthz failed: ${log}`);

    const page = await request('/yons-chat.html?v=8');
    assert.strictEqual(page.status, 200);
    assert.ok(page.text.includes('Yons') && page.text.includes('yons-chat.js?v=8'));
    assert.ok(!page.text.includes('socket.io'));
    assert.ok(String(page.headers['content-security-policy'] || '').includes("script-src 'self'"));
    for (const asset of ['/yons-chat.css?v=1', '/yons-chat.js?v=8', '/yons-chat.webmanifest?v=1', '/videos.html?v=99', '/zain.html?v=8', '/']) {
      const r = await request(asset);
      assert.strictEqual(r.status, 200, `${asset} -> ${r.status}`);
    }
    const client = await request('/yons-chat.js?v=8');
    assert.ok(client.text.includes('own-chat-server.onrender.com/yons-chat.html?v=8&fallback=1'), 'failover target missing');
    assert.ok(client.text.includes('startFailover'), 'failover watchdog missing');
    assert.ok(page.text.includes('id="installBtn"') && client.text.includes('beforeinstallprompt'), 'small install option missing');
    assert.ok(page.text.includes('id="vipActivateBtn"') && page.text.includes('id="vipOwnerBtn"'), 'VIP activation controls missing');
    assert.ok(!client.text.includes('paypal.com/qrcodes'), 'PayPal payment must stay off');
    assert.ok(client.text.includes('vip-free'), 'free VIP activation missing');
    const vipConfig = await request('/api/yons-vip/config');
    assert.strictEqual(vipConfig.status, 200);
    assert.strictEqual(JSON.parse(vipConfig.text).paypalAuto, false);
    const sw = await request('/yons-chat-sw.js?v=8');
    assert.ok(sw.text.includes('yons-chat-v8') && sw.text.includes('own-chat-server.onrender.com'), 'failover cache missing');
    const mujtamaai = await request('/videos.js?v=99');
    assert.ok(!mujtamaai.text.includes('/yons-chat.html'), 'Yons Chat must stay standalone, not inside Mujtamaai');

    const a = await WsClient.connect(); clients.push(a);
    const b = await WsClient.connect(); clients.push(b);
    a.send('profile', { nickname: 'أحمد' });
    b.send('profile', { nickname: 'سارة' });
    const prefs = { mode: 'text', language: 'ar', ownLanguage: 'ar', country: 'any', ownCountry: 'DE' };
    a.send('find-partner', prefs);
    await a.waitFor('searching', 'a searching');
    b.send('find-partner', prefs);
    const matchedA = await a.waitFor('matched', 'a matched');
    const matchedB = await b.waitFor('matched', 'b matched');
    assert.strictEqual(matchedA.payload.nickname, 'سارة');
    assert.strictEqual(matchedB.payload.nickname, 'أحمد');

    a.send('chat-message', 'مرحبا');
    const chat = await b.waitFor('chat-message', 'chat');
    assert.strictEqual(chat.payload.text, 'مرحبا');

    a.send('gift', { id: 'rose' });
    const gift = await b.waitFor('gift', 'gift');
    assert.strictEqual(gift.payload.id, 'rose');
    a.clear(); b.clear();
    a.send('gift', { id: 'not-a-gift' });
    await new Promise((r) => setTimeout(r, 250));
    assert.ok(!b.messages.some((m) => m.type === 'gift'), 'invalid gift must not pass');

    a.send('signal', { type: 'offer', sdp: { type: 'offer', sdp: 'v=0 test' } });
    const signal = await b.waitFor('signal', 'signal');
    assert.strictEqual(signal.payload.type, 'offer');

    // Block: a blocks b, then neither rematches the other this session.
    a.send('block-user');
    await a.waitFor('user-blocked', 'blocked');
    await b.waitFor('partner-left', 'partner left after block');
    a.clear(); b.clear();
    a.send('find-partner', prefs);
    await a.waitFor('searching', 'a searching again');
    b.send('find-partner', prefs);
    await b.waitFor('searching', 'b searching again');
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!a.messages.some((m) => m.type === 'matched'), 'blocked pair must not rematch (a)');
    assert.ok(!b.messages.some((m) => m.type === 'matched'), 'blocked pair must not rematch (b)');

    // VIP: wrong owner password rejected, owner code activates another client.
    a.clear(); b.clear();
    a.send('vip-owner', { password: 'wrong-password', plan: 'month', self: true });
    const badOwner = await a.waitFor('vip-owner-result', 'vip owner reject');
    assert.strictEqual(badOwner.payload.ok, false);
    a.clear();
    a.send('vip-owner', { password: 'test-owner-password-123', plan: 'month', self: false });
    const made = await a.waitFor('vip-owner-result', 'vip code made');
    assert.strictEqual(made.payload.ok, true);
    assert.ok(String(made.payload.code).startsWith('YC-'));
    b.send('vip-activate', { code: 'YC-invalid.invalid' });
    const badCode = await b.waitFor('vip-status', 'vip bad code');
    assert.strictEqual(badCode.payload.active, false);
    assert.strictEqual(badCode.payload.invalid, true);
    b.clear();
    b.send('vip-activate', { code: made.payload.code });
    const vipOn = await b.waitFor('vip-status', 'vip activated');
    assert.strictEqual(vipOn.payload.active, true);
    assert.ok(vipOn.payload.until > Date.now());

    // Auto-moderation: severe abuse blocked, third time auto-bans.
    const c = await WsClient.connect(); clients.push(c);
    const d = await WsClient.connect(); clients.push(d);
    c.send('profile', { nickname: 'مسيء', deviceId: 'device-abuser-1' });
    d.send('profile', { nickname: 'بريء', deviceId: 'device-innocent-1' });
    const voicePrefs = { ...prefs, mode: 'voice' };
    c.send('find-partner', voicePrefs);
    await c.waitFor('searching', 'c searching');
    d.send('find-partner', voicePrefs);
    await d.waitFor('matched', 'd matched');
    for (let i = 0; i < 3; i++) {
      c.clear();
      c.send('chat-message', 'fuck you');
      if (i < 2) await c.waitFor('message-blocked', 'abuse blocked ' + i);
    }
    const banned = await c.waitFor('auto-banned', 'auto banned');
    assert.ok(banned.payload.until > Date.now());
    assert.ok(!d.messages.some((m) => m.type === 'chat-message' && String(m.payload.text).includes('fuck')));

    d.clear();
    d.send('vip-free', { plan: 'month' });
    const freeVip = await d.waitFor('vip-owner-result', 'free vip');
    assert.strictEqual(freeVip.payload.ok, true);
    assert.strictEqual(freeVip.payload.active, true);

    console.log('yons-chat test: PASS');
  } finally {
    clients.forEach((c) => c.close());
    server.kill();
  }
}
main().catch((err) => { console.error(err); process.exit(1); });
