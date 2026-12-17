# opencode-quota-dashboard 项目约定

## 项目定位

OpenCode Desktop 的额度面板插件：标题栏胶囊 + 侧边面板，显示 DeepSeek 余额、OpenCode Go 额度、GLM 与 MiMo 用量。

## 可写目录（产物 / 依赖 / 临时）

- `node_modules/`：npm 依赖缓存，可再生。
- `dist/`：Vite 构建产物，可再生。
- `temp/`：探针脚本输出、截图、临时 JSON；会话结束前清理。
- `build/`：预留，构建中间产物。

`src/`、`test/`、`README.md`、根目录配置文件均为人工维护内容，不用脚本批量改写。

## 构建与运行

- GUI 是 Psychoscript 插件：`gui/plugin.toml` + 纯 CommonJS 的 `gui/init.js` + `gui/format.js`，不需要编译；`package.json` 的 `./gui-experimental` 必须指向 `./gui/plugin.toml`。
- `npm run check:gui`：GUI 语法检查；`npm test`：服务端与 GUI 纯函数测试。
- 服务端入口 `src/index.ts` 由 OpenCode 运行时直接加载；改动后需要重载插件（改了 `package.json` exports 或旧进程缓存了 manifest 时需重启 Desktop）。
- `src/gui.tsx`、`vite.config.ts`、`dist/` 是 2.6.0 之前的旧 Electron GUI 遗留，不再加载，仅保留作参考。

## 安全

- API key 只在服务端内存中使用；RPC 输出、日志、README 均不得出现 key。
- 诊断输出只保留布尔状态、HTTP 状态码和脱敏标签。
