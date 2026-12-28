'use strict'

function loadValue(key, fallback) {
  try {
    const saved = localStorage.getItem('pens-'+key)
    if (saved == null) return fallback
    return typeof fallback === 'string' ? saved : (JSON.parse(saved) ?? fallback)
  } catch { return fallback }
}
function save(key,value) {
  try {
    localStorage.setItem('pens-'+key, typeof value === 'string' ? value : JSON.stringify(value))
    return true
  } catch { return false }
}

let notes = loadValue('notes','')
function previewNotes() {
  document.querySelectorAll('.note-preview').forEach(el => { el.textContent = notes.trim() || '轻点记录' })
}
previewNotes()

function monthGrid(date) {
  const year = date.getFullYear(), month = date.getMonth()
  const offset = (new Date(year,month,1).getDay()+6)%7
  const count = new Date(year,month+1,0).getDate()
  const today = new Date()
  const highlight = year===today.getFullYear() && month===today.getMonth()
  const headings = Array.from('一二三四五六日', d => `<span class="week">${d}</span>`).join('')
  const days = Array.from({length:count}, (_,i) =>
    `<span${highlight && i+1===today.getDate() ? ' class="today" aria-current="date"' : ''}>${i+1}</span>`).join('')
  return `<span class="month-grid">${headings}${'<span></span>'.repeat(offset)}${days}</span>`
}

const duration = 25*60
let remaining = duration
let deadline = 0
function toggleFocus() {
  if (deadline) {
    remaining = Math.max(0,Math.ceil((deadline-Date.now())/1000))
    deadline = 0
  } else {
    deadline = Date.now() + (remaining || duration)*1000
  }
  updateFocus()
}
function resetFocus() {
  deadline = 0
  remaining = duration
  updateFocus()
}
function updateFocus() {
  if (deadline) {
    remaining = Math.max(0,Math.ceil((deadline-Date.now())/1000))
    if (!remaining) { deadline = 0; toast('本次专注已完成') }
  }
  const text = [Math.floor(remaining/60),remaining%60].map(n => String(n).padStart(2,'0')).join(':')
  const label = deadline ? '暂停专注' : (remaining === duration || !remaining ? '开始专注' : '继续专注')
  document.querySelectorAll('[data-countdown]').forEach(el => {
    if (el.textContent !== text) el.textContent = text
  })
  document.querySelectorAll('[data-timer-toggle]').forEach(button => {
    if (button.title === label) return
    button.title = label
    button.setAttribute('aria-label',label)
    if (button.classList.contains('play')) button.innerHTML = symbol(deadline ? 'pause':'play')
    else button.textContent = label
  })
  if ($('#focus-state')) $('#focus-state').textContent = deadline ? '专注进行中' : (!remaining ? '本次专注已完成' : '25 分钟专注时间')
}

// Widget interactions stay on the current page and never create app sessions.
function openDetail(id) {
  const dialog = $('#widget-detail')
  const body = $('#detail-body')
  $('#detail-title').textContent = id==='appearance' ? '本地外观' : cards[id].title
  switch (id) {
    case 'appearance': localAppearance(body); break
    case 'note': notebook(body); break
    case 'month': calendar(body); break
    case 'todo': checklist(body); break
    case 'photo': album(body); break
    case 'time':
      body.innerHTML = '<div class="timer"><time id="live-clock"></time><p id="live-date"></p></div>'
      break
    case 'focus':
      body.innerHTML = `<div class="timer">
        <time data-countdown></time><p id="focus-state"></p>
        <div class="form-row"><button class="primary" data-timer-toggle></button>
        <button class="secondary" id="focus-reset">重置</button></div></div>`
      $('#focus-reset').onclick = resetFocus
      break
  }
  dialog.onclose = () => { if (!dialog.open) body.replaceChildren() }
  updateClock()
  dialog.showModal()
  const editor = $('#note-editor')
  if (editor) editor.setSelectionRange(editor.value.length,editor.value.length)
}

