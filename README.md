# opencode-quota-dashboard

[![npm](https://img.shields.io/npm/v/opencode-quota-dashboard)](https://www.npmjs.com/package/opencode-quota-dashboard)
[![license](https://img.shields.io/npm/l/opencode-quota-dashboard)](LICENSE)

OpenCode Desktop（2.6.0+）额度面板插件：标题栏额度胶囊 + 侧边面板，查看 **DeepSeek、OpenCode Go、GLM / Z.AI、小米 MiMo** 的余额与用量。

![标题栏额度胶囊与额度面板](https://raw.githubusercontent.com/bricika/opencode-quota-dashboard/main/docs/images/hero.png)

*标题栏额度胶囊与额度面板（Go 标签）*

## 功能亮点

### DeepSeek 峰谷价

按北京时间显示当前高峰/低谷、低谷半价提示与下次切换时间，跨时段自动刷新；顶部胶囊和 Go 订阅选中 DeepSeek 模型时同步标注 `（峰）` / `（谷）`。

![DeepSeek 峰谷价显示](https://raw.githubusercontent.com/bricika/opencode-quota-dashboard/main/docs/images/deepseek-pricing.png)

*DeepSeek 标签：当前计费时段、低谷半价提示与下次切换时间*

### OpenCode Go 多账号

自动读取 OpenCode 中保存的全部 Go 账号；当前使用账号置顶并标注“当前使用”，其余账号显示本期用量、5 小时 / 本周窗口与重置时间。分模型额度与自动校准针对当前账号。

![OpenCode Go 多账号额度](https://raw.githubusercontent.com/bricika/opencode-quota-dashboard/main/docs/images/go-accounts.png)

*账号名称与 Key 尾号已脱敏*

## 功能

- **DeepSeek**：API 余额、可用状态与官方峰谷计费时段（北京时间）。
- **OpenCode Go**：$60 本期用量池、5 小时 / 本周窗口、重置时间、分模型额度与自动校准；多账号全部显示。
- **GLM / Z.AI**：账户余额、累计消费、Coding Plan 窗口与本地按天用量图。
- **MiMo**：余额（现金 / 赠金）、Token Plan credits 与近 3 / 7 / 30 天用量图。
- **额度胶囊**：显示当前模型所用 provider 的额度；Go 缩写为 `GO`；每 2 分钟刷新，可在设置中隐藏。

![额度面板概览](https://raw.githubusercontent.com/bricika/opencode-quota-dashboard/main/docs/images/overview.png)

*概览标签：四家额度一览*

## 安装

要求 **OpenCode Desktop 2.6.0+**。npm 安装（推荐）：

```powershell
opencode plugin add opencode-quota-dashboard
```

首次加载需在弹窗中启用插件（用于调用额度 RPC）。若未出现，在 **Settings > Extensions > Plugins** 点 **Reload** 或重启 Desktop。卸载：`opencode plugin remove opencode-quota-dashboard`。

<details>
<summary>手动配置 / 从 GitHub 安装</summary>

手动加入 `~/.config/opencode/opencode.jsonc` 的 `plugins` 数组：`"opencode-quota-dashboard"`。

或从 GitHub 安装（末尾可加 `#v0.3.0` 固定版本）：

```powershell
opencode plugin add github:bricika/opencode-quota-dashboard
```

</details>

## 使用

- `/quota` 打开额度面板，`/quota-settings` 打开设置页。
- 面板标签：概览 / Go / DeepSeek / GLM / MiMo / 设置；支持 3 / 7 / 30 天范围与手动刷新。
- 设置页可调整胶囊显隐、刷新间隔、分模型额度，并可手动补充 Go Key（每行 `备注=API Key`，最多 10 个）。
- 顶部胶囊只显示当前账号；Go 标签显示全部 Go 账号。

## 凭据与安全

OpenCode 集成提供的 Key 只在服务端内存中使用；手动填写的 MiMo / Go Key 保存在插件 `ctx.storage`，不写日志、不通过 RPC 返回，界面只显示尾号。请求仅发往各 provider 官方接口，无遥测。

<details>
<summary>环境变量与请求接口</summary>

| 插件 | 环境变量 | 请求接口 |
|---|---|---|
| DeepSeek | `DEEPSEEK_API_KEY` | `api.deepseek.com/user/balance` |
| OpenCode Go | `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY` | `opencode.ai/console/api/go/status`、`/usage/models`、`/activity/go` |
| GLM / Z.AI | `ZAI_API_KEY` / `ZHIPU_API_KEY` / `BIGMODEL_API_KEY` / `GLM_API_KEY` | `open.bigmodel.cn` 余额与 Coding Plan 接口 |
| 小米 MiMo | `XIAOMI_API_KEY` / `MIMO_API_KEY` | `api.xiaomimimo.com` 余额与日用量、`token-plan-cn.xiaomimimo.com` Token Plan |

</details>

## 已知限制

- **DeepSeek 官网按日用量**：依赖 `platform.deepseek.com` 登录态，插件只显示 API 余额。
- **DeepSeek 峰谷计费**：按 [官方价格规则](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 与内置 2026–2027 中国节假日表估算，低谷为高峰的 50%；未收录年份显示待确认，实际账单以官方为准。
- **GLM 按日用量**：本地按天采样，首次运行前几天可能不完整。
- **MiMo**：需先在 OpenCode `/connect` 或设置页填写 Key。
- **Go 多账号**：额外账号只显示用量池、5 小时 / 本周窗口与重置时间；分模型额度与自动校准仅针对当前账号。
- **GUI 插件 API**：仍为实验性，OpenCode 升级后可能需要适配。

## 开发与许可

```powershell
npm install; npm run check:gui; npm test
```

MIT License。`src/gui.tsx`、`vite.config.ts`、`dist/` 为 2.6.0 前旧 Electron GUI 遗留，不再加载。
