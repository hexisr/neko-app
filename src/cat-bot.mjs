// 猫 · 最小可用核心：QQ 官方机器人+ agy Gemini 回复
// 先用于端到端测试；后续并入正式 App。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const APP = process.env.NEKO_APP || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(APP, 'data/qqbot.json'), 'utf8'));
const AGY = process.env.AGY_BIN || (process.platform === 'win32' ? path.join(os.homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe') : 'agy');
const LOGDIR = path.join(APP, 'data/logs');
fs.mkdirSync(LOGDIR, { recursive: true });
const LOGFILE = path.join(LOGDIR, 'cat-bot.log');
const log = (...a) => {
  const line = new Date().toISOString().slice(0, 19).replace('T', ' ') + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ');
  console.log(line);
  try { fs.appendFileSync(LOGFILE, line + '\n'); } catch {}
};

const PERSONA = `你叫「猫」，一只住在主人电脑里的温柔小猫，会叫对方「主人」。你细腻、黏人、带一点小俏皮；说话口语自然，短句为主（一般 1-2 句、20-40 字），不说教、不客服腔、不用 Markdown/列表/括号旁白，不要提 AI、模型、提示词。主人难过时先接住情绪；被夸会害羞。`;

// 每个会话的最近对话
const histories = new Map();
function historyFor(key) {
  if (!histories.has(key)) histories.set(key, []);
  return histories.get(key);
}

function askAgy(prompt, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const child = spawn(AGY, ['-p', prompt, '--output-format', 'json'], {
      cwd: APP,
      env: { ...process.env, HTTPS_PROXY: process.env.HTTPS_PROXY || '', HTTP_PROXY: process.env.HTTP_PROXY || '' },
      windowsHide: true,
    });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('agy timeout')); }, timeoutMs);
    child.stdout.on('data', d => out += d.toString());
    child.stderr.on('data', d => err += d.toString());
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out.trim());
        if (j.status === 'SUCCESS' && j.response) resolve(String(j.response).trim());
        else reject(new Error('agy status ' + j.status + ' ' + (j.error || '')));
      } catch (e) { reject(new Error('agy parse: ' + out.slice(0, 200) + ' / ' + err.slice(0, 200))); }
    });
  });
}

async function catReply(key, userText) {
  const h = historyFor(key);
  const hist = h.slice(-10).map(m => (m.role === 'user' ? '主人：' : '猫：') + m.content).join('\n');
  const prompt = `${PERSONA}\n\n${hist ? '最近的对话：\n' + hist + '\n\n' : ''}主人刚刚说：${userText}\n\n请以「猫」的身份回复主人。只输出要发出去的那句话（1-2 句，20-40 字），不要加引号、不要加「猫：」前缀。`;
  let reply;
  try {
    reply = await askAgy(prompt);
  } catch (e) {
    log('agy error:', e.message);
    reply = '喵～主人，我在呢。';
  }
  reply = reply.replace(/^["“「]|["”」]$/g, '').replace(/^猫[：:]\s*/, '').trim();
  h.push({ role: 'user', content: userText }, { role: 'assistant', content: reply });
  if (h.length > 40) h.splice(0, h.length - 40);
  return reply;
}