function notebook(body) {
  body.innerHTML = `<div class="notebook">
    <textarea id="note-editor" aria-label="随手记" autofocus placeholder="记下此刻的想法…" spellcheck="false"></textarea>
    <span class="save-status" id="note-status" role="status">编辑后自动保存到此设备</span></div>`
  $('#note-editor').value = notes
  $('#note-editor').oninput = e => {
    notes = e.target.value
    previewNotes()
    $('#note-status').textContent = save('notes',notes) ? '已保存到此设备' : '无法写入设备，内容仅在本次会话保留'
  }
}

function calendar(body) {
  let date = new Date()
  body.innerHTML = `<div class="calendar paper">
    <div class="section-row"><h2 id="month-name"></h2>
      <div class="form-row">
        <button id="prev-month" class="icon-button" aria-label="上个月">${symbol('back')}</button>
        <button class="secondary" id="go-today">今天</button>
        <button id="next-month" class="icon-button" aria-label="下个月">${symbol('next')}</button>
      </div>
    </div>
    <div id="month-grid"></div></div>`
  function draw(shift) {
    date = shift ? new Date(date.getFullYear(),date.getMonth()+shift,1) : new Date()
    $('#month-name').textContent = date.getFullYear()+' 年 '+(date.getMonth()+1)+' 月'
    $('#month-grid').innerHTML = monthGrid(date)
  }
  draw()
  $('#prev-month').onclick = () => draw(-1)
  $('#next-month').onclick = () => draw(1)
  $('#go-today').onclick = () => draw()
}

const tasks = loadValue('tasks',[])
function checklist(body) {
  body.innerHTML = `<div class="collection">
    <form class="form-row">
      <input class="field" id="new-item" required autofocus placeholder="新的提醒事项" aria-label="新的提醒事项">
      <button class="primary" type="submit" id="add-item">添加</button>
    </form>
    <div id="item-list" class="paper"></div></div>`
  const input = $('#new-item')
  const list = $('#item-list')
  function persist() {
    if (!save('tasks',tasks)) toast('未能写入设备，更改仅在本次会话保留')
    refreshReminders()
  }
  function render() {
    list.replaceChildren()
    if (!tasks.length) list.innerHTML = '<div class="empty">暂无提醒事项</div>'
    tasks.forEach((item,i) => {
      const row = document.createElement('div')
      row.className = 'list-row'
      const label = document.createElement('label')
      label.innerHTML = '<input type="checkbox"><b></b>'
      label.querySelector('b').textContent = item.text
      const check = label.querySelector('input')
      check.checked = item.done
      check.onchange = () => { item.done = check.checked; persist() }
      const del = document.createElement('button')
      del.className = 'remove'
      del.textContent = '移除'
      del.onclick = () => {
        tasks.splice(i,1)
        persist()
        render()
        input.focus()
      }
      row.append(label,del)
      list.append(row)
    })
  }
  body.querySelector('form').onsubmit = e => {
    e.preventDefault()
    const value = input.value.trim()
    if (!value) return input.focus()
    tasks.push({text:value,done:false})
    persist()
    e.target.reset()
    render()
    input.focus()
  }
  render()
}

const photos = []
function album(body) {
  body.innerHTML = `<div class="collection">
    <div class="import-bar">
      <label class="primary">导入照片<input id="file-input" type="file" multiple accept="image/*"></label>
      <p class="save-status">仅在本次会话中显示，不会上传。</p>
    </div>
    <div id="file-list"></div></div>`
  const list = $('#file-list')
  function render() {
    list.replaceChildren()
    list.className = photos.length ? 'photo-grid':'paper'
    if (!photos.length) {
      list.innerHTML = `<div class="empty">${tile('photos')}选择本地照片，建立本次相册</div>`
    }
    for (const photo of photos) {
      const img = new Image()
      img.src = photo.url
      img.alt = photo.name
      list.append(img)
    }
  }
  $('#file-input').onchange = e => {
    for (const file of e.target.files) {
      if (file.type.startsWith('image/')) photos.push({url:URL.createObjectURL(file),name:file.name})
    }
    refreshAlbum()
    e.target.value = ''
    render()
  }
  render()
}
