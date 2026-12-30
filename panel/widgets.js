'use strict'

const cards = {
  time: {title:'时钟与日期',icon:'clock',size:[4,3],min:[3,2]},
  focus: {title:'专注计时',icon:'focus',size:[3,3],min:[3,2]},
  note: {title:'随手记',icon:'notes',size:[5,3],min:[3,2]},
  month: {title:'月历',icon:'calendar',size:[5,5],min:[4,4]},
  todo: {title:'待办提醒',icon:'reminders',size:[5,3],min:[3,2]},
  photo: {title:'相册封面',icon:'photos',size:[4,3],min:[3,2]},
}
const portrait = matchMedia('(aspect-ratio < 6/5)')
const catalog = Object.create(null)
const boards = new Map()
let editingLayout = null
let gesture = null

function defaultWidgets(page) {
  const compact = portrait.matches
  const boxes = page.id==='today-page' ? [
    ['photo',0,1,5,3], ['todo',0,4,5,3], ['month',5,1,7,6],
  ] : compact ? [
    ['time',0,0,12,3], ['focus',0,3,5,3], ['note',5,3,7,3],
  ] : [
    ['time',0,1,4,4], ['focus',4,1,3,4], ['note',7,1,5,4],
  ]
  if (page.id==='main-page') {
    const row = compact ? 6 : 5
    boxes.push(['app-accounts',0,row,2,2], ['app-skills',2,row,2,2])
  }
  return boxes.map(([id,x,y,w,h])=>({id,x,y,w,h}))
}

function widgetView(id) {
  if (id.startsWith('app-')) return appButton(id.slice(4))
  switch (id) {
    case 'time': return `<div class="hero-time">
      <button data-detail="time" aria-label="查看时钟"><time class="hour-minute"></time></button>
      <button data-detail="month" aria-label="查看日历"><time class="full-date"></time></button>
    </div>`
    case 'focus': return `<div class="widget focus-widget">
      <button data-detail="focus" aria-label="打开专注">
        <span class="widget-title"><span data-symbol="moon">${symbol('moon')}</span>专注</span>
        <time data-countdown></time>
      </button>
      <button class="play" data-timer-toggle aria-label="开始专注"></button>
    </div>`
    case 'note': return `<button class="widget note-widget" data-detail="note" aria-label="打开随手记">
      <span class="widget-title"><span data-symbol="note">${symbol('note')}</span>随手记</span>
      <span class="note-preview"></span><span data-symbol="pen">${symbol('pen')}</span><span class="note-cover"></span>
    </button>`
    case 'month': return '<button class="widget mini-month" data-detail="month" aria-label="打开本月日历"></button>'
    case 'todo': return `<button class="widget todo-widget" data-detail="todo">
      <span class="widget-title">${tile('reminders')}提醒事项 <b></b></span>
      <span class="pending"></span></button>`
    case 'photo': return `<button class="widget album" data-detail="photo">
      <span>${symbol('photo')}相册</span></button>`
  }
}

function refreshCalendars(now) {
  document.querySelectorAll('.mini-month').forEach(el=>{
    el.innerHTML=`<strong>${now.getFullYear()} 年 ${now.getMonth()+1} 月</strong>${monthGrid(now)}`
  })
}
function refreshReminders() {
  const pending = tasks.filter(task=>!task.done)
  document.querySelectorAll('.todo-widget').forEach(el=>{
    el.querySelector('b').textContent = pending.length
    const lines = pending.slice(0,4).map(task=>{
      const row = document.createElement('span')
      row.textContent=task.text
      return row
    })
    el.querySelector('.pending').replaceChildren(...(lines.length?lines:['暂无待办，轻点添加']))
  })
}
function refreshAlbum() {
  if (!photos.length) return
  document.querySelectorAll('.album').forEach(el=>el.style.setProperty('--poster','url("'+photos.at(-1).url+'")'))
}

