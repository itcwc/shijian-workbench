import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import capture from '../desktop/capture.cjs'

test('screen selection uses actual screenshot pixels and rounds each edge at fractional DPI', () => {
  const rect = { left: 101 / 1536, top: 42 / 864, right: 601 / 1536, bottom: 342 / 864 }
  assert.deepEqual(capture.pixelBounds(rect, { width: 1920, height: 1080 }),
    { x: 126, y: 53, width: 625, height: 375 })
  assert.deepEqual(capture.pixelBounds({ left: 0, top: 0, right: 1, bottom: 1 }, { width: 2560, height: 1440 }),
    { x: 0, y: 0, width: 2560, height: 1440 })
})

test('reject empty, invalid and out-of-bounds screen regions', () => {
  const size = { width: 800, height: 600 }
  const base = { left: 0, top: 0, right: 0.75, bottom: 0.25 }
  for (const fields of [{ left: -0.1 }, { right: 1.1 }, { top: 0.8 }, { bottom: 0 },
    { right: NaN }, { left: 0.74999 }, { bottom: '1' }]) {
    assert.equal(capture.pixelBounds({ ...base, ...fields }, size), undefined)
  }
})

test('Windows offline OCR reads a synthetic bitmap without a display or clipboard', {
  skip: process.platform !== 'win32',
}, async t => {
  const program = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const png = execFileSync(program, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', [
    'Add-Type -AssemblyName System.Drawing',
    '$bitmap = [Drawing.Bitmap]::new(650, 120)',
    '$g = [Drawing.Graphics]::FromImage($bitmap)',
    '$g.Clear([Drawing.Color]::White)',
    "$g.DrawString('Shijian 2026', [Drawing.Font]::new('Arial', 32), [Drawing.Brushes]::Black, 20, 20)",
    '$bitmap.Save([Console]::OpenStandardOutput(), [Drawing.Imaging.ImageFormat]::Png)',
  ].join('\n')], { windowsHide: true })
  const result = await capture.recognize(png)
  if (result.error === 'unavailable') return t.skip('Windows OCR language pack missing')
  assert.equal(result.ok, true)
  assert.match(result.text, /2026/)
})
