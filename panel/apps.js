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
  document.querySelector('.note-preview').textContent = notes.trim() || '轻点开始记录'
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

function renderApp(id, body) {
  switch (id) {
    case 'accounts': return mountAccounts(body)
    case 'settings': return settings(body)
    case 'calendar': return calendar(body)
    case 'notes': return notebook(body)
    case 'contacts':
    case 'reminders': return checklist(body,id === 'contacts')
    case 'photos':
    case 'files': return imports(body,id === 'photos')
    case 'draw': return drawing(body)
    case 'calculator': return calculator(body)
    case 'clock':
      body.innerHTML = `<div class="timer"><time id="live-clock"></time><p id="live-date"></p></div>`
      break
    case 'focus':
      body.innerHTML = `<div class="timer"><span data-symbol="moon">${symbol('moon')}</span>
        <time data-countdown></time><p id="focus-state"></p>
        <div class="form-row"><button class="primary" data-timer-toggle></button>
        <button class="secondary" id="focus-reset">重置</button></div></div>`
      $('#focus-reset').onclick = resetFocus
      break
    case 'reading':
      body.innerHTML = `<article class="reading">
        <div class="cover"></div><small>PENS 随读　 /　创作随笔</small><h2>给想法一点留白</h2>
        <p>有时候，最好的开始不是完整的计划，而是一张空白的纸。</p>
        <p>把刚刚想到的一句话写下来。画一条还不知道会通向哪里的线。让一个尚未成形的念头，在这里停留一会儿。</p>
        <p>我们不必一次想清楚所有事情。留一点空间，下一步会慢慢出现。</p>
        <p>现在，回到笔记，把你的第一个想法留下。</p>
        <button class="primary" data-open="notes">开始记录</button></article>`
  }
}

