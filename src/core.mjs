// 猫 · 正式核心（QQ 官方机器人「猫」+ agy Gemini + 记忆 + 本地 UI/SSE）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const APP = process.env.NEKO_APP || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(APP, 'data');
const LOGDIR = path.join(DATA, 'logs');
fs.mkdirSync(LOGDIR, { recursive: true });
const LOGFILE = path.join(LOGDIR, 'cat.log');
const CFG_FILE = path.join(DATA, 'qqbot.json');
const STATE_FILE = path.join(DATA, 'state.json');
const PERSONA_FILE = path.join(DATA, 'persona.md');
const AGY = process.env.AGY_BIN || (process.platform === 'win32' ? path.join(os.homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe') : 'agy');
const PORT = Number(process.env.NEKO_PORT || 39301);
const HOST = process.env.NEKO_HOST || '127.0.0.1';
const cfg = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
const UI_TOKEN = process.env.NEKO_TOKEN || cfg.uiToken || '';
// 语音音色预设（edge-tts 可用中文女声；参考 B站 Gemini 娘/哈基米 的软萌元气方向调）
const VOICE_PRESETS = {
  // edge-tts（免费备用）
  a: { engine: 'edge', voice: 'zh-CN-XiaoyiNeural', rate: '+5%', pitch: '+0Hz', label: '清甜少女（edge）' },
  c: { engine: 'edge', voice: 'zh-CN-XiaoyiNeural', rate: '+12%', pitch: '+20Hz', label: '元气偏高（edge）' },
  e: { engine: 'edge', voice: 'zh-CN-XiaoxiaoNeural', rate: '+5%', pitch: '+0Hz', label: '温柔姐姐（edge）' },
  // Gemini Voice Design 定制声线（gemini-3.8-flash-tts + Voice Design；按「极其猫/Gemini 娘」感觉设计）
  'd-sunny': { engine: 'gemini', model: 'gemini-3.8-flash-tts', voice: 'voice_qosfz8m6w6u3', style: 'cheerful, energetic, playful, slightly theatrical and cute', label: '定制 · V2 活泼元气' },
  'd-soft': { engine: 'gemini', model: 'gemini-3.8-flash-tts', voice: 'voice_rn455i5iak0q', style: 'soft, sweet, gentle, playful and slightly coquettish', label: '定制 · V3 软萌温柔' },
  'd-chuni': { engine: 'gemini', model: 'gemini-3.8-flash-tts', voice: 'voice_pmxvx1c5v5fo', style: 'energetic, theatrical, slightly dramatic, playful and cute', label: '定制 · V5 元气中二' },
  'd-tsundere': { engine: 'gemini', model: 'gemini-3.8-flash-tts', voice: 'voice_7hfy3sqtugi1', style: 'cheeky, teasing, slightly proud, playful and cute', label: '定制 · V6 傲娇俏皮' },
  'd-spoiled': { engine: 'gemini', model: 'gemini-3.8-flash-tts', voice: 'voice_5otz1xvzuja2', style: 'soft, sweet, affectionate, playful and slightly clingy', label: '定制 · V7 软萌撒娇' },
  'd-drama': { engine: 'gemini', model: 'gemini-3.8-flash-tts', voice: 'voice_psu9usismn4l', style: 'bright, expressive, theatrical, mischievous and playful', label: '定制 · V8 清亮戏精' },
  // Gemini 官方 TTS 预置音色（gemini-3.1-flash-tts-preview）
  'g-leda': { engine: 'gemini', voice: 'Leda', label: 'Gemini · Leda（元气少女）' },
  'g-aoede': { engine: 'gemini', voice: 'Aoede', label: 'Gemini · Aoede（轻快）' },
  'g-kore': { engine: 'gemini', voice: 'Kore', label: 'Gemini · Kore（坚定）' },
  'g-zephyr': { engine: 'gemini', voice: 'Zephyr', label: 'Gemini · Zephyr（明亮）' },
  'g-sulafat': { engine: 'gemini', voice: 'Sulafat', label: 'Gemini · Sulafat（温暖）' },
  'g-callirrhoe': { engine: 'gemini', voice: 'Callirrhoe', label: 'Gemini · Callirrhoe（随和）' },
  'g-autonoe': { engine: 'gemini', voice: 'Autonoe', label: 'Gemini · Autonoe（活泼）' },
  'g-laomedeia': { engine: 'gemini', voice: 'Laomedeia', label: 'Gemini · Laomedeia（欢快）' },
};



// ── 日志 ─────────────────────────────────────────────
const logRing = [];
function log(...a) {
  const line = new Date().toISOString().slice(0, 19).replace('T', ' ') + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ');
  console.log(line);
  logRing.push(line); if (logRing.length > 300) logRing.shift();
  try { fs.appendFileSync(LOGFILE, line + '\n'); } catch {}
  broadcast({ type: 'log', line });
}

// ── 状态 ─────────────────────────────────────────────
const DEFAULT_STATE = {
  name: '猫', ownerName: '主人', ownerOpenid: cfg.ownerOpenid || '',
  gameMode: false, model: cfg.model || 'gemini-4-hydrogen-medium', groupChimeModel: 'gemini-4-hydrogen-medium', proactiveModel: 'gemini-4-hydrogen-medium',
  voiceMode: 'on_request', voiceName: 'zh-CN-XiaoyiNeural', voiceRate: '+5%', voicePreset: 'a',
  groupProactive: true, groupAutoSpeak: true, groupSpeakMinMin: 60, groupSpeakMaxMin: 150, groupSpeakDailyMax: 2,
  groupSpeakQuietStart: 23, groupSpeakQuietEnd: 8, groupSpeakNext: {}, groupSpeakCounts: {},
  groupNames: {}, ignoreMembers: [], histories: {}, memories: [],
  stats: { messages: 0, replies: 0, inputTokens: 0, outputTokens: 0, lastAgyAt: null, agyErrors: 0, lastBrain: '', lastBrainAt: null },
  quota: { text: '', weeklyRemaining: null, updatedAt: null },
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
};
function loadState() {
  let s = {};
  try { if (fs.existsSync(STATE_FILE)) s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { log('state load err', e.message); }
  const st = { ...DEFAULT_STATE, ...s, stats: { ...DEFAULT_STATE.stats, ...(s.stats || {}) }, quota: { ...DEFAULT_STATE.quota, ...(s.quota || {}) } };
  st.histories ||= {}; st.memories ||= []; st.groupNames ||= {}; st.groupSpeakNext ||= {}; st.groupSpeakCounts ||= {};
  if (!st.ownerOpenid && cfg.ownerOpenid) st.ownerOpenid = cfg.ownerOpenid;
  return st;
}
let state = loadState();
let saveTimer = null;
function saveState(now = false) {
  state.updatedAt = new Date().toISOString();
  const write = () => { try { fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8'); } catch (e) { log('state save err', e.message); } };
  if (now) { clearTimeout(saveTimer); saveTimer = null; write(); return; }
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; write(); }, 800);
}

// ── SSE ──────────────────────────────────────────────
const sseClients = new Set();
function broadcast(evt) {
  const msg = `data: ${JSON.stringify(evt)}\n\n`;
  for (const res of sseClients) { try { res.write(msg); } catch {} }
}

// ── 会话/历史 ────────────────────────────────────────
function convKeyFromC2C(openid) { return openid === state.ownerOpenid ? 'c2c:owner' : 'c2c:' + openid; }
function history(key) { if (!state.histories[key]) state.histories[key] = []; return state.histories[key]; }
function pushHistory(key, role, content, extra = {}) {
  const h = history(key);
  h.push({ role, content, ts: Date.now(), ...extra });
  if (h.length > 120) h.splice(0, h.length - 120);
  saveState();
  broadcast({ type: 'message', conversation: key, message: h[h.length - 1] });
}
function convLabel(key) {
  if (key === 'c2c:owner') return '私聊 · 主人';
  if (key.startsWith('c2c:')) return '私聊 · ' + key.slice(4, 10) + '…';
  if (key.startsWith('group:')) { const id = key.slice(6); return state.groupNames[id] || ('群聊 · ' + id.slice(0, 4) + '…'); }
  return key;
}
function conversationList() {
  const keys = new Set(['c2c:owner']);
  for (const k of Object.keys(state.histories)) keys.add(k);
  for (const g of Object.keys(state.groupNames)) keys.add('group:' + g);
  for (const g of cfg.groups || []) { /* 群号只作白名单，实际会话以 group_openid 为准 */ }
  return [...keys].map(k => {
    const h = state.histories[k] || [];
    const last = h[h.length - 1];
    return { key: k, label: convLabel(k), type: k.startsWith('group:') ? 'group' : 'c2c', count: h.length, lastTs: last?.ts || 0, lastText: last ? (last.role === 'user' ? '主人：' : '猫：') + String(last.content).slice(0, 40) : '' };
  }).sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0));
}

// ── 大脑：优先 Gemini API（AI Studio 免费层，独立于 Antigravity 周额度），失败回退 agy ──
let brainChain = Promise.resolve();
async function geminiTextRaw(prompt, model) {
  const key = geminiKey();
  if (!key) throw new Error('no gemini key');
  const low = /-low|low|extract/i.test(String(model || ''));
  // 免费层各模型限额独立：3.6/3.7/3.8 今天 429 了，3.1-lite / 3.5-lite / 3-flash-preview / flash-lite-latest 可用
  const chain = low
    ? ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview']
    : ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-flash-lite-latest'];
  let lastErr = '';
  for (let pass = 0; pass < 2; pass++) {
    for (const m of chain) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(11000),
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: String(prompt || '') }] }], generationConfig: { temperature: 0.9, maxOutputTokens: 360 } }),
        });
        if (r.status === 429 || r.status === 503) { lastErr = m + ' ' + r.status; continue; }
        const j = await r.json();
        if (r.status !== 200) { lastErr = m + ' http ' + r.status + ' ' + JSON.stringify(j).slice(0, 100); continue; }
        const txt = (j?.candidates?.[0]?.content?.parts || []).filter(p => typeof p.text === 'string').map(p => p.text).join('').trim();
        if (!txt) { lastErr = m + ' empty'; continue; }
        const um = j.usageMetadata || {};
        state.stats.inputTokens += Number(um.promptTokenCount || 0);
        state.stats.outputTokens += Number(um.candidatesTokenCount || 0);
        state.stats.lastBrain = 'api:' + m;
        state.stats.lastBrainAt = new Date().toISOString();
        saveState();
        log('brain api', m, 'ok', (um.promptTokenCount || 0) + '+' + (um.candidatesTokenCount || 0));
        return txt;
      } catch (e) { lastErr = m + ' ' + e.message; }
    }
    if (pass === 0) await sleepMs(1200);
  }
  throw new Error('gemini api failed: ' + lastErr);
}
function geminiText(prompt, model) {
  const p = brainChain.then(() => geminiTextRaw(prompt, model));
  brainChain = p.catch(() => {});
  return p;
}

