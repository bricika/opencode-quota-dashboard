import assert from "node:assert/strict"
import fs from "node:fs"
import test from "node:test"
import vm from "node:vm"

// package.json sets "type": "module", while the Psychoscript GUI folder is
// CommonJS. Evaluate gui/format.js as a CommonJS module without touching disk.
function loadGuiModule(relativePath, globals = {}) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), "utf8")
  const module = { exports: {} }
  vm.runInNewContext(source, { module, exports: module.exports, ...globals }, { filename: relativePath })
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
  }, "2026-12-28T09:30:00+08:00")
  assert.equal(go.label, "GO 92%")
  assert.equal(go.tone, "danger")
  assert.match(go.title, /剩余 \$4\.80/)
  assert.doesNotMatch(go.title, /官方计费时段/)

  // Go 订阅选中 DeepSeek 模型时，胶囊用（峰）/（谷）标注官方计费时段。
  const goDsMonth = { percent: 29, used: 17.4, limit: 60, remaining: 42.6 }
  const goDsPeak = format.pillSummary(
    { ok: true, kind: "go", model: "deepseek-v4.1-flash", month: goDsMonth },
    "2026-12-28T09:30:00+08:00",
  )
  assert.equal(goDsPeak.label, "GO 29%（峰）")
  assert.equal(goDsPeak.tone, undefined)
  assert.match(goDsPeak.title, /DeepSeek 官方计费时段：高峰/)
  const goDsOffPeak = format.pillSummary(
    { ok: true, kind: "go", model: "DeepSeek-V4.1-Flash", month: goDsMonth },
    "2026-12-26T14:00:00+08:00",
  )
  assert.equal(goDsOffPeak.label, "GO 29%（谷）")
  assert.match(goDsOffPeak.title, /DeepSeek 官方计费时段：低谷/)
  const goOther = format.pillSummary(
    { ok: true, kind: "go", model: "glm-5.3-flash", month: goDsMonth },
    "2026-12-26T14:00:00+08:00",
  )
  assert.equal(goOther.label, "GO 29%")
  assert.doesNotMatch(goOther.title, /官方计费时段/)
  assert.equal(format.pillSummary({ ok: true, kind: "go", month: null, error: "Go 读取失败" }).label, "GO —")

  const dsInput = { ok: true, kind: "deepseek", balance: { total: 42.67, currency: "CNY" }, available: true }
  const dsPeak = format.pillSummary(dsInput, "2026-12-28T09:30:00+08:00")
  assert.equal(dsPeak.label, "DeepSeek ¥42.67（峰）")
  assert.equal(dsPeak.tone, undefined)
  const dsOffPeak = format.pillSummary(dsInput, "2026-12-26T14:00:00+08:00")
  assert.equal(dsOffPeak.label, "DeepSeek ¥42.67（谷）")
  // 节假日表未收录年份不做未经证实的（峰）/（谷）标注。
  assert.equal(format.pillSummary(dsInput, "2028-01-03T09:30:00+08:00").label, "DeepSeek ¥42.67")

  const glm = format.pillSummary({ ok: true, kind: "glm", plan: { percent: 71, label: "5 小时", used: 71, limit: 100 } })
  assert.equal(glm.label, "GLM 71%")
  assert.equal(glm.tone, undefined)

  const mimo = format.pillSummary({ ok: true, kind: "mimo", balance: { ok: true, total: 0, currency: "CNY" } })
  assert.equal(mimo.tone, "danger")
  assert.equal(format.pillSummary({ ok: false }), null)
  assert.equal(format.pillSummary({ ok: true, kind: "unknown" }), null)
})

test("gui settings defaults preserve explicit false switches", () => {
  const s = format.normalizeSettings({ floatingCard: false, go: false, refreshMinutes: 15, goAccountsCount: 3 })
  assert.equal(s.floatingCard, false)
  assert.equal(s.go, false)
  assert.equal(s.deepseek, true)
  assert.equal(s.refreshMinutes, 15)
  assert.equal(s.deepseekBaseUrl, "https://api.deepseek.com")
  assert.equal(s.goAccountsCount, 3)
})

