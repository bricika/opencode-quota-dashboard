# opencode-quota-dashboard

[![npm](https://img.shields.io/npm/v/opencode-quota-dashboard)](https://www.npmjs.com/package/opencode-quota-dashboard)
[![license](https://img.shields.io/npm/l/opencode-quota-dashboard)](LICENSE)

OpenCode Desktop（2.6.0+）的额度面板插件：会话标题栏显示当前模型的额度胶囊，点开即可在侧边面板查看 **DeepSeek、OpenCode Go、GLM / Z.AI、小米 MiMo** 的余额与用量。

![标题栏额度胶囊与额度面板](https://raw.githubusercontent.com/bricika/opencode-quota-dashboard/main/docs/images/hero.png)

*会话标题栏的额度胶囊（显示当前模型所用 provider 的额度）与点击后打开的额度面板（Go 标签）*

![额度面板概览](https://raw.githubusercontent.com/bricika/opencode-quota-dashboard/main/docs/images/overview.png)

*概览标签：四家额度一屏汇总*

## 功能亮点

### DeepSeek 峰谷价显示

按北京时间显示当前高峰/低谷、低谷半价提示与下次切换时间，跨时段自动刷新；顶部胶囊和 Go 订阅选中 DeepSeek 模型时同步标注 `（峰）` / `（谷）`。

![DeepSeek 峰谷价显示](https://raw.githubusercontent.com/bricika/opencode-quota-dashboard/main/docs/images/deepseek-pricing.png)

*DeepSeek 标签：官方计费时段（北京时间）、低谷半价提示与下次切换时间*

### OpenCode 多账号额度

自动读取 OpenCode 中保存的全部 OpenCode Go 账号，当前使用账号置顶并标注“当前使用”，其余账号各自显示用量与重置时间；分模型额度与自动校准仍针对当前账号。

![OpenCode 多账号额度](https://raw.githubusercontent.com/bricika/opencode-quota-dashboard/main/docs/images/go-accounts.png)

*Go 标签：多账号额度一览（账号名称与 Key 尾号已脱敏）*

## 功能

- **DeepSeek**：API 余额、可用状态与官方峰谷计费时段（北京时间）。
- **OpenCode Go**：$60 本期用量池、5 小时 / 本周窗口、重置时间、分模型额度与自动校准；多账号全部显示。
- **GLM / Z.AI**：账户余额、累计消费、Coding Plan 窗口、本地按天采样的用量图。
- **MiMo**：余额（现金 / 赠金）、Token Plan credits、近 3 / 7 / 30 天用量图。
- **额度胶囊**：只显示当前模型所用 provider 的额度；Go 缩写为 `GO`，每 2 分钟刷新，可在设置中隐藏。

## 安装

要求 **OpenCode Desktop 2.6.0 或更新版本**。npm 安装（推荐）：

```powershell
opencode plugin add opencode-quota-dashboard
```

首次在 2.6.0 上加载时，Desktop 会弹窗请求启用插件（申请 `server-write` 权限，仅用于调用额度 RPC），点启用即可。如果胶囊或面板没有出现，在 **Settings > Extensions > Plugins** 里点 **Reload**，或重启一次 Desktop。卸载：`opencode plugin remove opencode-quota-dashboard`。

<details>
<summary>手动配置 / 从 GitHub 安装</summary>

手动加到全局 `~/.config/opencode/opencode.jsonc` 的 `plugins` 数组：`"opencode-quota-dashboard"`。

或从 GitHub 安装（2.6.0+，GUI 是 Psychoscript 纯 JS，无需构建；末尾可加 `#v0.3.0` 固定版本）：

```powershell
opencode plugin add github:bricika/opencode-quota-dashboard
```

</details>

## 使用

- **`/quota`**：打开额度面板（有活动会话时开右侧面板，没有会话时开对话框）；**`/quota-settings`** 直接打开设置页。
- **面板标签**：概览 / Go / DeepSeek / GLM / MiMo / 设置。日期范围支持 3 天 / 7 天 / 30 天；面板按设置间隔（默认 5 分钟）刷新，也可点刷新按钮立即取数；DeepSeek 计费时段跨高峰/低谷边界时自动重绘，无需重新请求余额。
- 胶囊显隐、刷新间隔、分模型额度覆盖和接口地址都在设置页里。
- **Go 多账号**：自动读取 OpenCode 中保存的全部 Go 账号；设置页可补充未存入 OpenCode 的 Key（每行 `备注=API Key`，最多 10 个）。详见上方“OpenCode 多账号额度”。

## 凭据与安全

OpenCode 集成提供的 key 只在服务端内存中使用；手动填写的 MiMo Key、Go 多账号 Key 保存在插件自己的 `ctx.storage`，不写日志、不会通过 RPC 返回，界面只显示脱敏尾号和额度数字。插件优先读取 OpenCode 自己的 integration（`deepseek` / `opencode-go`→`opencode` / `zai` / `xiaomi`），未连接时回退到环境变量。外部请求只有 DeepSeek、OpenCode、GLM / Z.AI、小米 MiMo 官方接口，没有遥测。

<details>
<summary>环境变量兜底与请求接口</summary>

| 插件 | 环境变量兜底 | 请求接口 |
|---|---|---|
| DeepSeek | `DEEPSEEK_API_KEY` | `api.deepseek.com/user/balance` |
| OpenCode Go | `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY` | `opencode.ai/console/api/go/status`、`/usage/models`、`/activity/go` |
| GLM / Z.AI | `ZAI_API_KEY` / `ZHIPU_API_KEY` / `BIGMODEL_API_KEY` / `GLM_API_KEY` | `open.bigmodel.cn` 账户余额与 Coding Plan 接口 |
| 小米 MiMo | `XIAOMI_API_KEY` / `MIMO_API_KEY` | `api.xiaomimimo.com` 余额与日用量、`token-plan-cn.xiaomimimo.com` Token Plan |

MiMo Token Plan 需要单独的 `tp-` key 时在设置页填写。GLM 官方不提供按日用量，插件按天采样累计消费差并存入 `ctx.storage`，历史会逐步积累。
</details>

<details>
<summary>Go 口径：$10 订阅价，$60 共享用量池</summary>

`go/status` 返回的是一个共享用量池（当前 $60），$10/月是订阅价；分模型表里的 $80 / $100 / $60 / $15 是同一个池按模型标价折算出的单模型上限，不能相加。自动校准只对本期用量最多的模型生效，用 `本期标价用量 × 用量池 / 官方池已用` 反推并吸附到 OpenCode 实际提供过的档位，手动覆盖优先且不会被自动校准改掉。分模型行默认显示本期折算用量，第二行保留 30 天原始用量。
</details>

## 已知限制

- **DeepSeek 官网按日用量不可用**：它依赖 `platform.deepseek.com` 的账号登录态，OpenCode 只保存 API Key；余额来自 API，不显示官网按日用量。
- **DeepSeek 峰谷计费**：按北京时间与 [官方价格规则](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 计算（内置 2026–2027 中国节假日表，不额外发送网络请求）；高峰为周一至周五 09:00–12:00、14:00–18:00，其余时段及周末、中国法定节假日全天为低谷，低谷模型 Token 单价为高峰的 50%。未收录年份显示待确认；仅为官方模型 Token 计价参考，不代表第三方接口价格或实际账单。
- **GLM 按日用量是本地采样**：官方接口只返回累计消费，首次运行前几天可能不完整。
- **MiMo 需要先连接**：在 OpenCode 里 `/connect` 选择 Xiaomi，或在设置页粘贴 MiMo Key；否则 MiMo 标签显示未连接。
- **Go 多账号的范围**：额外账号只请求 `go/status`，显示本期用量池、5 小时 / 本周窗口和重置时间；分模型额度与自动校准只针对当前正在使用的账号。额外账号请求失败时只影响该账号自己的卡片，不会阻断其他账号。
- **GUI 插件 API 是实验性的**：2.6.0 起 `./gui-experimental` 指向 `plugin.toml`，OpenCode 升级不兼容时可能需要按新的 contract 调整 `gui/`。
- 数据层从 [dsh-quota-dashboard](https://github.com/bricika/dsh-quota-dashboard) 移植，DSH 版单独发布；本包只适用于 OpenCode。

<details>
<summary>故障排查</summary>

| 现象 | 处理 |
|---|---|
| 所有 provider 都显示“未配置” | 在 OpenCode 里运行 `/connect`，确认 `deepseek` / `opencode-go` / `zai` 有连接 |
| Go 显示 401 / 未配置 | 检查 `OpenCode Go` 或 `OpenCode` 集成；插件先读 `opencode-go`，未连接时回退到 `opencode`，最后读环境变量 |
| GLM 显示 401 | 默认接口是 `open.bigmodel.cn`；使用国际站 key 时在设置里把 GLM 地址改成对应域名 |
| 胶囊/面板没有出现 | 确认 Desktop 是 2.6.0+；首次加载时在授权弹窗点“启用”；在 **Settings > Extensions > Plugins** 点 **Reload**；确认 `opencode plugin list` 有 `quota-dashboard` 且 `gui/plugin.toml` 存在 |
| 面板数字不更新 | 点刷新；确认 OpenCode 服务端能访问 `api.deepseek.com`、`opencode.ai`、`open.bigmodel.cn`（日志：`~/.local/share/opencode/log/opencode.log`、`%APPDATA%\ai.opencode.desktop\logs\`） |
</details>

## 开发与许可

```powershell
npm install; npm run check:gui; npm test   # 安装依赖、GUI 语法检查、纯函数测试
```

发布前 `prepublishOnly` 会自动执行以上检查；发布 npm：`npm publish --registry=https://registry.npmjs.org/`。GUI 入口是 `gui/plugin.toml` + `gui/init.js`（保存后由 Desktop 重载）；服务端 `src/index.ts` 改动后重载插件或重启 Desktop。`src/gui.tsx`、`vite.config.ts`、`dist/` 是 2.6.0 之前旧 Electron GUI 的遗留，不再加载。MIT License。
