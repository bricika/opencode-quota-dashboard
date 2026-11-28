# opencode-quota-dashboard：OpenCode Go 凭据回退修复说明

- 日期：2026-11-29
- 适用代码：`opencode-quota-dashboard` 0.1.1（commit `a473e44`）
- 复现环境：Ubuntu 24.04 + OpenCode Desktop 2.4.2 + 插件 0.1.1
- 结论：**不是 Windows/Linux 兼容问题**，是插件读取 OpenCode Go 凭据时只查找 `opencode-go` 集成，而当前 OpenCode 把 Go 的认证放在 `opencode` 集成下。

---

## 0. TL;DR

在 `src/providers.ts` 中让 OpenCode Go 的 Key 查找支持回退链：

```text
opencode-go 集成  →  opencode 集成  →  环境变量
```

需要同时修改 3 个调用点：

- `loadGo()`：面板 Go 标签
- `loadGoOverall()`：悬浮胶囊的当前模型额度
- `loadBadge()`：悬浮胶囊的总览徽标

只改其中一处会出现“面板有数据、胶囊没数据”或相反的情况。

---

## 1. 现象

安装插件后 OpenCode 显示插件已加载：

```json
{
  "id": "quota-dashboard",
  "source": { "type": "package", "target": "opencode-quota-dashboard", "version": "0.1.1" },
  "features": { "server": true, "rpc": true, "gui": true },
  "state": { "status": "active" }
}
```

但：

- 会话右上角没有悬浮胶囊
- `/quota` 面板里的 Go 标签显示未配置
- 窗口宽度 `1854px`，高于胶囊显示阈值 `1400px`，因此不是窗口太窄导致的隐藏

直接调用插件的 badge RPC：

```powershell
opencode api post /api/rpc/quota-dashboard/badge --data '{"input":{}}'
```

返回的关键字段是：

```json
{
  "go": {
    "configured": false,
    "ok": false,
    "status": {
      "ok": false,
      "code": "missing-key",
      "error": "未配置 Go 凭据"
    }
  }
}
```

胶囊的渲染逻辑是：`badge` 没有数据时 `view()` 返回 `null`，所以不渲染任何东西。这不是崩溃，也不是 GUI 在 Linux 上不可用。

---

## 2. 根因

### 2.1 OpenCode 里 integration 和 provider 是两层概念

- **integration（集成）**：认证方式，例如 API Key、环境变量、OAuth。
- **provider（模型提供方）**：推理端点，例如 `opencode`、`opencode-go`。

一个 provider 通过 `integrationID` 指向一个 integration。

在 OpenCode Desktop 2.4.2 上实测：

```powershell
opencode api get /api/provider
```

得到：

```json
[
  {
    "id": "opencode",
    "integrationID": "opencode",
    "name": "Personal / OpenCode",
    "settings": { "baseURL": "https://opencode.ai/inference/openai/v1" }
  },
  {
    "id": "opencode-go",
    "integrationID": "opencode",
    "name": "OpenCode Go",
    "settings": { "baseURL": "https://opencode.ai/inference/go/openai/v1" }
  }
]
```

注意：**`opencode-go` 这个 provider 的 `integrationID` 也是 `opencode`**。也就是说 Go 推理实际复用的是主 OpenCode 集成的凭据，Go 只是同一个账户下的订阅产品，使用单独的推理端点。

### 2.2 凭据实际存放位置

```powershell
opencode api get /api/integration/opencode
opencode api get /api/integration/opencode-go
```

复现时的情况：

- `opencode` 集成：有一个 active 的 `type: "key"` 凭据
- `opencode-go` 集成：`connections: []`，没有凭据

而插件代码里写的是：

```ts
const key = await resolveKey(runtime, "opencode-go", ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
```

`resolveKey()` 只查找 `opencode-go` 集成，找不到就直接读环境变量；环境变量也没有，于是返回 `null`，最终报 `未配置 Go 凭据`。

### 2.3 为什么补一条凭据能临时解决

在 Linux 侧为了先恢复使用，把同一把 Key 也连接到了 `opencode-go` 集成：

- 插件找到 `opencode-go` 凭据
- `go/status` 返回 200
- 胶囊恢复显示

