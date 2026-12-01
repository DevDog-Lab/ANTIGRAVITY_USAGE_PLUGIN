import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { directory, extract, filename } from './quota.mjs'

async function save(snapshot, directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await chmod(directory, 0o700)
  const temporary = join(directory, `.incoming-${randomUUID()}`)
  try {
    await writeFile(temporary, JSON.stringify(snapshot), { mode: 0o600, flag: 'wx' })
    await rename(temporary, join(directory, filename))
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

const receivedAt = Date.now()
// The optional argument is the user's existing trusted Status Line shell command.
const previous = process.argv[2]
const child = previous ? spawn('/bin/sh', ['-c', previous], {
  stdio: ['pipe', 'inherit', 'inherit']
}) : null
const outcome = child ? once(child, 'close').catch(() => [1]) : Promise.resolve([0])
child?.stdin.on('error', () => {})
let buffers = []
let length = 0
for await (const chunk of process.stdin) {
  if (child && !child.stdin.destroyed) child.stdin.write(chunk)
  length += chunk.length
  if (length <= 1024 * 1024) buffers.push(chunk)
  else buffers = []
}
child?.stdin.end()
let snapshot
try {
  snapshot = extract(JSON.parse(Buffer.concat(buffers).toString('utf8')), receivedAt)
} catch {
  snapshot = { receivedAt, state: 'Status Line の JSON が不正' }
}
try {
  await save(snapshot, process.env.ANTIGRAVITY_USAGE_REFRESH_DIRECTORY || directory)
} catch {
  if (!child) process.exitCode = 1
}
const [code, signal] = await outcome
if (signal) process.kill(process.pid, signal)
else if (child) process.exitCode = code
