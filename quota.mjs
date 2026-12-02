import { homedir } from 'node:os'
import { join } from 'node:path'

export const directory = join(homedir(), '.local/share/antigravity-usage')
export const filename = 'quota.json'
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonnegative = value => Number.isFinite(value) && value >= 0
const timestamp = value => typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value)
  ? Date.parse(value) : NaN
const dateTime = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23'
})
const separator = ' ｜ '
const percent = value => `${Math.round(value * 1000) / 10}%`

export function extract(input, receivedAt = Date.now()) {
  const result = { receivedAt }
  if (!object(input)) return { ...result, state: '不正な入力' }
  if (input.agent_state === 'authenticating' || input.email === null || input.email === '') {
    return { ...result, state: '認証中または未認証' }
  }
  const quota = input.quota
  if (quota === undefined) return { ...result, state: 'Quota フィールドなし' }
  if (quota === null) return { ...result, state: 'Quota が null' }
  if (!object(quota)) return { ...result, state: '不正な Quota' }
  const buckets = Object.entries(quota).map(([id, bucket]) => {
    if (!object(bucket)) return { id, invalid: true }
    const { remaining_fraction: fraction, remaining_amount: amount } = bucket
    const absolute = timestamp(bucket.reset_time)
    const relative = receivedAt + bucket.reset_in_seconds * 1000
    const resetAt = Number.isFinite(absolute) && absolute > 0 ? absolute
      : nonnegative(bucket.reset_in_seconds) && bucket.reset_in_seconds > 0 && relative <= 8.64e15
        ? relative : null
    return {
      id,
      fraction: nonnegative(fraction) && fraction <= 1 ? fraction : null,
      amount: nonnegative(amount) ? amount : null,
      invalid: (fraction != null && (!nonnegative(fraction) || fraction > 1))
        || (amount != null && !nonnegative(amount)),
      resetAt,
      disabled: bucket.disabled === true
    }
  })
  return buckets.length ? { ...result, buckets } : { ...result, state: 'Quota が空' }
}

const claudeBuckets = ['3p-5h', '3p-weekly']
const geminiBuckets = ['gemini-5h', 'gemini-weekly']

function usageBar(usage, style) {
  const width = 4
  if (style === 'squares') {
    const filled = Math.round(usage * width)
    return '■'.repeat(filled) + '□'.repeat(width - filled)
  }
  const halves = Math.round(usage * width * 2)
  const full = Math.floor(halves / 2)
  const transition = halves % 2 ? '╾' : ''
  return '━'.repeat(full) + transition + '─'.repeat(width - full - transition.length)
}

function usageWindow(buckets, id, weekly, showBar, barStyle, now) {
  const bucket = buckets.find(bucket => bucket.id === id && !bucket.disabled)
  const fraction = bucket?.fraction
  const usage = nonnegative(fraction) && fraction <= 1 ? 1 - fraction : null
  const resetAt = bucket?.resetAt
  let time = '—'
  if (Number.isFinite(resetAt) && resetAt > now && resetAt > 0) {
    const remaining = resetAt - now
    const minutes = Math.ceil(remaining / 60000)
    const hours = Math.floor(remaining / 3600000)
    time = !weekly
      ? `${Math.floor(minutes / 60)}h${minutes % 60}m`
      : hours ? `${Math.floor(hours / 24)}d${hours % 24}h` : '<1h'
  }
  const bar = showBar && usage !== null ? `${usageBar(usage, barStyle)} ` : ''
  const rate = usage === null ? '—' : percent(usage)
  return { usage, text: `${bar}${rate} ${time}` }
}

export function display(snapshot, now = Date.now(), {
  barStyle = 'line', showFiveHourBar = true, showWeeklyBar = false, showClaudeUsage = false
} = {}, group = 'gemini') {
  const claude = group === 'claude'
  if (claude && !showClaudeUsage) return { id: 'claude', visible: false }

  const [fiveHourId, weeklyId] = claude ? claudeBuckets : geminiBuckets
  const buckets = (snapshot.buckets ?? []).filter(bucket => claudeBuckets.includes(bucket.id) === claude)
  const fiveHour = usageWindow(buckets, fiveHourId, false, showFiveHourBar, barStyle, now)
  const weekly = usageWindow(buckets, weeklyId, true, showWeeklyBar, barStyle, now)
  const used = Math.max(fiveHour.usage ?? 0, weekly.usage ?? 0)
  const label = claude ? 'Claude/GPT' : showClaudeUsage ? 'AGY Gemini' : 'AGY'
  const item = {
    id: claude ? 'claude' : 'quota',
    visible: true,
    text: `${label} ${fiveHour.text} ｜ ${weekly.text}`,
    tone: used >= 0.9 ? 'danger' : used >= 0.8 ? 'warning' : 'neutral'
  }
  const groupName = claude ? 'Claude/GPT' : 'Gemini'
  const lines = snapshot.buckets?.length ? [`Antigravity · ${groupName} · 5h / 週間`] : []
  for (const bucket of buckets) {
    const { id, fraction, amount, disabled, invalid, resetAt } = bucket
    const remaining = disabled ? '無効' : fraction != null ? percent(fraction)
      : invalid ? '不正な残量' : amount != null ? '残量の単位不明' : '残量未取得'
    let reset = disabled ? '' : '（リセット未定）'
    if (!disabled && Number.isFinite(resetAt) && resetAt > 0) {
      const minutes = Math.ceil((resetAt - now) / 60000)
      const countdown = minutes >= 1440
        ? `あと ${Math.floor(minutes / 1440)} 日 ${Math.floor(minutes % 1440 / 60)} 時間`
        : minutes >= 60 ? `あと ${Math.floor(minutes / 60)} 時間 ${minutes % 60} 分`
          : minutes > 0 ? `あと ${minutes} 分` : 'リセット予定経過・未確認'
      reset = ` / ${dateTime.format(resetAt)}（${countdown}）`
    }
    lines.push(`${id.replace(/[\x00-\x1f\x7f]/g, ' ')}  ${remaining}${reset}`)
  }
  if (snapshot.state) lines.push(snapshot.state)
  if (snapshot.receivedAt !== undefined) {
    lines.push(`最終受信  ${dateTime.format(snapshot.receivedAt)}`)
    lines.push('サーバー取得時刻不明')
  }
  // Orca 1.4.284 rejects long status bar tooltips.
  const tooltip = lines.join(separator)
  if (tooltip.length <= 250) return { ...item, tooltip }
  const footer = lines.splice(snapshot.buckets?.length ? buckets.length + 1 : 0).join(separator)
  const suffix = `…${separator}${footer}`
  return { ...item, tooltip: lines.join(separator).slice(0, 250 - suffix.length) + suffix }
}