但这只是绕过了查找路径问题。更彻底的做法是让插件在 `opencode-go` 没有凭据时回退读取 `opencode`，这样：

- 用户只需要在 OpenCode 主账户里连接一次
- Windows / Linux 行为一致
- 不需要在 `opencode-go` 集成里重复保存同一把 Key

---

## 3. 推荐修复

### 3.1 修改 `src/providers.ts`

在 `resolveKey()` 之前加入回退链工具函数，并让 `resolveKey()` 接受一个或多个 integration ID。

找到当前的：

```ts
export async function resolveKey(
  runtime: Runtime,
  integrationID: string,
  envNames: readonly string[],
  manualKey = "",
): Promise<ResolvedKey | null> {
  if (manualKey.trim() !== "") {
    return { key: manualKey.trim(), source: "settings", label: "设置" }
  }
  const integration = await resolveIntegration(runtime, integrationID)
  if (integration) return integration
  return envKey(envNames)
}
```

替换为：

```ts
/**
 * OpenCode Go 的凭据可能落在两个集成下：
 * - `opencode-go`：用户显式连接 OpenCode Go 时；
 * - `opencode`：OpenCode 2.4.x 的 `opencode-go` provider 把 integrationID 指向主 OpenCode 集成。
 *
 * 先读 Go 专用集成；没有连接时回退到主 OpenCode 集成；两者都没有才读环境变量。
 * 这样既保留独立 Go Key 的优先级，也兼容 Windows/Linux 上通过 `/connect` 主 OpenCode 账户开通 Go 的情况。
 */
const GO_INTEGRATION_IDS = ["opencode-go", "opencode"] as const

async function resolveIntegrationChain(
  runtime: Runtime,
  integrationIDs: readonly string[],
): Promise<ResolvedKey | null> {
  for (const integrationID of integrationIDs) {
    const key = await resolveIntegration(runtime, integrationID)
    if (key) return key
  }
  return null
}

export async function resolveKey(
  runtime: Runtime,
  integrationID: string | readonly string[],
  envNames: readonly string[],
  manualKey = "",
): Promise<ResolvedKey | null> {
  if (manualKey.trim() !== "") {
    return { key: manualKey.trim(), source: "settings", label: "设置" }
  }
  const integration = await resolveIntegrationChain(
    runtime,
    typeof integrationID === "string" ? [integrationID] : integrationID,
  )
  if (integration) return integration
  return envKey(envNames)
}
```

### 3.2 替换 3 个 Go 调用点

在 `src/providers.ts` 中搜索：

```ts
resolveKey(runtime, "opencode-go", ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
```

一共 3 处，全部替换为：

```ts
resolveKey(runtime, GO_INTEGRATION_IDS, ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
```

对应函数：

| 函数 | 作用 |
|---|---|
| `loadGo()` | `/quota` 面板的 Go 标签 |
| `loadGoOverall()` | 悬浮胶囊里的当前模型额度 |
| `loadBadge()` | 悬浮胶囊总览、红点告警 |

> 注意：`loadSnapshot()` 内部调用的是 `loadGo()`，所以不需要单独改。

### 3.3 完整 diff

下面是针对 0.1.1 的完整补丁，可直接参考或 `git apply`。同目录也放了一份独立补丁文件：`opencode-quota-dashboard-go-fallback.patch`。在仓库根目录执行：

```powershell
git apply C:\path\to\opencode-quota-dashboard-go-fallback.patch
```

补丁内容：

