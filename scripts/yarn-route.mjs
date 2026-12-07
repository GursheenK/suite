import path from 'node:path'

const CWD_FLAG = '--cwd'
const CWD_PREFIX = `${CWD_FLAG}=`
const PNPM_INSTALL = ['install', '--frozen-lockfile', '--config.confirm-modules-purge=false']

export function routeYarnCall({ args, cwd, root }) {
  let cwdArg
  let command

  for (const [index, arg] of args.entries()) {
    if (arg === '--') {
      break
    }

    if (arg === CWD_FLAG) {
      cwdArg ??= args[index + 1]
    } else if (arg.startsWith(CWD_PREFIX)) {
      cwdArg ??= arg.slice(CWD_PREFIX.length)
    } else if (!arg.startsWith('-') && args[index - 1] !== CWD_FLAG) {
      command ??= arg
    }
  }

  const isRootProject = cwd === root && path.resolve(cwd, cwdArg ?? '.') === root

  if (isRootProject && (args.length === 0 || command === 'install')) {
    return { tool: 'pnpm', args: PNPM_INSTALL }
  }

  return { tool: 'yarn', args }
}