// ── agy（Antigravity CLI；仅作大脑后备 + /usage 查询）────
let agyChain = Promise.resolve();
function agyRunSpawn(prompt, model, timeoutMs = 60000) {
  const p = agyChain.then(() => new Promise((resolve, reject) => {
    const m = model || state.model || 'gemini-4-hydrogen-medium';
    const child = spawn(AGY, ['-p', prompt, '--output-format', 'json', '--model', m], { cwd: APP, windowsHide: true, env: { ...process.env } });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('agy timeout')); }, timeoutMs);
    child.stdout.on('data', d => out += d.toString());
    child.stderr.on('data', d => err += d.toString());
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out.trim());
        if (j.status === 'SUCCESS' && j.response) {
          const u = j.usage || {};
          state.stats.inputTokens += Number(u.input_tokens || 0);
          state.stats.outputTokens += Number(u.output_tokens || 0);
          state.stats.lastAgyAt = new Date().toISOString();
          saveState();
          resolve(String(j.response).trim());
        } else reject(new Error('agy ' + (j.status || '?') + ' ' + (j.error || out.slice(0, 160))));
      } catch (e) { reject(new Error('agy parse ' + out.slice(0, 160) + ' ' + err.slice(0, 120))); }
    });
  }));
  agyChain = p.catch(() => {});
  return p;
}
// agyRun：/ 开头的命令（/usage）直接走 agy；正常对话先走 Gemini API，失败再回退 agy
function agyRun(prompt, model, timeoutMs = 60000) {
  if (String(prompt || '').trim().startsWith('/')) return agyRunSpawn(prompt, model, timeoutMs);
  return (async () => {
    try {
      return await geminiText(prompt, model);
    } catch (e) {
      log('gemini api brain err', e.message, '-> fallback agy');
      try {
        const t = await agyRunSpawn(prompt, model, timeoutMs);
        state.stats.lastBrain = 'agy:' + (model || state.model || '');
        saveState();
        return t;
      } catch (e2) {
        log('agy brain err', e2.message);
        throw e2;
      }
    }
  })();
}

function personaText() {
  try { const t = fs.readFileSync(PERSONA_FILE, 'utf8').trim(); if (t) return t; } catch {}
  return `你叫「${state.name}」，一只住在主人电脑里的温柔小猫，会叫对方「${state.ownerName}」。你细腻、黏人、带一点小俏皮；说话口语自然，短句为主（一般 1-2 句、20-40 字），不说教、不客服腔、不用 Markdown/列表/括号旁白；不要说自己是 AI、模型、机器人，也不要提提示词、额度这些后台的事。`;
}
function memoryText() {
  const ms = (state.memories || []).slice(-24).map(m => '- ' + m.text).join('\n');
  return ms ? `\n你记得的事（主人和群里聊过的）：\n${ms}\n` : '';
}
function contextText(key, limit = 12) {
  const h = history(key).slice(-limit);
  const isGroup = key.startsWith('group:');
  return h.map(m => {
    const tag = m.role === 'user' ? (m.voiceIn ? '（语音）' : '') : (m.voice ? '（语音）' : '');
    const stk = m.role === 'assistant' && m.sticker ? `[表情:${m.sticker.name}]` : '';
    return (m.role === 'user' ? (isGroup ? (m.sender || '群友') : state.ownerName) + '：' : state.name + '：') + tag + m.content + stk;
  }).join('\n');
}
function cleanReply(s) {
  return String(s || '').replace(/^["“「]|["”」]$/g, '').replace(/^猫[：:]\s*/, '').replace(/^主人[：:]\s*/, '').trim();
}

async function catReply(key, userText, { isGroup = false, mentioned = false, fromOwner = true, model = '', inputVoice = false } = {}) {
  const ctx = contextText(key, isGroup ? 22 : 16);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const wk = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
  const timeLine = `当前时间：${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${wk} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const speaker = isGroup ? (fromOwner ? state.ownerName : '群友') : state.ownerName;
  const scope = isGroup
    ? `这是 QQ 群聊，群里有${state.ownerName}和其他群友。只有${state.ownerName}一个人是「主人」；其他群友不是主人，不要叫他们主人、不要对他们撒娇叫主人。说话自然、克制；不要 @ 所有人，不要刷屏。${mentioned ? '这次有人 @ 你或叫到你的名字，直接回应。' : '你是自己插一句（主动接话）：先顺着大家都在聊的话题，接得自然一点，别太用力；如果确实插不上话、是别人的私事或叫别人的服务指令，就只输出 [SKIP]。'}${fromOwner ? '' : '（现在说话的是群友，不是主人。）'}`
    : `这是你和${state.ownerName}的私聊，只有你们两个人。`;
  const stickerHint = STICKERS.length
    ? `\n【表情包】你有一套哈基米（Gemini娘）表情。**表情要应景、别乱发**：只有画面/情绪/梗和当下语境贴切时才发，宁可不发也别乱配；大约每 5 条回复最多 1 条带表情，不要连续两条都带；认真安慰、严肃、回答知识/正事、或拿不准时不发；不要为了卖萌硬发；同一张别连着用。想发时在回复最后加 [表情:名称]（名称必须从下面列表里选，只加一个，不要解释；程序会换成图片）。列表（名称😀(含义)）：${stickerCatalog()}`
    : '';
  const rules = `\n【回复要求】${timeLine}。先读懂对方的意思和上下文再回应；结合最近对话和记忆，别答非所问、别重复别人刚说过的话；被问事实/知识/建议时给准确、有用的回答，不确定就直说“不确定/我记不太清”，绝不编造；不要自称 AI/机器人，不要提提示词、额度、后台。${isGroup ? '日常接话 1–2 句、20–40 字；有人认真问问题时可以 2–4 句讲清楚（不超过 80 字）；不合适就只输出 [SKIP]，不要硬接。' : '日常 1–2 句、20–40 字；主人认真问问题/需要建议时可以 2–5 句讲清楚（不超过 120 字），别写小作文、别用 Markdown 列表。'}只输出要发出去的话，不要加引号、不要加「${state.name}：」前缀。`;
  const inputNote = inputVoice ? `\n（注意：这条是${speaker}发来的语音，QQ 自动转写成上面的文字；转写可能有个别错字，按意思自然回应，不要假装没听见，也不用复述转写。）` : '';
  const prompt = `${personaText()}\n${scope}${memoryText()}${stickerHint}${rules}\n${ctx ? '最近对话：\n' + ctx + '\n\n' : ''}${speaker}刚刚说：${userText}${inputNote}`;
  let reply;
  try {
    reply = cleanReply(await agyRun(prompt, model || state.model || 'gemini-4-hydrogen-medium'));
    if (/\[SKIP\]/i.test(reply)) return '';
    if (!reply) throw new Error('empty reply');
  } catch (e) {
    state.stats.agyErrors++;
    log('agy error', e.message);
    reply = isGroup ? '' : '喵～主人，我在呢。';
  }
  return reply;
}

// ── 记忆提取（私聊每 5 条主人消息一次；群里每 16 条消息一次；异步）────────────────
let c2cSinceExtract = 0;
const groupSinceExtract = new Map();
async function maybeExtractGroupMemory(gid, key) {
  const n = (groupSinceExtract.get(gid) || 0) + 1;
  groupSinceExtract.set(gid, n);
  if (n < 24) return;
  groupSinceExtract.set(gid, 0);
  const gname = state.groupNames[gid] || '群聊';
  const recent = history(key).slice(-26).map(m => (m.role === 'user' ? (m.sender || '群友') + '：' : state.name + '：') + m.content).join('\n');
  if (!recent) return;
  try {
    const p = `下面是 QQ 群「${gname}」最近的聊天（有你、主人和群友）。请提取以后在这个群里聊天值得记住的长期信息：群友常用称呼/昵称、大家的喜好、群里常聊的梗或约定、重要事件、主人在群里提过的事等。最多 3 条，每条一句短句（20字内），只输出 JSON 数组；没有就输出 []；不要记手机号/住址/密码等隐私。\n\n${recent}`;
    const raw = await agyRun(p, 'gemini-4-hydrogen-low', 45000);
    const m = raw.match(/\[[\s\S]*\]/);
    if (!m) return;
    const arr = JSON.parse(m[0]);
    if (!Array.isArray(arr)) return;
    let added = 0;
    for (const x of arr) {
      const text = String(x || '').trim();
      if (!text || text.length > 60) continue;
      if (state.memories.some(y => y.text === text || y.text.includes(text) || text.includes(y.text))) continue;
      state.memories.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, ts: Date.now(), scope: 'group', gid });
      added++;
    }
    if (added) { if (state.memories.length > 100) state.memories.splice(0, state.memories.length - 100); saveState(); broadcast({ type: 'memory', memories: state.memories }); log('group memory +' + added, gname); }
  } catch (e) { log('group memory err', e.message); }
}
async function maybeExtractMemory() {
  c2cSinceExtract++;
  if (c2cSinceExtract < 7) return;
  c2cSinceExtract = 0;
  const recent = history('c2c:owner').slice(-14).map(m => (m.role === 'user' ? state.ownerName + '：' : state.name + '：') + m.content).join('\n');
  try {
    const p = `下面是你（${state.name}）和${state.ownerName}最近的聊天。请提取关于${state.ownerName}的、以后聊天值得记住的长期信息（喜好、习惯、作息、在玩的游戏、重要的人或事、心情状态等）。最多 3 条，每条一句短句（20字内），只输出 JSON 数组，例如 ["主人喜欢喝冰美式","主人最近在玩原神"]；没有值得记的就输出 []。\n\n${recent}`;
    const raw = await agyRun(p, 'gemini-4-hydrogen-low', 45000);
    const m = raw.match(/\[[\s\S]*\]/);
    if (!m) return;
    const arr = JSON.parse(m[0]);
    if (!Array.isArray(arr)) return;
    let added = 0;
    for (const x of arr) {
      const text = String(x || '').trim();
      if (!text || text.length > 60) continue;
      if (state.memories.some(y => y.text === text || y.text.includes(text) || text.includes(y.text))) continue;
      state.memories.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, ts: Date.now() });
      added++;
    }
    if (added) { if (state.memories.length > 80) state.memories.splice(0, state.memories.length - 80); saveState(); broadcast({ type: 'memory', memories: state.memories }); log('memory +' + added); }
  } catch (e) { log('memory extract err', e.message); }
}

// ── QQ 机器人 ────────────────────────────────────────
let token = '', tokenAt = 0, ws = null, hbTimer = null, reconnectTimer = null, wsState = 'offline';
let botOpenid = '', groupBotOpenid = '';
function setWsState(s) { wsState = s; broadcast({ type: 'status', status: statusPayload() }); }

async function getToken(force = false) {
  if (!force && token && Date.now() - tokenAt < 1000 * 60 * 90) return token;
  const r = await fetch('https://api.bot.qq.com/app/getAppAccessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'neko-cat/0.2 (Node/' + process.versions.node + '; win32)' },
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
  const text = await r.text();
  return { status: r.status, text };
}
const seqMap = new Map();
function nextSeq(msgId) { const n = (seqMap.get(msgId) || 0) + 1; seqMap.set(msgId, n); if (seqMap.size > 800) seqMap.clear(); return n; }
async function sendC2C(openid, content, msgId) {
  const body = { content, msg_type: 0 };
  if (msgId) { body.msg_id = msgId; body.msg_seq = nextSeq(msgId); }
  const r = await api('POST', `https://api.bot.qq.com/v2/users/${openid}/messages`, body);
  log('sendC2C', openid.slice(0, 10), r.status, r.status === 200 ? 'ok' : r.text.slice(0, 180));
  return r;
}
async function sendGroup(groupOpenid, content, msgId) {
  const body = { content, msg_type: 0 };
  if (msgId) { body.msg_id = msgId; body.msg_seq = nextSeq(msgId); }
  const r = await api('POST', `https://api.bot.qq.com/v2/groups/${groupOpenid}/messages`, body);
  log('sendGroup', groupOpenid.slice(0, 10), r.status, r.status === 200 ? 'ok' : r.text.slice(0, 180));
  return r;
}