```diff
diff --git a/README.md b/README.md
index 8cab61e..fe8e91d 100644
--- a/README.md
+++ b/README.md
@@ -80,7 +80,7 @@ GUI 改动后 `npm run dev` 会监听并重载窗口；服务端 `src/index.ts`
 | 插件 | OpenCode integration | 环境变量兜底 |
 |---|---|---|
 | DeepSeek | `deepseek` | `DEEPSEEK_API_KEY` |
-| OpenCode Go | `opencode-go` | `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY` |
+| OpenCode Go | `opencode-go` → 回退 `opencode` | `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY` |
 | GLM / Z.AI | `zai` | `ZAI_API_KEY` / `ZHIPU_API_KEY` / `BIGMODEL_API_KEY` / `GLM_API_KEY` |
 | MiMo | `xiaomi` | `XIAOMI_API_KEY` / `MIMO_API_KEY` |
 
@@ -123,7 +123,7 @@ Go 的 `go/status` 给的是**一个共享用量池**（当前 `$60`），不是
 | 现象 | 处理 |
 |---|---|
 | 所有 provider 都显示“未配置” | 在 OpenCode 里运行 `/connect`，确认 `deepseek` / `opencode-go` / `zai` 有连接 |
-| Go 显示 401 | 检查 `OpenCode Go` 是否连接；插件会优先使用 active 连接，其次环境变量 |
+| Go 显示 401 / 未配置 | 检查 `OpenCode Go` 或 `OpenCode` 集成；插件先读 `opencode-go`，未连接时回退到 `opencode`，最后读环境变量 |
 | GLM 显示 401 | 默认接口是 `open.bigmodel.cn`；如果使用的是国际站 key，在设置里把 GLM 地址改成对应域名 |
 | MiMo 显示未连接 | `/connect` 连接 Xiaomi，或在设置页填 MiMo Key |
 | 悬浮胶囊/面板没有出现 | 重开窗口；确认 `opencode plugin list` 有 `quota-dashboard`，且 `dist/gui-experimental.cjs` 存在 |
diff --git a/src/providers.ts b/src/providers.ts
index 6e6180d..2ef82bc 100644
--- a/src/providers.ts
+++ b/src/providers.ts
@@ -104,16 +104,40 @@ function envKey(names: readonly string[]): ResolvedKey | null {
   return null
 }
 
+/**
+ * OpenCode Go 的凭据可能落在两个集成下：
+ * - `opencode-go`：用户显式连接 OpenCode Go 时；
+ * - `opencode`：OpenCode 2.4.x 的 `opencode-go` provider 把 integrationID 指向主 OpenCode 集成。
+ *
+ * 先读 Go 专用集成；没有连接时回退到主 OpenCode 集成；两者都没有才读环境变量。
+ * 这样既保留独立 Go Key 的优先级，也兼容 Windows/Linux 上通过 `/connect` 主 OpenCode 账户开通 Go 的情况。
+ */
+const GO_INTEGRATION_IDS = ["opencode-go", "opencode"] as const
+
+async function resolveIntegrationChain(
+  runtime: Runtime,
+  integrationIDs: readonly string[],
+): Promise<ResolvedKey | null> {
+  for (const integrationID of integrationIDs) {
+    const key = await resolveIntegration(runtime, integrationID)
+    if (key) return key
+  }
+  return null
+}
+
 export async function resolveKey(
   runtime: Runtime,
-  integrationID: string,
+  integrationID: string | readonly string[],
   envNames: readonly string[],
   manualKey = "",
 ): Promise<ResolvedKey | null> {
   if (manualKey.trim() !== "") {
     return { key: manualKey.trim(), source: "settings", label: "设置" }
   }
-  const integration = await resolveIntegration(runtime, integrationID)
+  const integration = await resolveIntegrationChain(
+    runtime,
+    typeof integrationID === "string" ? [integrationID] : integrationID,
+  )
+  if (integration) return integration
   return envKey(envNames)
 }
@@ -210,7 +234,7 @@ export async function loadGo(
   runtime: Runtime,
   options: { force: boolean; currentModel?: { provider?: string; model?: string } | null; signal?: AbortSignal },
 ) {
-  const key = await resolveKey(runtime, "opencode-go", ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
+  const key = await resolveKey(runtime, GO_INTEGRATION_IDS, ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
   if (!key) return missing("OpenCode Go", key)
   if (!runtime.settings.go) {
     return { configured: true, ok: false, code: "disabled", error: "Go 已在设置中关闭", credential: credentialOf(key) }
@@ -508,7 +532,7 @@ export async function loadMimo(
  * the subscription-wide percentage; per-model rows stay in the panel.
  */
 export async function loadGoOverall(runtime: Runtime, signal?: AbortSignal) {
-  const key = await resolveKey(runtime, "opencode-go", ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
+  const key = await resolveKey(runtime, GO_INTEGRATION_IDS, ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
   if (!key) return { ok: false, code: "missing-key", error: "未配置 OpenCode Go 凭据" }
   if (!runtime.settings.go) return { ok: false, code: "disabled", error: "Go 已在设置中关闭" }
 
@@ -673,7 +697,7 @@ export async function loadSnapshot(
 export async function loadBadge(runtime: Runtime, signal?: AbortSignal) {
   const deepseekKey = runtime.settings.deepseek ? await resolveKey(runtime, "deepseek", ["DEEPSEEK_API_KEY"]) : null
   const goKey = runtime.settings.go
-    ? await resolveKey(runtime, "opencode-go", ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
+    ? await resolveKey(runtime, GO_INTEGRATION_IDS, ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"])
     : null
 
   const [deepseekR, goR] = await Promise.all([
```

