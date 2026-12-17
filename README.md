# opencode-quota-dashboard

OpenCode Desktop（2.6.0+，Psychoscript GUI 插件）的额度面板：会话标题栏右侧（上下文长度左侧）的额度胶囊（显示当前模型所用 provider 的额度）+ 右侧面板，集中查看：

- **DeepSeek**：API 余额、可用状态、赠金、充值余额；
- **OpenCode Go**：本期 $60 用量池、5 小时 / 本周窗口、重置时间、分模型标价额度与自动校准；
- **GLM / Z.AI**：账户余额、累计消费、Coding Plan 5 小时 / 周窗口、本地按天采样的用量图；
- **MiMo**：余额（现金 / 赠金）、Token Plan credits、近 3 / 7 / 30 天用量图。

数据层从 [dsh-quota-dashboard](https://github.com/bricika/dsh-quota-dashboard) 移植；UI 按 OpenCode GUI 插件 API 重写。DSH 版单独发布为 `dsh-quota-dashboard`，本包只适用于 OpenCode。

## 安装

要求 **OpenCode Desktop 2.6.0 或更新版本**。2.5.x 及更早版本只支持旧的 Electron GUI 插件（本版本已迁移到 Psychoscript，不再包含旧 `.cjs` 入口）。

从 npm 安装（推荐）：

```powershell
opencode plugin add opencode-quota-dashboard
```

或手动加到全局 `~/.config/opencode/opencode.jsonc`：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-quota-dashboard"]
}
```

### 从 GitHub 安装

也可以直接从 GitHub 安装（2.6.0+，GUI 是 Psychoscript 纯 JS，无需构建）：

```powershell
opencode plugin add github:bricika/opencode-quota-dashboard
```

固定版本：

```powershell
opencode plugin add github:bricika/opencode-quota-dashboard#v0.2.0
```

GitHub 安装取 `main` 的最新提交；npm 仍是推荐方式。

首次在 2.6.0 上加载时，Desktop 会弹窗请求启用插件（申请 `server-write` 权限，仅用于调用额度 RPC），点启用即可。如果胶囊或面板没有出现，在 **Settings > Extensions > Plugins** 里查看状态并点 **Reload**，或重启一次 OpenCode Desktop。

### 本地开发

```powershell
git clone https://github.com/bricika/opencode-quota-dashboard.git
cd opencode-quota-dashboard
npm install
```

然后在全局配置里指向本地目录：

```jsonc
{
  "plugins": ["C:/path/to/opencode-quota-dashboard"]
}
```

GUI 部分是 `gui/plugin.toml` + 纯 CommonJS 的 `gui/init.js`（`@opencode/plugin` + `@opencode/ui`，无需编译），保存文件后由 Desktop 重载；服务端 `src/index.ts` 改动后重载插件或重启 Desktop。

## 使用

- **额度胶囊**（会话标题栏右侧、上下文长度左侧，`session.header` 槽位）：只显示**当前模型所用 provider** 的额度：OpenCode Go 显示 `opencode-go` 订阅总使用率（如 `opencode-go 42%`），DeepSeek 显示 API 余额，GLM 显示余额或 Coding Plan 窗口，MiMo 显示余额或 Token Plan。分模型明细在面板的 Go 标签里看。点击直接打开右侧额度面板。
- **`/quota`**：打开额度面板。有活动会话时开右侧面板；没有会话时开对话框。
- **`/quota-settings`**：直接打开设置页。
- **面板标签**：概览 / Go / DeepSeek / GLM / MiMo / 设置。
- **胶囊显隐**：可在面板的设置页关闭“悬浮额度胶囊”。胶囊固定每 2 分钟刷新一次摘要。
- **日期范围**：3 天 / 7 天 / 30 天；影响 GLM 与 MiMo 的用量图，以及 GLM 本地历史。
- **刷新**：悬浮胶囊每 2 分钟刷新当前 provider 的额度（Go 为总使用率）；面板按设置间隔（默认 5 分钟）刷新，也可点刷新按钮立即取数。

## 凭据

优先读取 OpenCode 自己的 integration，不复制、不落盘、不写日志任何 key：

| 插件 | OpenCode integration | 环境变量兜底 |
|---|---|---|
| DeepSeek | `deepseek` | `DEEPSEEK_API_KEY` |
| OpenCode Go | `opencode-go` → 回退 `opencode` | `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY` |
| GLM / Z.AI | `zai` | `ZAI_API_KEY` / `ZHIPU_API_KEY` / `BIGMODEL_API_KEY` / `GLM_API_KEY` |
| MiMo | `xiaomi` | `XIAOMI_API_KEY` / `MIMO_API_KEY` |

MiMo 还没有在 OpenCode 里连接时，可以在设置页粘贴 MiMo Key（只存到插件自己的 `ctx.storage`，不会出现在 RPC 或日志里）。Token Plan 需要单独的 `tp-` key 时，也在设置页填写。

## 数据来源

| 数据 | 请求 |
|---|---|
| DeepSeek 余额 | `GET https://api.deepseek.com/user/balance` |
| Go 总额度 / 5 小时 / 周窗口 | `GET https://opencode.ai/console/api/go/status` |
| Go 分模型 30 天用量 | `GET https://opencode.ai/console/api/usage/models?range=30d&pageSize=100` |
| Go 本期标价用量 | `GET https://opencode.ai/console/api/activity/go?range=mtd` |
| GLM 余额 | `GET https://open.bigmodel.cn/api/biz/account/query-customer-account-report` |
| GLM Coding Plan | `GET https://open.bigmodel.cn/api/monitor/usage/quota/limit` |
| GLM 按日用量 | 官方不提供；插件按天采样累计消费差，存 `ctx.storage` |
| MiMo 余额 | `GET https://api.xiaomimimo.com/v1/platform/balance` |
| MiMo Token Plan | `GET https://token-plan-cn.xiaomimimo.com/v1/platform/token_plan` |
| MiMo 日用量 | `GET https://api.xiaomimimo.com/v1/platform/usage/daily?start_date=…&end_date=…` |