function notebook(body) {
  body.innerHTML = `<div class="notebook">
    <div class="section-row"><label for="note-editor">随手记</label><span class="save-status" id="note-status" role="status">编辑后自动保存到此设备</span></div>
    <textarea id="note-editor" placeholder="记下此刻的想法…" spellcheck="false"></textarea></div>`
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

function settings(body) {
  body.innerHTML = `<div class="settings">
    <h2>外观</h2>
    <div class="paper">
      <label class="section-row" for="dark-mode">深色外观<input id="dark-mode" type="checkbox" role="switch"></label>
      <div class="section-row">桌面色调
        <div class="form-row">${[['blue','湖蓝'],['green','青绿'],['gray','银灰']].map(([tone,name])=>
          `<button class="swatch" data-choice="${tone}" aria-label="${name}" title="${name}"></button>`).join('')}</div>
      </div>
    </div>
    <h2>应用</h2>
    <div class="paper">
      <button class="section-row" data-open="accounts">账号连接 ${symbol('next')}</button>
      <div class="section-row">安装应用<small>应用商店暂未连接</small></div>
    </div></div>`
  const dark = $('#dark-mode')
  setTheme(document.body.classList.contains('dark'),document.body.dataset.tone)
  dark.onchange = () => changeTheme(dark.checked)
  body.querySelectorAll('[data-choice]').forEach(b=>{ b.onclick = () => changeTheme(dark.checked,b.dataset.choice) })
}

const tasks = loadValue('tasks',[])
const contacts = loadValue('contacts',[])
function checklist(body, contact) {
  const data = contact ? contacts : tasks
  const name = contact ? '联系人姓名' : '新的提醒事项'
  body.innerHTML = `<div class="collection">
    <form class="form-row">
      <input class="field" id="new-item" required placeholder="${name}" aria-label="${name}">
      ${contact ? '<input class="field" id="new-phone" placeholder="电话（可选）" aria-label="联系电话（可选）" type="tel">' : ''}
      <button class="primary" type="submit" id="add-item">添加</button>
    </form>
    <div id="item-list" class="paper"></div></div>`
  const input = $('#new-item')
  const list = $('#item-list')
  function persist() {
    if (!save(contact?'contacts':'tasks',data)) toast('未能写入设备，更改仅在本次会话保留')
  }
  function render() {
    list.replaceChildren()
    if (!data.length) {
      list.innerHTML = `<div class="empty">${tile(contact?'contacts':'reminders')}${contact?'还没有联系人':'暂无提醒事项'}</div>`
    }
    data.forEach((item,i) => {
      const row = document.createElement('div')
      row.className = 'list-row'
      const label = document.createElement(contact?'div':'label')
      label.innerHTML = contact ? '<b></b><small></small>' : '<input type="checkbox"><b></b>'
      label.querySelector('b').textContent = contact ? item.name : item.text
      if (contact) label.querySelector('small').textContent = item.phone
      else {
        const check = label.querySelector('input')
        check.checked = item.done
        check.onchange = () => { item.done = check.checked; persist() }
      }
      const del = document.createElement('button')
      del.className = 'remove'
      del.textContent = '移除'
      del.onclick = () => {
        data.splice(i,1)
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
    data.push(contact ? {name:value,phone:$('#new-phone').value.trim()} : {text:value,done:false})
    persist()
    e.target.reset()
    render()
    input.focus()
  }
  render()
}

const photos = [], files = []
function imports(body, photo) {
  const data = photo ? photos : files
  body.innerHTML = `<div class="collection">
    <div class="import-bar">
      <label class="primary">${photo?'导入照片':'选择本地文件'}
        <input id="file-input" type="file" multiple ${photo?'accept="image/*"':''}>
      </label>
      <p class="save-status">仅在本次会话中显示，不会上传。</p>
    </div>
    <div id="file-list"></div></div>`
  const list = $('#file-list')
  function render() {
    list.replaceChildren()
    list.className = photo && data.length ? 'photo-grid':'paper'
    if (!data.length) {
      list.innerHTML = `<div class="empty">${tile(photo?'photos':'files')}${photo?'选择本地照片，建立本次相册':'选择文件后可在这里查看和下载'}</div>`
    }
    data.forEach(f => {
      if (photo) {
        const img = new Image()
        img.src = f.url
        img.alt = f.name
        list.append(img)
      } else {
        const row = document.createElement('div')
        row.className = 'list-row'
        row.innerHTML = '<b></b><small></small><a>下载</a>'
        row.firstChild.textContent = f.name
        row.children[1].textContent = (f.size/1024).toFixed(1)+' KB'
        row.lastChild.href = f.url
        row.lastChild.download = f.name
        list.append(row)
      }
    })
  }
  $('#file-input').onchange = e => {
    for (const file of e.target.files) {
      if (!photo || file.type.startsWith('image/')) data.push({url:URL.createObjectURL(file),name:file.name,size:file.size})
    }
    if (photo && data.length) $('.album').style.setProperty('--poster', 'url("' + data.at(-1).url + '")')
    e.target.value = ''
    render()
  }
  render()
}

function drawing(body) {
  body.innerHTML = `<div class="board">
    <div class="form-row">
      <label for="draw-color">画笔</label><input id="draw-color" type="color" value="#233c50">
      <button id="clear-draw" class="secondary">清空</button>
      <button id="save-draw" class="primary">下载画作</button>
    </div>
    <canvas id="canvas" width="1200" height="600" aria-label="自由绘画画布"></canvas></div>`
  const canvas = $('#canvas'), ctx = canvas.getContext('2d')
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = 4
  function point(e) {
    const rect = canvas.getBoundingClientRect()
    return [(e.clientX-rect.left)*canvas.width/rect.width,(e.clientY-rect.top)*canvas.height/rect.height]
  }
  canvas.onpointerdown = e => {
    if (!e.isPrimary) return
    canvas.setPointerCapture(e.pointerId)
    ctx.strokeStyle = $('#draw-color').value
    ctx.beginPath()
    ctx.moveTo(...point(e))
    ctx.lineTo(...point(e))
    ctx.stroke()
  }
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    ctx.lineTo(...point(e))
    ctx.stroke()
  }
  $('#clear-draw').onclick = () => ctx.clearRect(0,0,canvas.width,canvas.height)
  $('#save-draw').onclick = () => {
    const a = document.createElement('a')
    a.download = 'PENS-画作.png'
    a.href = canvas.toDataURL()
    a.click()
  }
}

function calculator(body) {
  const keys = ['C','⌫','%','÷','7','8','9','×','4','5','6','−','1','2','3','+','±','0','.','=']
  body.innerHTML = `<div class="calc paper">
    <output id="calc-output" aria-live="polite">0</output>
    <div id="calc-keys">${keys.map(key=>`<button data-key="${key}">${key}</button>`).join('')}</div></div>`
  const output = $('#calc-output')
  let expression = ''
  function evaluate() {
    // Only numeric literals from the keypad and the four arithmetic operators.
    const terms = expression.match(/(?:^|[+−×÷])-?(?:[0-9]+\.?[0-9]*|\.[0-9]+)/g)
    if (!terms || terms.join('') !== expression) return NaN
    let sum = 0, product = Number(terms[0])
    for (const term of terms.slice(1)) {
      const n = Number(term.slice(1))
      if (term[0]==='×') product *= n
      else if (term[0]==='÷') product /= n
      else { sum += product; product = term[0]==='−' ? -n : n }
    }
    return sum + product
  }
  $('#calc-keys').onclick = e => {
    const key = e.target.dataset.key
    if (!key) return
    if (key==='C') expression=''
    else if (key==='⌫') expression=expression.slice(0,-1)
    else if (key==='=' || key==='%' || key==='±') {
      const n = evaluate()
      if (!Number.isFinite(n)) return toast('请检查算式')
      expression=String(Number((key==='%'?n/100:key==='±'?-n:n).toPrecision(13)))
    } else if (key==='−' && !expression) expression='-'
    else expression += key
    output.textContent = expression || '0'
    output.scrollLeft = output.scrollWidth
  }
}