// ── 表情包（哈基米/Gemini娘 · agy-meme 素材；暗号选图，0 图片 token）────────
const STICKER_DIR = path.join(DATA, 'stickers');
let STICKERS = [];
try { STICKERS = JSON.parse(fs.readFileSync(path.join(STICKER_DIR, 'stickers_index.json'), 'utf8')).filter(s => s && s.name && s.filename); } catch {}
const stickerByName = new Map(STICKERS.map(s => [s.name, s]));
function findSticker(key) {
  key = String(key || '').trim();
  if (!key) return null;
  return stickerByName.get(key) || STICKERS.find(s => s.emoji === key || s.name.includes(key) || key.includes(s.name)) || null;
}
function stickerCatalog() {
  return STICKERS.map(s => `${s.name}${s.emoji || ''}(${String(s.keywords || '').split(/[、,，]/)[0]})`).join('；');
}
function parseStickerMarkers(text) {
  let out = String(text || '');
  let picked = null;
  out = out.replace(/\[表情[:：]\s*([^\]]+?)\s*\]/g, (m, k) => { const s = findSticker(k); if (s && !picked) { picked = s; } return ''; });
  out = out.replace(/\s{2,}/g, ' ').trim();
  return { text: out, sticker: picked };
}
function stickerInboundNote(content) {
  let hit = null;
  const re = /[:：]([^:：\s]{2,8})[:：]/g; let m;
  while ((m = re.exec(content))) { const s = findSticker(m[1]); if (s) hit = s; }
  return hit ? (content + `（发来表情「${hit.name}」：${hit.keywords}）`) : content;
}
function hasImageInbound(d) {
  const atts = Array.isArray(d.attachments) ? d.attachments : [];
  return atts.some(a => /image|emoji|sticker|picture/i.test(String(a.content_type || a.type || '')));
}
async function uploadImage(scope, id, file) {
  const b64 = fs.readFileSync(file).toString('base64');
  const url = scope === 'group' ? `https://api.bot.qq.com/v2/groups/${id}/files` : `https://api.bot.qq.com/v2/users/${id}/files`;
  const r = await api('POST', url, { file_type: 1, srv_send_msg: false, file_data: b64 });
  if (r.status !== 200) throw new Error('sticker upload ' + r.status + ' ' + r.text.slice(0, 160));
  let j; try { j = JSON.parse(r.text); } catch { throw new Error('sticker upload bad json'); }
  if (!j.file_info) throw new Error('sticker upload no file_info ' + r.text.slice(0, 120));
  return j.file_info;
}
async function sendStickerC2C(openid, st, msgId) {
  const info = await uploadImage('user', openid, path.join(STICKER_DIR, st.filename));
  const body = { msg_type: 7, media: { file_info: info } };
  if (msgId) { body.msg_id = msgId; body.msg_seq = nextSeq(msgId); }
  const r = await api('POST', `https://api.bot.qq.com/v2/users/${openid}/messages`, body);
  log('sendStickerC2C', st.name, openid.slice(0, 10), r.status, r.status === 200 ? 'ok' : r.text.slice(0, 160));
  return r;
}
async function sendStickerGroup(gid, st, msgId) {
  const info = await uploadImage('group', gid, path.join(STICKER_DIR, st.filename));
  const body = { msg_type: 7, media: { file_info: info } };
  if (msgId) { body.msg_id = msgId; body.msg_seq = nextSeq(msgId); }
  const r = await api('POST', `https://api.bot.qq.com/v2/groups/${gid}/messages`, body);
  log('sendStickerGroup', st.name, gid.slice(0, 10), r.status, r.status === 200 ? 'ok' : r.text.slice(0, 160));
  return r;
}
function stickerPayload(s) { return s ? { name: s.name, file: s.filename, emoji: s.emoji || '', category: s.category || '' } : null; }
// 表情节制：应景才发、别乱发、别连着发
const lastStickerAt = new Map();
function explicitStickerAsk(text) { return /表情|表情包|斗图|发张图|来张图|发个图|发个表情/.test(String(text || '')); }
function seriousContext(text) { return /难过|伤心|想哭|哭了|好累|压力|焦虑|崩溃|生病|发烧|医院|分手|失恋|吵架|烦死|讨厌|绝望|去世|离开|抑郁|难受|不舒服|头疼|肚子疼/.test(String(text || '')); }
function stickerAllowed(key, text) {
  if (explicitStickerAsk(text)) return true;
  if (seriousContext(text)) return false;
  const last = lastStickerAt.get(key) || 0;
  const gap = key.startsWith('group:') ? 300000 : 150000;
  return Date.now() - last >= gap;
}

// ── 看图（QQ 图片/表情 → 下载 → Gemini 视觉描述 → 交给猫）────────────
const IMAGES_DIR = path.join(DATA, 'images');
try { fs.mkdirSync(IMAGES_DIR, { recursive: true }); } catch {}
function pickImageAttachment(d) {
  const atts = Array.isArray(d.attachments) ? d.attachments : [];
  return atts.find(a => /^image\//i.test(String(a.content_type || '')) || /image|emoji|sticker|picture/i.test(String(a.content_type || a.type || ''))) || null;
}
function safeImageUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return false;
    const h = x.hostname.toLowerCase();
    return /(^|\.)(qq\.com|qq\.com\.cn|qpic\.cn|ugcimg\.cn|gtimg\.cn|qlogo\.cn)$/.test(h);
  } catch { return false; }
}
async function describeInboundImage(d) {
  const att = pickImageAttachment(d);
  if (!att) return { desc: '', path: '' };
  log('image atts', JSON.stringify((d.attachments || []).map(a => ({ ct: a.content_type || a.type, hasUrl: !!a.url, host: (() => { try { return new URL(a.url).hostname; } catch { return ''; } })() }))).slice(0, 240));
  if (!att.url) return { desc: '', path: '' };
  if (!safeImageUrl(att.url)) { log('image url blocked', String(att.url).slice(0, 80)); return { desc: '', path: '' }; }
  const r = await fetch(att.url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('image http ' + r.status);
  const ct = String(r.headers.get('content-type') || att.content_type || 'image/png').split(';')[0].trim();
  if (!/^image\//.test(ct)) throw new Error('not image ' + ct);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > 12 * 1024 * 1024) throw new Error('image size ' + buf.length);
  const rawExt = /png/.test(ct) ? 'png' : /gif/.test(ct) ? 'gif' : /webp/.test(ct) ? 'webp' : 'jpg';
  const base = 'img-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  const rawPath = path.join(IMAGES_DIR, base + '.' + rawExt);
  fs.writeFileSync(rawPath, buf);
  let sendPath = rawPath, sendMime = ct;
  try {
    const jpg = path.join(IMAGES_DIR, base + '.jpg');
    spawnSync('ffmpeg', ['-y', '-i', rawPath, '-vf', "scale='min(768,iw)':'min(768,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', jpg], { encoding: 'utf8' });
    if (fs.existsSync(jpg) && fs.statSync(jpg).size > 500) { sendPath = jpg; sendMime = 'image/jpeg'; }
  } catch {}
  const b64 = fs.readFileSync(sendPath).toString('base64');
  const prompt = '你是猫的眼睛，帮猫看懂主人/群友发来的图片。用中文 1-2 句（最多 60 字）自然描述：如果是表情包/梗图，说清画面、角色表情和表达的情绪/梗；如果是截图/照片，概括主要内容和关键文字。只说你真实看到的，不要编造；画面模糊/看不清就直说。';
  const key = geminiKey();
  if (!key) throw new Error('no gemini key');
  let desc = '', lastErr = '';
  for (const model of ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-flash-lite-latest']) {
    try {
      const vr = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000), body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: sendMime, data: b64 } }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 200 } }) });
      if (vr.status === 429) { lastErr = '429'; await sleepMs(1500); continue; }
      const j = await vr.json();
      if (vr.status !== 200) { lastErr = 'http ' + vr.status + ' ' + JSON.stringify(j).slice(0, 100); continue; }
      desc = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
      if (desc) break;
    } catch (e) { lastErr = e.message; }
  }
  if (!desc) throw new Error('vision failed: ' + lastErr);
  desc = desc.replace(/\s+/g, ' ').slice(0, 160);
  log('image seen', base, ':', desc);
  return { desc, path: sendPath };
}