test("gui credential source labels", () => {
  assert.equal(format.sourceText(null), "未配置")
  assert.equal(format.sourceText({ configured: true, source: "integration:deepseek", label: "DeepSeek" }), "OpenCode 凭据（DeepSeek）")
  assert.equal(format.sourceText({ configured: true, source: "env:DEEPSEEK_API_KEY" }), "环境变量 DEEPSEEK_API_KEY")
  assert.equal(format.sourceText({ configured: true, source: "settings" }), "插件设置")
})

test("DeepSeek official pricing switches at all four Beijing weekday boundaries", () => {
  const cases = [
    ["08:59:59", "offPeak", "09:00", "高峰"],
    ["09:00:00", "peak", "12:00", "低谷"],
    ["11:59:59", "peak", "12:00", "低谷"],
    ["12:00:00", "offPeak", "14:00", "高峰"],
    ["13:59:59", "offPeak", "14:00", "高峰"],
    ["14:00:00", "peak", "18:00", "低谷"],
    ["17:59:59", "peak", "18:00", "低谷"],
  ]
  for (const [time, period, next, label] of cases) {
    const w = format.deepseekPricingWindow(`2026-12-28T${time}+08:00`)
    assert.equal(w.period, period, time)
    assert.equal(w.nextText, `2026-12-28 ${next}`, time)
    assert.equal(w.nextLabel, label, time)
  }
  const evening = format.deepseekPricingWindow("2026-12-28T10:00:00Z")
  assert.equal(evening.period, "offPeak")
  assert.equal(evening.nextAt, "2026-12-29T01:00:00.000Z")
  assert.match(evening.rateText, /50%/)
})

test("DeepSeek pricing uses Beijing time independent of device time zone and offset spelling", () => {
  const originalTZ = process.env.TZ
  try {
    for (const tz of ["America/Los_Angeles", "UTC", "Asia/Shanghai", "Pacific/Kiritimati"]) {
      process.env.TZ = tz
      // Monday 09:30 Beijing, written as Beijing, UTC and New York offsets.
      const sameInstant = [
        "2026-12-28T09:30:00+08:00",
        "2026-12-28T01:30:00Z",
        "2026-12-27T20:30:00-05:00",
      ].map(value => format.deepseekPricingWindow(value))
      for (const w of sameInstant) {
        assert.equal(w.period, "peak", tz)
        assert.equal(w.nextText, "2026-12-28 12:00", tz)
        assert.equal(w.nextLabel, "低谷", tz)
      }
      assert.deepEqual(sameInstant[0], sameInstant[1], tz)
      assert.deepEqual(sameInstant[1], sameInstant[2], tz)
      // 01:30 UTC is 09:30 Beijing: a UTC-hour bug would wrongly call it off-peak.
      assert.equal(format.deepseekPricingWindow("2026-12-28T01:30:00Z").period, "peak", tz)
      const beforeOpen = format.deepseekPricingWindow("2026-12-28T08:59:59+08:00")
      assert.equal(beforeOpen.period, "offPeak", tz)
      assert.equal(beforeOpen.nextText, "2026-12-28 09:00", tz)
      // Friday 18:00 Beijing (10:00 UTC) must roll to Monday 09:00 Beijing.
      const fridayEvening = format.deepseekPricingWindow("2026-12-25T10:00:00Z")
      assert.equal(fridayEvening.period, "offPeak", tz)
      assert.equal(fridayEvening.nextText, "2026-12-28 09:00", tz)
    }
  } finally {
    if (originalTZ === undefined) delete process.env.TZ
    else process.env.TZ = originalTZ
  }
})

