"use strict"

/**
 * opencode-quota-dashboard GUI half for OpenCode Desktop 2.6+ (Psychoscript).
 *
 * The server half (src/index.ts) keeps all credentials and exposes the typed
 * RPC contract from src/rpc.ts. This window half only calls that RPC and draws
 * native UI nodes with @opencode/ui.
 */

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const format = require("./format.js")

const RPC_ID = "quota-dashboard"

const RANGES = [
  { key: "3d", label: "3 天" },
  { key: "7d", label: "7 天" },
  { key: "30d", label: "30 天" },
]

const TABS = [
  { key: "overview", label: "概览" },
  { key: "go", label: "Go" },
  { key: "deepseek", label: "DeepSeek" },
  { key: "glm", label: "GLM" },
  { key: "mimo", label: "MiMo" },
  { key: "settings", label: "设置" },
]

const REFRESH_OPTIONS = [
  { value: "1", label: "1 分钟" },
  { value: "5", label: "5 分钟" },
  { value: "15", label: "15 分钟" },
  { value: "30", label: "30 分钟" },
  { value: "60", label: "60 分钟" },
]

/* ------------------------------------------------------------------------- */
/* Small pure helpers                                                         */
/* ------------------------------------------------------------------------- */

function num(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback)
}

function clean(items) {
  const out = []
  const list = Array.isArray(items) ? items : [items]
  for (const item of list) {
    if (item === null || item === undefined || item === false) continue
    if (Array.isArray(item)) {
      for (const inner of clean(item)) out.push(inner)
    } else {
      out.push(item)
    }
  }
  return out
}

function errorText(cause) {
  if (cause === null || cause === undefined) return "未知错误"
  if (typeof cause === "string") return cause
  if (cause.message) return String(cause.message)
  return String(cause)
}