function position(slot,box) {
  slot.style.gridColumn = (box.x+1)+' / span '+box.w
  slot.style.gridRow = (box.y+1)+' / span '+box.h
}
function renderBoard(board,focusId) {
  const editing = editingLayout?.board===board
  const list = editing ? editingLayout.draft : board.items ?? defaultWidgets(board.page)
  board.grid.replaceChildren()
  for (const box of list) {
    const def = catalog[box.id]
    const slot = document.createElement('div')
    slot.className='slot'
    slot.dataset.widget=box.id
    position(slot,box)
    slot.innerHTML=widgetView(box.id)
    if (editing) {
      slot.firstElementChild.inert=true
      slot.insertAdjacentHTML('beforeend',`<button class="move" data-handle="move" title="拖动或按方向键移动" aria-label="移动${def.title}"></button>
        <button class="remove-widget" aria-label="移除${def.title}" title="从桌面移除">${symbol('minus')}</button>
        ${def.min===def.max?'':`<button class="resize" data-handle="resize" aria-label="调整${def.title}大小" title="拖动或按方向键调整大小">${symbol('resize')}</button>`}`)
      slot.querySelector('.remove-widget').onclick=()=>{
        editingLayout.reset=false
        editingLayout.draft=editingLayout.draft.filter(item=>item.id!==box.id)
        renderBoard(board)
        $('#add-widget').focus()
      }
    }
    board.grid.append(slot)
    if (box.id===focusId) slot.querySelector('.move')?.focus({preventScroll:true})
  }
  if (!list.length) {
    const empty=document.createElement('button')
    empty.className='empty-board'
    empty.textContent='＋ 添加小组件'
    empty.onclick=()=>{ if (!editingLayout) beginEditing(); showGallery() }
    board.grid.append(empty)
  }
  refreshCalendars(new Date())
  refreshReminders()
  refreshAlbum()
  previewNotes()
  fillDates()
  updateClock()
}

function beginEditing() {
  const board=boards.get(pages[current])
  if (!board || active || editingLayout) return
  editingLayout={board,draft:board.items ?? defaultWidgets(board.page),reset:!board.items}
  goPage(current,false)
  document.body.classList.add('editing')
  $('#edit-actions').hidden=false
  $('.tools').hidden=true
  renderBoard(board)
  $('#add-widget').focus({preventScroll:true})
}
function finishEditing(commit) {
  if (!editingLayout) return
  const {board,draft,reset}=editingLayout
  gesture=null
  if (commit) {
    board.items=reset?null:draft
    if (!save(board.key,board.items)) toast('本次布局只在当前窗口中保留')
  }
  editingLayout=null
  document.body.classList.remove('editing')
  $('#edit-actions').hidden=true
  $('.tools').hidden=false
  renderBoard(board)
  $('#edit-layout').focus({preventScroll:true})
}

function showGallery() {
  const {draft,board}=editingLayout
  const content=$('#gallery-items')
  content.replaceChildren()
  for (const [heading,widget] of [['小组件',true],['应用图标',false]]) {
    const title=document.createElement('h3')
    title.textContent=heading
    const grid=document.createElement('div')
    grid.className='gallery-grid'
    content.append(title,grid)
    for (const [id,def] of Object.entries(catalog)) {
      if (Boolean(cards[id])!==widget) continue
      const present=draft.some(item=>item.id===id)
      const box=!present && layoutGrid.add(draft,id,def)
      const button=document.createElement('button')
      button.dataset.add=id
      button.disabled=!box
      button.innerHTML=`${tile(def.icon)}<span>${def.title}</span><small>${present?'已添加':box?'＋':'空间不足'}</small>`
      button.onclick=()=>{
        editingLayout.draft=[...draft,box]
        editingLayout.reset=false
        $('#widget-gallery').close()
        renderBoard(board,id)
      }
      grid.append(button)
    }
  }
  fillDates()
  $('#widget-gallery').showModal()
}

