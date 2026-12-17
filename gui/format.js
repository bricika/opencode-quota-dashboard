"use strict"

/**
 * Pure formatting and view helpers for the Psychoscript GUI half.
 * Kept dependency-free (CommonJS) so both the desktop host and plain Node tests
 * can load it. The numeric logic mirrors src/data.ts.
 */

const GO_FOCUS_MODELS = ["deepseek-v4.1-flash", "glm-5.3-flash", "mimo-v2.6-flash"]

const DEFAULT_GO_MODEL_LIMITS = {
  "deepseek-v4.1-flash": 100,
  "glm-5.3-flash": 60,
  "mimo-v2.6-flash": 60,
  "deepseek-v4-pro": 15,
  "glm-5.3": 15,
  "mimo-v2.6-pro": 15,
  "kimi-k3": 15,
  "kimi-k3.1-pro": 15,
  "qwen3.8-max": 15,
  "qwen3.8-flash": 30,
  "minimax-m3.1-flash": 20,
  "minimax-m3": 60,
  "grok-4.7": 15,
  "gpt-6-luna": 15,
  "gpt-5.6-luna": 15,
  "claude-haiku-5-5": 15,
  "gemini-4-argon": 30,
  "hy4": 60,
  "hy4-preview": 30,
  "hy3": 60,
  "longcat-2.0": 60,
  "kimi-k2.7-code": 60,
  "step-5-preview": 15,
  "muse-spark-1.3-contributor": 60,
  "muse-spark-1.2-contributor": 60,
}

const GO_MODEL_LABELS = {
  "deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
  "deepseek-v4-flash": "DeepSeek V4 Flash",
  "deepseek-v4-pro": "DeepSeek V4 Pro",
  "glm-5.3-flash": "GLM-5.3 Flash",
  "glm-5.3": "GLM-5.3",
  "glm-5.2": "GLM-5.2",
  "mimo-v2.6-flash": "MiMo V2.6 Flash",
  "mimo-v2.6-pro": "MiMo V2.6 Pro",
  "mimo-v2.5": "MiMo V2.5",
  "mimo-v2.5-pro": "MiMo V2.5 Pro",
  "kimi-k3": "Kimi K3",
  "kimi-k3.1-pro": "Kimi K3.1 Pro",
  "kimi-k2.7-code": "Kimi K2.7 Code",
  "qwen3.8-max": "Qwen3.8 Max",
  "qwen3.8-flash": "Qwen3.8 Flash",
  "qwen3.7-plus": "Qwen3.7 Plus",
  "minimax-m3.1-flash": "MiniMax M3.1 Flash",
  "minimax-m3": "MiniMax M3",
  "grok-4.7": "Grok 4.7",
  "gpt-6-luna": "GPT 6 Luna",
  "gpt-5.6-luna": "GPT 5.6 Luna",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "gemini-4-argon": "Gemini 4 Argon",
  "hy4": "Hy4",
  "hy4-preview": "Hy4 preview",
  "hy3": "Hy3",
  "longcat-2.0": "LongCat-2.0",
  "step-5-preview": "Step 5 Preview",
  "muse-spark-1.3-contributor": "Muse Spark 1.3 Contributor",
  "muse-spark-1.2-contributor": "Muse Spark 1.2 Contributor",
  "deepseek-flash": "DeepSeek Flash",
  "deepseek-reasoner": "DeepSeek Reasoner",
  "deepseek-chat": "DeepSeek Chat",
}

const CURRENCY_SYMBOLS = {
  CNY: "¥",
  USD: "$",
  EUR: "€",
  JPY: "¥",
  GBP: "£",
}

function currencySymbol(currency) {
  const key = String(currency || "").toUpperCase()
  return CURRENCY_SYMBOLS[key] !== undefined ? CURRENCY_SYMBOLS[key] : String(currency || "")
}

function pad2(value) {
  return String(value).padStart(2, "0")
}

function groupThousands(intText) {
  return intText.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
}

function fixedNumber(n, digits) {
  const abs = Math.abs(n)
  const text = abs.toFixed(digits)
  const parts = text.split(".")
  parts[0] = groupThousands(parts[0])
  return parts.join(".")
}

function formatMoney(value, currency, options) {
  const opts = options || {}
  const currencyCode = currency || "CNY"
  const n = Number(value)
  if (!Number.isFinite(n)) return "—"
  const digits = opts.digits === undefined ? 2 : opts.digits
  const abs = Math.abs(n)
  const body = abs > 0 && abs < 0.01 ? "<0.01" : fixedNumber(n, digits)
  const sign = n < 0 ? "-" : ""
  if (opts.plain) return sign + body
  return currencySymbol(currencyCode) + sign + body
}

function formatTokens(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return "—"
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B"
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M"
  if (n >= 1e4) return (n / 1e4).toFixed(1) + "K"
  return String(Math.round(n))
}

function formatPercent(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return "—"
  return n >= 100 ? "100%" : n > 0 && n < 1 ? "<1%" : `${Math.round(n)}%`
}