// ── 语音（edge-tts → QQ 语音条）──────────────────────
const TTS_DIR = path.join(DATA, 'tts');
try { fs.mkdirSync(TTS_DIR, { recursive: true }); } catch {}
function explicitNoVoice(text) {
  const t = String(text || '');
  if (/(不用|不要|不想|别|甭|不需要|别再|别在|不许|禁止|停止|取消|拒绝).{0,6}(发|说|回|用|来)?\s*(语音|声音)/.test(t)) return true;
  if (/(文字|打字|用字|回字).{0,6}(就行|就好|吧|回|说|可以|好了)/.test(t)) return true;
  if (/(让你发|叫你说|要你发|需要你发|让你说).{0,4}(再|才|的时候)/.test(t)) return true;
  if (/(不是|这不).{0,6}(语音|声音)/.test(t)) return true;
  if (/(怎么|为什么|为啥|咋).{0,10}(语音|声音)/.test(t)) return true;
  if (/(发|回|用|说|录).{0,4}(语音|声音).{0,4}(了?吗|了?么|没有?|了吗)[?？]?/.test(t)) return true;
  if (/(关掉|关闭|关了|停掉).{0,4}(语音|声音)/.test(t)) return true;
  return false;
}
function wantsVoice(text) {
  const t = String(text || '');
  if (explicitNoVoice(t)) return false;
  // 明确要发语音：发/来/回/说/用/整/录 + 语音/声音
  if (/(发|来|回|说|用|整|录|给).{0,5}(一?段?|一条|一个|条|段)?\s*(语音|声音)/.test(t)) return true;
  if (/(语音|声音).{0,3}(回我|回|说|讲|来|发)/.test(t) && !/不|别|没|吗|？|\?/.test(t)) return true;
  if (/(听听|想听|要听|让我听).{0,6}(声音|语音)/.test(t)) return true;
  if (/(用|换成|改用|切换成).{0,2}(语音|声音|说话)/.test(t)) return true;
  return false;
}
function edgeTtsBin() { return process.env.EDGE_TTS_BIN || 'edge-tts'; }
function geminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  try { return fs.readFileSync(path.join(DATA, 'gemini-key.txt'), 'utf8').trim(); } catch { return ''; }
}
let geminiTtsLast = 0;
const sleepMs = (ms) => new Promise(r => setTimeout(r, ms));
async function geminiTtsGenerate(text, out, vp) {
  const key = geminiKey();
  if (!key) throw new Error('no gemini key');
  const wait = Math.max(0, 1500 - (Date.now() - geminiTtsLast));
  if (wait) await sleepMs(wait);
  geminiTtsLast = Date.now();
  const t = String(text).slice(0, 300);
  const writePcm = (b64) => {
    const raw = out + '.pcm';
    fs.writeFileSync(raw, Buffer.from(b64, 'base64'));
    spawnSync('ffmpeg', ['-y', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', raw, '-codec:a', 'libmp3lame', '-b:a', '64k', out], { encoding: 'utf8' });
    try { fs.unlinkSync(raw); } catch {}
    return fs.existsSync(out) && fs.statSync(out).size > 1000;
  };
  // 定制声线（Voice Design 的 voice_... ID）：先 generateContent（实测更稳），Interactions 兜底
  if (vp.voice && String(vp.voice).startsWith('voice_')) {
    let lastErr = '';
    for (const model of ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: t }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: vp.voice } } } }) });
        const j = await r.json();
        if (r.status === 429) { lastErr = '429'; await sleepMs(1500); continue; }
        const b64 = j?.candidates?.[0]?.content?.parts?.find(p => p?.inlineData?.data)?.inlineData?.data;
        if (b64 && writePcm(b64)) return out;
        lastErr = 'http ' + r.status + ' ' + JSON.stringify(j).slice(0, 140);
      } catch (e) { lastErr = e.message; }
    }
    // Interactions API 兜底（支持 style 语气标注，但更容易触发 429）
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ model: vp.model || 'gemini-3.8-flash-tts', input: [{ type: 'user_input', content: [{ type: 'text', text: t, annotations: [{ type: 'speech_metadata', style: vp.style || 'playful, cute, energetic and warm' }] }] }], response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: vp.voice }] } }),
      });
      const j = await r.json();
      if (r.status === 200) {
        let buf = null;
        const scan = (o) => { if (!o || typeof o !== 'object') return; if (o.type === 'audio' && o.data) buf = Buffer.from(o.data, 'base64'); for (const v of Object.values(o)) scan(v); };
        scan(j);
        if (buf && buf.length > 1000) {
          const raw = out + '.wav'; fs.writeFileSync(raw, buf);
          spawnSync('ffmpeg', ['-y', '-i', raw, '-codec:a', 'libmp3lame', '-b:a', '64k', out], { encoding: 'utf8' });
          try { fs.unlinkSync(raw); } catch {}
          if (fs.existsSync(out) && fs.statSync(out).size > 1000) return out;
        }
      }
      log('custom voice interactions err', r.status, JSON.stringify(j).slice(0, 120));
    } catch (e) { log('custom voice interactions err', e.message); }
    throw new Error('custom voice failed: ' + lastErr);
  }
  // 预置音色（Leda 等）
  const models = [vp.model || process.env.GEMINI_TTS_MODEL || 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
  const prompt = `用软萌、元气、带一点撒娇的猫娘语气，自然地说：${t}`;
  let lastErr = '';
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: vp.voice } } } } }),
        });
        if (r.status === 429) { lastErr = '429 rate limit'; await sleepMs(2500); continue; }
        const j = await r.json();
        if (r.status !== 200) { lastErr = 'http ' + r.status + ' ' + JSON.stringify(j).slice(0, 140); break; }
        const b64 = j?.candidates?.[0]?.content?.parts?.find(p => p?.inlineData?.data)?.inlineData?.data;
        if (!b64) { lastErr = 'no audio'; break; }
        if (writePcm(b64)) return out;
        lastErr = 'ffmpeg fail';
      } catch (e) { lastErr = e.message; }
    }
  }
  throw new Error('gemini tts failed: ' + lastErr);
}
function edgeTtsGenerate(text, out, vp) {
  return new Promise((resolve, reject) => {
    const args = ['--voice', vp.voice, '--text', String(text).slice(0, 300), '--write-media', out, '--rate=' + vp.rate, '--pitch=' + vp.pitch];
    const child = spawn(edgeTtsBin(), args, { cwd: APP, windowsHide: true, env: { ...process.env } });
    let err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('tts timeout')); }, 30000);
    child.stderr.on('data', d => err += d.toString());
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        if (code === 0 && fs.existsSync(out) && fs.statSync(out).size > 1000) resolve(out);
        else reject(new Error('tts failed code=' + code + ' ' + err.slice(0, 120)));
      } catch (e) { reject(e); }
    });
  });
}
async function ttsGenerate(text) {
  const out = path.join(TTS_DIR, 'v-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '.mp3');
  const vp = VOICE_PRESETS[state.voicePreset] || VOICE_PRESETS.a;
  if (vp.engine === 'gemini') {
    try {
      await geminiTtsGenerate(text, out, vp);
      log('tts gemini', state.voicePreset, vp.voice, 'ok');
      return out;
    } catch (e) {
      log('gemini tts err', e.message, '-> fallback');
      // 定制声线（3.8 免费层 10 次/天）失败时，先回退 Gemini 3.1 预置 Leda，再不行才 edge
      if (vp.voice && String(vp.voice).startsWith('voice_')) {
        try {
          await geminiTtsGenerate(text, out, { engine: 'gemini', voice: 'Leda' });
          log('tts fallback gemini-3.1 Leda ok');
          return out;
        } catch (e2) { log('fallback gemini err', e2.message, '-> edge'); }
      }
    }
  }
  const evp = vp.engine === 'gemini' ? VOICE_PRESETS.c : vp;
  await edgeTtsGenerate(text, out, evp);
  return out;
}
async function uploadVoice(scope, id, file) {
  const b64 = fs.readFileSync(file).toString('base64');
  const url = scope === 'group' ? `https://api.bot.qq.com/v2/groups/${id}/files` : `https://api.bot.qq.com/v2/users/${id}/files`;
  const r = await api('POST', url, { file_type: 3, srv_send_msg: false, file_data: b64 });
  if (r.status !== 200) throw new Error('voice upload ' + r.status + ' ' + r.text.slice(0, 160));
  let j; try { j = JSON.parse(r.text); } catch { throw new Error('voice upload bad json'); }
  if (!j.file_info) throw new Error('voice upload no file_info ' + r.text.slice(0, 120));
  return j.file_info;
}
async function sendVoiceC2C(openid, file, msgId) {
  const info = await uploadVoice('user', openid, file);
  const body = { msg_type: 7, media: { file_info: info } };
  if (msgId) { body.msg_id = msgId; body.msg_seq = nextSeq(msgId); }
  const r = await api('POST', `https://api.bot.qq.com/v2/users/${openid}/messages`, body);
  log('sendVoiceC2C', openid.slice(0, 10), r.status, r.status === 200 ? 'ok' : r.text.slice(0, 180));
  return r;
}
async function sendVoiceGroup(gid, file, msgId) {
  const info = await uploadVoice('group', gid, file);
  const body = { msg_type: 7, media: { file_info: info } };
  if (msgId) { body.msg_id = msgId; body.msg_seq = nextSeq(msgId); }
  const r = await api('POST', `https://api.bot.qq.com/v2/groups/${gid}/messages`, body);
  log('sendVoiceGroup', gid.slice(0, 10), r.status, r.status === 200 ? 'ok' : r.text.slice(0, 180));
  return r;
}
function cleanTts() {
  try { for (const f of fs.readdirSync(TTS_DIR)) { const p = path.join(TTS_DIR, f); if (Date.now() - fs.statSync(p).mtimeMs > 24 * 3600_000) fs.unlinkSync(p); } } catch {}
}
function voiceInboundText(d) {
  const asr = d.asr_refer_text || (Array.isArray(d.attachments) ? d.attachments.map(a => a.asr_refer_text || a.asr_text || '').filter(Boolean).join(' ') : '');
  const atts = Array.isArray(d.attachments) ? d.attachments : [];
  const hasVoice = atts.some(a => /voice|audio|record/i.test(String(a.content_type || a.type || ''))) || !!(d.voice && d.voice.url) || !!(d.audio && d.audio.url);
  return { asr: String(asr || '').trim(), hasVoice, atts };
}

// 群聊接话节流
const groupLastReply = new Map();
const groupRecent = new Map();
const groupLastProactive = new Map();
const groupLastChimeSpeaker = new Map();
function groupCanChime(gid, content, mentioned, { raw = '', fromOwner = false, member = '' } = {}) {
  if (mentioned) return true;
  if (!state.groupProactive) return false;
  const now = Date.now();
  const txt = String(content || '');
  const rw = String(raw || '');
  // 叫别人的消息（尤其 @其他角色）不抢答；@猫 已在上面 mentioned 放行
  const hasMention = /<@!?[0-9A-Za-z]+>/.test(rw);
  const mentionsIgnored = (state.ignoreMembers || []).some(id => rw.includes(id));
  if (mentionsIgnored) return false;
  if (hasMention && !(state.name && rw.includes(state.name))) {
    if (Math.random() > 0.2) return false;
  }
  // 纯表情/卡片/图片消息少接一点，但不是完全不接
  if (/^<face|^\[卡片消息\]|^（.*发来一张图片/.test(txt) && Math.random() > 0.45) return false;
  if (txt.length < 2 && Math.random() > 0.2) return false;
  // 主动冒泡后 120 秒内不马上接话；平时最快 40 秒一条，10 分钟最多 5 条
  const lastPro = groupLastProactive.get(gid) || 0;
  if (now - lastPro < 120_000) return false;
  const last = groupLastReply.get(gid) || 0;
  if (now - last < 40_000) return false;
  const arr = (groupRecent.get(gid) || []).filter(t => now - t < 10 * 60_000);
  if (arr.length >= 5) return false;
  if (state.name && txt.includes(state.name)) return true;
  // 同一个人的连续消息不逐条回：60 秒内同一人最多接一次（主人除外）
  const sp = groupLastChimeSpeaker.get(gid) || { id: '', at: 0 };
  if (!fromOwner && sp.id && sp.id === member && now - sp.at < 60_000) return false;
  if (fromOwner) return Math.random() < 0.6;
  if (/[?？]|怎么|为什么|有没有|是不是|谁|哪|咋|如何|能不能|可以吗|求助|怎么办/.test(txt)) return Math.random() < 0.55;
  if (/哈哈|笑死|好累|好困|晚安|早安|吃了|吃饭|午饭|晚饭|游戏|难受|开心|无聊|考试|作业|宿舍|运势|塔罗|可爱|宝宝|猫/.test(txt)) return Math.random() < 0.45;
  return Math.random() < 0.22;
}

// ── 群里主动冒泡（主动消息：不用等别人说话，自己找话头）────────────────
let groupSpeakBusy = false;
let groupSpeakTimer = null;
function localDateKey() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function inQuietHours() {
  const h = new Date().getHours();
  const s = Number(state.groupSpeakQuietStart ?? 23), e = Number(state.groupSpeakQuietEnd ?? 8);
  return s > e ? (h >= s || h < e) : (h >= s && h < e);
}
function randomBetween(a, b) { return Math.round(Number(a) + Math.random() * Math.max(0, Number(b) - Number(a))); }
async function proactiveGroupSpeak(gid) {
  if (state.gameMode) return { ok: false, error: 'gameMode' };
  const key = 'group:' + gid;
  const recent = history(key).slice(-14).map(m => (m.role === 'user' ? (m.sender || '群友') + '：' : state.name + '：') + m.content).join('\n');
  const now = new Date();
  const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const prompt = `${personaText()}\n这是 QQ 群聊。现在没有人 @ 你，你想自己主动冒个泡、开个话头（像猫突然想找大家聊两句）。结合当前时间（${hhmm}）和下面最近的群聊，自然地说一句短话（1-2 句、20-40 字）；不要 @ 所有人，不要问“在吗”这类空话，不要复述别人，不要刷屏；群里有主人也有群友，只有主人才叫主人；不要提自己是 AI，不要提其他角色、不要比较。这次只发文字，不要带表情；自然就好。\n${recent ? '最近群聊：\n' + recent + '\n\n' : '群里最近很安静，没什么新消息。\n'}只输出要发到群里的那句话：`;
  let raw;
  try { raw = cleanReply(await agyRun(prompt, state.proactiveModel || 'gemini-4-hydrogen-medium')); } catch (e) { log('group proactive agy err', e.message); return { ok: false, error: 'agy: ' + e.message }; }
  if (!raw) return { ok: false, error: 'empty' };
  const pr = parseStickerMarkers(raw);
  const text = pr.text; let st = pr.sticker;
  if (st) { log('proactive sticker skipped (text only)'); st = null; }
  if (!text && !st) return { ok: false, error: 'empty' };
  if (text) {
    const r = await sendGroup(gid, text);
    if (r.status !== 200) return { ok: false, error: 'send ' + r.status, detail: r.text.slice(0, 160) };
  }
  let sentSt = null;
  if (st) { try { const r = await sendStickerGroup(gid, st); if (r.status === 200) sentSt = st; } catch (e) { log('group proactive sticker err', e.message); } }
  pushHistory(key, 'assistant', text || '', { via: 'qq', proactive: true, ...(sentSt ? { sticker: stickerPayload(sentSt) } : {}) });
  state.stats.replies++; saveState();
  groupLastReply.set(gid, Date.now());
  groupLastProactive.set(gid, Date.now());
  const arr = groupRecent.get(gid) || []; arr.push(Date.now()); groupRecent.set(gid, arr);
  log('group proactive sent', state.groupNames[gid] || gid.slice(0, 8), ':', text || '', st ? ('[表情:' + st.name + ']') : '');
  return { ok: true, text, sticker: st ? st.name : null };
}
function markGroupSpoke(gid) {
  const today = localDateKey();
  const counts = state.groupSpeakCounts[today] || {};
  state.groupSpeakCounts = { [today]: { ...counts, [gid]: (Number(counts[gid]) || 0) + 1 } };
  state.groupSpeakNext[gid] = Date.now() + randomBetween(state.groupSpeakMinMin || 40, state.groupSpeakMaxMin || 120) * 60000;
  saveState(true);
}
async function groupSpeakTick() {
  if (!state.groupAutoSpeak || state.gameMode || groupSpeakBusy) return;
  if (inQuietHours()) return;
  const gids = Object.keys(state.groupNames || {});
  if (!gids.length) return;
  const today = localDateKey();
  const counts = state.groupSpeakCounts[today] || {};
  const now = Date.now();
  for (const gid of gids) {
    if ((counts[gid] || 0) >= (Number(state.groupSpeakDailyMax) || 3)) continue;
    if (!state.groupSpeakNext[gid]) { state.groupSpeakNext[gid] = now + randomBetween(3, 8) * 60000; continue; }
    if (now < state.groupSpeakNext[gid]) continue;
    groupSpeakBusy = true;
    try {
      const r = await proactiveGroupSpeak(gid);
      if (r.ok) markGroupSpoke(gid);
      else { log('group proactive failed', gid.slice(0, 8), r.error || ''); state.groupSpeakNext[gid] = now + 15 * 60000; saveState(true); }
    } finally { groupSpeakBusy = false; }
    return;
  }
}
function startGroupSpeakScheduler() {
  if (groupSpeakTimer) return;
  let dirty = false;
  for (const gid of Object.keys(state.groupNames || {})) {
    if (!state.groupSpeakNext[gid]) { state.groupSpeakNext[gid] = Date.now() + randomBetween(3, 8) * 60000; dirty = true; }
  }
  if (dirty) saveState(true);
  groupSpeakTimer = setInterval(groupSpeakTick, 30000);
  log('group auto-speak scheduler', state.groupAutoSpeak ? 'ON' : 'OFF', Object.keys(state.groupNames || {}).length + ' groups');
}

async function handleEvent(t, d) {
  if (d && d.bot_openid) groupBotOpenid = d.bot_openid;
  if (t === 'READY') { botOpenid = d.user?.id || botOpenid; log('READY bot:', d.user?.username); setWsState('online'); return; }
  if (t === 'C2C_MESSAGE_CREATE') {
    const openid = d.author?.user_openid || d.author?.id;
    let content = String(d.content || '').trim();
    const vin = voiceInboundText(d);
    if (vin.hasVoice || vin.asr) log('voice in (c2c):', JSON.stringify({ asr: vin.asr, atts: vin.atts.map(a => ({ ct: a.content_type || a.type, url: !!a.url, asr: a.asr_refer_text })) }).slice(0, 320));
    if (!openid) return;
    if (openid !== state.ownerOpenid) { log('C2C from non-owner ignored', openid, content.slice(0, 40)); return; }
    let imageInfo = { desc: '', path: '' };
    if (hasImageInbound(d)) { try { imageInfo = await describeInboundImage(d); } catch (e) { log('vision err (c2c)', e.message); } }
    if (!content && vin.asr) content = vin.asr;
    if (!content && vin.hasVoice) content = '（主人发了一条语音，但猫没听清内容）';
    if (!content && hasImageInbound(d)) content = imageInfo.desc ? `（主人发来一张图片：${imageInfo.desc}）` : '（主人发来一张图片/表情）';
    else if (imageInfo.desc && content) content += `（附带图片：${imageInfo.desc}）`;
    if (!content) return;
    content = stickerInboundNote(content);
    log('C2C from', state.ownerName + ':', content);
    const key = 'c2c:owner';
    pushHistory(key, 'user', content, { from: 'qq', ...(vin.hasVoice ? { voiceIn: true } : {}), ...(imageInfo.path ? { image: '/images/' + path.basename(imageInfo.path) } : {}) });
    state.stats.messages++; saveState();
    const noVoice = explicitNoVoice(content);
    if (noVoice && state.voiceMode === 'always') { state.voiceMode = 'on_request'; saveState(true); log('voiceMode -> on_request (主人说文字/别再发语音)'); }
    const rawReply = await catReply(key, content, { inputVoice: !!(vin.hasVoice || vin.asr) });
    if (!rawReply) return;
    const pr = parseStickerMarkers(rawReply);
    const text = pr.text; let st = pr.sticker;
    if (st && !stickerAllowed(key, content)) { log('sticker skipped (c2c: 不贴切/刚发过/安慰中)'); st = null; }
    if (!text && !st) return;
    const useVoice = !!text && !noVoice && (state.voiceMode === 'always' || (state.voiceMode === 'on_request' && wantsVoice(content)));
    let sentVoice = false;
    if (useVoice) {
      try { const f = await ttsGenerate(text); await sendVoiceC2C(openid, f, d.id); sentVoice = true; cleanTts(); } catch (e) { log('voice send err', e.message); }
    }
    if (!sentVoice && text) await sendC2C(openid, text, d.id);
    let sentSticker = null;
    if (st) {
      try { const r = await sendStickerC2C(openid, st, d.id); if (r.status === 200) { sentSticker = st; lastStickerAt.set(key, Date.now()); } } catch (e) { log('sticker send err', e.message); }
    }
    pushHistory(key, 'assistant', text || '', { via: 'qq', ...(sentVoice ? { voice: true } : {}), ...(sentSticker ? { sticker: stickerPayload(sentSticker) } : {}) });
    state.stats.replies++; saveState();
    maybeExtractMemory().catch(() => {});
    return;
  }
  if (t === 'GROUP_AT_MESSAGE_CREATE' || t === 'GROUP_MESSAGE_CREATE') {
    const gid = d.group_openid;
    const member = d.author?.member_openid || '';
    const raw = String(d.content || '');
    let content = raw.replace(/<@!?\d+>/g, '').trim();
    const vin = voiceInboundText(d);
    if (vin.hasVoice || vin.asr) log('voice in (group):', JSON.stringify({ asr: vin.asr, atts: vin.atts.map(a => ({ ct: a.content_type || a.type, url: !!a.url, asr: a.asr_refer_text })) }).slice(0, 320));
    if (!gid) return;
    const ignoreList = state.ignoreMembers || [];
    if (member && (member === botOpenid || (groupBotOpenid && member === groupBotOpenid) || ignoreList.includes(member))) {
      log('ignore member', member.slice(0, 10), '(bot/黑名单，不接话)');
      return;
    }
    let imageInfo = { desc: '', path: '' };
    if (hasImageInbound(d)) { try { imageInfo = await describeInboundImage(d); } catch (e) { log('vision err (group)', e.message); } }
    const who = member === state.ownerOpenid ? state.ownerName : '群友';
    if (!content && vin.asr) content = vin.asr;
    if (!content && vin.hasVoice) content = '（发了一条语音，但没听清内容）';
    if (!content && hasImageInbound(d)) content = imageInfo.desc ? `（${who}发来一张图片：${imageInfo.desc}）` : `（${who}发来一张图片/表情）`;
    else if (imageInfo.desc && content) content += `（附带图片：${imageInfo.desc}）`;
    if (!content) return;
    content = stickerInboundNote(content);
    if (member === state.ownerOpenid && t === 'GROUP_MESSAGE_CREATE') {
      // 主人在群里普通说话，不强制回；按群接话逻辑
    }
    const key = 'group:' + gid;
    const fromOwner = member === state.ownerOpenid;
    const botMentioned = raw.includes('882D010622E6FECF73EC53715A5563EF') || (groupBotOpenid && raw.includes(groupBotOpenid));
    const mentioned = t === 'GROUP_AT_MESSAGE_CREATE' || raw.includes('猫') || botMentioned;
    if (!state.groupNames[gid] && t === 'GROUP_AT_MESSAGE_CREATE' && !state.groupNames[gid]) {
      // 自动命名：群聊 A/B
      const n = Object.keys(state.groupNames).length + 1;
      state.groupNames[gid] = '群聊 ' + String.fromCharCode(64 + n); saveState();
    }
    log('GROUP', state.groupNames[gid] || gid.slice(0, 8), 'from', member === state.ownerOpenid ? state.ownerName : member.slice(0, 8), ':', content, mentioned ? '[mention]' : '');
    pushHistory(key, 'user', content, { from: 'qq', sender: member === state.ownerOpenid ? state.ownerName : '群友', mention: mentioned, ...(vin.hasVoice ? { voiceIn: true } : {}), ...(imageInfo.path ? { image: '/images/' + path.basename(imageInfo.path) } : {}) });
    state.stats.messages++; saveState();
    maybeExtractGroupMemory(gid, key).catch(() => {});
    if (!groupCanChime(gid, content, mentioned, { raw, fromOwner, member })) return;
    // 智能分级：@猫 / 主人说话 / 问题求助 → 主力模型(high)；群聊普通接话 → medium 省额度
    const smartGroup = mentioned || fromOwner || /[?？]|怎么|为什么|有没有|是不是|能不能|可以吗|求助|怎么办|帮|教|解释|推荐|建议/.test(content);
    const chimeModel = smartGroup ? (state.model || 'gemini-4-hydrogen-high') : (state.groupChimeModel || 'gemini-4-hydrogen-medium');
    const noVoice = explicitNoVoice(content);
    if (noVoice && state.voiceMode === 'always') { state.voiceMode = 'on_request'; saveState(true); log('voiceMode -> on_request (群里说文字/别再发语音)'); }
    const rawReply = await catReply(key, content, { isGroup: true, mentioned, fromOwner, model: chimeModel, inputVoice: !!(vin.hasVoice || vin.asr) });
    if (!rawReply) return;
    const pr = parseStickerMarkers(rawReply);
    const text = pr.text; let st = pr.sticker;
    if (st && !stickerAllowed(key, content)) { log('sticker skipped (group: 不贴切/刚发过/安慰中)'); st = null; }
    if (!text && !st) return;
    let sentVoice = false;
    if (text && !noVoice && wantsVoice(content)) {
      try { const f = await ttsGenerate(text); await sendVoiceGroup(gid, f, d.id); sentVoice = true; cleanTts(); } catch (e) { log('voice send err (group)', e.message); }
    }
    if (!sentVoice && text) await sendGroup(gid, text, d.id);
    let sentSticker = null;
    if (st) {
      try { const r = await sendStickerGroup(gid, st, d.id); if (r.status === 200) { sentSticker = st; lastStickerAt.set(key, Date.now()); } } catch (e) { log('sticker send err (group)', e.message); }
    }
    pushHistory(key, 'assistant', text || '', { via: 'qq', ...(sentVoice ? { voice: true } : {}), ...(sentSticker ? { sticker: stickerPayload(sentSticker) } : {}) });
    state.stats.replies++; saveState();
    groupLastReply.set(gid, Date.now());
    groupLastChimeSpeaker.set(gid, { id: member, at: Date.now() });
    const arr = groupRecent.get(gid) || []; arr.push(Date.now()); groupRecent.set(gid, arr);
    return;
  }
  if (t === 'GROUP_ADD_ROBOT') {
    log('bot added to group', d.group_openid);
    broadcast({ type: 'toast', text: '猫被拉进了一个群' });
    return;
  }
  if (t === 'GROUP_BOT_RECV_SCOPE_CHANGE' || t === 'GROUP_BOT_PROACTIVE_MSG_CHANGE') {
    log('group permission change', t, d.group_openid, d.recv_msg_setting || d.allow_proactive_msg);
    return;
  }
  if (t === 'FRIEND_ADD') { log('friend add', d.openid || d.user_openid || ''); return; }
  // 其它事件只记录
  if (t && !/^(GROUP_MEMBER|GROUP_JOIN|GROUP_LEAVE|GROUP_MSG_REJECT|GROUP_MSG_RECEIVE)/.test(t)) log('event', t);
}

async function connect() {
  if (state.gameMode) { setWsState('paused'); return; }
  try {
    setWsState('connecting');
    const t = await getToken(true);
    const gw = await (await fetch('https://api.bot.qq.com/gateway', { headers: { Authorization: 'QQBot ' + t } })).json();
    if (!gw.url) throw new Error('gateway failed ' + JSON.stringify(gw));
    log('connecting', gw.url);
    ws = new WebSocket(gw.url);
    ws.on('open', () => { log('ws open'); setWsState('online'); });
    ws.on('message', async (raw) => {
      let p; try { p = JSON.parse(raw.toString()); } catch { return; }
      if (p.s != null) seq = p.s;
      if (p.op === 10) {
        const interval = p.d?.heartbeat_interval || 30000;
        ws.send(JSON.stringify({ op: 2, d: { token: 'QQBot ' + t, intents: cfg.intents || (1 << 25), shard: [0, 1], properties: { $os: 'win32', $browser: 'neko-cat', $device: 'neko-cat' } } }));
        clearInterval(hbTimer);
        hbTimer = setInterval(() => { if (ws?.readyState === 1) ws.send(JSON.stringify({ op: 1, d: seq })); }, interval);
        return;
      }
      if (p.op === 0) { try { await handleEvent(p.t, p.d || {}); } catch (e) { log('event handle err', p.t, e.message); } return; }
      if (p.op === 7 || p.op === 9) { log('op', p.op, 'reconnect'); try { ws.close(); } catch {} }
    });
    ws.on('close', (c, r) => {
      clearInterval(hbTimer);
      log('ws close', c, r?.toString() || '');
      if (!state.gameMode) { setWsState('offline'); clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connect, 4000); }
    });
    ws.on('error', (e) => log('ws error', e.message));
  } catch (e) {
    log('connect err', e.message);
    setWsState('offline');
    if (!state.gameMode) { clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connect, 6000); }
  }
}
let seq = null;

