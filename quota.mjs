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

export function display(snapshot, now = Date.now()) {
  const item = { id: 'quota', text: 'Antigravity —', tone: 'neutral' }
  const lines = []
  const buckets = snapshot.buckets ?? []
  let lowest
  for (const bucket of buckets) {
    const { id, fraction, amount, disabled, invalid, resetAt } = bucket
    if (!disabled && fraction != null && (!lowest || fraction < lowest.fraction)) lowest = bucket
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
  if (lowest) {
    item.text = `Antigravity ${percent(lowest.fraction)}`
    item.tone = lowest.fraction <= 0.1 ? 'danger' : lowest.fraction <= 0.2 ? 'warning' : 'neutral'
    lines.unshift(`表示枠  ${lowest.id.replace(/[\x00-\x1f\x7f]/g, ' ')}`)
  }
  if (snapshot.state) lines.push(snapshot.state)
  if (snapshot.receivedAt !== undefined) {
    lines.push(`最終受信  ${dateTime.format(snapshot.receivedAt)}`)
    lines.push('サーバー取得時刻不明')
  }
  // Orca 1.4.284 rejects long status bar tooltips.
  const tooltip = lines.join(separator)
  if (tooltip.length <= 250) return { ...item, tooltip }
  const footer = lines.splice(buckets.length + Number(Boolean(lowest))).join(separator)
  const suffix = `…${separator}${footer}`
  return { ...item, tooltip: lines.join(separator).slice(0, 250 - suffix.length) + suffix }
}
