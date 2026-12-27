const image = document.querySelector('img')
const crop = document.querySelector('#crop')
const hint = document.querySelector('#hint')
const size = document.querySelector('#size')
let start
let pixels

window.selection.onImage(async ({ png, width, height, language }) => {
  pixels = { width, height }
  const zh = language === 'zh-CN'
  document.documentElement.lang = zh ? language : 'en'
  hint.textContent = zh
    ? '拖动选区截图　·　双击截全屏　·　Esc 或右键取消'
    : 'Drag to capture   ·   Double-click for full screen   ·   Esc or right-click to cancel'
  const url = URL.createObjectURL(new Blob([png], { type: 'image/png' }))
  try {
    image.src = url
    await image.decode()
    window.selection.ready()
  } finally { URL.revokeObjectURL(url) }
})

function point(event) {
  return {
    x: Math.max(0, Math.min(innerWidth, event.clientX)),
    y: Math.max(0, Math.min(innerHeight, event.clientY)),
  }
}

function draw(event) {
  const end = point(event)
  const left = Math.min(start.x, end.x)
  const top = Math.min(start.y, end.y)
  const right = Math.max(start.x, end.x)
  const bottom = Math.max(start.y, end.y)
  const width = right - left
  const height = bottom - top
  Object.assign(crop.style, {
    left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px',
  })
  const rect = { left: left / innerWidth, right: right / innerWidth, top: top / innerHeight, bottom: bottom / innerHeight }
  const w = Math.round(rect.right * pixels.width) - Math.round(rect.left * pixels.width)
  const h = Math.round(rect.bottom * pixels.height) - Math.round(rect.top * pixels.height)
  size.textContent = w + ' × ' + h + ' px'
  size.style.left = Math.min(left, innerWidth - 125) + 'px'
  size.style.top = (top >= 36 ? top - 36 : Math.min(bottom + 8, innerHeight - 32)) + 'px'
  if (w > 1 && h > 1) return rect
}

function reset() {
  start = undefined
  crop.style.cssText = ''
  crop.classList.remove('active')
  hint.hidden = false
  size.hidden = true
}

window.addEventListener('pointerdown', event => {
  if (!pixels || event.button !== 0 || !event.isPrimary) return
  document.body.setPointerCapture(event.pointerId)
  start = point(event)
  crop.classList.add('active')
  hint.hidden = true
  size.hidden = false
  draw(event)
})
window.addEventListener('pointermove', event => {
  if (start && event.isPrimary) draw(event)
})
window.addEventListener('pointerup', event => {
  if (!start || event.button !== 0 || !event.isPrimary) return
  const rect = draw(event)
  if (rect) window.selection.crop(rect)
  else reset()
})
window.addEventListener('pointercancel', reset)
window.addEventListener('dblclick', () => window.selection.crop({ left: 0, top: 0, right: 1, bottom: 1 }))
window.addEventListener('contextmenu', event => {
  event.preventDefault()
  window.selection.cancel()
})
