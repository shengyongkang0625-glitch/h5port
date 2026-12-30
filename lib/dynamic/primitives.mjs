export const validDay = (s) =>
  typeof s === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  !isNaN(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s)

export function fail(code, message, fields) {
  throw Object.assign(new Error(message), { code, fields })
}
