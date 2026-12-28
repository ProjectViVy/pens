'use strict'

const $ = selector => document.querySelector(selector)
const { symbol, tile } = artwork
const favorites = ['accounts','digitalhuman','settings','calculator','draw','photos']
const dock = [['notes','calendar','reminders'],['contacts','clock','focus']]
const titles = {
  accounts:'账号连接', digitalhuman:'数字人', settings:'设置', calculator:'计算器',
  draw:'画板', notes:'笔记', calendar:'日历', photos:'相册', reminders:'提醒事项',
  contacts:'通讯录', clock:'时钟', focus:'专注',
}
if (window.pens?.vidolAvailable) titles.vidol = 'DivaVidol'
const keywords = { accounts:'google github 飞书 谷歌 授权', digitalhuman:'live2d', vidol:'divavidol vrm', notes:'随手记' }
const ids = Object.keys(titles)
const pages = [$('#today-page'), $('#main-page'), $('#library-page')]
const viewport = $('#pages')
const running = new Set()
const starting = new Set()
const sessions = new Map()
let current = 1
let active = null
let toastTimeout
let lastOpener = null

function appButton(id) {
  return `<button class="app" data-open="${id}" aria-label="打开${titles[id]}">${tile(id)}<span class="app-label">${titles[id]}</span></button>`
}

function toast(text) {
  const target = $('#toast')
  target.textContent = text
  target.hidden = false
  clearTimeout(toastTimeout)
  toastTimeout = setTimeout(() => { target.hidden = true }, 3000)
}

function selectPage(index) {
  current = index
  $('#edit-layout').hidden = active !== null || index===2
  pages.forEach((page,i) => {
    page.inert = i !== index
    $('#pages-nav').children[i].setAttribute('aria-current', String(i === index))
  })
}
function goPage(index, animate = true) {
  index = Math.max(0, Math.min(pages.length-1, index))
  const smooth = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches
  viewport.scrollTo({left:index*viewport.clientWidth, behavior:smooth?'smooth':'instant'})
  selectPage(index)
}
function setupHome() {
  document.querySelectorAll('[data-symbol]').forEach(el => { el.innerHTML = symbol(el.dataset.symbol) })
  $('.library').innerHTML = ids.map(appButton).join('')
  $('#dock').innerHTML = dock.map(group => `<div>${group.map(appButton).join('')}</div>`).join('')
  setupWidgets()
  $('#pages-nav').innerHTML = pages.map(p => `<button aria-label="${p.ariaLabel}" title="${p.ariaLabel}"></button>`).join('')
  Array.from($('#pages-nav').children).forEach((b,i) => { b.onclick = () => goPage(i) })
  new ResizeObserver(() => { if (viewport.clientWidth) goPage(current, false) }).observe(viewport)
  setupSwipes()
  goPage(current,false)
}

function setupSwipes() {
  let start, dragged=false
  viewport.addEventListener('scrollend',()=>{
    if (!viewport.clientWidth || editingLayout || start) return
    viewport.classList.remove('swiping')
    selectPage(Math.round(viewport.scrollLeft/viewport.clientWidth))
  })
  viewport.onpointerdown=e=>{
    if (!e.isPrimary || e.button!==0) return
    dragged=false
    if (editingLayout) return
    start={pointer:e.pointerId,x:e.clientX,y:e.clientY,index:current}
    // Capture on the original element so a tap still activates the button.
    e.target.setPointerCapture(e.pointerId)
  }
  viewport.onpointermove=e=>{
    if (start?.pointer!==e.pointerId) return
    const dx=e.clientX-start.x, dy=e.clientY-start.y
    if (!dragged) {
      if (Math.abs(dx)<10 || Math.abs(dx)<Math.abs(dy)*1.25) return
      dragged=true
      viewport.classList.add('swiping')
    }
    viewport.scrollLeft=start.index*viewport.clientWidth-dx
  }
  function finish(e) {
    if (start?.pointer!==e.pointerId) return
    const {index,x,y}=start
    start=null
    const dx=e.clientX-x, dy=e.clientY-y
    const threshold=Math.max(32,Math.min(72,viewport.clientWidth*.06))
    const flip=e.type==='pointerup' && Math.abs(dx)>=Math.max(threshold,Math.abs(dy)*1.25)
    if (!dragged && !flip) return
    dragged=true
    // Keep native snap off through the animation. Restoring it early makes
    // Chromium jump to its previous snap point before the next frame.
    goPage(flip?index-Math.sign(dx):index)
    if (Math.abs(viewport.scrollLeft-current*viewport.clientWidth)<1) viewport.classList.remove('swiping')
  }
  viewport.onpointerup=viewport.onpointercancel=viewport.onlostpointercapture=finish
  // Once the desktop owns a swipe, prevent a native fling from consuming
  // the next tap. Leave vertical gestures and simple taps to Chromium.
  viewport.addEventListener('touchmove',e=>{
    if (dragged && e.cancelable) e.preventDefault()
  },{passive:false})
  viewport.addEventListener('click',e=>{
    if (!dragged || !e.detail) return
    e.preventDefault()
    e.stopImmediatePropagation()
    dragged=false
  },true)
}

