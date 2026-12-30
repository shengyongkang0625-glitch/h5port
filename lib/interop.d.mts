export * from './wechat-ci.mjs'
export interface WritePlan {
  name: string
  tool: string
  effect: 'upload' | 'update' | 'preview' | 'submit' | 'handoff' | 'local-build'
  operation: string
  automaticRetry: false
  maySubmit: boolean
}
export type CommandPlan = WritePlan & { argv: string[] }
export type SdkPlan = WritePlan & { sdkMethod: 'upload' | 'preview' }
export function prepareWrite(name: string, input: unknown): CommandPlan | SdkPlan
export function dispatchWrite<T>(
  name: string,
  input: unknown,
  options: {
    execute: true
    confirmSubmit?: boolean
    transport: (plan: CommandPlan) => T | Promise<T>
  },
): Promise<T>
export function dispatchWrite(
  name: 'wechat.ci.upload' | 'wechat.ci.preview',
  input: unknown,
  options: {
    execute: true
    sdk: unknown
    privateKeyPath: string
  },
): Promise<any>
