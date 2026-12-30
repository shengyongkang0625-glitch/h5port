import { hash } from './core.mjs'

function sum(values) {
  if (!values.length || !values.every(Number.isSafeInteger)) return null
  const amount = values.reduce((n, v) => n + v, 0)
  return Number.isSafeInteger(amount) ? amount : null
}

// A receipt can be visible in two different views. Keep cash by payment date
// separate from all payments against bills for the selected ad dates.
export function reconciliation(proof, ledger, start, end, asOf, reportedSettledFen) {
  const { channel, bills, gaps, daily } = proof
  const ref = (id) => hash(channel + '/' + id).slice(0, 8)
  const overlapping = new Set(gaps.filter((g) => g.code === 'OVERLAP').map((g) => g.billId))
  const absent = gaps.filter((g) => ['MISSING_DAILY', 'MISSING_VERSION'].includes(g.code)).flatMap((g) => g.dates)
  const uncovered = gaps.find((g) => g.code === 'MISSING_BILL')?.dates || []
  const byId = new Map()
  const earlier = []
  for (const bill of ledger) {
    if (bill.channel !== channel) continue
    if (bill.end >= start && bill.start <= end) byId.set(bill.id, bill)
    else if (bill.end < start)
      for (const { day, amountFen } of bill.receipts)
        if (day >= start && day <= end) earlier.push({ ref: ref(bill.id), day, amountFen })
  }
  const details = bills.map((b) => {
    const receipts = byId.get(b.id).receipts.map(({ day, amountFen }) => ({ day, amountFen }))
    const overlap = overlapping.has(b.id)
    const incomplete = absent.some((d) => d >= b.start && d <= b.end)
    const dailyGapFen = incomplete || overlap ? null : b.dailyGapFen
    const issues = []
    if (overlap) issues.push('OVERLAP')
    else if (dailyGapFen == null) issues.push('INCOMPLETE_PERIOD')
    else if (dailyGapFen !== 0) issues.push('BILL_MISMATCH')
    if (b.gapFen == null) issues.push('MISSING_RECEIPT')
    else if (b.gapFen < 0) issues.push('UNDERPAID')
    else if (b.gapFen > 0) issues.push('OVERPAID')
    return {
      ref: ref(b.id),
      start: b.start, end: b.end, issued: b.day, crossPeriod: b.start < start || b.end > end,
      dailyRevenueFen: dailyGapFen == null ? null : b.dailyRevenueFen,
      amountFen: b.amountFen, feeFen: b.feeFen, expectedFen: b.expectedFen,
      paidFen: b.paidFen, gapFen: b.gapFen, dailyGapFen,
      receiptCount: receipts.length, receipts, issues,
    }
  })
  const aggregate = (fn) => overlapping.size ? null : sum(details.map(fn))
  const known = details.flatMap((b) => b.receipts)
  const window = known.filter((r) => r.day >= start && r.day <= end).concat(earlier)
  return {
    estimateFen: daily.revenueFen, reportedSettledFen,
    bills: details.length, amountFen: aggregate((b) => b.amountFen),
    feeFen: aggregate((b) => b.feeFen), expectedFen: aggregate((b) => b.expectedFen),
    paidFen: aggregate((b) => b.paidFen), gapFen: aggregate((b) => b.gapFen),
    shortFen: aggregate((b) => b.gapFen == null ? null : Math.max(0, -b.gapFen)),
    overFen: aggregate((b) => b.gapFen == null ? null : Math.max(0, b.gapFen)),
    recordedFen: overlapping.size ? null : sum(known.map((r) => r.amountFen)),
    unverifiedFen: aggregate((b) => b.gapFen == null ? b.expectedFen : 0),
    unmatched: details.filter((b) => b.issues.length).length,
    uncovered, details, asOf,
    cashWindow: { count: window.length, recordedFen: sum(window.map((r) => r.amountFen)), earlier },
  }
}
