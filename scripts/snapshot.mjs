// Maintainer-only. Rebuild one metadata file from a trusted official CLI.
// A new upstream method never adds itself to the separate read policy.
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
import { isDeepStrictEqual } from 'node:util'
import { live, snapshot, sources } from '../lib/dynamic/catalog.mjs'
const [, , channel, mode] = process.argv
if (!Object.hasOwn(sources, channel) || sources[channel].http || !['--check', '--write'].includes(mode))
  throw Error('node scripts/snapshot.mjs <official CLI source> --check|--write')
const adapter = await sources[channel].load?.()
if (mode === '--write' && adapter && channel !== 'toutiao.ide')
  throw Error('Pinned tool contracts require review')
const data = adapter ? await adapter.live({}) : await live(channel)
const text = JSON.stringify(data)
if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|\/Users\/|Bearer [A-Za-z0-9_-]{20,}/.test(text))
  throw Error('Check catalog for private content')
if (mode === '--check') {
  if (!isDeepStrictEqual(data, adapter ? adapter.snapshot() : snapshot(channel)))
    throw Error('Catalog differs from bundled snapshot')
} else if (channel === 'toutiao.ide') {
  fs.writeFileSync(new URL('../lib/dynamic/ide.json', import.meta.url), JSON.stringify(data, null, 2) + '\n')
} else {
  fs.writeFileSync(
    new URL('../lib/dynamic/' + channel + '.json.gz', import.meta.url),
    gzipSync(text, { level: 9 }),
  )
}
console.log(JSON.stringify({ channel, version: data.version, count: data.methods.length }))