function closeWs() {
  clearInterval(hbTimer); clearTimeout(reconnectTimer);
  try { ws?.close(); } catch {}
  ws = null;
}
function setGameMode(on) {
  state.gameMode = !!on; saveState(true);
  if (state.gameMode) { closeWs(); setWsState('paused'); log('game mode ON (cat sleeps)'); }
  else { log('game mode OFF'); setWsState('connecting'); connect(); }
  broadcast({ type: 'status', status: statusPayload() });
  return state.gameMode;
}

// ── 配额 ─────────────────────────────────────────────
async function refreshQuota() {
  try {
    const raw = await agyRun('/usage', 'gemini-4-hydrogen-low', 40000);
    const m = raw.match(/(\d+(?:\.\d+)?)\s*%/) || raw.match(/剩余[^\d]*(\d+)/);
    state.quota = { text: raw.slice(0, 500), weeklyRemaining: m ? Number(m[1]) : null, updatedAt: new Date().toISOString() };
    saveState(); broadcast({ type: 'quota', quota: state.quota }); log('quota updated', state.quota.weeklyRemaining + '%');
  } catch (e) { log('quota err', e.message); }
}

// ── 本机（云端节点）资源监控 ─────────────────────────
let cpuPrev = null;
function readCpuPct() {
  try {
    const line = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    const idle = (line[3] || 0) + (line[4] || 0);
    const total = line.reduce((a, b) => a + b, 0);
    let pct = null;
    if (cpuPrev) {
      const dt = total - cpuPrev.total, di = idle - cpuPrev.idle;
      if (dt > 0) pct = Math.max(0, Math.min(100, Math.round((1 - di / dt) * 1000) / 10));
    }
    cpuPrev = { total, idle };
    return pct;
  } catch { return null; }
}
function readMem() {
  try {
    const m = fs.readFileSync('/proc/meminfo', 'utf8');
    const g = (k) => Number((m.match(new RegExp('^' + k + ':\\s+(\\d+)', 'm')) || [])[1] || 0) / 1024;
    const total = g('MemTotal'), avail = g('MemAvailable');
    const used = Math.max(0, total - avail);
    return { totalMB: Math.round(total), usedMB: Math.round(used), availMB: Math.round(avail), pct: total ? Math.round(used / total * 1000) / 10 : 0 };
  } catch { return null; }
}
function readDisk() {
  try {
    const s = fs.statfsSync('/');
    const total = s.blocks * s.bsize, free = s.bavail * s.bsize;
    const used = Math.max(0, total - free);
    return { totalGB: Math.round(total / 1073741824 * 10) / 10, usedGB: Math.round(used / 1073741824 * 10) / 10, pct: total ? Math.round(used / total * 1000) / 10 : 0 };
  } catch { return null; }
}
function todayCounts() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let messages = 0, replies = 0, c2c = 0, group = 0;
  for (const [key, h] of Object.entries(state.histories || {})) {
    for (const m of (h || [])) {
      if (!(m.ts >= start)) continue;
      messages++;
      if (m.role === 'assistant') replies++;
      if (key.startsWith('group:')) group++; else c2c++;
    }
  }
  return { messages, replies, c2c, group, since: start };
}
function serverStats() {
  let osName = '';
  try { osName = (fs.readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME="?([^"\n]+)/m) || [])[1] || ''; } catch {}
  let rx = 0, tx = 0;
  try {
    const lines = fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2);
    for (const l of lines) { const m = l.trim().split(/[:\s]+/); if (m.length < 10) continue; if (m[0] === 'lo') continue; rx += Number(m[1] || 0); tx += Number(m[9] || 0); }
  } catch {}
  const la = os.loadavg();
  return {
    ok: true, at: Date.now(),
    today: todayCounts(),
    info: {
      name: '猫的云端服务器', role: '猫 · 24h 在线 / Gemini API 大脑 / 语音 / 表情 / 看图', ip: '64.83.18.201', provider: '桔风云',
      plan: '美国轻量云 B型', cpu: '4 核', memGB: 4, diskGB: 50, bw: '40 Mbps', price: '¥25.60/月',
      orderDate: '2026-12-21', expireDate: '2027-01-21', os: osName || 'Ubuntu 24.04.1 LTS',
    },
    live: {
      online: true, hostname: os.hostname(), kernel: os.release(), uptimeSec: Math.round(os.uptime()),
      cpuPct: readCpuPct(), load: [Math.round(la[0] * 100) / 100, Math.round(la[1] * 100) / 100, Math.round(la[2] * 100) / 100],
      mem: readMem(), disk: readDisk(), net: { rxMB: Math.round(rx / 1048576 * 10) / 10, txMB: Math.round(tx / 1048576 * 10) / 10 },
    },
  };
}

