import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { routeYarnCall } from './yarn-route.mjs'

const SIGNAL_EXIT_BASE = 128
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const [, , ...yarnArgs] = process.argv

function pnpm(args) {
  const pinned = manifest.devEngines.packageManager.version
  const found = spawnSync('pnpm', ['--version'], { cwd: root, encoding: 'utf8' })
  const rooted = ['--dir', root, ...args]

  if (found.stdout?.trim() === pinned) {
    return spawn('pnpm', rooted, { stdio: 'inherit' })
  }

  return spawn('npx', ['--yes', `pnpm@${pinned}`, ...rooted], {
    cwd: os.tmpdir(),
    stdio: 'inherit',
  })
}

function start(route) {
  if (route.tool === 'pnpm') {
    return pnpm(route.args)
  }

  return spawn('yarn', route.args, { stdio: 'inherit' })
}

const child = start(routeYarnCall({ args: yarnArgs, cwd: process.cwd(), root }))

process.on('SIGINT', () => {})

for (const signal of ['SIGTERM', 'SIGHUP']) {
  process.on(signal, () => child.kill(signal))
}

child.on('exit', (code, signal) =>
  process.exit(code ?? SIGNAL_EXIT_BASE + os.constants.signals[signal]),
)
