import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import test from 'node:test'
import { display, extract } from '../quota.mjs'
import { observe } from '../worker.mjs'

const payload = {
  email: 'example@example.invalid',
  transcript_path: 'private',
  quota: {
    primary: { remaining_fraction: 0.65 },
    secondary: { remaining_fraction: 0.1, reset_in_seconds: 2 },
    amount: { remaining_amount: 5 },
    disabled: { remaining_fraction: 0, disabled: true }
  }
}

test('representative bucket, countdown and missing/invalid states', () => {
  const snapshot = extract(payload, 1000)
  assert.equal(display(snapshot, 1000).tone, 'neutral')
  assert.equal(display(snapshot, 1000).text, 'AGY — — ｜ — —')
  assert.match(display(snapshot, 1000).tooltip, /あと 1 分/)
  assert.match(display(snapshot, 3000).tooltip, /リセット予定経過・未確認/)
  assert.match(display(snapshot).tooltip, /量の単位不明/)
  for (const input of [{}, { quota: null }, { quota: [] }, { quota: {} },
    { email: '' }, { quota: { invalid: { remaining_fraction: 2 } } }]) {
    assert.equal(display(extract(input)).text, 'AGY — — ｜ — —')
  }
})

test('receiver preserves legacy behavior and writes private atomic snapshots', async t => {
  const home = await mkdtemp(join(tmpdir(), 'agy-quota-test-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const folder = join(home, '.local/share/antigravity-usage')
  const path = join(folder, 'quota.json')
  const result = spawnSync(process.execPath, ['receive.mjs', 'cat; exit 7'], {
    env: { ...process.env, HOME: home }, input: JSON.stringify(payload), encoding: 'utf8'
  })
  assert.equal(result.status, 7)
  assert.deepEqual(JSON.parse(result.stdout), payload)
  const saved = await readFile(path, 'utf8')
  assert.doesNotMatch(saved, /example|transcript|serverFetchedAt/)
  assert.equal((await stat(folder)).mode & 0o777, 0o700)
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  spawnSync(process.execPath, ['receive.mjs'], {
    env: { ...process.env, HOME: home }, input: 'broken'
  })
  assert.match(await readFile(path, 'utf8'), /JSON が不正/)

  const isolated = join(folder, '.refresh-test')
  const resultForRefresh = spawnSync(process.execPath, ['receive.mjs'], {
    env: { ...process.env, HOME: home, ANTIGRAVITY_USAGE_REFRESH_DIRECTORY: isolated },
    input: JSON.stringify(payload)
  })
  assert.equal(resultForRefresh.status, 0)
  assert.equal(JSON.parse(await readFile(join(isolated, 'quota.json'), 'utf8')).buckets.length, 4)
  assert.match(await readFile(path, 'utf8'), /JSON が不正/)
})

test('worker observes rename, successive updates, corruption, deletion and recreation', async t => {
  const home = await mkdtemp(join(tmpdir(), 'agy-worker-test-'))
  const folder = join(home, 'store')
  const target = join(folder, 'quota.json')
  let current
  let claude
  let calls = 0
  let settings = {}
  const stop = observe({
    host: {
      async call(method, item) {
        if (method === 'settings.get') return { settings }
        assert.equal(method, 'statusBar.update')
        if (item.id === 'claude') claude = item
        else current = item
        calls++
      }
    }
  }, folder, 100)
  t.after(async () => { stop(); await rm(home, { recursive: true, force: true }) })
  async function expect(pattern) {
    for (let i = 0; i < 120 && !pattern.test(current?.tooltip ?? ''); i++) await setTimeout(20)
    assert.match(current?.tooltip ?? '', pattern)
  }
  async function atomic(value) {
    const temp = join(folder, 'next')
    await writeFile(temp, value)
    await rename(temp, target)
  }
  await expect(/未受信/)
  await mkdir(folder)
  await atomic(JSON.stringify(extract(payload)))
  await expect(/secondary  10%/)
  await atomic(JSON.stringify(extract({ quota: { first: { remaining_fraction: 0.4 } } })))
  await atomic(JSON.stringify(extract({ quota: { last: { remaining_fraction: 0.6 } } })))
  await expect(/last  60%/)
  settings = { showClaudeUsage: true }
  for (let i = 0; i < 120 && !claude?.visible; i++) await setTimeout(20)
  assert.equal(claude?.visible, true)
  assert.match(claude.text, /^Claude\/GPT/)
  const seen = calls
  await setTimeout(250)
  assert.equal(calls, seen)
  await atomic('bad')
  await expect(/読み込めません/)
  await rm(folder, { recursive: true })
  await expect(/未受信/)
  await mkdir(folder)
  await atomic(JSON.stringify(extract(payload)))
  await expect(/secondary  10%/)
})

test('epoch sentinel appears as an unknown reset in new and saved snapshots', () => {
  const snapshot = extract({
    quota: {
      noReset: { remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z', reset_in_seconds: 0 },
      relative: { remaining_fraction: 0.5, reset_time: '1970-01-01T00:00:00Z', reset_in_seconds: 120 }
    }
  }, 1800000000000)
  assert.equal(snapshot.buckets[0].resetAt, null)
  assert.equal(snapshot.buckets[1].resetAt, snapshot.receivedAt + 120000)
  snapshot.buckets[0].resetAt = 0
  const { tooltip } = display(snapshot, snapshot.receivedAt)
  assert.match(tooltip, /noReset  100%（リセット未定） ｜ relative/)
  assert.match(tooltip, /あと 2 分/)
  assert.doesNotMatch(tooltip, /1970/)
})

test('status bar shows Gemini five-hour usage and time before weekly usage and time', () => {
  const now = 1800000000000
  const snapshot = extract({ quota: {
    'gemini-weekly': { remaining_fraction: 0.8, reset_in_seconds: (6 * 24 + 13) * 3600 },
    '3p-5h': { remaining_fraction: 0.01, reset_in_seconds: 1000 },
    'gemini-5h': { remaining_fraction: 0.1, reset_in_seconds: (4 * 60 + 59) * 60 }
  } }, now)
  const item = display(snapshot, now)
  assert.equal(item.text, 'AGY ━━━╾ 90% 4h59m ｜ 20% 6d13h')
  assert.equal(item.tone, 'danger')
  assert.equal(display(snapshot, now + 5 * 3600000).text, 'AGY ━━━╾ 90% — ｜ 20% 6d8h')
})

test('settings select the bar style, displayed windows, and Claude/GPT group', () => {
  const now = 1800000000000
  const snapshot = extract({ quota: {
    'gemini-5h': { remaining_fraction: 0.5 },
    'gemini-weekly': { remaining_fraction: 0.75 },
    '3p-5h': { remaining_fraction: 0.25 },
    '3p-weekly': { remaining_fraction: 1 }
  } }, now)
  assert.doesNotMatch(display(snapshot, now).tooltip, /3p-/)
  const squares = display(snapshot, now, {
    barStyle: 'squares', showFiveHourBar: false, showWeeklyBar: true, showClaudeUsage: true
  })
  assert.equal(squares.text, 'AGY Gemini 50% — ｜ ■□□□ 25% —')
  const claude = display(snapshot, now, {
    barStyle: 'squares', showFiveHourBar: false, showWeeklyBar: true, showClaudeUsage: true
  }, 'claude')
  assert.equal(claude.text, 'Claude/GPT 75% — ｜ □□□□ 0% —')
  assert.match(claude.tooltip, /3p-weekly/)
  assert.equal(display(snapshot, now, {}, 'claude').visible, false)
  const bothBars = display(snapshot, now, { barStyle: 'squares', showWeeklyBar: true })
  assert.equal(bothBars.text, 'AGY ■■□□ 50% — ｜ ■□□□ 25% —')
})