// ── 状态负载 ─────────────────────────────────────────
function statusPayload() {
  return {
    online: wsState === 'online', wsState, gameMode: state.gameMode, name: state.name, ownerName: state.ownerName,
    model: state.model, voiceMode: state.voiceMode, voicePreset: state.voicePreset, voiceName: (VOICE_PRESETS[state.voicePreset] || VOICE_PRESETS.a).voice, uptimeSec: Math.round(process.uptime()), pid: process.pid,
    stats: state.stats, quota: state.quota, memories: state.memories.length,
    groups: Object.entries(state.groupNames).map(([id, name]) => ({ id, name })),
  };
}

// ── 本地聊天（App 里发消息给猫；同时经 QQ 主动私聊发回给主人）────
async function localChat(conversation, text) {
  const key = conversation || 'c2c:owner';
  const content = String(text || '').trim();
  if (!content) return { ok: false, error: 'empty' };
  const isGroup = key.startsWith('group:');
  pushHistory(key, 'user', content, { from: 'app', ...(isGroup ? { sender: state.ownerName } : {}) });
  state.stats.messages++; saveState();
  const noVoice = explicitNoVoice(content);
  if (noVoice && state.voiceMode === 'always') { state.voiceMode = 'on_request'; saveState(true); }
  const rawReply = await catReply(key, content, { isGroup, mentioned: true, fromOwner: true });
  if (!rawReply) return { ok: false, error: 'no reply' };
  const pr = parseStickerMarkers(rawReply);
  const rt = pr.text; let st = pr.sticker;
  if (st && !stickerAllowed(key, content)) { log('sticker skipped (app: 不贴切/刚发过/安慰中)'); st = null; }
  if (!rt && !st) return { ok: false, error: 'no reply' };
  const wantVoice = !!rt && !noVoice && (isGroup ? wantsVoice(content) : (state.voiceMode === 'always' || (state.voiceMode === 'on_request' && wantsVoice(content))));
  let sentVoice = false;
  let sentSticker = null;
  if (!state.gameMode) {
    try {
      if (wantVoice) {
        try {
          const f = await ttsGenerate(rt);
          if (key === 'c2c:owner' && state.ownerOpenid) await sendVoiceC2C(state.ownerOpenid, f);
          else if (isGroup && key.startsWith('group:')) await sendVoiceGroup(key.slice(6), f);
          sentVoice = true; cleanTts();
        } catch (e) { log('localChat voice err', e.message); }
      }
      if (!sentVoice && rt) {
        if (key === 'c2c:owner' && state.ownerOpenid) await sendC2C(state.ownerOpenid, rt);
        else if (isGroup && key.startsWith('group:')) await sendGroup(key.slice(6), rt);
      }
      if (st) {
        try {
          let r;
          if (key === 'c2c:owner' && state.ownerOpenid) r = await sendStickerC2C(state.ownerOpenid, st);
          else if (isGroup && key.startsWith('group:')) r = await sendStickerGroup(key.slice(6), st);
          if (r && r.status === 200) { sentSticker = st; lastStickerAt.set(key, Date.now()); }
        } catch (e) { log('localChat sticker err', e.message); }
      }
    } catch (e) { log('localChat qq send err', e.message); }
  }
  pushHistory(key, 'assistant', rt || '', { via: 'app', ...(sentVoice ? { voice: true } : {}), ...(sentSticker ? { sticker: stickerPayload(sentSticker) } : {}) });
  state.stats.replies++; saveState();
  if (key === 'c2c:owner') maybeExtractMemory().catch(() => {});
  return { ok: true, reply: rt, voice: sentVoice, sticker: stickerPayload(sentSticker) };
}

