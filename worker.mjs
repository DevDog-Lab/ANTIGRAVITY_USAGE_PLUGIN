import { execFile } from 'node:child_process'
import { accessSync, constants, watch } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { directory, display, filename } from './quota.mjs'

const unavailable = { state: 'Quota 未受信' }

export function observe(orca, folder = directory, pollInterval = 15000) {
  let watcher
  let debounce
  let running = false
  let pending = false
  let stopped = false
  let previous

  async function refresh() {
    if (stopped) return
    if (running) {
      pending = true
      return
    }
    running = true
    do {
      pending = false
      if (!watcher) {
        try {
          watcher = watch(folder, (_event, name) => {
            if (name && name !== filename) return
            clearTimeout(debounce)
            debounce = setTimeout(refresh, 75)
          })
          watcher.on('error', () => watcher?.close())
          watcher.on('close', () => { watcher = undefined })
        } catch {
          // The receiver may not have created the directory yet.
        }
      }
      let item
      try {
        item = display(JSON.parse(await readFile(join(folder, filename), 'utf8')))
        if (!item.tooltip) throw new Error('Empty snapshot')
      } catch (error) {
        item = display(error.code === 'ENOENT' ? unavailable : { state: '保存データを読み込めません' })
      }
      const signature = JSON.stringify(item)
      if (!stopped && signature !== previous) {
        try {
          await orca.host.call('statusBar.update', item)
          previous = signature
        } catch {
          // Retry on the next refresh.
        }
      }
    } while (pending && !stopped)
    running = false
  }

  const timer = setInterval(refresh, pollInterval)
  void refresh()
  return () => {
    stopped = true
    clearInterval(timer)
    clearTimeout(debounce)
    watcher?.close()
  }
}

const refreshScript = fileURLToPath(new URL('./refresh.py', import.meta.url))
const autoRefreshInterval = 15 * 60 * 1000
const refreshTitle = 'Antigravity Quotaを更新'
const refreshErrors = {
  agy: 'agy が見つかりません',
  trust: 'このフォルダで agy を開き、信頼設定を確認してください',
  timeout: '対話型CLIで /usage の完了を確認できませんでした',
  snapshot: '新しいStatus LineのQuotaを受信できませんでした'
}

function pythonExecutable() {
  const paths = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  for (const folder of [...paths, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']) {
    const candidate = join(folder, 'python3')
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {
      // Try the next path.
    }
  }
}

function registerRefresh(orca) {
  let child
  let disposed = false
  const show = (icon, tooltip) =>
    orca.host.call('statusBar.update', { id: 'refresh', icon, tooltip }).catch(() => {})

  function refresh() {
    if (disposed || child) return
    const python = pythonExecutable()
    if (!python) {
      void show('refresh', 'Python 3 が見つかりません')
      return
    }
    void show('activity', 'Antigravity Quotaを更新中…')
    child = execFile(python, [refreshScript], { timeout: 32000 }, (error, _stdout, stderr) => {
      child = undefined
      if (disposed) return
      const detail = refreshErrors[stderr.trim()] ?? 'CLIの実行を確認してください'
      void show("refresh", error ? "更新できませんでした。" + detail : refreshTitle + "（更新済み）")
    })
  }

  const registration = orca.commands.register('refresh-quota', refresh)
  const timer = setInterval(refresh, autoRefreshInterval)
  refresh()
  return () => {
    disposed = true
    clearInterval(timer)
    registration.dispose()
    child?.kill()
  }
}

let stop
let stopRefresh
export default function activate(orca) {
  stop = observe(orca)
  stopRefresh = registerRefresh(orca)
}

export function deactivate() {
  stopRefresh?.()
  stop?.()
}