test("DeepSeek weekends, makeup weekends, public holidays and cross-year switch", () => {
  const cases = [
    ["2026-12-25T18:00:00+08:00", "2026-12-28 09:00"],
    ["2026-12-27T10:00:00+08:00", "2026-12-28 09:00"],
    ["2026-09-20T10:00:00+08:00", "2026-09-21 09:00"], // Sunday makeup workday
    ["2026-10-10T10:00:00+08:00", "2026-10-12 09:00"], // Saturday makeup workday
    ["2026-01-01T09:30:00+08:00", "2026-01-05 09:00"], // New Year holiday; Jan 4 is a Sunday makeup workday
    ["2026-05-05T10:00:00+08:00", "2026-05-06 09:00"], // last day of Labour Day holiday
    ["2026-10-05T10:00:00+08:00", "2026-10-08 09:00"],
    ["2026-10-07T10:00:00+08:00", "2026-10-08 09:00"], // last day of National Day holiday
    ["2026-12-31T18:00:00+08:00", "2027-01-04 09:00"],
    ["2027-02-05T10:00:00+08:00", "2027-02-15 09:00"], // first day of Spring Festival holiday
    ["2027-02-08T10:00:00+08:00", "2027-02-15 09:00"],
    ["2027-02-14T10:00:00+08:00", "2027-02-15 09:00"], // Sunday makeup workday
    ["2027-06-09T10:00:00+08:00", "2027-06-10 09:00"],
    ["2027-09-15T10:00:00+08:00", "2027-09-16 09:00"],
  ]
  for (const [time, next] of cases) {
    const w = format.deepseekPricingWindow(time)
    assert.equal(w.period, "offPeak", time)
    assert.equal(w.nextText, next, time)
  }
  const afterHoliday = format.deepseekPricingWindow("2026-10-08T09:00:00+08:00")
  assert.equal(afterHoliday.period, "peak")
  assert.equal(afterHoliday.nextText, "2026-10-08 12:00")
  // An uncovered year must not invent dates or claim a price.
  const unknown = format.deepseekPricingWindow("2028-01-03T09:00:00+08:00")
  assert.equal(unknown.period, "unknown")
  assert.equal(unknown.nextAt, null)
  assert.equal(format.deepseekPricingWindow("invalid").period, "unknown")
  assert.equal(format.deepseekPricingWindow("2027-12-31T18:00:00+08:00").nextAt, null)
})

test("DeepSeek capsule keeps balance warning while showing pricing period in tooltip", () => {
  const quota = { ok: true, kind: "deepseek", available: false, balance: { total: 0, currency: "CNY" } }
  const summary = format.pillSummary(quota, "2026-12-28T09:00:00+08:00")
  assert.equal(summary.label, "DeepSeek ¥0.00（峰）")
  assert.equal(summary.tone, "danger")
  assert.match(summary.title, /高峰/)
  const offPeak = format.pillSummary(quota, "2026-12-28T12:00:00+08:00")
  assert.equal(offPeak.label, "DeepSeek ¥0.00（谷）")
  assert.equal(offPeak.tone, "danger")
  assert.match(offPeak.title, /低谷/)
})

