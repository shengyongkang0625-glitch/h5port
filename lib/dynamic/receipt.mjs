// Receipts only echo contract identifiers and approved output fields. The
// caller decides whether to keep them. No argv, user ID, URL or local path.
export function receipt(method, state, data) {
  const result = { method: method.name, contractSha256: method.contractSha256, effect: method.effect, state }
  if (state === 'completed') {
    for (const key of method.receiptFields ?? []) {
      if (Object.hasOwn(data, key)) result[key] = data[key]
    }
  }
  if (method.requiresExecute) result.automaticRetry = false
  return result
}
export function failureReceipt(method, error) {
  const state =
    error.code === 'PREVIEW_CREATED'
      ? 'created_without_qr'
      : [
            'AUTH_REQUIRED',
            'API_REJECTED',
            'PERMIT_FAILED',
            'STORAGE_REJECTED',
            'PREFLIGHT_FAILED',
            'INLINE_SCRIPT',
            'LOCAL_FILE_CHANGED',
            'TARGET_CONFLICT',
            'CAPABILITY_DISABLED',
            'NO_OFFLINE_COMPILER',
          ].includes(error.code)
        ? 'rejected'
        : 'unknown'
  return receipt(method, state)
}
