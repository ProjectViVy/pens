'use strict'

// A standalone installation without a desktop snapshot can still choose local colors.
const paletteRoles = ['base','layer','raised','text','secondary','border','brand','emphasis']
const tones = {blue:'湖蓝',green:'青绿',gray:'银灰'}
const savedLook = loadValue('appearance',{})
const look = {
  dark: Boolean(savedLook.dark),
  tone: Object.hasOwn(tones,savedLook.tone) ? savedLook.tone : 'blue',
}
let desktopPalette

function skinName(id) {
  if (id==='a-chu') return 'A厨'
  if (id==='diva' || id==='vivy') return id
  return id.replace(/^oh-dsh-skin-/,'').replaceAll('-',' ').replace(/\b\w/g,c=>c.toUpperCase())
}

function initAppearance() {
  window.pens?.onTheme?.(palette => {
    if (desktopPalette && palette.sequence <= desktopPalette.sequence) return
    desktopPalette = palette
    applyAppearance()
  })
  $('#theme-toggle').onclick = () => changeLook({dark:!look.dark})
  applyAppearance()
}

function changeLook(changes) {
  Object.assign(look,changes)
  applyAppearance()
  if (!save('appearance',look)) toast('外观只在本次会话中保留')
}

function applyAppearance() {
  const body = document.body
  const palette = desktopPalette
  const managed = Boolean(window.pens?.embedded || palette)
  const dark = palette ? palette.dark : look.dark
  body.classList.toggle('dark',dark)
  body.dataset.tone = look.tone
  if (palette) body.dataset.skin = palette.skin
  else delete body.dataset.skin
  paletteRoles.forEach((role,i) => {
    const key = '--diva-'+role
    if (palette) body.style.setProperty(key,palette.colors[i])
    else body.style.removeProperty(key)
  })
  const quick = $('#theme-toggle')
  quick.hidden = managed
  quick.innerHTML = symbol(dark?'sun':'moon')
  quick.title = dark ? '切换到浅色外观' : '切换到深色外观'
  quick.setAttribute('aria-label',quick.title)
  if (!$('#theme-name')) return
  $('#theme-name').textContent = palette ? skinName(palette.skin) : tones[look.tone]
  $('#theme-mode').textContent = (dark?'深色':'浅色') + (palette?' · 桌面主题':' · PENS')
  $('#sync-hint').hidden = !managed
  $('#sync-hint').textContent = palette ? '在 DIVA 桌面版右上角的「设置」中切换主题。' : '正在等待桌面主题…'
  $('#local-look').hidden = managed
  $('#dark-mode').checked = look.dark
  document.querySelectorAll('[data-choice]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.choice===look.tone)))
}

function settings(body) {
  body.innerHTML = `<div class="settings">
    <h2>主题与外观</h2>
    <div class="paper theme-panel">
      <div class="look-info">
        <div class="look-preview" aria-hidden="true">
          <div class="mini-clock">09:41</div>
          <div class="mini-widgets"><i></i><i></i></div>
          <div class="mini-apps">${favorites.map(tile).join('')}</div>
          <div class="mini-dock">${dock.flat().map(tile).join('')}</div>
        </div>
        <div class="look-tags" aria-live="polite">
          <small id="theme-mode"></small><strong id="theme-name"></strong>
          <div class="chips" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        </div>
      </div>
      <p id="sync-hint" hidden></p>
      <div id="local-look">
        <label class="section-row">深色外观<input id="dark-mode" class="switch" type="checkbox" role="switch"></label>
        <div class="tone-options" role="group" aria-label="桌面色调">
          ${Object.entries(tones).map(([id,name])=>`<button data-choice="${id}"><span></span>${name}</button>`).join('')}
        </div>
      </div>
    </div>
    <h2>应用</h2>
    <div class="paper">
      <button class="section-row" data-open="accounts"><span class="account-entry">${tile('accounts')}账号连接</span> ${symbol('next')}</button>
    </div></div>`
  $('#dark-mode').onchange = e => changeLook({dark:e.target.checked})
  body.querySelectorAll('[data-choice]').forEach(b=>{ b.onclick = () => changeLook({tone:b.dataset.choice}) })
  fillDates()
  applyAppearance()
}
