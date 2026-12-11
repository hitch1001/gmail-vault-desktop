import type { AutomationProgressListener, VaultBridgeApi } from '@shared/types/ipc'

export type RendererVaultApi = VaultBridgeApi & {
  onAutoLocked: (cb: () => void) => () => void
  onAutomationProgress: (cb: AutomationProgressListener) => () => void
}

declare global {
  interface Window {
    vaultApi: RendererVaultApi
  }
}
