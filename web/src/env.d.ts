/// <reference types="vite/client" />

interface DesktopPreferences {
  quick: string
  capture: string
  closeToTray: boolean
}

interface UpdateState {
  version: string
  enabled: boolean
  status: 'idle' | 'checking' | 'current' | 'available' | 'failed'
  latest?: string
  notify?: boolean
}

interface DesktopCapture {
  image: string
  width: number
  height: number
}

type CaptureResult = { ok: true } | { ok: false; error: string }

interface Window {
  shijianDesktop?: {
    installLocale?: string
    setTheme(theme: import('./data/theme').WorkbenchTheme): void
    configure(preferences: DesktopPreferences, language: string): Promise<{ quick: boolean; capture: boolean }>
    getUpdateState(): Promise<UpdateState>
    setAutoCheck(enabled: boolean): Promise<UpdateState>
    checkForUpdates(): Promise<UpdateState>
    onUpdateState(listener: (state: UpdateState) => void): () => void
    openRelease(): void
    runTool(action: 'capture' | 'quick' | 'hide'): void
    syncCards(payload: import('./data/desktopCards').CardPayload): void
    onCardAction(listener: (action: import('./data/desktopCards').CardAction) => void): () => void
    syncReminders(settings: import('./data/healthReminders').HealthReminderSettings, language: 'zh-CN' | 'en'): Promise<boolean>
    testReminder(): Promise<boolean>
    onReminderFailed(callback: () => void): () => void
    onCapture(callback: (capture: DesktopCapture) => void): () => void
    onCaptureError(callback: () => void): () => void
    recognize(language?: 'zh-CN' | 'en'): Promise<{ ok: true; text: string } | { ok: false; error: string }>
    copyImage(): Promise<CaptureResult>
    saveImage(): Promise<CaptureResult>
    clearCapture(): void
  }
}
