/// <reference types="vite/client" />

interface DesktopPreferences {
  quick: string
  capture: string
  closeToTray: boolean
}

interface DesktopCapture {
  image: string
  width: number
  height: number
}

type CaptureResult = { ok: true } | { ok: false; error: string }

interface Window {
  shijianDesktop?: {
    setTheme(theme: import('./data/theme').WorkbenchTheme): void
    configure(preferences: DesktopPreferences, language: string): Promise<{ quick: boolean; capture: boolean }>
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
