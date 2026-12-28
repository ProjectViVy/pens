'use strict'

// The preferred local colours survive following DIVA and reverting to local.
const paletteRoles = ['base','layer','raised','text','secondary','border','brand','emphasis']
const tones = {blue:'湖蓝',green:'青绿',gray:'银灰'}
const savedLook = loadValue('appearance',{})
const look = {
  follow: savedLook.follow ?? Boolean(window.pens?.embedded),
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
  $('#theme-toggle').onclick = () => {
    if (look.follow) {
      if (active !== 'settings') launch('settings')
      $('#follow-diva').focus()
    } else changeLook({dark:!look.dark})
  }
  applyAppearance()
}

function changeLook(changes) {
  Object.assign(look,changes)
  applyAppearance()
  if (!save('appearance',look)) toast('外观只在本次会话中保留')
}

function applyAppearance() {
  const body = document.body
  const palette = look.follow && desktopPalette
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
  quick.innerHTML = symbol(look.follow?'palette':dark?'sun':'moon')
  quick.title = look.follow ? '主题与外观' : dark ? '切换到浅色外观' : '切换到深色外观'
  quick.setAttribute('aria-label',quick.title)
  const follow = $('#follow-diva')
  if (!follow) return
  follow.checked = look.follow
  $('#theme-name').textContent = palette ? skinName(palette.skin) : tones[look.tone]
  $('#theme-mode').textContent = (dark?'深色':'浅色') + (palette?' · DIVA':' · PENS')
  const restored = tones[look.tone] + ' · ' + (look.dark ? '深色' : '浅色')
  $('#sync-hint').textContent = look.follow
    ? palette ? '在 DIVA 桌面版的「DSH → 设置 → 皮肤」换肤。关闭后恢复' + restored + '。'
      : '等待 DIVA 桌面连接，暂用本地外观。'
    : '开启后使用 DIVA 的配色和明暗模式。'
  $('#local-look').hidden = Boolean(look.follow && window.pens?.onTheme)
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
      <label class="section-row" ${window.pens?.onTheme?'':'hidden'}>
        <span>跟随 DIVA<small id="sync-hint"></small></span>
        <input id="follow-diva" class="switch" type="checkbox" role="switch" aria-label="跟随 DIVA">
      </label>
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
  $('#follow-diva').onchange = e => changeLook({follow:e.target.checked})
  $('#dark-mode').onchange = e => changeLook({dark:e.target.checked})
  body.querySelectorAll('[data-choice]').forEach(b=>{ b.onclick = () => changeLook({tone:b.dataset.choice}) })
  fillDates()
  applyAppearance()
}
