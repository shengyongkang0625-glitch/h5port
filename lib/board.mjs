import { settlementSummary } from './settle.mjs'
import { reviewSummary } from './reviews.mjs'
import path from 'node:path'
import { application, player, start } from './web.mjs'
import { home, read, channels, day } from './core.mjs'
import { report, effective, insights, calendar } from './store.mjs'
import { history } from './release.mjs'
import { diagnose } from './diagnose.mjs'

export function payload(p, db, opts, preview) {
  const stats = report(db, p, opts)
  return {
    game: p.cfg.name,
    id: p.cfg.id,
    version: p.cfg.version,
    stats,
    ledger: p.all
      .map((channel) => ({ channel, ...settlementSummary({ ...p, targets: [channel] }, db, stats.source) }))
      .filter((r) => r.bills),
    reviews: reviewSummary({ ...p, targets: p.all }, db, stats.source),
    today: day(),
    time: new Date().toISOString(),
    channels: p.all.map((c) => ({
      key: c,
      ...channels[c],
      ops: effective(db, c),
      campaigns: calendar(db, c),
      issues: diagnose(p, db, c).issues,
    })),
    notes: insights(stats),
    history: history(db).map(({ mode, at, status, channel, version, sha256, receipt }) => ({
      mode,
      at,
      status,
      channel,
      version,
      sha256,
      step: receipt?.step,
    })),
    preview,
  }
}
export function page(data) {
  const file = (n) => read(path.join(home, 'dashboard', n))
  return file('index.html')
    .replace('{{cliVersion}}', () => JSON.parse(read(path.join(home, 'package.json'))).version)
    .replace('/* STYLE */', () => file('style.css'))
    .replace('/* STATE */', () => JSON.stringify(data).replace(/</g, '\\u003c'))
    .replace('/* CODE */', () => file('app.js'))
}
export async function serve(p, db, opts, port) {
  const game = player(p, db, 'preview')
  const preview = await start(game, 0)
  const srv = application((req, res, url) => {
    if (req.method !== 'GET') return
    if (url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return page(payload(p, db, opts, preview))
    }
    if (url.pathname === '/data') {
      const args = Object.fromEntries(url.searchParams)
      return payload(p, db, { ...args, days: Number(args.days || 14) }, preview)
    }
  })
  srv.on('close', () => game.close())
  try {
    report(db, p, opts)
    return {
      url: await start(srv, port),
      preview: preview + '/play/' + p.targets[0] + '/',
      source: opts.source,
    }
  } catch (e) {
    game.close()
    throw e
  }
}
