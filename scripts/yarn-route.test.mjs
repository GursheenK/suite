import assert from 'node:assert/strict'
import { test } from 'node:test'

import { routeYarnCall } from './yarn-route.mjs'

const root = '/bench/apps/suite'
function route(cwd, ...args) {
  return routeYarnCall({ args, cwd, root })
}

test('an install at the repository root runs a frozen pnpm install whatever the Yarn flags', () => {
  const frozen = {
    tool: 'pnpm',
    args: ['install', '--frozen-lockfile', '--config.confirm-modules-purge=false'],
  }
  assert.deepEqual(route(root), frozen)
  assert.deepEqual(route(root, 'install', '--check-files'), frozen)
  assert.deepEqual(route(root, 'install', '--check-files', '--verbose'), frozen)
  assert.deepEqual(route(root, 'install', '--frozen-lockfile'), frozen)
  assert.deepEqual(route(root, 'install'), frozen)
  assert.deepEqual(route(root, '--cwd', '.', 'install'), frozen)
  assert.deepEqual(route(root, '--cwd', root, 'install'), frozen)
})

test('any other Yarn command at the repository root reaches Yarn unchanged', () => {
  for (const args of [['--version'], ['build']]) {
    assert.deepEqual(route(root, ...args), { tool: 'yarn', args })
  }
})

test('a Yarn call inside a sub-package reaches Yarn unchanged', () => {
  for (const [cwd, args] of [
    [`${root}/e2e`, ['install', '--frozen-lockfile', '--non-interactive']],
    [`${root}/suite/meet/sfu-server`, ['start']],
  ]) {
    assert.deepEqual(route(cwd, ...args), { tool: 'yarn', args })
  }
})

test('a root Yarn call aimed at a sub-package with --cwd reaches Yarn unchanged', () => {
  for (const args of [
    ['--cwd', 'e2e', 'install', '--frozen-lockfile'],
    ['--cwd=e2e', 'install'],
    ['install', '--cwd', 'e2e'],
    ['--cwd', `${root}/suite/meet/recorder-server`, 'build'],
  ]) {
    assert.deepEqual(route(root, ...args), { tool: 'yarn', args })
  }
})
