import type { AutomationProgressListener, VaultBridgeApi } from '@shared/types/ipc'

export type RendererVaultApi = VaultBridgeApi & {
  onAutoLocked: (cb: () => void) => () => void
  onAutomationProgress: (cb: AutomationProgressListener) => () => void
  onAccountHealthUpdated: (cb: (accountId: string) => void) => () => void
}

declare global {
  interface Window {
    vaultApi: RendererVaultApi
  }
}
