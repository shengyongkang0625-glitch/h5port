import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

export function tagVersion(tag) {
  assert(/^v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(tag) &&
    tag.slice(1).split('.').every(n => Number.isSafeInteger(Number(n))),
    'Expected a stable version tag such as v1.2.3')
  return tag.slice(1)
}

export function releasePlan(packument, version, integrity) {
  const latest = packument['dist-tags']?.latest
  assert.equal(packument.name, 'lightfold-cli')
  tagVersion('v' + version)
  tagVersion('v' + latest)
  const versions = packument.versions
  assert(versions?.[latest]?.version === latest, 'Missing npm latest metadata')
  if (versions[version]) {
    // A re-run after a successful publish may only verify the exact same release.
    assert(version === latest && versions[version].dist?.integrity === integrity,
      'Version already used or superseded')
    return 'verify'
  }
  const prior = latest.split('.').map(Number)
  const delta = version.split('.').map((n, i) => Number(n) - prior[i])
  assert(delta.find(n => n !== 0) > 0, 'Refusing to move latest backwards')
  return 'publish'
}

async function prepare() {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_OUTPUT, RUNNER_TEMP } = process.env
  const push = event === 'push'
  assert(push ? ref.startsWith('refs/tags/') :
    event === 'workflow_dispatch' && ref === 'refs/heads/main', 'Only version tags or a main rehearsal')
  const res = await fetch('https://registry.npmjs.org/lightfold-cli', {
    redirect: 'error', headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(30000),
  })
  assert.equal(res.status, 200, 'Cannot verify the current npm release')
  const current = await res.json()
  const [major, minor, patch] = tagVersion('v' + current['dist-tags'].latest).split('.')
  const tag = push ? ref.slice('refs/tags/'.length) : 'v' + [major, minor, Number(patch) + 1].join('.')
  const version = tagVersion(tag)
  const out = join(RUNNER_TEMP, 'packed')
  execFileSync('npm', ['run', 'dist', '--', out, '--npm-package', tag], { stdio: 'inherit' })
  const bytes = readFileSync(join(out, 'lightfold-cli-' + version + '.tgz'))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
  const decision = releasePlan(current, version, integrity)
  const plan = push ? decision : 'rehearse'
  console.log('lightfold-cli@' + version, plan, sha256)
  appendFileSync(GITHUB_OUTPUT, 'version=' + version + '\nsha256=' + sha256 + '\nplan=' + plan + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await prepare()
