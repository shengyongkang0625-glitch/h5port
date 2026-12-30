export type WechatCiMethod = 'preview' | 'upload'
export type WechatCiSdk = {
  Project: new (options: {
    appid: string
    type: 'miniGame'
    projectPath: string
    privateKeyPath: string
    ignores: string[]
  }) => unknown
  preview: (options: any) => Promise<unknown>
  upload: (options: any) => Promise<any>
}
export function isWechatCiMissingCode(code: unknown): boolean
export function loadWechatCiRaw(requireCi: () => unknown, importCi: () => Promise<unknown>): Promise<unknown>
export function resolveWechatCiModule(
  namespace: unknown,
  requiredMethods?: readonly WechatCiMethod[],
): WechatCiSdk
export function findCiExports(
  namespace: unknown,
  keys: readonly string[],
): { sdk: unknown } | { absent: string[] }
