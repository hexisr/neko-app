# 猫 · 本地 AI 陪伴 App

一个运行在本机的 AI 陪伴应用：**QQ 官方机器人 + Gemini（Antigravity CLI `agy`）+ 本地聊天窗 + 记忆/人设/语音**。

- `src/core.mjs`：本地 HTTP/SSE 服务（默认 `127.0.0.1:39301`），负责 QQ 机器人网关、Gemini 调用、记忆、人设和网页 UI；
- `ui/index.html`：本地聊天窗（聊天 / 记忆 / 人设 / 状态）；
- `src/pet.cjs` + `src/pet.html`：可选的 Electron 桌面悬浮头像；
- `src/cat-bot.mjs` / `src/bot-test.mjs`：最小机器人核心和连通性测试。

> 这是个人项目的脱敏版：`data/`、`cloud/`、`tools/`、`node_modules/` 都没有包含；所有 QQ 机器人凭据、群号、服务器信息都需要你自己配置。

![avatar](assets/avatar-cat.png)

## 基于什么 / 实现了什么

**基于**：

- QQ 官方机器人 API（WebSocket 网关 + `app/getAppAccessToken`）；
- Google Gemini，通过本机的 Antigravity CLI `agy`（也可配置 Gemini API Key）；
- Node.js 22+、`ws`、可选 Electron；
- 浏览器本地页面（原生 HTML/CSS/JS，无前端框架）。

**实现**：

- QQ 私聊/群聊消息接入，机器人回复、主动发群消息、群聊白名单；
- 本地聊天窗、SSE 实时状态/日志、聊天历史；
- 长期记忆、人设文件、语音音色预设（edge-tts / Gemini TTS）；
- “游戏模式”静默、状态/额度查询；
- 可选的 Electron 桌面悬浮头像。

## 快速开始

前置：

- Node.js **22+**；
- 一个可用的 QQ 官方机器人，拿到 `appId` / `clientSecret`；
- 已安装并登录 Antigravity CLI（`agy`），或设置 `AGY_BIN` 指向 `agy` 可执行文件；
- 可选：Electron（桌面头像）。

```bash
npm install

# 复制配置模板，填入你自己的机器人凭据
# Windows: copy /Y data.example\qqbot.json data\qqbot.json
cp -r data.example data
# 编辑 data/qqbot.json、data/persona.md

npm run core
```

打开 **http://127.0.0.1:39301/**。

可选的桌面头像：

```bash
npm run pet
```

最小机器人连通性测试：

```bash
npm run bot
```

## 配置

`data/qqbot.json`（不要提交到 git）：

| 字段 | 说明 |
|---|---|
| `appId` | QQ 机器人 AppID |
| `clientSecret` | QQ 机器人 Client Secret |
| `uiToken` | 可选；本地 UI 的访问 token，留空则不校验 |
| `ownerOpenid` | 可选；主人 openid |
| `model` | 默认模型名 |
| `groups` | 可选；群白名单（按实际 API 返回的 group_openid 填写） |
| `intents` | 可选；默认 `33554432`（1 << 25） |

环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `NEKO_APP` | 仓库根目录 | 应用目录（`data/` 在其下） |
| `NEKO_HOST` | `127.0.0.1` | 本地 UI 监听地址 |
| `NEKO_PORT` | `39301` | 本地 UI 端口 |
| `NEKO_TOKEN` | `cfg.uiToken` | 覆盖 UI 访问 token |
| `AGY_BIN` | Windows 用户目录下的 `agy.exe`，其他平台 `agy` | Antigravity CLI |
| `NEKO_PANEL_URL` | `http://127.0.0.1:39301/` | 桌面头像“打开面板”的目标 |

`data/persona.md` 是人设提示词；`data/state.json` 是运行状态，首次启动会自动生成。

## 安全说明

- `data/` 已加入 `.gitignore`；**不要提交** `qqbot.json`、`gemini-key.txt`、`admin-cred.txt`、`state.json`、日志或聊天记录。
- 默认只监听 `127.0.0.1`；如果改 `0.0.0.0`，必须设置 `uiToken`，并注意防火墙。
- `appId` / `clientSecret` 等同于机器人密码；泄露后请立刻在 QQ 开放平台重置。
- 这个项目会调用 Gemini/QQ 官方 API，费用和内容策略由对应平台决定。

## 限制

- 这是从个人部署中抽出的源码版，不含原 `cloud/` 的 SSH 隧道/服务器脚本；
- `agy` 的安装、登录和额度由 Antigravity 管，本项目不提供；
- QQ 官方机器人的权限/群白名单/主动消息额度受平台规则限制；
- 桌面头像依赖 Electron，且只做了 Windows 路径/图标适配。

## 引用与第三方

- QQ 官方机器人 API：腾讯 QQ 开放平台；本项目与其无关联。
- Google Gemini / Antigravity CLI：Google；本项目不包含其代码或凭据。
- [`ws`](https://www.npmjs.com/package/ws)（MIT）、[Electron](https://www.electronjs.org/)（MIT）为依赖，不随仓库分发。
- 本项目与腾讯、Google 均无隶属或背书关系。

## License

MIT
