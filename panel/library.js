'use strict'

const libraryKey = 'library-v1'
const pageCapacity = 15
let libraryDrag = null

// Pages hold app IDs or one level of folders. Keep explicit page breaks.
function libraryPages(saved, available) {
  const missing = new Set(available)
  const result = []
  for (const page of Array.isArray(saved) ? saved : []) {
    if (!Array.isArray(page)) continue
    const items = []
    for (const item of page) {
      if (missing.delete(item)) items.push(item)
      else if (Array.isArray(item?.apps)) {
        const apps = item.apps.filter(id => missing.delete(id))
        const name = typeof item.name==='string' && item.name.trim() ? item.name.slice(0,16) : '文件夹'
        if (apps.length>1) items.push({name,apps})
        else if (apps.length) items.push(apps[0])
      }
    }
    while (items.length) result.push(items.splice(0,pageCapacity))
  }
  for (const id of missing) {
    if (!result.length || result.at(-1).length===pageCapacity) result.push([])
    result.at(-1).push(id)
  }
  return result
}

function setupLibrary(available) {
  let layout = libraryPages(loadValue(libraryKey,[]),available)
  const dialog = $('#app-folder')
  const name = dialog.querySelector('input')
  const contents = dialog.querySelector('.folder-apps')
  let opened
  function persist() {
    if (!save(libraryKey,layout)) toast('无法保存应用布局')
  }
  function folderButton(folder) {
    const button = document.createElement('button')
    button.className = 'app'
    button.innerHTML = '<span class="tile folder-tile" aria-hidden="true">'+
      folder.apps.slice(0,4).map(tile).join('')+'</span><span class="app-label"></span>'
    const label = button.lastElementChild
    label.textContent = folder.name
    button.onclick = () => {
      opened = folder
      name.value = folder.name
      name.onchange = () => {
        label.textContent = folder.name = name.value.trim() || '文件夹'
        persist()
      }
      contents.innerHTML = folder.apps.map(appButton).join('')
      dialog.showModal()
      dialog.querySelector('button').focus()
    }
    return button
  }
  name.onkeydown = e => { if (e.key==='Enter') name.blur() }

  function addPage() {
    const page = document.createElement('section')
    page.className = 'page'
    page.ariaLabel = '全部应用 · 第'+(pages.length-1)+'页'
    page.innerHTML = '<div class="library"></div>'
    viewport.append(page)
    pages.push(page)
  }
  function render() {
    while (pages.length>layout.length+2) pages.pop().remove()
    while (pages.length<layout.length+2) addPage()
    layout.forEach((items,i) => {
      const grid = pages[i+2].firstElementChild
      grid.replaceChildren()
      for (const item of items) {
        if (typeof item==='string') grid.insertAdjacentHTML('beforeend',appButton(item))
        else grid.append(folderButton(item))
      }
    })
    renderPageNav()
  }
  render()

  let press, holdTimer, edgeTimer, edge = 0
  function lift() {
    const {button,pointer,x,y} = press
    const source = layout[current-2]
    const fromFolder = dialog.open
    const item = fromFolder ? button.dataset.open : source[Array.from(button.parentNode.children).indexOf(button)]
    const icon = button.firstElementChild
    const ghost = icon.cloneNode(true)
    ghost.style.setProperty('--tile',icon.offsetWidth+'px')
    ghost.classList.add('library-ghost')
    libraryDrag = {source,item,folder:fromFolder ? opened : null,ghost,origin:current}
    if (fromFolder) dialog.close()
    document.documentElement.setPointerCapture(pointer)
    document.body.append(ghost)
    button.classList.add('held')
    move(x,y)
  }
  function turn() {
    if (current+edge===pages.length) {
      addPage()
      renderPageNav()
    }
    goPage(current+edge,false)
    edge = 0
  }
  function move(x,y) {
    const drag = libraryDrag
    drag.ghost.style.left = x+'px'
    drag.ghost.style.top = y+'px'
    drag.target?.classList.remove('merge','insert','after')
    drag.target = null
    const direction = x<36 && current>2 ? -1 : x>innerWidth-36 && current<layout.length+2 ? 1 : 0
    if (direction!==edge) {
      clearTimeout(edgeTimer)
      edge = direction
      if (edge) edgeTimer = setTimeout(turn,450)
    }
    if (direction) return
    // Treat the gaps between icons as insertion points, including rounded corners.
    const grid = pages[current].firstElementChild
    const gridBox = grid.getBoundingClientRect()
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length
    const rows = pageCapacity/columns
    const col = Math.floor((x-gridBox.left)*columns/gridBox.width)
    const row = Math.floor((y-gridBox.top)*rows/gridBox.height)
    if (col<0 || col>=columns || row<0 || row>=rows) return
    const target = grid.children[row*columns+col]
    if (!target) return
    const box = target.firstElementChild.getBoundingClientRect()
    drag.target = target
    drag.merge = target!==press.button && typeof drag.item==='string' &&
      Math.hypot(x-box.x-box.width/2,y-box.y-box.height/2)<box.width*.36
    drag.after = !drag.merge && x>box.x+box.width/2
    target.classList.add(drag.merge?'merge':drag.after?'after':'insert')
  }
  function drop(drag) {
    const {source,item,folder,target,merge} = drag
    if (current===layout.length+2) layout.push([])
    const dest = layout[current-2]
    const before = target && dest[Array.from(target.parentNode.children).indexOf(target)]
    if (before===item || (folder && before===folder)) return current
    if (folder) folder.apps.splice(folder.apps.indexOf(item),1)
    else source.splice(source.indexOf(item),1)
    const index = before ? dest.indexOf(before)+Number(drag.after) : dest.length
    if (before && merge) {
      if (typeof before==='string') dest[index] = {name:'文件夹',apps:[before,item]}
      else before.apps.push(item)
    } else dest.splice(index,0,item)
    // Normalize empty pages, single-app folders and overflow after a move.
    layout = libraryPages(layout,available)
    persist()
    const id = typeof item==='string' ? item : item.apps[0]
    return 2+layout.findIndex(page=>page.some(entry=>entry===id || entry.apps?.includes(id)))
  }
  function finish(e) {
    if (!press || (e.pointerId!=null && e.pointerId!==press.pointer)) return
    clearTimeout(holdTimer)
    clearTimeout(edgeTimer)
    edge = 0
    press = null
    if (!libraryDrag) return
    const drag = libraryDrag
    libraryDrag = null
    drag.ghost.remove()
    const next = e.type==='pointerup' && drag.moved ? drop(drag) : drag.origin
    render()
    goPage(next,false)
  }
  document.addEventListener('pointerdown',e=>{
    const button = e.target.closest('.library .app,.folder-apps .app')
    if (!button || !e.isPrimary || e.button!==0 || press) return
    press = {button,pointer:e.pointerId,x:e.clientX,y:e.clientY}
    holdTimer = setTimeout(lift,350)
  })
  document.addEventListener('pointermove',e=>{
    if (e.pointerId!==press?.pointer) return
    if (Math.hypot(e.clientX-press.x,e.clientY-press.y)>8) {
      if (!libraryDrag) return finish(e)
      libraryDrag.moved = true
    }
    if (libraryDrag) move(e.clientX,e.clientY)
  })
  document.addEventListener('pointerup',finish)
  document.addEventListener('pointercancel',finish)
  window.addEventListener('blur',finish)
  document.addEventListener('keydown',e=>{
    if (libraryDrag && e.key==='Escape') {
      e.stopImmediatePropagation()
      finish(e)
    }
  })
}