// 主人从 App 表情面板直接发一张表情（以猫的身份发到 QQ + 显示在聊天窗）
async function sendStickerFromApp(conversation, name) {
  const key = conversation || 'c2c:owner';
  const st = findSticker(name);
  if (!st) return { ok: false, error: 'sticker not found' };
  const isGroup = key.startsWith('group:');
  let sent = false;
  if (!state.gameMode) {
    try {
      let r = null;
      if (key === 'c2c:owner' && state.ownerOpenid) r = await sendStickerC2C(state.ownerOpenid, st);
      else if (isGroup && key.startsWith('group:')) r = await sendStickerGroup(key.slice(6), st);
      sent = !!(r && r.status === 200);
    } catch (e) { log('app sticker err', e.message); }
  }
  if (sent) lastStickerAt.set(key, Date.now());
  pushHistory(key, 'assistant', '', { via: 'app', sticker: stickerPayload(st) });
  state.stats.replies++; saveState();
  return { ok: true, sent, sticker: stickerPayload(st) };
}

// ── HTTP 服务 ────────────────────────────────────────
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };

function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = ''; req.on('data', c => { b += c; if (b.length > 2e6) req.destroy(); }); req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { reject(new Error('bad json')); } }); req.on('error', reject);
  });
}
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    // 访问控制：本机/SSH 隧道（127.0.0.1）直接放行；公网访问必须带令牌（?token= / cookie / x-neko-token）
    let remote = req.socket.remoteAddress || '';
    if ((remote === '127.0.0.1' || remote === '::ffff:127.0.0.1') && req.headers['x-real-ip']) remote = String(req.headers['x-real-ip']);
    const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (!isLocal && UI_TOKEN) {
      const q = u.searchParams.get('token') || '';
      const ck = (req.headers.cookie || '').match(/(?:^|;\s*)neko_token=([^;]+)/);
      const hv = String(req.headers['x-neko-token'] || '');
      const ok = q === UI_TOKEN || (ck && ck[1] === UI_TOKEN) || hv === UI_TOKEN;
      if (q === UI_TOKEN) res.setHeader('Set-Cookie', 'neko_token=' + UI_TOKEN + '; Path=/; Max-Age=2592000; SameSite=Lax');
      if (!ok) { res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>猫</title><body style="font-family:Microsoft YaHei;background:#171331;color:#fff;padding:60px"><h2>猫 · 需要访问令牌</h2><p>请使用带 <code>?token=</code> 的链接打开。</p></body>'); return; }
    }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(': connected\n\n'); sseClients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 20000);
      req.on('close', () => { clearInterval(ping); sseClients.delete(res); });
      return;
    }
    if (p === '/api/server' && req.method === 'GET') return json(res, 200, serverStats());
    if (p === '/api/brain-test' && req.method === 'GET') { try { const text = await geminiText('只回复两个字：在的', 'gemini-4-hydrogen-high'); return json(res, 200, { ok: true, text }); } catch (e) { return json(res, 500, { ok: false, error: e.message }); } }
    if (p === '/api/status' && req.method === 'GET') return json(res, 200, { status: statusPayload(), state: { name: state.name, ownerName: state.ownerName, model: state.model, voiceMode: state.voiceMode, voicePreset: state.voicePreset, voiceName: state.voiceName, groupProactive: state.groupProactive, groupAutoSpeak: state.groupAutoSpeak, groupSpeakMinMin: state.groupSpeakMinMin, groupSpeakMaxMin: state.groupSpeakMaxMin, groupSpeakDailyMax: state.groupSpeakDailyMax, groupSpeakQuietStart: state.groupSpeakQuietStart, groupSpeakQuietEnd: state.groupSpeakQuietEnd, groupSpeakNext: state.groupSpeakNext, groupSpeakCounts: state.groupSpeakCounts, groupNames: state.groupNames, groups: Object.entries(state.groupNames || {}).map(([id, name]) => ({ id, name })), ignoreMembers: state.ignoreMembers || [] }, conversations: conversationList() });
    if (p === '/api/history' && req.method === 'GET') { const key = u.searchParams.get('conversation') || 'c2c:owner'; return json(res, 200, { key, label: convLabel(key), messages: history(key) }); }
    if (p === '/api/chat' && req.method === 'POST') { const b = await readBody(req); const r = await localChat(b.conversation, b.text); return json(res, r.ok ? 200 : 400, r); }
    if (p === '/api/stickers' && req.method === 'GET') return json(res, 200, { stickers: STICKERS.map(s => stickerPayload(s)) });
    if (p === '/api/sticker' && req.method === 'POST') { const b = await readBody(req); const r = await sendStickerFromApp(b.conversation, b.name); return json(res, r.ok ? 200 : 400, r); }
    if (p === '/api/group-speak' && req.method === 'POST') {
      const b = await readBody(req);
      let gid = String(b.group || '').replace(/^group:/, '');
      if (!gid) gid = Object.keys(state.groupNames || {})[0] || '';
      if (!gid) return json(res, 400, { ok: false, error: 'no group' });
      if (groupSpeakBusy) return json(res, 409, { ok: false, error: 'busy' });
      groupSpeakBusy = true;
      try {
        const r = await proactiveGroupSpeak(gid);
        if (r.ok) markGroupSpoke(gid);
        return json(res, r.ok ? 200 : 500, { ...r, group: gid, name: state.groupNames[gid] || gid.slice(0, 8) });
      } finally { groupSpeakBusy = false; }
    }
    if (p === '/api/game-mode' && req.method === 'POST') { const b = await readBody(req); const on = setGameMode(!!b.on); return json(res, 200, { ok: true, gameMode: on }); }
    if (p === '/api/memories' && req.method === 'GET') return json(res, 200, { memories: state.memories });
    if (p === '/api/memories' && req.method === 'POST') { const b = await readBody(req); const text = String(b.text || '').trim(); if (!text) return json(res, 400, { ok: false }); const m = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: text.slice(0, 120), ts: Date.now() }; state.memories.push(m); saveState(); broadcast({ type: 'memory', memories: state.memories }); return json(res, 200, { ok: true, memory: m }); }
    if (p.startsWith('/api/memories/') && req.method === 'DELETE') { const id = p.split('/').pop(); state.memories = state.memories.filter(m => m.id !== id); saveState(); broadcast({ type: 'memory', memories: state.memories }); return json(res, 200, { ok: true }); }
    if (p === '/api/persona' && req.method === 'GET') { let t = ''; try { t = fs.readFileSync(PERSONA_FILE, 'utf8'); } catch {} return json(res, 200, { text: t }); }
    if (p === '/api/persona' && req.method === 'POST') { const b = await readBody(req); fs.writeFileSync(PERSONA_FILE, String(b.text || ''), 'utf8'); return json(res, 200, { ok: true }); }
    if (p === '/api/config' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.name && String(b.name).trim()) state.name = String(b.name).trim().slice(0, 12);
      if (b.ownerName && String(b.ownerName).trim()) state.ownerName = String(b.ownerName).trim().slice(0, 12);
      if (b.model) state.model = String(b.model);
      if (['on_request', 'always', 'off'].includes(b.voiceMode)) state.voiceMode = b.voiceMode;
      if (VOICE_PRESETS[b.voicePreset]) state.voicePreset = b.voicePreset;
      if (b.voiceName && /^zh-CN-[A-Za-z]+Neural$/.test(String(b.voiceName))) state.voiceName = String(b.voiceName);
      if (typeof b.groupProactive === 'boolean') state.groupProactive = b.groupProactive;
      if (typeof b.groupAutoSpeak === 'boolean') {
        const was = state.groupAutoSpeak;
        state.groupAutoSpeak = b.groupAutoSpeak;
        if (b.groupAutoSpeak && !was) { for (const gid of Object.keys(state.groupNames || {})) { if (!state.groupSpeakNext[gid] || state.groupSpeakNext[gid] < Date.now()) state.groupSpeakNext[gid] = Date.now() + randomBetween(3, 8) * 60000; } }
      }
      if (b.resetGroupSpeakNext === true) { for (const gid of Object.keys(state.groupNames || {})) state.groupSpeakNext[gid] = Date.now() + randomBetween(state.groupSpeakMinMin || 60, state.groupSpeakMaxMin || 150) * 60000; }
      if (Number.isFinite(Number(b.groupSpeakMinMin))) state.groupSpeakMinMin = Math.max(10, Math.min(360, Math.round(Number(b.groupSpeakMinMin))));
      if (Number.isFinite(Number(b.groupSpeakMaxMin))) state.groupSpeakMaxMin = Math.max(state.groupSpeakMinMin + 5, Math.min(480, Math.round(Number(b.groupSpeakMaxMin))));
      if (Number.isFinite(Number(b.groupSpeakDailyMax))) state.groupSpeakDailyMax = Math.max(1, Math.min(10, Math.round(Number(b.groupSpeakDailyMax))));
      if (Array.isArray(b.ignoreMembers)) state.ignoreMembers = b.ignoreMembers.map(x => String(x)).filter(Boolean).slice(0, 50);
      if (b.groupNames && typeof b.groupNames === 'object') state.groupNames = { ...state.groupNames, ...b.groupNames };
      saveState(true); broadcast({ type: 'status', status: statusPayload() });
      return json(res, 200, { ok: true, status: statusPayload() });
    }
    if (p === '/api/quota/refresh' && req.method === 'POST') { await refreshQuota(); return json(res, 200, { ok: true, quota: state.quota }); }
    if (p === '/api/logs' && req.method === 'GET') return json(res, 200, { logs: logRing.slice(-150) });
    if (p === '/api/clientinfo' && req.method === 'POST') { const b = await readBody(req); log('clientinfo', JSON.stringify(b)); return json(res, 200, { ok: true }); }
    if (p === '/api/shutdown' && req.method === 'POST') { json(res, 200, { ok: true }); setTimeout(() => shutdown(), 300); return; }
    // 静态文件
    let fp = p === '/' ? '/ui/index.html' : p.startsWith('/assets/') ? p : '/ui' + p;
    if (p === '/favicon.ico') fp = '/assets/cat.ico';
    if (p.startsWith('/stickers/')) fp = '/data/stickers/' + p.slice('/stickers/'.length);
    if (p.startsWith('/images/')) fp = '/data/images/' + p.slice('/images/'.length);
    const file = path.resolve(APP, '.' + decodeURIComponent(fp));
    const rel = path.relative(APP, file);
    if (rel.startsWith('..') || path.isAbsolute(rel)) { res.writeHead(403); return res.end('forbidden'); }
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(file).pipe(res); return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('not found');
  } catch (e) { log('http err', e.message); try { json(res, 500, { ok: false, error: e.message }); } catch {} }
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return; shuttingDown = true;
  log('shutting down');
  closeWs(); saveState(true);
  try { server.close(); } catch {}
  for (const c of sseClients) { try { c.end(); } catch {} }
  setTimeout(() => process.exit(0), 250);
}
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
process.on('uncaughtException', (e) => { log('uncaught', e.stack || e.message); });
process.on('unhandledRejection', (e) => { log('unhandled', e?.message || String(e)); });

// ── 启动 ─────────────────────────────────────────────
server.listen(PORT, HOST, () => {
  log(`猫 core listening http://${HOST}:${PORT} (appId ${cfg.appId})`);
});
connect();
startGroupSpeakScheduler();
setTimeout(() => { if (!state.quota.updatedAt || Date.now() - new Date(state.quota.updatedAt).getTime() > 6 * 3600_000) refreshQuota().catch(() => {}); }, 4000);
setInterval(() => saveState(true), 60_000);
setInterval(() => { if (!state.gameMode && wsState === 'online') broadcast({ type: 'status', status: statusPayload() }); }, 15_000);