function setupWidgets() {
  for (const [id,def] of Object.entries(cards)) catalog[id]={...def,max:[12,8]}
  for (const id of ids) {
    const size=[2,2]
    catalog['app-'+id]={title:nativeApps[id].title,icon:id,min:size,max:size,size}
  }
  for (const page of pages.slice(0,2)) {
    const key='layout-v1-'+page.id
    let saved=loadValue(key,null)
    // Older layouts can contain retired local tools. Preserve the other
    // positions, including intentionally empty pages, without writing on load.
    if (Array.isArray(saved) && saved.length) {
      saved=saved.filter(item=>!String(item?.id).startsWith('app-') || Object.hasOwn(catalog,item.id))
      if (!saved.length) saved=null
    }
    const grid=page.querySelector('.board-grid')
    const board={page,key,grid,items:layoutGrid.validate(saved,catalog)?saved:null}
    boards.set(page,board)
    bindGrid(board)
    renderBoard(board)
  }
  portrait.onchange=()=>{
    for (const board of boards.values()) if (!board.items && editingLayout?.board!==board) renderBoard(board)
  }
  $('#edit-layout').onclick=beginEditing
  $('#cancel-layout').onclick=()=>finishEditing(false)
  $('#save-layout').onclick=()=>finishEditing(true)
  $('#add-widget').onclick=showGallery
  $('#reset-layout').onclick=()=>{
    editingLayout.draft=defaultWidgets(editingLayout.board.page)
    editingLayout.reset=true
    renderBoard(editingLayout.board)
  }
}

function rearrange(id,mode,dx,dy) {
  const {draft}=editingLayout
  const old=draft.find(item=>item.id===id)
  const box={...old}
  const clamp=(value,min,max)=>Math.max(min,Math.min(value,max))
  if (mode==='move') {
    box.x=clamp(box.x+dx,0,layoutGrid.columns-box.w)
    box.y=clamp(box.y+dy,0,layoutGrid.rows-box.h)
  } else {
    const {min}=catalog[id]
    box.w=clamp(box.w+dx,min[0],layoutGrid.columns-box.x)
    box.h=clamp(box.h+dy,min[1],layoutGrid.rows-box.y)
  }
  if (old.x===box.x && old.y===box.y && old.w===box.w && old.h===box.h) return draft
  return layoutGrid.arrange(draft,box)
}
function paintDraft(items) {
  const {board}=editingLayout
  for (const box of items) position(board.grid.querySelector('[data-widget="'+box.id+'"]'),box)
}
function commitMove(items) {
  if (items===editingLayout.draft) return paintDraft(items)
  if (items) {
    editingLayout.draft=items
    editingLayout.reset=false
  } else toast('这里放不下，请先移开其他组件')
  paintDraft(editingLayout.draft)
}
function bindGrid(board) {
  const grid=board.grid
  grid.onpointerdown=e=>{
    const handle=e.target.closest('[data-handle]')
    if (!handle || !editingLayout || gesture || !e.isPrimary || e.button!==0) return
    const slot=handle.closest('.slot')
    const style=getComputedStyle(grid)
    gesture={pointer:e.pointerId,slot,mode:handle.dataset.handle,x:e.clientX,y:e.clientY,
      col:(grid.clientWidth+parseFloat(style.columnGap))/layoutGrid.columns,
      row:(grid.clientHeight+parseFloat(style.rowGap))/layoutGrid.rows}
    handle.setPointerCapture(e.pointerId)
    slot.classList.add('dragging')
  }
  grid.onpointermove=e=>{
    if (gesture?.pointer!==e.pointerId) return
    const {slot,x,y,col,row,mode}=gesture
    const dx=Math.round((e.clientX-x)/col),dy=Math.round((e.clientY-y)/row)
    const items=rearrange(slot.dataset.widget,mode,dx,dy)
    gesture.next=items
    slot.classList.toggle('invalid',!items)
    paintDraft(items || editingLayout.draft)
  }
  function end(e) {
    if (gesture?.pointer!==e.pointerId) return
    if (e.type==='pointerup') grid.onpointermove(e)
    const {slot,next}=gesture
    gesture=null
    slot.classList.remove('dragging','invalid')
    if (e.type==='pointerup' && next!==undefined) commitMove(next)
    else paintDraft(editingLayout.draft)
  }
  grid.onpointerup=grid.onpointercancel=grid.onlostpointercapture=end
}

function editKey(e) {
  if (e.key==='Escape') return finishEditing(false)
  const handle=e.target.closest('[data-handle]')
  if (!handle || !e.key.startsWith('Arrow') || gesture) return
  e.preventDefault()
  const slot=handle.closest('.slot')
  const dx=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft')
  const dy=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp')
  commitMove(rearrange(slot.dataset.widget,handle.dataset.handle,dx,dy))
}
