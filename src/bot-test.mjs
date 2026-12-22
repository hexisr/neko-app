// 猫 · QQ 官方机器人连通性测试（Node fetch + ws）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const app = process.env.NEKO_APP || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(app + '/data/qqbot.json', 'utf8'));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const tokenRes = await fetch('https://api.bot.qq.com/app/getAppAccessToken', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'User-Agent': 'neko-cat/0.1 (Node/' + process.versions.node + '; win32)' },
  body: JSON.stringify({ appId: cfg.appId, clientSecret: cfg.clientSecret }),
});
const tokenJson = await tokenRes.json();
log('token:', tokenRes.status, tokenJson.access_token ? 'OK' : JSON.stringify(tokenJson));
if (!tokenJson.access_token) process.exit(1);
const token = tokenJson.access_token;
const auth = { Authorization: 'QQBot ' + token };

const gwRes = await fetch('https://api.bot.qq.com/gateway', { headers: auth });
const gw = await gwRes.json();
log('gateway:', JSON.stringify(gw));
if (!gw.url) process.exit(1);

const ws = new WebSocket(gw.url);
let seq = null, hb = null, wsReady = false;

async function sendC2C(openid, content, msgId) {
  const body = { content, msg_type: 0 };
  if (msgId) { body.msg_id = msgId; body.msg_seq = 1; }
  const r = await fetch(`https://api.bot.qq.com/v2/users/${openid}/messages`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const t = await r.text();
  log('sendC2C', openid.slice(0, 8), r.status, t.slice(0, 220));
}

ws.on('open', () => log('ws open'));
ws.on('message', async (raw) => {
  let p; try { p = JSON.parse(raw.toString()); } catch { return; }
  if (p.s !== undefined && p.s !== null) seq = p.s;
  if (p.op === 10) {
    const interval = p.d?.heartbeat_interval || 30000;
    log('hello, heartbeat', interval);
    ws.send(JSON.stringify({ op: 2, d: { token: 'QQBot ' + token, intents: cfg.intents || (1 << 25), shard: [0, 1], properties: { $os: 'win32', $browser: 'neko', $device: 'neko' } } }));
    hb = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ op: 1, d: seq })); }, interval);
    wsReady = true;
    return;
  }
  if (p.op === 0) {
    log('dispatch', p.t, 'seq', p.s);
    const d = p.d || {};
    log('event data:', JSON.stringify(d).slice(0, 600));
    if (p.t === 'C2C_MESSAGE_CREATE') {
      const openid = d.author?.user_openid || d.author?.id || d.author?.member_openid;
      log('C2C from', openid, 'content:', d.content);
      if (openid) await sendC2C(openid, '喵～主人，我在呢。连上啦！', d.id);
    } else if (p.t === 'GROUP_AT_MESSAGE_CREATE' || p.t === 'GROUP_MESSAGE_CREATE') {
      log('GROUP', d.group_openid, 'from', d.author?.member_openid, 'content:', d.content);
    }
    return;
  }
  if (p.op === 7) { log('reconnect requested'); ws.close(); }
  if (p.op === 9) { log('invalid session'); ws.close(); }
  if (p.op === 11) { /* heartbeat ack */ }
});
ws.on('close', (c, r) => { log('ws close', c, r?.toString()); clearInterval(hb); });
ws.on('error', (e) => log('ws error', e.message));

// 尝试主动私聊主人（拿不到就算了）
setTimeout(async () => {
  try {
    const r = await fetch(`https://api.bot.qq.com/v2/users/${cfg.ownerOpenid}/messages`, {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '喵～主人，我是猫，连上啦。', msg_type: 0 }),
    });
    log('active C2C', r.status, (await r.text()).slice(0, 220));
  } catch (e) { log('active C2C err', e.message); }
}, 2500);

setTimeout(() => { log('test window end'); process.exit(0); }, 120000);