function asDate(value) {
  if (value === null || value === undefined || value === "") return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatDate(value) {
  const date = asDate(value)
  if (!date) return "—"
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function formatTime(value) {
  const date = asDate(value)
  if (!date) return "—"
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

function formatClock(value) {
  const date = asDate(value)
  if (!date) return "—"
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

function formatDateTime(value) {
  const date = asDate(value)
  if (!date) return "—"
  return `${formatDate(date)} ${formatClock(date)}`
}

function sourceText(credential) {
  if (!credential || !credential.configured) return "未配置"
  const source = String(credential.source || "")
  if (source.startsWith("integration:")) {
    return `OpenCode 凭据${credential.label ? `（${credential.label}）` : ""}`
  }
  if (source.startsWith("env:")) return `环境变量 ${source.slice(4)}`
  if (source === "settings") return "插件设置"
  return source || "已配置"
}

function normalizeSettings(settings) {
  const s = settings || {}
  const quotas = s.modelQuotas && typeof s.modelQuotas === "object" ? s.modelQuotas : {}
  return {
    refreshMinutes: Number(s.refreshMinutes) > 0 ? Number(s.refreshMinutes) : 5,
    floatingCard: s.floatingCard !== false,
    deepseek: s.deepseek !== false,
    go: s.go !== false,
    glm: s.glm !== false,
    mimo: s.mimo !== false,
    autoCalibrate: s.autoCalibrate !== false,
    modelQuotas: quotas,
    deepseekBaseUrl: typeof s.deepseekBaseUrl === "string" && s.deepseekBaseUrl ? s.deepseekBaseUrl : "https://api.deepseek.com",
    glmBaseUrl: typeof s.glmBaseUrl === "string" && s.glmBaseUrl ? s.glmBaseUrl : "https://open.bigmodel.cn",
    mimoKeyConfigured: s.mimoKeyConfigured === true,
    mimoTokenPlanKeyConfigured: s.mimoTokenPlanKeyConfigured === true,
  }
}

/**
 * Label/title/tone for the composer pill from the server's modelQuota result.
 * Returns null when there is nothing useful to show.
 */
function pillSummary(q) {
  if (!q || !q.ok) return null

  if (q.kind === "go") {
    const month = q.month
    if (!month) {
      return { label: "opencode-go —", title: q.error || "OpenCode Go 本期用量池不可用" }
    }
    const percent = Number(month.percent || 0)
    const reset = month.resetsAt ? `，重置 ${formatDate(month.resetsAt)}` : ""
    return {
      label: `opencode-go ${formatPercent(month.percent)}`,
      title: `OpenCode Go 本期用量池：已用 $${Number(month.used || 0).toFixed(2)} / $${Number(month.limit || 0).toFixed(0)}，剩余 $${Number(month.remaining || 0).toFixed(2)}${reset}`,
      tone: percent >= 90 ? "danger" : percent >= 70 ? "warning" : undefined,
    }
  }

  if (q.kind === "deepseek") {
    const critical = q.available === false || (q.balance && Number(q.balance.total) <= 0)
    return {
      label: `DeepSeek ${q.balance ? formatMoney(q.balance.total, q.balance.currency) : "—"}`,
      title: "DeepSeek API 余额",
      tone: critical ? "danger" : undefined,
    }
  }

  if (q.kind === "glm") {
    if (q.plan) {
      const percent = Number(q.plan.percent || 0)
      return {
        label: `GLM ${formatPercent(q.plan.percent)}`,
        title: `GLM ${q.plan.label || "Coding Plan"}：已用 ${q.plan.used} / ${q.plan.limit}`,
        tone: percent >= 90 ? "danger" : undefined,
      }
    }
    const empty = q.balance && q.balance.ok && Number(q.balance.available || 0) <= 0
    return {
      label: `GLM ${q.balance && q.balance.ok ? formatMoney(q.balance.available, "CNY") : "—"}`,
      title: "GLM 账户余额",
      tone: empty ? "danger" : undefined,
    }
  }

  if (q.kind === "mimo") {
    if (q.plan && q.plan.ok) {
      const percent = Number(q.plan.percent || 0)
      return {
        label: `MiMo ${formatPercent(q.plan.percent)}`,
        title: "MiMo Token Plan credits",
        tone: percent >= 90 ? "danger" : undefined,
      }
    }
    const empty = q.balance && q.balance.ok && Number(q.balance.total || 0) <= 0
    return {
      label: `MiMo ${q.balance && q.balance.ok ? formatMoney(q.balance.total, q.balance.currency || "CNY") : "—"}`,
      title: "MiMo 账户余额",
      tone: empty ? "danger" : undefined,
    }
  }

  return null
}

module.exports = {
  GO_FOCUS_MODELS,
  DEFAULT_GO_MODEL_LIMITS,
  GO_MODEL_LABELS,
  currencySymbol,
  formatMoney,
  formatTokens,
  formatPercent,
  formatDate,
  formatTime,
  formatClock,
  formatDateTime,
  sourceText,
  normalizeSettings,
  pillSummary,
}