function clampPercent(value) {
  const n = num(value, 0)
  return Math.max(0, Math.min(100, n))
}

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Layout = ctx.GetService("Layout")
  const Dialog = ctx.GetService("Dialog")
  const Sessions = ctx.GetService("Sessions")
  const Composer = ctx.GetService("Composer")
  const System = ctx.GetService("System")
  const Toast = ctx.GetService("Toast")

  const changed = ctx.CreateSignal()

  const state = {
    tab: "overview",
    range: "7d",
    chartMode: "cost",
    snapshot: null,
    loading: false,
    saving: false,
    error: null,
    seeded: false,
    draft: null,
    settings: null,
    lastSnapshotAt: 0,
    // Composer pill
    modelQuota: null,
    modelQuotaKey: "",
    requestedKey: "",
  }

  let disposed = false
  if (ctx.Disposing && ctx.Disposing.Connect) {
    ctx.Disposing.Connect(() => {
      disposed = true
    })
  }

  // Host-owned text fields. Create once in setup so typing/caret survive redraws.
  const editors = {
    deepseekBaseUrl: ctx.CreateEditor("https://api.deepseek.com"),
    glmBaseUrl: ctx.CreateEditor("https://open.bigmodel.cn"),
    mimoKey: ctx.CreateEditor(""),
    mimoTokenPlanKey: ctx.CreateEditor(""),
    goAccounts: ctx.CreateEditor(""),
  }
  for (const id of format.GO_FOCUS_MODELS) editors[`quota:${id}`] = ctx.CreateEditor("")

  /* ----------------------------------------------------------------------- */
  /* Server RPC and state sync                                               */
  /* ----------------------------------------------------------------------- */

  async function rpc(method, input) {
    const res = await Server.RpcAsync(RPC_ID, method, input || {})
    if (!res || !res.ok) {
      const body = res && res.json
      const message =
        (body && (body.message || body.error || body._tag)) ||
        (res && res.error) ||
        `HTTP ${res && res.status ? res.status : "?"}`
      throw new Error(String(message))
    }
    const body = res.json || {}
    return body.output !== undefined ? body.output : body
  }

  function draftFromSettings(settings) {
    const s = format.normalizeSettings(settings)
    return {
      refreshMinutes: s.refreshMinutes,
      floatingCard: s.floatingCard,
      deepseek: s.deepseek,
      go: s.go,
      glm: s.glm,
      mimo: s.mimo,
      autoCalibrate: s.autoCalibrate,
    }
  }

  function syncSettings(settings, syncEditors) {
    const s = format.normalizeSettings(settings)
    state.settings = s
    state.draft = draftFromSettings(s)
    if (!syncEditors) return
    editors.deepseekBaseUrl.SetText(String(s.deepseekBaseUrl || ""))
    editors.glmBaseUrl.SetText(String(s.glmBaseUrl || ""))
    editors.mimoKey.SetText("")
    editors.mimoTokenPlanKey.SetText("")
    editors.goAccounts.SetText("")
    for (const id of format.GO_FOCUS_MODELS) {
      const value = s.modelQuotas && s.modelQuotas[id] !== undefined ? String(s.modelQuotas[id]) : ""
      editors[`quota:${id}`].SetText(value)
    }
  }

  function refreshMinutesMs() {
    const minutes = state.settings ? num(state.settings.refreshMinutes, 5) : 5
    return Math.max(1, minutes) * 60 * 1000
  }

  async function refreshSnapshot(force) {
    if (state.loading) return
    state.loading = true
    state.error = null
    changed.Fire()
    try {
      const model = Composer.Model()
      const input = { preset: state.range, force: !!force }
      if (model) input.currentModel = { provider: model.providerId, model: model.modelId }
      const out = await rpc("snapshot", input)
      if (!out || out.ok === false) throw new Error((out && out.error) || "额度读取失败")
      state.snapshot = out
      state.lastSnapshotAt = Date.now()
      if (!state.seeded) {
        state.seeded = true
        syncSettings(out.settings, true)
      } else if (out.settings) {
        state.settings = format.normalizeSettings(out.settings)
      }
    } catch (cause) {
      state.error = errorText(cause)
    } finally {
      state.loading = false
      changed.Fire()
    }
  }

  async function refreshBadge() {
    try {
      const out = await rpc("badge", {})
      if (out && out.ok !== false && out.settings) {
        state.settings = format.normalizeSettings(out.settings)
        if (!state.seeded && !state.draft) state.draft = draftFromSettings(state.settings)
        changed.Fire()
      }
    } catch (cause) {
      // Badge failures stay quiet; the panel reports errors itself.
    }
  }

  function buildPatch() {
    const d = state.draft || draftFromSettings(state.settings)
    const quotas = {}
    for (const id of format.GO_FOCUS_MODELS) {
      const text = editors[`quota:${id}`].Text().trim()
      const value = Number(text)
      if (text !== "" && Number.isFinite(value) && value > 0) quotas[id] = value
    }
    const patch = {
      refreshMinutes: Math.max(1, num(d.refreshMinutes, 5)),
      floatingCard: !!d.floatingCard,
      deepseek: !!d.deepseek,
      go: !!d.go,
      glm: !!d.glm,
      mimo: !!d.mimo,
      autoCalibrate: !!d.autoCalibrate,
      modelQuotas: quotas,
      deepseekBaseUrl: editors.deepseekBaseUrl.Text().trim(),
      glmBaseUrl: editors.glmBaseUrl.Text().trim(),
    }
    const mimoKey = editors.mimoKey.Text().trim()
    const mimoTokenPlanKey = editors.mimoTokenPlanKey.Text().trim()
    const goAccounts = editors.goAccounts.Text().trim()
    if (mimoKey !== "") patch.mimoKey = mimoKey
    if (mimoTokenPlanKey !== "") patch.mimoTokenPlanKey = mimoTokenPlanKey
    if (goAccounts !== "") patch.goAccounts = goAccounts
    return patch
  }

  async function saveSettings(override) {
    if (state.saving) return
    const patch = override || buildPatch()
    state.saving = true
    state.error = null
    changed.Fire()
    try {
      const out = await rpc("saveSettings", patch)
      if (!out || out.ok === false) throw new Error((out && out.error) || "保存失败")
      if (out.settings) {
        state.seeded = true
        syncSettings(out.settings, true)
      }
      if (Toast && Toast.Success) Toast.Success("额度设置已保存")
      await refreshSnapshot(true)
      await refreshBadge()
    } catch (cause) {
      state.error = errorText(cause)
    } finally {
      state.saving = false
      changed.Fire()
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Composer pill                                                           */
  /* ----------------------------------------------------------------------- */

  function modelKeyOf(model) {
    return model ? `${model.providerId}/${model.modelId}` : ""
  }

  async function refreshModelQuota(key, model) {
    let out
    try {
      out = await rpc("modelQuota", { provider: model.providerId, model: model.modelId })
    } catch (cause) {
      out = { ok: false, error: errorText(cause) }
    }
    const currentKey = modelKeyOf(Composer.Model())
    if (currentKey !== key) return
    state.modelQuota = out
    state.modelQuotaKey = key
    changed.Fire()
  }

  function kickModelQuota(model) {
    const key = modelKeyOf(model)
    if (!key || key === state.requestedKey) return
    state.requestedKey = key
    void refreshModelQuota(key, model)
  }

  function maybeRefreshModelQuota() {
    const model = Composer.Model()
    if (!model) {
      state.requestedKey = ""
      if (state.modelQuota || state.modelQuotaKey) {
        state.modelQuota = null
        state.modelQuotaKey = ""
        changed.Fire()
      }
      return
    }
    kickModelQuota(model)
  }

  /** Pure read of the cached summary for the composer's current model. */
  function pillIsVisible() {
    if (state.settings && state.settings.floatingCard === false) return null
    const model = Composer.Model()
    if (!model) return null
    const key = modelKeyOf(model)
    if (key !== state.modelQuotaKey) return null
    const v = format.pillSummary(state.modelQuota)
    if (!v) return null
    const out = { label: v.label }
    if (v.title) out.title = v.title
    if (v.tone) out.tone = v.tone
    return out
  }

  /** Starts a modelQuota request when the composer's model changed (deduplicated). */
  function ensurePillFresh() {
    if (state.settings && state.settings.floatingCard === false) return
    const model = Composer.Model()
    if (!model) return
    kickModelQuota(model)
  }

  /* ----------------------------------------------------------------------- */
  /* Navigation                                                              */
  /* ----------------------------------------------------------------------- */

  function panelIsOpen() {
    try {
      return Layout.PanelState("quota") === "visible" || Dialog.IsOpen("quota-dialog")
    } catch (cause) {
      return false
    }
  }

  function ensureVisibleData() {
    if (!panelIsOpen()) return
    if (!state.snapshot && !state.loading) {
      task.defer(() => {
        if (!state.snapshot && !state.loading && panelIsOpen()) void refreshSnapshot(false)
      })
    } else if (state.snapshot && !state.loading && Date.now() - state.lastSnapshotAt > refreshMinutesMs()) {
      task.defer(() => {
        if (!state.loading && panelIsOpen()) void refreshSnapshot(false)
      })
    }
  }

  function openQuota(targetTab) {
    if (targetTab) state.tab = targetTab
    if (!state.snapshot && !state.loading) {
      void refreshSnapshot(false)
    } else if (state.snapshot && !state.loading && Date.now() - state.lastSnapshotAt > refreshMinutesMs()) {
      void refreshSnapshot(false)
    }
    changed.Fire()
    const session = Sessions.Routed()
    if (session) {
      Layout.OpenPanel("quota", { sessionId: session.id })
    } else {
      Dialog.Open("quota-dialog")
    }
  }

  function openUrl(url) {
    if (!url) return
    try {
      System.OpenExternal(String(url))
    } catch (cause) {
      // ignore
    }
  }

  /* ----------------------------------------------------------------------- */
  /* UI building blocks                                                      */
  /* ----------------------------------------------------------------------- */

  function text(content, props) {
    return ui.text(String(content), props || {})
  }

  function row(props, children) {
    return ui.row(props, clean(children))
  }

  function col(props, children) {
    return ui.col(props, clean(children))
  }

  function spacer() {
    return ui.spacer()
  }

  function card(title, children, options) {
    const o = options || {}
    const border = o.tone === "danger" ? "status-danger" : o.tone === "warn" ? "status-warning" : "border-weak"
    return col({ gap: 6, pad: 10, fill: "surface-1", border, radius: 10, grow: 1, minW: 0 }, [
      title ? text(title, { size: 11, color: "text-weak", weight: "medium", wrap: true }) : null,
      clean(children),
      o.hint ? text(o.hint, { size: 10, color: "text-weak", wrap: true }) : null,
    ])
  }

  function metric(label, value, hint) {
    return col({ gap: 2, grow: 1, minW: 0 }, [
      label ? text(label, { size: 11, color: "text-weak" }) : null,
      text(value, { size: 20, weight: "semibold", wrap: true }),
      hint ? text(hint, { size: 10, color: "text-weak", wrap: true }) : null,
    ])
  }

  function progress(value) {
    const pct = clampPercent(value)
    const color = pct >= 90 ? "status-danger" : pct >= 70 ? "status-warning" : "status-success"
    const filled = Math.max(pct, 0.01)
    const empty = Math.max(100 - pct, 0.01)
    return row({ w: "full", h: 6, gap: 0, radius: 999, fill: "surface-3", clip: true }, [
      ui.box({ key: "fill", h: 6, grow: filled, fill: color }),
      ui.box({ key: "rest", h: 6, grow: empty }),
    ])
  }

  function notice(kind, content) {
    const border = kind === "danger" ? "status-danger" : kind === "warn" ? "status-warning" : "accent"
    const children = Array.isArray(content) ? content : [text(content, { size: 12, wrap: true })]
    return col({ gap: 4, w: "full", pad: 8, fill: "surface-1", border, radius: 8 }, clean(children))
  }

  function kvRow(label, value) {
    return row({ w: "full", gap: 10, py: 4, align: "center" }, [
      text(label, { size: 12, color: "text-weak", w: 96, shrink: false }),
      text(value, { size: 12, grow: 1, wrap: true, selectable: true }),
    ])
  }

  function sectionTitle(value) {
    return text(value, { size: 12, weight: "semibold", mt: 2 })
  }

  function consoleButton(url, label) {
    if (!url) return null
    return ui.button({
      key: `link:${label}`,
      text: label,
      size: "small",
      variant: "ghost",
      onPress: () => openUrl(url),
    })
  }

  function statusPill(value) {
    return ui.pill({ text: value, tone: "success" })
  }

  function settingRow(title, hint, control) {
    return row({ w: "full", gap: 12, py: 6, align: "center" }, [
      col({ gap: 2, grow: 1, minW: 0 }, [
        text(title, { size: 12 }),
        hint ? text(hint, { size: 10, color: "text-weak", wrap: true }) : null,
      ]),
      control,
    ])
  }

  /* ----------------------------------------------------------------------- */
  /* Chart                                                                   */
  /* ----------------------------------------------------------------------- */

  function chart(daily, mode, currency) {
    const rows = Array.isArray(daily) ? daily : []
    if (!rows.length) return text("暂无按日数据", { size: 11, color: "text-weak" })
    const valueOf = (r) => num(mode === "cost" ? r && r.cost : r && r.tokens, 0)
    const values = rows.map(valueOf)
    const max = Math.max(1, Math.max.apply(null, values))
    const total = values.reduce((sum, v) => sum + v, 0)
    const fmt = (v) => (mode === "cost" ? format.formatMoney(v, currency) : format.formatTokens(v))
    const bars = rows.map((r, i) => {
      const value = values[i]
      const pct = value > 0 ? Math.max(4, Math.min(100, (value / max) * 100)) : 0
      const date = r && r.date !== undefined ? String(r.date) : String(i + 1)
      return ui.col({
        key: date,
        grow: 1,
        h: pct > 0 ? `${pct}%` : 3,
        fill: pct > 0 ? "accent" : "surface-3",
        radius: 2,
        opacity: pct > 0 ? 0.9 : 0.3,
        help: `${date} · ${fmt(value)}`,
      })
    })
    const first = rows[0] && rows[0].date ? String(rows[0].date) : ""
    const last = rows[rows.length - 1] && rows[rows.length - 1].date ? String(rows[rows.length - 1].date) : ""
    return col({ w: "full", gap: 4 }, [
      row({ w: "full", h: 96, gap: 2, align: "end" }, bars),
      row({ w: "full", justify: "between" }, [
        text(first, { size: 10, color: "text-weak" }),
        text(last, { size: 10, color: "text-weak" }),
      ]),
      row({ w: "full", gap: 14, wrap: true }, [
        text(`合计 ${fmt(total)}`, { size: 11, color: "text-weak" }),
        text(`日均 ${fmt(total / Math.max(1, rows.length))}`, { size: 11, color: "text-weak" }),
      ]),
    ])
  }

  /* ----------------------------------------------------------------------- */
  /* Tabs: Overview                                                          */
  /* ----------------------------------------------------------------------- */

  function overviewTab(snap) {
    const ds = snap.deepseek || {}
    const go = snap.go || {}
    const glm = snap.glm || {}
    const mimo = snap.mimo || {}
    const badge = snap.badge || {}
    const credentials = snap.credentials || {}

    const dsBalance = ds.balance && ds.balance.primary ? ds.balance.primary : null
    const dsPricing = format.deepseekPricingWindow()
    const goMonth = go.status && go.status.month ? go.status.month : null
    const glmBalance = glm.balance || null
    const mimoBalance = mimo.balance || null

    const notes = []
    if (badge.critical) {
      const parts = []
      if (badge.deepseekCritical) parts.push("DeepSeek 余额不足或不可用；")
      if (badge.goCritical) parts.push("Go 本月用量已超过 90%；")
      notes.push(notice("danger", `有额度需要关注：${parts.join("")}`))
    } else if (badge.warn) {
      notes.push(notice("warn", "Go 本月用量已超过 70%，注意剩余额度。"))
    }

    const dsCard = card(
      "DeepSeek 余额",
      [
        metric(
          "",
          dsBalance ? format.formatMoney(dsBalance.total, dsBalance.currency) : "—",
          ds.ok ? (ds.balance && ds.balance.isAvailable ? "可用" : "不可用") : ds.error || "未配置",
        ),
        text(`官方计费：${dsPricing.label}（北京时间）`, { size: 10, color: "text-weak", wrap: true }),
      ],
      { tone: ds.ok && dsBalance && num(dsBalance.total) <= 0 ? "danger" : "normal" },
    )

    const goCard = card(
      "OpenCode Go",
      [
        metric(
          "",
          goMonth ? format.formatPercent(goMonth.percent) : "—",
          goMonth
            ? `已用 $${num(goMonth.used).toFixed(2)} / $${num(goMonth.limit).toFixed(0)}`
            : go.error || "未配置",
        ),
      ],
      { tone: badge.goCritical ? "danger" : badge.goWarn ? "warn" : "normal" },
    )

    const glmCard = card(
      "GLM / Z.AI",
      [
        metric(
          "",
          glm.ok ? format.formatMoney(glmBalance ? glmBalance.available : undefined, (glmBalance && glmBalance.currency) || "CNY") : "—",
          glm.ok ? `累计消费 ${format.formatMoney(glmBalance ? glmBalance.spent : undefined, "CNY")}` : glm.error || "未配置",
        ),
      ],
      { tone: glm.ok && glmBalance && num(glmBalance.available) <= 0 ? "danger" : "normal" },
    )

    const mimoCard = card(
      "MiMo",
      [
        metric(
          "",
          mimo.ok ? format.formatMoney(mimoBalance ? mimoBalance.total : undefined, (mimoBalance && mimoBalance.currency) || "CNY") : "—",
          mimo.configured ? (mimo.ok ? "可用" : mimo.error || "读取失败") : "未连接 Xiaomi",
        ),
      ],
      { tone: "normal" },
    )

    return col({ w: "full", gap: 10 }, [
      clean(notes),
      row({ w: "full", gap: 8, align: "stretch" }, [dsCard, goCard]),
      row({ w: "full", gap: 8, align: "stretch" }, [glmCard, mimoCard]),
      col({ w: "full", gap: 0 }, [
        sectionTitle("凭据来源"),
        kvRow("DeepSeek", format.sourceText(credentials.deepseek)),
        kvRow("OpenCode Go", format.sourceText(credentials.go)),
        kvRow("GLM / Z.AI", format.sourceText(credentials.glm)),
        kvRow("MiMo", format.sourceText(credentials.mimo)),
      ]),
      row({ w: "full", gap: 6, wrap: true }, [
        consoleButton(ds.consoleUrl, "DeepSeek 控制台"),
        consoleButton(go.consoleUrl, "Go 控制台"),
        consoleButton(glm.consoleUrl, "GLM 控制台"),
        consoleButton(mimo.consoleUrl, "MiMo 控制台"),
        ui.button({
          key: "open-settings",
          text: "设置",
          size: "small",
          variant: "ghost",
          onPress: () => {
            state.tab = "settings"
            changed.Fire()
          },
        }),
      ]),
      text(`构建 ${snap.build || "—"} · 更新于 ${format.formatTime(snap.updatedAt)}`, {
        size: 10,
        color: "text-weak",
      }),
    ])
  }

  /* ----------------------------------------------------------------------- */
  /* Tabs: Go                                                                */
  /* ----------------------------------------------------------------------- */

  function goAccountCard(account) {
    const acc = account || {}
    const st = acc.status && acc.status.ok !== false ? acc.status : null
    const month = st && st.month ? st.month : null
    const header = row({ w: "full", gap: 6, align: "center", justify: "between", wrap: true }, [
      row({ gap: 6, align: "center", wrap: true }, [
        text(acc.name || "Go 账号", { size: 13, weight: "semibold", wrap: true }),
        acc.current ? statusPill("当前使用") : null,
      ]),
      text(acc.keyHint || "", { size: 10, color: "text-weak" }),
    ])
    if (!month) {
      const message = acc.error || (st && st.error) || (acc.ok ? "该账号暂无可用本期用量池" : "读取失败")
      return card("", [header, text(message, { size: 12, wrap: true })], { tone: acc.ok ? "normal" : "danger" })
    }
    const pct = num(month.percent)
    const meters = st.meters || {}
    const rolling = meters.rolling || {}
    const weekly = meters.weekly || {}
    return card("", [
      header,
      row({ gap: 8, align: "end", wrap: true }, [
        text(format.formatPercent(month.percent), { size: 24, weight: "bold" }),
        text(`$${num(month.used).toFixed(2)} / $${num(month.limit).toFixed(0)}`, { size: 11, color: "text-weak" }),
      ]),
      progress(pct),
      row({ w: "full", gap: 8, align: "start", wrap: true }, [
        metric("剩余", `$${num(month.remaining).toFixed(2)}`),
        metric("重置", month.resetsAt ? format.formatDate(month.resetsAt) : "—", month.resetsAt ? format.formatClock(month.resetsAt) : undefined),
        metric(
          "5 小时",
          rolling.limit ? format.formatPercent(rolling.percent) : "—",
          rolling.limit ? `$${num(rolling.used).toFixed(2)} / $${num(rolling.limit).toFixed(0)}` : undefined,
        ),
        metric(
          "本周",
          weekly.limit ? format.formatPercent(weekly.percent) : "—",
          weekly.limit ? `$${num(weekly.used).toFixed(2)} / $${num(weekly.limit).toFixed(0)}` : undefined,
        ),
      ]),
    ], { tone: pct >= 90 ? "danger" : pct >= 70 ? "warn" : "normal" })
  }

  function goTab(goInput) {
    const go = goInput || {}
    const status = go.status || null
    const month = status && status.month ? status.month : null
    const models = go.models || null
    const accounts = Array.isArray(go.accounts) ? go.accounts : []
    const showAccountList = accounts.length > 1 || accounts.some((account) => !account.current)
    const configuredRows = models && Array.isArray(models.configured) ? models.configured : []
    const unconfiguredRows = models && Array.isArray(models.unconfigured) ? models.unconfigured : []
    const calibration = models && models.calibration ? models.calibration : null

    const out = []
    if (!go.configured) {
      out.push(notice("info", "未找到 OpenCode Go 凭据。请在 OpenCode 里运行 /connect，选择 OpenCode Go 并粘贴 key。"))
    }
    if (go.configured && go.error) out.push(notice("danger", go.error))

    if (showAccountList) {
      out.push(
        col({ w: "full", gap: 6 }, [
          sectionTitle(`Go 账号（${accounts.length}）`),
          clean(accounts.map((account) => goAccountCard(account))),
        ]),
      )
    } else {
      if (month) {
        const pct = num(month.percent)
        out.push(
          card(
            `本期用量池${status && status.productLabel ? ` · ${status.productLabel}` : ""}`,
            [
              row({ gap: 8, align: "end" }, [
                text(format.formatPercent(month.percent), { size: 30, weight: "bold" }),
                text(`$${num(month.used).toFixed(2)} / $${num(month.limit).toFixed(0)}`, { size: 11, color: "text-weak" }),
              ]),
              progress(pct),
              row({ w: "full", gap: 8, align: "start" }, [
                metric("剩余", `$${num(month.remaining).toFixed(2)}`),
                metric("重置", month.resetsAt ? format.formatDate(month.resetsAt) : "—", month.resetsAt ? format.formatClock(month.resetsAt) : undefined),
                metric("本期开始", status && status.access && status.access.startsAt ? format.formatDate(status.access.startsAt) : "—"),
              ]),
            ],
            { tone: pct >= 90 ? "danger" : pct >= 70 ? "warn" : "normal", hint: status && status.priceLabel ? status.priceLabel : undefined },
          ),
        )
      }

      if (status && status.meters) {
        const rolling = status.meters.rolling || {}
        const weekly = status.meters.weekly || {}
        out.push(
          row({ w: "full", gap: 8, align: "stretch" }, [
            card("5 小时窗口", [
              text(format.formatPercent(rolling.percent), { size: 18, weight: "semibold" }),
              progress(rolling.percent),
              text(`$${num(rolling.used).toFixed(2)} / $${num(rolling.limit).toFixed(0)}`, { size: 10, color: "text-weak" }),
            ]),
            card("本周窗口", [
              text(format.formatPercent(weekly.percent), { size: 18, weight: "semibold" }),
              progress(weekly.percent),
              text(`$${num(weekly.used).toFixed(2)} / $${num(weekly.limit).toFixed(0)}`, { size: 10, color: "text-weak" }),
            ]),
          ]),
        )
      }
    }

    if (configuredRows.length > 0) {
      const cards = configuredRows.map((model, index) => {
        const percent = model.periodPercent !== undefined && model.periodPercent !== null ? model.periodPercent : model.percent
        const used = model.periodUsed !== undefined && model.periodUsed !== null ? model.periodUsed : model.used
        const remaining = model.periodRemaining !== undefined && model.periodRemaining !== null ? model.periodRemaining : model.remaining
        const pctValue = percent === null || percent === undefined ? null : num(percent)
        const pills = []
        if (model.current) pills.push(statusPill("当前"))
        if (model.calibrated) pills.push(statusPill("自动校准"))
        return card(
          model.label || model.id || `模型 ${index + 1}`,
          [
            row({ w: "full", gap: 8, align: "center", justify: "between" }, [
              text(pctValue === null ? "—" : format.formatPercent(pctValue), { size: 18, weight: "semibold" }),
              row({ gap: 4 }, pills),
            ]),
            progress(pctValue === null ? 0 : pctValue),
            text(
              `本期折算 已用 $${num(used).toFixed(2)} / $${num(model.limit).toFixed(0)} · 剩余 $${num(remaining).toFixed(2)} · ${format.formatTokens(model.tokens)} tokens`,
              { size: 10, color: "text-weak", wrap: true },
            ),
            model.periodUsed !== undefined
              ? text(`30 天原始 $${num(model.used).toFixed(2)} / $${num(model.limit).toFixed(0)}`, {
                  size: 10,
                  color: "text-weak",
                  wrap: true,
                })
              : null,
          ],
          { tone: model.over || (pctValue !== null && pctValue >= 90) ? "danger" : pctValue !== null && pctValue >= 70 ? "warn" : "normal" },
        )
      })
      out.push(col({ w: "full", gap: 6 }, [sectionTitle("分模型额度"), clean(cards)]))
    }

    if (calibration) {
      if (calibration.applied) {
        const label = format.GO_MODEL_LABELS[calibration.model] || calibration.model
        const periodScale = calibration.periodScale
          ? `（30 天原始 × ${format.formatPercent(num(calibration.periodScale) * 100)}）`
          : ""
        out.push(
          notice(
            "info",
            `自动校准：${label} 本期上限约 $${calibration.candidate}（置信度 ${calibration.confidence}，份额 ${format.formatPercent(num(calibration.share) * 100)}）。分模型百分比按本期折算${periodScale}，与总池口径对齐；每张卡片第二行保留 30 天原始用量。官方只给总池，分模型条是同一池的标价刻度，不能相加。`,
          ),
        )
      } else {
        out.push(notice("info", `自动校准未应用：${calibration.reason || "未知"}`))
      }
    }

    if (unconfiguredRows.length > 0) {
      out.push(
        col({ w: "full", gap: 0 }, [
          sectionTitle("其他已用量"),
          clean(
            unconfiguredRows.map((item, i) => {
              const value = item.periodUsed !== undefined && item.periodUsed !== null ? item.periodUsed : num(item.used)
              return kvRow(
                item.label || item.id || `模型 ${i + 1}`,
                `$${num(value).toFixed(2)} · ${format.formatTokens(item.tokens)} tokens`,
              )
            }),
          ),
        ]),
      )
    }

    out.push(consoleButton(go.usageUrl, "打开 Go 用量页"))
    return col({ w: "full", gap: 10 }, clean(out))
  }

  /* ----------------------------------------------------------------------- */
  /* Tabs: DeepSeek                                                          */
  /* ----------------------------------------------------------------------- */

  function deepseekPricingCard() {
    const pricing = format.deepseekPricingWindow()
    const tone = pricing.period === "peak" ? "warning" : pricing.period === "offPeak" ? "success" : undefined
    return card("官方计费时段（北京时间）", [
      row({ w: "full", gap: 8, align: "center", wrap: true }, [
        ui.pill({ text: pricing.label, tone }),
        text(pricing.rateText, { size: 12, grow: 1, wrap: true }),
      ]),
      kvRow("下次切换", pricing.nextAt ? `${pricing.nextText} · ${pricing.nextLabel}` : "—（请查看官方价格页）"),
      text("周一至周五 09:00–12:00、14:00–18:00 为高峰；周末及中国节假日全天低谷。", {
        size: 10, color: "text-weak", wrap: true,
      }),
      text("按北京时间与内置节假日表估算，仅适用于 DeepSeek 官方模型 Token 计价；第三方接口及实际账单以服务商为准。", {
        size: 10, color: "text-weak", wrap: true,
      }),
      consoleButton(format.DEEPSEEK_PRICING_URL, "查看官方价格"),
    ])
  }

  function deepseekTab(dsInput) {
    const ds = dsInput || {}
    const balance = ds.balance || null
    const primary = balance && balance.primary ? balance.primary : null
    const currency = primary ? primary.currency || "CNY" : "CNY"
    const out = []

    if (!ds.configured) {
      out.push(notice("info", "未找到 DeepSeek 凭据。请在 OpenCode 里运行 /connect，选择 DeepSeek 并粘贴 API key。"))
    }
    if (ds.configured && ds.error) out.push(notice("danger", ds.error))

    if (primary) {
      out.push(
        card(
          "API 余额",
          [
            metric(currency, format.formatMoney(primary.total, currency), balance && balance.isAvailable ? "可用" : "不可用 / 余额不足"),
            row({ w: "full", gap: 8, align: "start" }, [
              metric("赠金", format.formatMoney(primary.granted, currency)),
              metric("充值余额", format.formatMoney(primary.toppedUp, currency)),
            ]),
          ],
          { tone: !(balance && balance.isAvailable) || num(primary.total) <= 0 ? "danger" : "normal" },
        ),
      )
    }

    out.push(deepseekPricingCard())

    const infos = balance && Array.isArray(balance.infos) ? balance.infos : []
    for (const info of infos) {
      out.push(
        kvRow(
          info.currency || "CNY",
          `${format.formatMoney(info.total, info.currency)} · 赠金 ${format.formatMoney(info.granted, info.currency)} · 充值 ${format.formatMoney(info.toppedUp, info.currency)}`,
        ),
      )
    }

    out.push(
      notice(
        "info",
        "OpenCode 只保存 DeepSeek 的 API Key，没有 platform.deepseek.com 的账号登录态，因此不显示官网按日用量。",
      ),
    )
    out.push(consoleButton(ds.consoleUrl, "打开 DeepSeek 控制台"))
    return col({ w: "full", gap: 10 }, clean(out))
  }

  /* ----------------------------------------------------------------------- */
  /* Tabs: GLM                                                               */
  /* ----------------------------------------------------------------------- */

  function glmTab(glmInput) {
    const glm = glmInput || {}
    const balance = glm.balance || null
    const quota = glm.quota || null
    const usage = glm.usage || null
    const daily = usage && Array.isArray(usage.daily) ? usage.daily : []
    const out = []

    if (!glm.configured) {
      out.push(notice("info", "未找到 GLM / Z.AI 凭据。请在 OpenCode 里运行 /connect，选择 Z.AI 并粘贴 API key。"))
    }
    if (glm.configured && glm.error) out.push(notice("danger", glm.error))

    if (balance && balance.ok) {
      const currency = balance.currency || "CNY"
      out.push(
        card(
          "账户余额",
          [
            metric("可用余额", format.formatMoney(balance.available, currency), balance.isAvailable ? "可用" : "余额不足"),
            row({ w: "full", gap: 8, align: "start" }, [
              metric("累计消费", format.formatMoney(balance.spent, "CNY")),
              metric("今日消费", balance.today === null || balance.today === undefined ? "—" : format.formatMoney(balance.today, "CNY")),
              metric("赠金", format.formatMoney(balance.gift, "CNY")),
            ]),
          ],
          { tone: num(balance.available) <= 0 ? "danger" : "normal" },
        ),
      )
    }

    if (quota && quota.hasPlan) {
      const windows = Array.isArray(quota.windows) ? quota.windows : []
      const cards = windows.map((item, index) =>
        card(
          item.label || `窗口 ${index + 1}`,
          [
            row({ justify: "between", align: "end", w: "full" }, [
              text(format.formatPercent(item.percent), { size: 18, weight: "semibold" }),
              text(`${item.used} / ${item.limit}`, { size: 10, color: "text-weak" }),
            ]),
            progress(item.percent),
            item.resetAt
              ? text(`重置 ${format.formatDateTime(item.resetAt)}`, { size: 10, color: "text-weak" })
              : null,
          ],
        ),
      )
      out.push(
        col({ w: "full", gap: 6 }, [
          sectionTitle(`Coding Plan${quota.planName ? ` · ${quota.planName}` : ""}`),
          clean(cards),
        ]),
      )
    }
    if (glm.configured && quota && !quota.hasPlan) {
      out.push(notice("info", `未开通 GLM Coding Plan${quota.error ? `（${quota.error}）` : ""}；余额和本地采样用量仍然可用。`))
    }

    out.push(
      card("按日用量", [
        row({ gap: 4, mb: 2 }, [
          ui.button({
            key: "glm-cost",
            text: "金额",
            size: "small",
            variant: state.chartMode === "cost" ? "contrast" : "ghost",
            onPress: () => {
              state.chartMode = "cost"
              changed.Fire()
            },
          }),
          ui.button({
            key: "glm-tokens",
            text: "Tokens",
            size: "small",
            variant: state.chartMode === "tokens" ? "contrast" : "ghost",
            onPress: () => {
              state.chartMode = "tokens"
              changed.Fire()
            },
          }),
        ]),
        chart(daily, state.chartMode, (usage && usage.currency) || "CNY"),
      ]),
    )

    out.push(
      notice(
        "info",
        "GLM 官方 API 只返回累计消费，没有按日用量。图表从插件运行起按天记录累计消费差，历史会逐步积累；首次运行前几天可能不完整。",
      ),
    )
    out.push(consoleButton(glm.consoleUrl, "打开 GLM 控制台"))
    return col({ w: "full", gap: 10 }, clean(out))
  }

  /* ----------------------------------------------------------------------- */
  /* Tabs: MiMo                                                              */
  /* ----------------------------------------------------------------------- */

  function mimoTab(mimoInput) {
    const mimo = mimoInput || {}
    const balance = mimo.balance || null
    const plan = mimo.plan || null
    const usage = mimo.usage || null
    const daily = usage && Array.isArray(usage.daily) ? usage.daily : []
    const out = []

    if (!mimo.configured) {
      out.push(
        notice("warn", [
          text("未找到 MiMo 凭据。可以在 OpenCode 里运行 /connect，选择 Xiaomi 并粘贴 key，或者在设置里填写 MiMo Key。", {
            size: 12,
            wrap: true,
          }),
          ui.button({
            key: "mimo-settings",
            text: "去设置填写 MiMo Key",
            size: "small",
            variant: "ghost",
            onPress: () => {
              state.tab = "settings"
              changed.Fire()
            },
          }),
        ]),
      )
    }
    if (mimo.configured && mimo.error) out.push(notice("danger", mimo.error))

    if (balance && balance.ok) {
      const currency = balance.currency || "CNY"
      out.push(
        card(
          "账户余额",
          [
            metric("可用余额", format.formatMoney(balance.total, currency), balance.isAvailable ? "可用" : "余额不足"),
            row({ w: "full", gap: 8, align: "start" }, [
              metric("现金", format.formatMoney(balance.cash, currency)),
              metric("赠金", format.formatMoney(balance.gift, currency)),
              metric("冻结", format.formatMoney(balance.frozen, currency)),
            ]),
          ],
          { tone: num(balance.total) <= 0 ? "danger" : "normal" },
        ),
      )
    }

    if (plan && plan.ok) {
      out.push(
        card("Token Plan", [
          row({ justify: "between", align: "end", w: "full" }, [
            text(format.formatPercent(plan.percent), { size: 18, weight: "semibold" }),
            text(`${num(plan.used).toFixed(0)} / ${num(plan.total).toFixed(0)} credits`, { size: 10, color: "text-weak" }),
          ]),
          progress(plan.percent),
          text(
            `剩余 ${num(plan.remaining).toFixed(0)} credits${plan.endAt ? ` · 到期 ${format.formatDate(plan.endAt)}` : ""}`,
            { size: 10, color: "text-weak", wrap: true },
          ),
        ]),
      )
    }
    if (mimo.configured && plan && !plan.ok) {
      out.push(notice("info", `Token Plan 不可用：${plan.error || "未订阅"}`))
    }

    out.push(
      card("按日用量", [
        row({ gap: 4, mb: 2 }, [
          ui.button({
            key: "mimo-cost",
            text: "金额",
            size: "small",
            variant: state.chartMode === "cost" ? "contrast" : "ghost",
            onPress: () => {
              state.chartMode = "cost"
              changed.Fire()
            },
          }),
          ui.button({
            key: "mimo-tokens",
            text: "Tokens",
            size: "small",
            variant: state.chartMode === "tokens" ? "contrast" : "ghost",
            onPress: () => {
              state.chartMode = "tokens"
              changed.Fire()
            },
          }),
        ]),
        chart(daily, state.chartMode, (usage && usage.currency) || "CNY"),
      ]),
    )
    out.push(consoleButton(mimo.consoleUrl, "打开 MiMo 控制台"))
    return col({ w: "full", gap: 10 }, clean(out))
  }

  /* ----------------------------------------------------------------------- */
  /* Tabs: Settings                                                          */
  /* ----------------------------------------------------------------------- */

  function updateDraft(patch) {
    state.draft = Object.assign({}, state.draft || {}, patch)
    changed.Fire()
  }

  function settingsTab(snap) {
    const settings = format.normalizeSettings(snap.settings)
    const draft = state.draft || draftFromSettings(settings)
    const busy = state.saving

    const switchFor = (key, label) =>
      ui.switch({
        key: `switch:${label}`,
        checked: !!draft[key],
        disabled: busy,
        label,
        onChange: (event) => {
          const patch = {}
          patch[key] = !!(event && event.checked)
          updateDraft(patch)
        },
      })

    const quotaRows = format.GO_FOCUS_MODELS.map((id) =>
      settingRow(
        format.GO_MODEL_LABELS[id] || id,
        `默认 $${format.DEFAULT_GO_MODEL_LIMITS[id] !== undefined ? format.DEFAULT_GO_MODEL_LIMITS[id] : "—"}，留空自动`,
        ui.field({
          key: `quota:${id}`,
          editor: editors[`quota:${id}`],
          placeholder: "自动",
          size: "small",
          w: 84,
        }),
      ),
    )

    const mimoKeyField = ui.field({
      key: "mimo-key",
      editor: editors.mimoKey,
      placeholder: settings.mimoKeyConfigured ? "已配置" : "粘贴 key",
      size: "small",
      secure: true,
      w: 170,
    })
    const mimoPlanField = ui.field({
      key: "mimo-plan-key",
      editor: editors.mimoTokenPlanKey,
      placeholder: settings.mimoTokenPlanKeyConfigured ? "已配置" : "可选",
      size: "small",
      secure: true,
      w: 170,
    })
    const goAccountsField = ui.field({
      key: "go-accounts",
      editor: editors.goAccounts,
      placeholder: settings.goAccountsCount > 0
        ? `已补充 ${settings.goAccountsCount} 个；留空不修改，重填将整体替换`
        : "补充 Key（可选）：\n主号=sk-...\n备用号=sk-...",
      multiline: true,
      mono: true,
      grow: 1,
      minH: 72,
    })

    return col({ w: "full", gap: 10 }, [
      col({ w: "full", gap: 0 }, [
        sectionTitle("刷新"),
        settingRow(
          "面板刷新间隔",
          "面板打开时按此间隔自动刷新；胶囊固定每 2 分钟刷新一次摘要",
          ui.select({
            key: "select:refresh",
            value: String(draft.refreshMinutes || 5),
            options: REFRESH_OPTIONS,
            w: 110,
            onChange: (event) => updateDraft({ refreshMinutes: num(event && event.value, 5) }),
          }),
        ),
        settingRow(
          "悬浮额度胶囊",
          "在会话标题栏右侧（上下文长度左侧）显示当前模型所用 provider 的额度胶囊",
          switchFor("floatingCard", "悬浮额度胶囊"),
        ),
      ]),
      col({ w: "full", gap: 0 }, [
        sectionTitle("数据源"),
        settingRow("DeepSeek", undefined, switchFor("deepseek", "DeepSeek")),
        settingRow("OpenCode Go", undefined, switchFor("go", "OpenCode Go")),
        settingRow("GLM / Z.AI", undefined, switchFor("glm", "GLM")),
        settingRow("MiMo", undefined, switchFor("mimo", "MiMo")),
        settingRow("自动校准 Go 分模型额度", "只对本期用量最多的模型生效", switchFor("autoCalibrate", "自动校准")),
      ]),
      col({ w: "full", gap: 0 }, [sectionTitle("分模型额度覆盖"), clean(quotaRows)]),
      col({ w: "full", gap: 0 }, [
        sectionTitle("接口地址"),
        settingRow(
          "DeepSeek",
          undefined,
          ui.field({
            key: "field:deepseek-url",
            editor: editors.deepseekBaseUrl,
            placeholder: "https://api.deepseek.com",
            size: "small",
            w: 190,
          }),
        ),
        settingRow(
          "GLM",
          undefined,
          ui.field({
            key: "field:glm-url",
            editor: editors.glmBaseUrl,
            placeholder: "https://open.bigmodel.cn",
            size: "small",
            w: 190,
          }),
        ),
      ]),
      col({ w: "full", gap: 0 }, [
        sectionTitle("MiMo 凭据"),
        settingRow(
          "MiMo Key",
          settings.mimoKeyConfigured ? "已配置；留空不修改" : "未配置；优先使用 OpenCode 的 Xiaomi 连接",
          row({ gap: 6, align: "center" }, [
            mimoKeyField,
            settings.mimoKeyConfigured
              ? ui.button({
                  key: "clear-mimo",
                  text: "清除",
                  size: "small",
                  variant: "ghost",
                  disabled: busy,
                  onPress: () => void saveSettings({ mimoKey: "" }),
                })
              : null,
          ]),
        ),
        settingRow(
          "MiMo Token Plan Key",
          settings.mimoTokenPlanKeyConfigured ? "已配置；留空不修改" : "可选，tp- 开头",
          row({ gap: 6, align: "center" }, [
            mimoPlanField,
            settings.mimoTokenPlanKeyConfigured
              ? ui.button({
                  key: "clear-mimo-plan",
                  text: "清除",
                  size: "small",
                  variant: "ghost",
                  disabled: busy,
                  onPress: () => void saveSettings({ mimoTokenPlanKey: "" }),
                })
              : null,
          ]),
        ),
      ]),
      col({ w: "full", gap: 0 }, [
        sectionTitle("OpenCode Go 多账号"),
        text("自动读取 OpenCode 中保存的全部 OpenCode Go 凭据（含连接名称），当前正在使用的一个置顶并标注“当前使用”。这里可选补充未存入 OpenCode 的额外 Key：每行“备注=API Key”（最多 10 个）；留空不修改，填写后整体替换现有补充列表。Go 接口不返回邮箱，名称只来自 OpenCode 连接名、备注或 Key 尾号。", {
          size: 10,
          color: "text-weak",
          wrap: true,
        }),
        row({ w: "full", gap: 6, align: "end", pt: 4 }, [
          goAccountsField,
          settings.goAccountsCount > 0
            ? ui.button({
                key: "clear-go-accounts",
                text: "清除",
                size: "small",
                variant: "ghost",
                disabled: busy,
                onPress: () => void saveSettings({ goAccounts: "" }),
              })
            : null,
        ]),
      ]),
      row({ gap: 6, pt: 4, wrap: true }, [
        ui.button({
          key: "save-settings",
          text: "保存设置",
          variant: "contrast",
          loading: busy,
          disabled: busy,
          onPress: () => void saveSettings(),
        }),
        ui.button({
          key: "refresh-now",
          text: "立即刷新",
          variant: "neutral",
          disabled: busy,
          onPress: () => void refreshSnapshot(true),
        }),
      ]),
      text("Go 多账号与 MiMo 的 API key 只在 OpenCode 服务端使用；保存后输入框会清空，RPC 和日志都不会返回 key。清空输入框不会删除已保存的 key，请用“清除”按钮。", {
        size: 10,
        color: "text-weak",
        wrap: true,
      }),
    ])
  }

  /* ----------------------------------------------------------------------- */
  /* Whole panel / dialog                                                    */
  /* ----------------------------------------------------------------------- */

  function tabContent(snap) {
    if (state.tab === "go") return goTab(snap.go)
    if (state.tab === "deepseek") return deepseekTab(snap.deepseek)
    if (state.tab === "glm") return glmTab(snap.glm)
    if (state.tab === "mimo") return mimoTab(snap.mimo)
    if (state.tab === "settings") return settingsTab(snap)
    return overviewTab(snap)
  }

  function renderQuota(view, options) {
    const opts = options || {}
    ensureVisibleData()

    const snap = state.snapshot
    const rangeButtons = RANGES.map((item) =>
      ui.button({
        key: `range:${item.key}`,
        text: item.label,
        size: "small",
        variant: state.range === item.key ? "contrast" : "ghost",
        disabled: state.loading,
        onPress: () => {
          if (state.range === item.key || state.loading) return
          state.range = item.key
          changed.Fire()
          void refreshSnapshot(false)
        },
      }),
    )

    const tabButtons = TABS.map((item) =>
      ui.button({
        key: `tab:${item.key}`,
        text: item.label,
        size: "small",
        variant: state.tab === item.key ? "contrast" : "ghost-muted",
        onPress: () => {
          if (state.tab === item.key) return
          state.tab = item.key
          changed.Fire()
        },
      }),
    )

    const header = col({ gap: 6, w: "full", px: 14, pt: 14, pb: 10, shrink: false }, [
      row({ w: "full", gap: 6, align: "center" }, [
        col({ gap: 1, grow: 1, minW: 0 }, [
          text("额度", { size: 15, weight: "semibold" }),
          text(
            snap
              ? `更新于 ${format.formatTime(snap.updatedAt)}${state.loading ? " · 正在刷新…" : ""}`
              : state.loading
                ? "加载中…"
                : "尚未读取",
            { size: 10, color: "text-weak" },
          ),
        ]),
        clean(rangeButtons),
        ui.button({
          key: "refresh",
          text: "刷新",
          size: "small",
          variant: "ghost",
          loading: state.loading,
          disabled: state.loading,
          onPress: () => void refreshSnapshot(true),
        }),
      ]),
      row({ w: "full", gap: 2, wrap: true }, tabButtons),
      ui.divider({ color: "border-weak" }),
    ])

    const body = []
    if (state.error) body.push(notice("danger", state.error))
    if (snap) {
      body.push(tabContent(snap))
    } else if (state.loading) {
      body.push(row({ gap: 8, align: "center", py: 12 }, [ui.loader({ size: 16 }), text("加载中…", { size: 12, color: "text-weak" })]))
    } else {
      body.push(notice("info", state.error ? "读取失败，可点击右上角“刷新”重试。" : "尚未读取额度数据。"))
      body.push(
        ui.button({
          key: "load-now",
          text: "立即读取",
          size: "small",
          variant: "outline",
          onPress: () => void refreshSnapshot(false),
        }),
      )
    }
    if (opts.inDialog) {
      body.push(
        row({ w: "full", justify: "end", pt: 4 }, [
          ui.button({ key: "close-dialog", text: "关闭", variant: "neutral", onPress: () => Dialog.Close() }),
        ]),
      )
    }

    return col({ w: "full", h: opts.inDialog ? 560 : "full", gap: 0, fill: "bg-base", minH: 0 }, [
      header,
      col({ w: "full", gap: 8, px: 14, pb: 14, grow: 1, minH: 0, scrollY: true }, clean(body)),
    ])
  }

  /* ----------------------------------------------------------------------- */
  /* Contributions                                                           */
  /* ----------------------------------------------------------------------- */

  let headerSlot = null
  changed.Connect(() => {
    if (headerSlot && headerSlot.Refresh) headerSlot.Refresh()
  })

  // Session header pill: sits left of the native context ring / usage numbers.
  // In the session header actions, the native context trigger uses order 10 and
  // the details button order 20, so an order below 10 places the pill first.
  headerSlot = ctx.AddSlot({
    id: "header-pill",
    at: "session.header",
    order: 5,
    render: (view, props) => {
      if (props && props.active === false) return null
      // Kick a refresh when the composer model changed; safe to call here
      // (no synchronous state update or signal fire).
      ensurePillFresh()
      const sessionKey = props && props.sessionId ? String(props.sessionId) : ""
      const compact = !!(props && props.compact)
      return view.Memo("quota-session-header", `${changed.Version()}:${sessionKey}:${compact ? 1 : 0}`, () => {
        const v = pillIsVisible()
        if (!v) return null
        const pill = {
          key: "quota-header-pill",
          text: v.label,
          onPress: () => openQuota(null),
        }
        if (!compact) pill.icon = "window-analytics"
        if (v.tone) pill.tone = v.tone
        if (v.title) pill.help = v.title
        return ui.pill(pill)
      })
    },
  })

  ctx.AddCommand({
    id: "open",
    title: "打开额度面板",
    description: "查看 DeepSeek、OpenCode Go、GLM 与 MiMo 额度",
    keywords: "quota balance usage 额度 余额",
    slash: { name: "quota" },
    run: () => openQuota(null),
  })

  ctx.AddCommand({
    id: "settings",
    title: "额度面板设置",
    description: "打开额度面板的设置页",
    keywords: "quota settings 额度 设置",
    slash: { name: "quota-settings" },
    run: () => openQuota("settings"),
  })

  ctx.AddPanel({
    id: "quota",
    title: "额度",
    description: "DeepSeek、OpenCode Go、GLM 与 MiMo 额度",
    width: 440,
    order: 45,
    render: (view, props) => {
      return view.Memo("quota-panel", `${changed.Version()}:${props.sessionId || ""}`, () =>
        renderQuota(view, { inDialog: false }),
      )
    },
  })

  ctx.AddDialog({
    id: "quota-dialog",
    title: "额度",
    size: "x-large",
    render: (view) => {
      return view.Memo("quota-dialog", `${changed.Version()}`, () => renderQuota(view, { inDialog: true }))
    },
  })

  /* ----------------------------------------------------------------------- */
  /* Lifecycle and timers                                                    */
  /* ----------------------------------------------------------------------- */

  Sessions.RoutedChanged.Connect(() => {
    state.requestedKey = ""
    maybeRefreshModelQuota()
    changed.Fire()
  })

  let ticks = 0
  function pricingKey() {
    const pricing = format.deepseekPricingWindow()
    return `${pricing.period}:${pricing.nextAt || ""}`
  }
  let lastPricingKey = pricingKey()
  task.delay(30, function backgroundTick() {
    if (disposed) return
    try {
      maybeRefreshModelQuota()
      // A billing-period boundary must redraw the cached balance view without
      // waiting for another network response (or changing credentials).
      const nextPricingKey = pricingKey()
      if (nextPricingKey !== lastPricingKey) {
        lastPricingKey = nextPricingKey
        changed.Fire()
      }
      if (panelIsOpen()) {
        if (!state.snapshot && !state.loading) {
          void refreshSnapshot(false)
        } else if (state.snapshot && !state.loading && Date.now() - state.lastSnapshotAt > refreshMinutesMs()) {
          void refreshSnapshot(false)
        }
      }
      ticks += 1
      if (ticks % 4 === 0) {
        state.requestedKey = ""
        maybeRefreshModelQuota()
        void refreshBadge()
      }
    } catch (cause) {
      // keep the timer alive
    }
    task.delay(30, backgroundTick)
  })

  void refreshBadge()
  maybeRefreshModelQuota()
})
