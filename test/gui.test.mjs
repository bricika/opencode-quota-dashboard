import assert from "node:assert/strict"
import fs from "node:fs"
import test from "node:test"
import vm from "node:vm"

// package.json sets "type": "module", while the Psychoscript GUI folder is
// CommonJS. Evaluate gui/format.js as a CommonJS module without touching disk.
function loadGuiModule(relativePath) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), "utf8")
  const module = { exports: {} }
  vm.runInNewContext(source, { module, exports: module.exports }, { filename: relativePath })
  return module.exports
}

const format = loadGuiModule("../gui/format.js")

test("gui format matches the server's money and percent formatting", () => {
  assert.equal(format.formatMoney(42.67, "CNY"), "¥42.67")
  assert.equal(format.formatMoney(-3.5, "USD"), "$-3.50")
  assert.equal(format.formatMoney(1234.5, "CNY"), "¥1,234.50")
  assert.equal(format.formatMoney(0.005, "CNY"), "¥<0.01")
  assert.equal(format.formatMoney(undefined, "CNY"), "—")
  assert.equal(format.formatPercent(42.4), "42%")
  assert.equal(format.formatPercent(0.4), "<1%")
  assert.equal(format.formatPercent(120), "100%")
  assert.equal(format.formatTokens(1234567), "1.23M")
})

test("gui pill summary covers Go, DeepSeek, GLM and MiMo", () => {
  const go = format.pillSummary({
    ok: true,
    kind: "go",
    month: { percent: 92, used: 55.2, limit: 60, remaining: 4.8, resetsAt: "2027-01-01T00:00:00Z" },
  })
  assert.equal(go.label, "opencode-go 92%")
  assert.equal(go.tone, "danger")
  assert.match(go.title, /剩余 \$4\.80/)

  const ds = format.pillSummary({ ok: true, kind: "deepseek", balance: { total: 42.67, currency: "CNY" }, available: true })
  assert.equal(ds.label, "DeepSeek ¥42.67")
  assert.equal(ds.tone, undefined)

  const glm = format.pillSummary({ ok: true, kind: "glm", plan: { percent: 71, label: "5 小时", used: 71, limit: 100 } })
  assert.equal(glm.label, "GLM 71%")
  assert.equal(glm.tone, undefined)

  const mimo = format.pillSummary({ ok: true, kind: "mimo", balance: { ok: true, total: 0, currency: "CNY" } })
  assert.equal(mimo.tone, "danger")
  assert.equal(format.pillSummary({ ok: false }), null)
  assert.equal(format.pillSummary({ ok: true, kind: "unknown" }), null)
})

test("gui settings defaults preserve explicit false switches", () => {
  const s = format.normalizeSettings({ floatingCard: false, go: false, refreshMinutes: 15 })
  assert.equal(s.floatingCard, false)
  assert.equal(s.go, false)
  assert.equal(s.deepseek, true)
  assert.equal(s.refreshMinutes, 15)
  assert.equal(s.deepseekBaseUrl, "https://api.deepseek.com")
})

test("gui credential source labels", () => {
  assert.equal(format.sourceText(null), "未配置")
  assert.equal(format.sourceText({ configured: true, source: "integration:deepseek", label: "DeepSeek" }), "OpenCode 凭据（DeepSeek）")
  assert.equal(format.sourceText({ configured: true, source: "env:DEEPSEEK_API_KEY" }), "环境变量 DEEPSEEK_API_KEY")
  assert.equal(format.sourceText({ configured: true, source: "settings" }), "插件设置")
})
