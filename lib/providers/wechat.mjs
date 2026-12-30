import { setting } from '../compat.mjs'
import { wxAds } from '../wx-report.mjs'
export function read({ app, days, end }) {
  if (!app.appId || app.appId !== setting('WX_APP_ID') || !setting('WX_TOKEN'))
    throw Object.assign(Error('请核对该游戏报表凭据及对应的 LIGHTFOLD_WX_APP_ID'), { code: 'AUTH_REQUIRED' })
  return wxAds(days, end)
}