test("real Psychoscript quota panel renders pricing and redraws at a boundary without re-fetching balances", async () => {
  let now = Date.parse("2026-12-28T08:59:50+08:00")
  class MockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  const uiFormat = loadGuiModule("../gui/format.js", { Date: MockDate })
  const ui = new Proxy({}, { get: (_, kind) => (...args) => ({ kind, args }) })
  const registrations = {}
  const calls = []
  const timers = []
  const signal = {
    version: 0, listeners: [],
    Version() { return this.version },
    Connect(fn) { this.listeners.push(fn) },
    Fire() { this.version++; this.listeners.forEach(fn => fn()) },
  }
  const balance = { currency: "CNY", total: 42, granted: 0, toppedUp: 42 }
  const goMeter = (percent, used, limit, resetsAt = "2026-12-29T08:20:00.000Z") => ({
    percent, used, limit, remaining: limit - used, resetsAt,
  })
  const goStatus = (percent, used) => ({
    ok: true, productLabel: "Go", access: null,
    month: goMeter(percent, used, 60),
    meters: { rolling: goMeter(8, 0.96, 12), weekly: goMeter(40, 12, 30) },
  })
  const goAccounts = [
    { id: "current", name: "主号", keyHint: "尾号 1111", current: true, ok: true, status: goStatus(29, 17.4), error: null },
    { id: "extra-1", name: "备用号", keyHint: "尾号 2222", current: false, ok: true, status: goStatus(14, 8.4), error: null },
    { id: "extra-2", name: "失效号", keyHint: "尾号 3333", current: false, ok: false, status: null, error: "认证失败（HTTP 401）" },
  ]
  const services = {
    Server: {
      async RpcAsync(_id, method) {
        calls.push(method)
        const output = method === "snapshot"
          ? {
              ok: true, updatedAt: now, settings: { refreshMinutes: 60 },
              deepseek: { configured: true, ok: true, balance: { primary: balance, infos: [balance], isAvailable: true } },
              go: { configured: true, ok: true, error: null, status: goStatus(29, 17.4), accounts: goAccounts, models: { configured: [], unconfigured: [] } },
            }
          : method === "modelQuota"
            ? { ok: true, kind: "deepseek", available: true, balance }
            : { ok: true, settings: { refreshMinutes: 60 } }
        return { ok: true, json: { output } }
      },
    },
    Layout: { PanelState: () => "visible", OpenPanel() {} },
    Dialog: { IsOpen: () => false, Open() {} },
    Sessions: { Routed: () => ({ id: "session" }), RoutedChanged: { Connect() {} } },
    Composer: { Model: () => ({ providerId: "deepseek", modelId: "deepseek-flash" }) },
    System: { OpenExternal() {} },
    Toast: {},
  }
  const ctx = {
    GetService: name => services[name],
    CreateSignal: () => signal,
    CreateEditor: value => ({ Text: () => value, SetText(v) { value = v } }),
    AddSlot: item => { registrations.slot = item; return { Refresh() {} } },
    AddCommand: item => { registrations[item.id] = item },
    AddPanel: item => { registrations.panel = item },
    AddDialog: item => { registrations.dialog = item },
  }
  const run = loadGuiModule("../gui/init.js", {
    Date: MockDate,
    require: name => name === "@opencode/plugin" ? { defineWindow: fn => fn } : name === "@opencode/ui" ? ui : uiFormat,
    task: { delay: (_seconds, fn) => timers.push(fn), defer: fn => queueMicrotask(fn) },
  })
  run(ctx)
  registrations.open.run()
  await new Promise(resolve => setImmediate(resolve))
  const view = { Memo: (_name, _key, fn) => fn() }
  const render = () => registrations.panel.render(view, { sessionId: "session" })
  const overview = render()
  assert.match(JSON.stringify(overview), /官方计费：低谷/)
  function findButton(node, key) {
    if (!node || typeof node !== "object") return null
    if (node.kind === "button" && node.args[0].key === key) return node.args[0]
    for (const value of Object.values(node)) {
      const found = findButton(value, key)
      if (found) return found
    }
    return null
  }
  findButton(overview, "tab:deepseek").onPress()
  let rendered = JSON.stringify(render())
  assert.match(rendered, /官方计费时段（北京时间）/)
  assert.match(rendered, /高峰的 50%/)
  assert.match(rendered, /按北京时间与内置节假日表估算/)
  assert.match(rendered, /link:查看官方价格/)
  assert.match(rendered, /2026-12-28 09:00 · 高峰/)
  const rpcCount = calls.length
  const version = signal.Version()
  now = Date.parse("2026-12-28T09:00:20+08:00")
  timers.shift()()
  assert.ok(signal.Version() > version)
  assert.equal(calls.length, rpcCount)
  rendered = JSON.stringify(render())
  assert.match(rendered, /模型 Token 高峰计价/)
  assert.match(rendered, /2026-12-28 12:00 · 低谷/)
  assert.match(rendered, /¥42\.00/)

  // Go 标签：多账号全部展示，当前账号置顶并带“当前使用”标记，单个账号失败不影响其他账号。
  findButton(render(), "tab:go").onPress()
  rendered = JSON.stringify(render())
  assert.match(rendered, /Go 账号（3）/)
  assert.match(rendered, /当前使用/)
  assert.match(rendered, /主号/)
  assert.match(rendered, /尾号 1111/)
  assert.match(rendered, /备用号/)
  assert.match(rendered, /尾号 2222/)
  assert.match(rendered, /失效号/)
  assert.match(rendered, /认证失败（HTTP 401）/)
  assert.match(rendered, /29%/)
  assert.match(rendered, /14%/)
  assert.ok(rendered.indexOf("主号") < rendered.indexOf("备用号"))
  assert.ok(rendered.indexOf("备用号") < rendered.indexOf("失效号"))
})