---

## 4. Windows 侧实施步骤

以下命令在 PowerShell 中执行，路径按你的实际仓库位置替换。

### 4.1 先确认当前凭据形态

```powershell
opencode api get /api/provider
opencode api get /api/integration/opencode
opencode api get /api/integration/opencode-go
```

重点看：

- `opencode-go` provider 的 `integrationID` 是不是 `opencode`
- `opencode` 集成里有没有 active 的 `type: "key"` 凭据
- `opencode-go` 集成里是否为空

> **前提**：回退链只对 `type: "key"` 的凭据有效。插件的 `extractKey()` 会主动忽略 OAuth 凭据，因为额度接口使用的是 Bearer API Key。  
> 如果你的主 OpenCode 集成是 OAuth 登录，仍需在 `/connect` 里连接 OpenCode Go 的 API Key，或把 API Key 连接到 `opencode` 集成。

### 4.2 应用补丁

```powershell
cd C:\path\to\opencode-quota-dashboard
git status
# 确认工作区干净后，手动按第 3 节修改，或用 git apply 应用上面的 diff
npm ci
npm test
npm run build
npm pack --dry-run
```

`npm run build` 必须成功，并且 `dist/gui-experimental.cjs` 要更新；本次服务端修复不需要改 GUI 源码，但发布前仍要保证构建产物与源码同步。

### 4.3 本地加载验证

