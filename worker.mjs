import { watch } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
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

let stop
export default function activate(orca) {
  stop = observe(orca)
}

export function deactivate() {
  stop?.()
}