## Go 口径

Go 的 `go/status` 给的是**一个共享用量池**（当前 `$60`），不是每个模型独立钱包：

- `$10/月` 是订阅价，`$60` 是本期包含的用量价值；
- 分模型表里的 `$80` / `$100` / `$60` / `$15` 是同一个池按模型标价折算出的单模型上限，不能相加；
- 自动校准只对本期用量最多的模型生效：用 `本期标价用量 × 用量池 / 官方池已用` 反推，并吸附到 OpenCode 实际提供过的档位（$80 / $100 等）；
- 手动覆盖优先，且不会被自动校准改掉；
- 分模型行默认显示**本期折算**用量（30 天原始标价用量 × 本期占比），用于和总池口径对齐；每张卡片第二行保留 30 天原始用量。总池是订阅本期真实用量，而 Go 分模型接口给的是滚动 30 天窗口，两者不直接相等，所以不能拿 61% 去和 36% 硬比。

## 已知限制

- **DeepSeek 官网按日用量不可用**：它依赖 `platform.deepseek.com` 的账号登录态，OpenCode 只保存 API Key；本插件只显示 API 余额。
- **GLM 按日用量是本地采样**：官方接口只返回累计消费；插件从运行起按天记录累计消费差，历史会逐步积累，首次运行前几天可能不完整。
- **MiMo 需要先连接**：在 OpenCode 里 `/connect` 选择 Xiaomi，或在设置页粘贴 MiMo Key；否则 MiMo 标签显示未连接。
- **GUI 插件 API 是实验性的**：2.6.0 起 Desktop 只加载 Psychoscript GUI 插件（`./gui-experimental` 指向 `plugin.toml`），旧的 `@opencode/plugin/gui` + Vite/Solid `.cjs` 打包方式已被宿主忽略。OpenCode 升级不兼容时可能需要按新的 contract 调整 `gui/`。
- **入口位置由宿主决定**：2.6.0 的常驻入口是会话标题栏右侧、上下文长度左侧的 `session.header` 槽位胶囊；另有侧边“额度”面板（`/quota` 或侧栏 `+` 菜单）与宿主主视图不可用时的额度对话框。Go 时胶囊显示 `opencode-go` 订阅总使用率，分模型明细在面板里。

