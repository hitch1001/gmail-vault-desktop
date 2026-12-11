import type { VaultBridgeApi } from '@shared/types/ipc'

export type RendererVaultApi = VaultBridgeApi & {
  onAutoLocked: (cb: () => void) => () => void
}

declare global {
  interface Window {
    vaultApi: RendererVaultApi
  }
}
