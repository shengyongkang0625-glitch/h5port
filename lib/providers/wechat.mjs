import { wxAds } from '../wx-report.mjs'
export function read({ app, days, end }) {
  if (!app.appId || app.appId !== process.env.H5PORT_WX_APP_ID || !process.env.H5PORT_WX_TOKEN)
    throw Object.assign(Error('请核对该游戏报表凭据及对应的 H5PORT_WX_APP_ID'), { code: 'AUTH_REQUIRED' })
  return wxAds(days, end)
}