## 故障排查

| 现象 | 处理 |
|---|---|
| 所有 provider 都显示“未配置” | 在 OpenCode 里运行 `/connect`，确认 `deepseek` / `opencode-go` / `zai` 有连接 |
| Go 显示 401 / 未配置 | 检查 `OpenCode Go` 或 `OpenCode` 集成；插件先读 `opencode-go`，未连接时回退到 `opencode`，最后读环境变量 |
| GLM 显示 401 | 默认接口是 `open.bigmodel.cn`；如果使用的是国际站 key，在设置里把 GLM 地址改成对应域名 |
| MiMo 显示未连接 | `/connect` 连接 Xiaomi，或在设置页填 MiMo Key |
| 胶囊/面板没有出现 | 确认 Desktop 是 2.6.0+；首次加载时在授权弹窗点“启用”；在 **Settings > Extensions > Plugins** 对 Quota Dashboard 点 **Reload**；确认 `opencode plugin list` 有 `quota-dashboard`，且 `gui/plugin.toml` 存在；旧服务端缓存了旧版 manifest 时需重启一次 Desktop |
| 面板数字不更新 | 点刷新；确认 OpenCode 服务端能访问 `api.deepseek.com`、`opencode.ai`、`open.bigmodel.cn` |

服务端日志：`~/.local/share/opencode/log/opencode.log`；Desktop 日志：`%APPDATA%\ai.opencode.desktop\logs\<会话目录>\`。

## 开发

```powershell
npm install
npm run check:gui # GUI 字节码语法检查
npm test          # 纯函数测试（服务端 data.ts + gui/format.js）
```

服务端入口 `src/index.ts` 由 OpenCode 运行时直接加载；改动后重载插件或重启 Desktop。GUI 入口是 `gui/plugin.toml` + `gui/init.js`（CommonJS，宿主提供 `@opencode/plugin` 和 `@opencode/ui`），`gui/format.js` 是纯格式化/胶囊摘要函数。`src/gui.tsx`、`vite.config.ts`、`dist/` 是 2.6.0 之前旧 Electron GUI 的历史实现，保留作参考，不再被加载。

发布前自检：

```powershell
npm run check:gui
npm test
npm pack --dry-run
```

`prepublishOnly` 会在 `npm publish` 前自动执行 check:gui + test。发布到 npm：

```powershell
npm login
npm publish --registry=https://registry.npmjs.org/
```

如果改成 scoped 包名（例如 `@bricika/opencode-quota-dashboard`），使用 `npm publish --access public --registry=https://registry.npmjs.org/`。

GitHub Actions 会执行 `npm ci`、`npm run check:gui`、`npm test`。

## 卸载 / 回滚

- npm 安装：`opencode plugin remove opencode-quota-dashboard`；
- 手动配置：从 `~/.config/opencode/opencode.jsonc` 的 `plugins` 里删除条目；
- 本地目录：删除配置条目并删除目录。

插件设置存在 OpenCode 的 plugin storage 里，不再加载后不会影响 OpenCode 本体。

## 安全

- API key 只在 OpenCode 服务端内存中使用；RPC 只返回布尔状态、脱敏标签和整形后的数字。
- 诊断/日志不包含 key。
- 外部请求只有 DeepSeek、OpenCode、GLM / Z.AI、小米 MiMo 官方接口，没有遥测。

## License

MIT
