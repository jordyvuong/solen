// Adds shadcn components to this package, then repairs what the CLI gets wrong here.
// Usage: pnpm --filter @repo/ui component <name...> [--overwrite]
//
// The CLI misreads the `#lib/utils` alias: it writes `import { cn } from "cn"` and
// installs an unrelated `cn` package. Pinned version: a release at least two weeks old.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const SHADCN = 'shadcn@4.23.0'
const run = (cmd, args) => {
  const { status } = spawnSync(cmd, args, { stdio: 'inherit', cwd: new URL('..', import.meta.url) })
  if (status !== 0) process.exit(status ?? 1)
}

run('pnpm', ['dlx', SHADCN, 'add', '--yes', ...process.argv.slice(2)])

const dir = new URL('../src/components/', import.meta.url)
for (const file of readdirSync(dir)) {
  const url = new URL(file, dir)
  const src = readFileSync(url, 'utf8')
  const fixed = src.replace(/from ["']cn["']/g, "from '#lib/utils'")
  if (fixed !== src) writeFileSync(url, fixed)
}

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
if (manifest.dependencies?.cn) run('pnpm', ['remove', 'cn'])

console.log('\nAdapt the new components to DESIGN.md (no shadow, theme radii and colors).')