先备份 `opencode.json` / `opencode.jsonc`，把全局配置临时指向本地目录：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["C:/path/to/opencode-quota-dashboard"]
}
```

然后重载 OpenCode：

- 配置改动会自动重载插件
- 因为改的是服务端 `src/providers.ts`，建议 `/reload`，或退出并重开 Desktop

### 4.4 用 RPC 确认回退生效

```powershell
opencode api post /api/rpc/quota-dashboard/badge --data '{"input":{}}'
```

期望看到类似：

```json
{
  "output": {
    "go": {
      "configured": true,
      "ok": true,
      "credential": {
        "source": "integration:opencode",
        "label": "OpenCode"
      }
    }
  }
}
```

关键是 `credential.source`：

- `integration:opencode-go`：用的是 Go 专用集成
- `integration:opencode`：回退生效

两种都可以正常工作；如果你要验证回退，需要先移除 `opencode-go` 集成里重复的那条凭据（见第 6 节）。

如果 `credential.source` 已经是 `integration:opencode`，但 `go.ok` 仍为 false，且错误是 401 / 403，说明回退找到的主 OpenCode Key 没有 Go 权限。此时需要在 `opencode-go` 集成里连接一把有 Go 订阅权限的 Key，而不是继续依赖主 Key。

### 4.5 UI 验证

1. 打开一个使用 `opencode-go/...` 模型的会话
2. 右上角出现 `opencode-go 35%` 之类的胶囊
3. 点击胶囊或执行 `/quota`，Go 标签有本期用量、5 小时 / 周窗口
4. 窗口宽度小于 1400px 时胶囊会按设计隐藏，可拉宽窗口再确认
5. 如果胶囊仍不出现，依次检查：
   - `floatingCard` 设置是否为 true
   - 当前模型 provider 是否为 `opencode-go`
   - 右侧额度面板是否已经打开（面板打开时胶囊会隐藏）
   - `badge.go.ok` 是否为 true

---

## 5. 发布与更新

修复验证完成后：

```powershell
# 建议升到 0.1.2
# 同时修改 package.json 的 version 和 src/data.ts 的 BUILD
npm run build
npm test
npm pack --dry-run
npm publish --registry=https://registry.npmjs.org/
```

用户侧更新：

```powershell
opencode plugin update
```

更新后重新执行一次第 4.4 节的 badge RPC 和 UI 检查。

---

## 6. 清理临时 workaround

Linux 侧为了先恢复使用，曾把同一把 Key 也连接到了 `opencode-go` 集成。修复生效后，这条重复凭据可以删除：

```powershell
opencode api get /api/credential
```

找到 `integrationID` 为 `opencode-go` 的那条，记下 `id`，然后：

```powershell
opencode api delete /api/credential/<credentialID>
```

注意：

- **不要删除** `integrationID` 为 `opencode` 的主凭据
- 删除前确认当前会话仍能正常推理
- 如果删除后 badge 又变成 `missing-key`，说明回退没有生效，先检查 `credential.source` 和代码是否已重载

---

## 7. 可选改进

### 7.1 让缺少凭据的状态可见

目前 `FloatingCapsule` 在 `!q?.ok` 时直接返回 `null`，用户看不到任何提示。可以在 `src/gui.tsx` 的 `view()` 里增加一个诊断态：

```tsx
if (!q) return null
if (!q.ok) {
  return {
    text: "opencode-go —",
    title: q.error ?? "未配置 OpenCode Go 凭据",
  }
}
```

这样凭据缺失时会显示一个灰色胶囊，而不是完全消失，便于排查。此改动不是本次修复的必要条件。

### 7.2 动态读取 provider 的 integrationID

当前回退链是固定顺序 `["opencode-go", "opencode"]`。如果未来 OpenCode 把 `opencode-go` provider 的 `integrationID` 改成别的值，可以进一步改成：

```ts
const provider = await runtime.ctx.provider.get({ providerID: "opencode-go" })
const providerIntegrationID = provider?.integrationID
```

把 `providerIntegrationID` 插到 `opencode-go` 之后、`opencode` 之前。这样能跟随 OpenCode 的 provider 定义变化。

建议先落地固定回退链，确认稳定后再考虑动态方案；动态查询会多一次 provider API 调用，也需要处理 provider 未启用或接口变化的情况。

### 7.3 错误文案

回退链生效后，如果两个集成都没有 Key，`loadGoOverall()` 仍返回 `未配置 OpenCode Go 凭据`。可以改成：

```text
未配置 OpenCode Go 凭据（opencode-go / opencode）
```

让用户明确知道插件查找过哪些集成。

---

## 8. 相关证据（脱敏）

### 8.1 插件加载状态

```json
{
  "id": "quota-dashboard",
  "features": { "server": true, "rpc": true, "gui": true },
  "state": { "status": "active" }
}
```

### 8.2 provider 映射

```json
{
  "id": "opencode-go",
  "integrationID": "opencode",
  "name": "OpenCode Go",
  "settings": { "baseURL": "https://opencode.ai/inference/go/openai/v1" }
}
```

### 8.3 修复后的 Go 额度

修复后 `modelQuota` RPC 返回（节选）：

```json
{
  "ok": true,
  "kind": "go",
  "provider": "opencode-go",
  "model": "deepseek-v4.1-flash",
  "month": {
    "limit": 60,
    "used": 21.13545473,
    "remaining": 38.86454527,
    "percent": 35.22575788333333
  },
  "error": null
}
```

对应胶囊显示：

```text
opencode-go 35%
```

---

## 9. 检查清单

- [ ] `src/providers.ts` 增加 `GO_INTEGRATION_IDS` 和 `resolveIntegrationChain()`
- [ ] `resolveKey()` 支持 `string | readonly string[]`
- [ ] `loadGo()` 使用回退链
- [ ] `loadGoOverall()` 使用回退链
- [ ] `loadBadge()` 使用回退链
- [ ] README 的凭据表和故障排查已更新
- [ ] `npm test` 通过
- [ ] `npm run build` 通过
- [ ] Windows 本地目录加载验证通过
- [ ] badge RPC 显示 `credential.source: "integration:opencode"`（在移除重复凭据后）
- [ ] `/quota` 面板和胶囊都显示 Go 用量
- [ ] 版本号已升级并发布
- [ ] 临时 `opencode-go` 重复凭据已清理（可选）
