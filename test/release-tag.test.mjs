import test from 'node:test'
import assert from 'node:assert/strict'
import { tagVersion, releasePlan } from '../scripts/release.mjs'

const registry = {
  name: 'lightfold-cli', 'dist-tags': { latest: '0.44.9' },
  versions: { '0.44.9': { version: '0.44.9', dist: { integrity: 'sha512-test' } } },
}

test('only stable, canonical numeric tags may select a release version', () => {
  assert.equal(tagVersion('v1.2.30'), '1.2.30')
  for (const bad of ['v01.2.3', '1.2.3', 'v1.0.0-rc.1', 'v0.00.1', 'v1.0.1+foo', 'v1.2', 'v1.2.3\n', 'v1.2.9999999999999999999'])
    assert.throws(() => tagVersion(bad))
})

test('stable tags move forwards numerically and a retry verifies the identical release', () => {
  for (const next of ['0.44.10', '0.45.0', '1.0.0'])
    assert.equal(releasePlan(registry, next, 'new'), 'publish')
  assert.equal(releasePlan(registry, '0.44.9', 'sha512-test'), 'verify')
  assert.throws(() => releasePlan(registry, '0.44.9', 'changed'))
  assert.throws(() => releasePlan(registry, '0.43.99', 'new'))
  assert.throws(() => releasePlan({ ...registry, versions: {} }, '1.0.0', 'new'))
  assert.throws(() => releasePlan({ ...registry, name: 'lightfold-interop' }, '1.0.0', 'new'))
})