function renderRunning() {
  const items = [...running].reverse()
  $('#run-list').innerHTML = items.length ? items.map(id => `
    <div class="run-row">
      <button data-open="${id}" class="run-open">${tile(id)}${titles[id]}</button>
      <button data-stop="${id}" class="icon-button" aria-label="关闭${titles[id]}">${symbol('close')}</button>
    </div>`).join('') : '<p class="empty">暂无打开的应用</p>'
  fillDates()
}

function leaveApp() {
  if (!active) return
  const body = $('#app-body')
  // Preserve live controls and canvases. Account views must release their polling
  // and any unsent credentials as soon as the user leaves.
  if (active !== 'accounts' && active !== 'settings' && active !== 'calendar') {
    const fragment = document.createDocumentFragment()
    fragment.append(...body.childNodes)
    sessions.set(active, fragment)
  }
  body.replaceChildren()
  active = null
}

function home() {
  leaveApp()
  $('#app-view').hidden = $('#home-indicator').hidden = true
  $('#desktop').hidden = false
  goPage(current,false)
  updateClock()
  const opener = lastOpener?.isConnected && !lastOpener.closest('dialog,[inert]') ? lastOpener : $('#search-launch')
  opener.focus({preventScroll:true})
}

async function stop(id) {
  const method = {digitalhuman:'closeStage',vidol:'closeVidol'}[id]
  if (method) {
    try { await window.pens[method]() }
    catch { toast('无法关闭'+titles[id]); return }
  }
  if (active === id) home()
  running.delete(id)
  sessions.delete(id)
  if (id === 'focus') resetFocus()
  if ($('#switch-dialog').open) {
    renderRunning()
    $('#switch-dialog [data-dismiss]').focus()
  }
}

async function launch(id) {
  if (!Object.hasOwn(titles,id) || starting.has(id)) return
  const method = {digitalhuman:'openStage',vidol:'openVidol'}[id]
  if (method) {
    if (!window.pens?.[method]) return toast('请在 PENS 桌面客户端打开'+titles[id])
    starting.add(id)
    toast(titles[id]+' 正在启动…')
    try {
      const result = await window.pens[method]()
      if (!result?.ok) return toast(titles[id]+' 启动失败 · '+(result?.error || '请检查应用配置'))
      $('#toast').hidden = true
    } catch { return toast(titles[id]+' 启动失败，请检查应用配置') }
    finally { starting.delete(id) }
  } else if (id !== active) {
    leaveApp()
    active = id
    $('#edit-layout').hidden = true
    $('#desktop').hidden = true
    $('#app-view').hidden = $('#home-indicator').hidden = false
    $('#app-title').textContent = titles[id]
    const body = $('#app-body')
    body.dataset.app = id
    if (sessions.has(id)) body.append(sessions.get(id))
    else renderApp(id,body)
    body.scrollTop = 0
    const editor = $('#note-editor')
    if (editor && !sessions.has(id)) editor.setSelectionRange(editor.value.length,editor.value.length)
    if (editor) editor.focus()
    else $('#return-home').focus()
    updateClock()
  }
  running.delete(id)
  running.add(id)
}