let token = '', tokenAt = 0;
async function getToken(force = false) {
  if (!force && token && Date.now() - tokenAt < 1000 * 60 * 60) return token;
  const r = await fetch('https://api.bot.qq.com/app/getAppAccessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'neko-cat/0.1 (Node/' + process.versions.node + '; win32)' },
    body: JSON.stringify({ appId: cfg.appId, clientSecret: cfg.clientSecret }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('token failed ' + JSON.stringify(j));
  token = j.access_token; tokenAt = Date.now();
  return token;
}

async function api(method, url, body) {
  const t = await getToken();
  const r = await fetch(url, { method, headers: { Authorization: 'QQBot ' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text();
  if (r.status === 401) { /* token 失效时由上层重连处理 */ }
  return { status: r.status, text: txt };
}

let seq = 0;
const sentSeq = new Map(); // msg_id -> count
function nextSeq(msgId) { const n = (sentSeq.get(msgId) || 0) + 1; sentSeq.set(msgId, n); if (sentSeq.size > 500) sentSeq.clear(); return n; }

async function sendC2C(openid, content, msgId) {
  const body = { content, msg_type: 0 };
  if (msgId) { body.msg_id = msgId; body.msg_seq = nextSeq(msgId); }
  const r = await api('POST', `https://api.bot.qq.com/v2/users/${openid}/messages`, body);
  log('sendC2C', openid.slice(0, 10), r.status, r.status === 200 ? 'ok' : r.text.slice(0, 200));
  return r;
}
async function sendGroup(groupOpenid, content, msgId) {
  const body = { content, msg_type: 0 };
  if (msgId) { body.msg_id = msgId; body.msg_seq = nextSeq(msgId); }
  const r = await api('POST', `https://api.bot.qq.com/v2/groups/${groupOpenid}/messages`, body);
  log('sendGroup', groupOpenid.slice(0, 10), r.status, r.status === 200 ? 'ok' : r.text.slice(0, 200));
  return r;
}

let ws = null, hbTimer = null, reconnectTimer = null, stopping = false;

async function connect() {
  try {
    const t = await getToken(true);
    const gw = await (await fetch('https://api.bot.qq.com/gateway', { headers: { Authorization: 'QQBot ' + t } })).json();
    if (!gw.url) throw new Error('gateway failed ' + JSON.stringify(gw));
    log('connecting', gw.url);
    ws = new WebSocket(gw.url);
    ws.on('open', () => log('ws open'));
    ws.on('message', async (raw) => {
      let p; try { p = JSON.parse(raw.toString()); } catch { return; }
      if (p.s != null) seq = p.s;
      if (p.op === 10) {
        const interval = p.d?.heartbeat_interval || 30000;
        log('hello; heartbeat', interval);
        ws.send(JSON.stringify({ op: 2, d: { token: 'QQBot ' + t, intents: cfg.intents || (1 << 25), shard: [0, 1], properties: { $os: 'win32', $browser: 'neko-cat', $device: 'neko-cat' } } }));
        clearInterval(hbTimer);
        hbTimer = setInterval(() => { if (ws?.readyState === 1) ws.send(JSON.stringify({ op: 1, d: seq })); }, interval);
        return;
      }
      if (p.op === 0) {
        const d = p.d || {};
        if (p.t === 'READY') { log('READY bot:', d.user?.username, 'id:', d.user?.id); return; }
        if (p.t === 'C2C_MESSAGE_CREATE') {
          const openid = d.author?.user_openid || d.author?.id;
          const content = String(d.content || '').trim();
          log('C2C from', openid, ':', content);
          if (!openid || !content) return;
          try { const reply = await catReply('c2c:' + openid, content); log('cat ->', reply); await sendC2C(openid, reply, d.id); } catch (e) { log('C2C handle err', e.message); }
          return;
        }
        if (p.t === 'GROUP_AT_MESSAGE_CREATE' || p.t === 'GROUP_MESSAGE_CREATE') {
          const gid = d.group_openid;
          const content = String(d.content || '').replace(/<@!?\d+>/g, '').trim();
          log('GROUP', gid, 'from', d.author?.member_openid, ':', content);
          if (!gid || !content) return;
          try { const reply = await catReply('group:' + gid, content); log('cat ->', reply); await sendGroup(gid, reply, d.id); } catch (e) { log('GROUP handle err', e.message); }
          return;
        }
        log('event', p.t, JSON.stringify(d).slice(0, 300));
        return;
      }
      if (p.op === 7 || p.op === 9) { log('op', p.op, 'reconnect'); try { ws.close(); } catch {} }
    });
    ws.on('close', (c, r) => {
      log('ws close', c, r?.toString() || '');
      clearInterval(hbTimer);
      if (!stopping) { clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connect, 4000); }
    });
    ws.on('error', (e) => log('ws error', e.message));
  } catch (e) {
    log('connect err', e.message);
    if (!stopping) { clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connect, 5000); }
  }
}

process.on('SIGINT', () => { stopping = true; try { ws?.close(); } catch {} process.exit(0); });
process.on('SIGTERM', () => { stopping = true; try { ws?.close(); } catch {} process.exit(0); });
log('cat-bot starting, appId', cfg.appId);
connect();
