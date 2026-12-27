const bridge = window.cardWindow
const $ = id => document.getElementById(id)
let color = 'info'
let lang, hint
let composing = false

function label(id, text) {
  const el = $(id)
  el.setAttribute('aria-label', text)
  el.title = text
}

function setColor(selected) {
  color = selected
  for (const button of $('colors').children) {
    button.setAttribute('aria-pressed', String(button.dataset.color === color))
  }
}

function setupQuick(colors) {
  const zh = lang === 'zh-CN'
  $('newTitle').placeholder = zh ? '任务标题' : 'Task title'
  $('newNotes').placeholder = zh ? '补充任务内容（可选）' : 'Add notes (optional)'
  $('desktopLabel').textContent = zh ? '贴到桌面' : 'Show on desktop'
  $('saveLabel').textContent = zh ? '创建任务' : 'Create'
  hint = zh ? '标题按 Enter 创建，正文按 Ctrl + Enter 创建。' : 'Enter in title or Ctrl + Enter in notes to save.'
  $('hint').textContent = hint
  label('colors', zh ? '任务颜色' : 'Task color')
  $('colors').replaceChildren()
  for (const option of colors) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.color = option.name
    button.setAttribute('aria-label', option.label)
    button.title = option.label
    button.style.backgroundColor = option.hex
    button.addEventListener('click', () => setColor(option.name))
    $('colors').append(button)
  }
  setColor(color)
}

bridge.onRender(({ task, theme, language, colors, top }) => {
  const first = document.body.hidden
  const languageChanged = lang !== language
  lang = language
  const zh = lang === 'zh-CN'
  document.documentElement.lang = lang
  document.documentElement.classList.toggle('dark', theme === 'dark')
  $('notebook').toggleAttribute('hidden', !!task)
  $('pin').hidden = $('dot').hidden = $('card').hidden = !task
  $('quick').hidden = !!task
  $('caption').textContent = task ? (zh ? '桌面任务' : 'Desktop task') : (zh ? '快捷记录' : 'Quick capture')
  document.title = (zh ? '事间 · ' : 'Shijian · ') + $('caption').textContent
  label('close', task ? (zh ? '移出桌面，保留任务' : 'Remove from desktop and keep task') : (zh ? '取消 (Esc)' : 'Cancel (Esc)'))
  if (task) {
    $('dot').style.backgroundColor = colors.find(item => item.name === task.color)?.hex
    $('pin').setAttribute('aria-pressed', String(top))
    label('pin', top ? (zh ? '取消置顶' : 'Turn off always on top') : (zh ? '窗口置顶' : 'Always on top'))
    $('title').textContent = task.title
    if ($('notes').textContent !== task.content) $('notes').textContent = task.content
    $('done').checked = task.done
    $('doneLabel').textContent = task.done ? (zh ? '已完成' : 'Done') : (zh ? '标记完成' : 'Mark as done')
    $('card').classList.toggle('completed', task.done)
    $('editLabel').textContent = zh ? '编辑' : 'Edit'
  } else if (languageChanged) {
    setupQuick(colors)
  }
  document.body.hidden = false
  if (first && !task) $('newTitle').focus()
})

function feedback(message) {
  $('hint').classList.toggle('error', !!message)
  $('hint').textContent = message || hint
}

function submitting(active) {
  $('save').disabled = active
  $('newTitle').readOnly = $('newNotes').readOnly = active
}

bridge.onFocus(() => {
  if (!$('quick').hidden && document.activeElement !== $('newNotes')) $('newTitle').focus()
})
bridge.onError(() => {
  submitting(false)
  feedback(lang === 'zh-CN' ? '无法保存，请检查存储空间后重试。' : 'Could not save. Check your storage and try again.')
})
$('close').addEventListener('click', () => bridge.close())
$('pin').addEventListener('click', () => bridge.pin())
$('done').addEventListener('change', () => bridge.toggle())
$('edit').addEventListener('click', () => bridge.edit())
$('newTitle').addEventListener('input', () => feedback(''))
$('quick').addEventListener('submit', event => {
  event.preventDefault()
  if (composing || $('save').disabled) return
  const title = $('newTitle').value.trim()
  if (!title) {
    feedback(lang === 'zh-CN' ? '先写个标题' : 'Enter a title first.')
    $('newTitle').focus()
    return
  }
  submitting(true)
  bridge.create({ title, content: $('newNotes').value, color, desktop: $('desktop').checked })
})

document.addEventListener('compositionstart', () => { composing = true })
document.addEventListener('compositionend', () => { composing = false })
document.addEventListener('keydown', event => {
  if (composing || event.isComposing || event.keyCode === 229 || event.repeat) return
  if (event.key === 'Escape') bridge.close()
  if (event.key === 'Enter' && event.ctrlKey && !$('quick').hidden) {
    event.preventDefault()
    $('quick').requestSubmit()
  }
})
