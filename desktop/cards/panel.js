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

// Keep an in-progress edit separate from renders for theme, pin or completion changes.
function editor(id, field) {
  const input = $(id)
  let base = '', latest = '', pending, conflict = false
  const changed = () => input.value !== base.replace(/\r\n?/g, '\n')

  function reset(value) {
    latest = base = value
    if (changed()) input.value = value
    conflict = false
    input.setCustomValidity('')
  }

  function render(value) {
    latest = value
    if (!pending && !conflict && !changed()) reset(value)
  }

  async function save(force = false) {
    if (pending && !(await pending)) return false
    if (conflict && !force) return false
    const value = input.value
    // Undoing to the original or clearing the title keeps the latest workbench value.
    if ((!changed() && !conflict) || (field === 'title' && !value.trim())) {
      reset(latest)
      showStatus()
      return true
    }
    pending = bridge.save({ field, base: conflict ? latest : base, value }).then(result => {
      if (!result.ok) {
        conflict = result.reason === 'conflict'
        if (conflict) latest = result.value
        return false
      }
      base = latest = result.value
      conflict = false
      if (input.value === value) reset(base)
      return true
    }).catch(() => false)
    const ok = await pending
    pending = undefined
    const zh = lang === 'zh-CN'
    input.setCustomValidity(ok ? '' : conflict
      ? (zh ? '任务已变更。Esc 载入新版，Ctrl + Enter 保留此处修改。' : 'Task changed. Esc to reload, Ctrl + Enter to keep your edit.')
      : (zh ? '保存失败，按 Ctrl + Enter 重试。' : 'Save failed. Press Ctrl + Enter to retry.'))
    showStatus()
    return ok
  }

  input.addEventListener('blur', () => save())
  input.addEventListener('keydown', event => {
    if (composing || event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      reset(latest)
      showStatus()
      input.blur()
    } else if (event.key === 'Enter' && (field === 'title' || event.ctrlKey)) {
      event.preventDefault()
      if (event.ctrlKey) save(true).then(ok => { if (ok) input.blur() })
      else $('notes').focus()
    }
  })
  return { input, render, save, dirty: () => pending || changed() || conflict }
}

const title = editor('title', 'title')
const notes = editor('notes', 'content')
const fields = [title, notes]

function showStatus() {
  const message = fields.find(f => f.input.validity.customError)?.input.validationMessage
  $('status').textContent = message || ''
  $('status').hidden = !message
}

async function afterSave(action) {
  const saved = await Promise.all(fields.map(f => f.save()))
  const failed = saved.indexOf(false)
  if (failed !== -1) fields[failed].input.focus()
  else if (!fields.some(f => f.dirty())) action()
}

window.addEventListener('beforeunload', event => {
  if (!fields.some(f => f.dirty())) return
  event.preventDefault()
  event.returnValue = false
  afterSave(bridge.close)
})

bridge.onRender(({ task, theme, language, colors, top }) => {
  const first = document.body.hidden
  const languageChanged = lang !== language
  lang = language
  const zh = lang === 'zh-CN'
  document.documentElement.lang = lang
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.body.classList.toggle('floating', !!task)
  $('card').hidden = !task
  $('quickHeader').hidden = $('quick').hidden = !!task
  $('caption').textContent = zh ? '快捷记录' : 'Quick capture'
  document.title = (zh ? '事间 · ' : 'Shijian · ') + (task ? task.title : $('caption').textContent)
  if (task) {
    $('dot').style.backgroundColor = colors.find(item => item.name === task.color)?.hex
    $('pin').setAttribute('aria-pressed', String(top))
    label('pin', top ? (zh ? '取消置顶' : 'Turn off always on top') : (zh ? '窗口置顶' : 'Always on top'))
    label('close', zh ? '移出桌面，保留任务' : 'Remove from desktop and keep task')
    label('edit', zh ? '在工作台打开' : 'Open in workspace')
    label('done', task.done ? (zh ? '标记未完成' : 'Mark as incomplete') : (zh ? '标记完成' : 'Mark as done'))
    $('done').setAttribute('aria-pressed', String(task.done))
    $('card').classList.toggle('completed', task.done)
    $('title').setAttribute('aria-label', zh ? '任务标题' : 'Task title')
    $('notes').setAttribute('aria-label', zh ? '任务内容' : 'Notes')
    $('notes').placeholder = zh ? '添加内容' : 'Add notes'
    title.render(task.title)
    notes.render(task.content)
    showStatus()
  } else if (languageChanged) {
    label('cancel', zh ? '取消 (Esc)' : 'Cancel (Esc)')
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
$('cancel').addEventListener('click', () => bridge.close())
$('close').addEventListener('click', () => afterSave(bridge.close))
$('pin').addEventListener('click', () => bridge.pin())
$('done').addEventListener('click', () => bridge.toggle())
$('edit').addEventListener('click', () => afterSave(bridge.edit))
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
  if (event.key === 'Escape') {
    if ($('quick').hidden) afterSave(bridge.close)
    else bridge.close()
  }
  if (event.key === 'Enter' && event.ctrlKey && !$('quick').hidden) {
    event.preventDefault()
    $('quick').requestSubmit()
  }
})
