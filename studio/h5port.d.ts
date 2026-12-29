interface Campaign {
  announcement: string
  multiplier: number
  ads: boolean
}
type Action = [number, number, number, number, (() => void)?]
type Scalar = number | string | boolean
interface GamePort<S> {
  readonly state: S
  readonly version: string
  readonly ops: Campaign
  readonly running: boolean
  readonly busy: boolean
  start(): boolean
  finish(): boolean
  save(): boolean
  can(id: string): boolean
  claim(id: string): Promise<boolean>
  ui(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    controls: () => Record<string, Action | false | null | undefined>,
  ): void
}
interface Window {
  H5Port: {
    connect<S extends Record<string, Scalar>>(options: {
      state: S
      persist: Array<keyof S>
      rewards: Record<
        string,
        {
          intent: 'item' | 'revive' | 'double'
          field: keyof S
          when: (state: S) => boolean
          amount: number | ((state: S, ops: Campaign) => number)
        }
      >
    }): GamePort<S>
  }
}
