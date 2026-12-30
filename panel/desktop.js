'use strict'

const $ = selector => document.querySelector(selector)
const { symbol, tile } = artwork
const nativeApps = {
  accounts: {title:'账号连接', category:'工具', description:'Google · GitHub · 飞书', keywords:'谷歌 授权'},
  skills: {title:'技能管理', category:'工具', description:'导入和管理外置技能', keywords:'skill 插拔 SKILL.md'},
  digitalhuman: {title:'数字人', category:'虚拟角色', description:'Live2D 舞台', open:'openStage', close:'closeStage'},
  cloudhop: {title:'云端快递', category:'游戏', description:'横版跳跃 · DIVA 观战', keywords:'游戏 冒险 兔子 cloudhop', open:'openCloudhop', close:'closeCloudhop'},
  'buddy-brain': {title:'Buddy Brain', category:'游戏', description:'Minecraft 同伴控制台', keywords:'我的世界 同伴 方块 buddy-brain', open:'openBuddyBrain', close:'closeBuddyBrain'},
}
if (window.pens?.vidolAvailable) {
  nativeApps.vidol = {title:'DivaVidol', category:'虚拟角色', description:'VRM 舞台', open:'openVidol', close:'closeVidol'}
}
const ids = Object.keys(nativeApps)
const pages = [$('#today-page'), $('#main-page'), $('#library-page')]
const viewport = $('#pages')
const running = new Set()
window.pens?.onCloudhopClosed?.(() => {
  running.delete('cloudhop')
  if ($('#switch-dialog').open) renderRunning()
})
window.pens?.onBuddyBrainClosed?.(() => {
  running.delete('buddy-brain')
  if ($('#switch-dialog').open) renderRunning()
})
const starting = new Set()
let current = 1
let active = null
let unmount
let toastTimeout
let lastOpener = null

function appButton(id) {
  return `<button class="app" data-open="${id}" aria-label="打开${nativeApps[id].title}">${tile(id)}<span class="app-label">${nativeApps[id].title}</span></button>`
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
  $('#dock').hidden = index===2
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
function setupLibrary() {
  const list = $('#app-list')
  const filters = $('#app-filters')
  list.innerHTML = ids.map(appButton).join('')
  const categories = new Set(ids.map(id => nativeApps[id].category))
  for (const category of ['全部', ...categories]) {
    const button = document.createElement('button')
    button.textContent = category
    button.ariaPressed = String(category === '全部')
    button.onclick = () => {
      for (const filter of filters.children) filter.ariaPressed = String(filter === button)
      for (const app of list.children) {
        app.hidden = category !== '全部' && nativeApps[app.dataset.open].category !== category
      }
      list.scrollTop = 0
    }
    filters.append(button)
  }
}

function setupHome() {
  document.querySelectorAll('[data-symbol]').forEach(el => { el.innerHTML = symbol(el.dataset.symbol) })
  $('#dock').innerHTML = '<div>'+ids.map(appButton).join('')+'</div>'
  setupLibrary()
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
      <button data-open="${id}" class="run-open">${tile(id)}${nativeApps[id].title}</button>
      <button data-stop="${id}" class="icon-button" aria-label="关闭${nativeApps[id].title}">${symbol('close')}</button>
    </div>`).join('') : '<p class="empty">暂无打开的应用</p>'
  fillDates()
}

function clearPanel() {
  unmount?.()
  unmount = null
  // Removing the accounts panel stops polling and drops unsent credentials.
  $('#app-body').replaceChildren()
}

function home() {
  clearPanel()
  active = null
  $('#app-view').hidden = $('#home-indicator').hidden = true
  $('#desktop').hidden = false
  goPage(current,false)
  updateClock()
  const opener = lastOpener?.isConnected && !lastOpener.closest('dialog,[inert]') ? lastOpener : $('#search-launch')
  opener.focus({preventScroll:true})
}

async function stop(id) {
  if (!running.has(id)) return
  const {close:method,title} = nativeApps[id]
  if (method) {
    try { await window.pens[method]() }
    catch { toast('无法关闭'+title); return }
  }
  if (active === id) home()
  running.delete(id)
  if ($('#switch-dialog').open) {
    renderRunning()
    $('#switch-dialog [data-dismiss]').focus()
  }
}

async function launch(id) {
  if (!Object.hasOwn(nativeApps,id) || starting.has(id)) return
  const {open:method,title} = nativeApps[id]
  if (method) {
    if (!window.pens?.[method]) return toast('请在 PENS 桌面客户端打开'+title)
    starting.add(id)
    toast(title+' 正在启动…')
    try {
      const result = await window.pens[method]()
      if (!result?.ok) return toast(title+' 启动失败 · '+(result?.error || '请检查应用配置'))
      $('#toast').hidden = true
    } catch { return toast(title+' 启动失败，请检查应用配置') }
    finally { starting.delete(id) }
  } else if (id !== active) {
    clearPanel()
    active = id
    $('#edit-layout').hidden = true
    $('#desktop').hidden = true
    $('#app-view').hidden = $('#home-indicator').hidden = false
    $('#app-title').textContent = title
    const body = $('#app-body')
    body.dataset.app = id
    unmount = id === 'skills' ? mountSkills(body) : mountAccounts(body)
    body.scrollTop = 0
    $('#return-home').focus()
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
  if ($('#live-clock')) {
    $('#live-clock').textContent = t.toLocaleTimeString('zh-CN',{hourCycle:'h23'})
    $('#live-date').textContent = t.toLocaleDateString('zh-CN',{dateStyle:'full'})
  }
  updateFocus()
}
function search() {
  const value = $('#search-input').value.trim().toLowerCase()
  const result = ids.filter(id => {
    const {title,description,keywords=''} = nativeApps[id]
    return [id,title,description,keywords].some(s => s.toLowerCase().includes(value))
  })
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
  if (e.key === 'Enter' && !e.isComposing) {
    // Do not let Enter activate the newly focused return button too.
    e.preventDefault()
    $('#search-results .app')?.click()
  }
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
  if (button.hasAttribute('data-timer-toggle')) return toggleFocus()
  if (button.dataset.detail) return openDetail(button.dataset.detail)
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