function fillDates() {
  const now = new Date()
  document.querySelectorAll('[data-day]').forEach(el => { el.textContent = now.getDate() })
  const day = now.toLocaleDateString('zh-CN',{month:'long',day:'numeric'})
  const week = now.toLocaleDateString('zh-CN',{weekday:'long'})
  document.querySelectorAll('.full-date').forEach(el => { el.textContent = day+'   '+week })
  $('#date-shortcut').textContent = day+' · '+week
}
let today
function updateClock() {
  const t = new Date()
  if (today !== t.toDateString()) {
    today = t.toDateString()
    fillDates()
    refreshCalendars(t)
  }
  const digits = t.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  document.querySelectorAll('.hour-minute,#small-time').forEach(el => {
    if (el.textContent !== digits) el.textContent = digits
  })
  const minute = t.getMinutes()+t.getSeconds()/60
  const css = document.documentElement.style
  css.setProperty('--hours', (30*t.getHours()+minute/2)+'deg')
  css.setProperty('--minutes', 6*minute+'deg')
  css.setProperty('--seconds', 6*t.getSeconds()+'deg')
  if (active === 'clock') {
    $('#live-clock').textContent = t.toLocaleTimeString('zh-CN',{hourCycle:'h23'})
    $('#live-date').textContent = t.toLocaleDateString('zh-CN',{dateStyle:'full'})
  }
  updateFocus()
}
function search() {
  const value = $('#search-input').value.trim().toLowerCase()
  const result = ids.filter(id => [titles[id],id,keywords[id]||''].some(s => s.toLowerCase().includes(value)))
  $('#search-results').innerHTML = result.map(appButton).join('')
  $('#search-empty').hidden = result.length > 0
  fillDates()
}
function openSearch() {
  $('#search-input').value = ''
  search()
  $('#search-dialog').showModal()
  $('#search-input').focus()
}

setupHome()
initAppearance()
$('#return-home').onclick = $('#home-indicator').onclick = home
$('#close-app').onclick = () => stop(active)
$('#search-launch').onclick = openSearch
$('#search-input').oninput = search
$('#search-input').onkeydown = e => {
  if (e.key === 'Enter' && !e.isComposing) $('#search-results .app')?.click()
  if (e.key === 'Escape' && !e.isComposing) {
    e.preventDefault()
    e.stopPropagation()
    $('#search-dialog').close()
  }
}
$('#switch-launch').onclick = () => { renderRunning(); $('#switch-dialog').showModal() }
document.addEventListener('click', e => {
  const button = e.target.closest('button')
  if (!button) {
    if (e.target.matches('dialog')) {
      const box = e.target.getBoundingClientRect()
      if (e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom) e.target.close()
    }
    return
  }
  if (button.hasAttribute('data-dismiss')) return button.closest('dialog').close()
  if (button.dataset.stop) return stop(button.dataset.stop)
  if (button.hasAttribute('data-timer-toggle')) {
    running.add('focus')
    return toggleFocus()
  }
  if (!button.dataset.open) return
  if (!active) lastOpener = button
  button.closest('dialog')?.close()
  launch(button.dataset.open)
})
document.addEventListener('keydown', e => {
  if (e.isComposing || $('dialog[open]')) return
  if (editingLayout) return editKey(e)
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='k') {
    e.preventDefault()
    openSearch()
  } else if (e.key === 'Escape') {
    if (active) home()
    else goPage(1)
  } else if (!active && (e.key==='ArrowLeft'||e.key==='ArrowRight')) {
    e.preventDefault()
    goPage(current+(e.key==='ArrowRight'?1:-1))
    $('#pages-nav').children[current].focus({preventScroll:true})
  }
})
updateClock()
setInterval(updateClock,1000)
if (location.hash==='#accounts') launch('accounts')
