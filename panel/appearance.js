'use strict'

// A standalone installation without a desktop snapshot can still choose local colors.
const paletteRoles = ['base','layer','raised','text','secondary','border','brand','emphasis']
const tones = {blue:'湖蓝',green:'青绿',gray:'银灰'}
const savedLook = window.pens?.embedded ? {} : loadValue('appearance',{})
const look = {
  dark: Boolean(savedLook.dark),
  tone: Object.hasOwn(tones,savedLook.tone) ? savedLook.tone : 'blue',
}
let desktopPalette

function initAppearance() {
  $('#theme-toggle').onclick = () => openDetail('appearance')
  // Only a standalone launcher may paint its local look before the snapshot.
  if (!window.pens?.embedded) applyAppearance()
  window.pens?.onTheme?.(palette => {
    if (desktopPalette && palette.sequence <= desktopPalette.sequence) return
    desktopPalette = palette
    applyAppearance()
  })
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
  if (palette) {
    delete body.dataset.tone
    body.dataset.skin = palette.skin
  } else body.dataset.tone = look.tone
  paletteRoles.forEach((role,i) => {
    const key = '--diva-'+role
    if (palette) body.style.setProperty(key,palette.colors[i])
    else body.style.removeProperty(key)
  })
  $('#theme-toggle').hidden = managed
  if (!$('#local-look')) return
  if (managed) return $('#widget-detail').close()
  $('#dark-mode').checked = look.dark
  document.querySelectorAll('[data-choice]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.choice===look.tone)))
}

function localAppearance(body) {
  body.innerHTML = `<div id="local-look">
    <div class="look-preview" aria-hidden="true">
      <div class="mini-clock">09:41</div>
      <div class="mini-widgets"><i></i><i></i></div>
      <div class="mini-dock">${ids.map(tile).join('')}</div>
    </div>
    <label class="section-row">深色外观<input id="dark-mode" class="switch" type="checkbox" role="switch"></label>
    <div class="tone-options" role="group" aria-label="桌面色调">
      ${Object.entries(tones).map(([id,name])=>`<button data-choice="${id}"><span></span>${name}</button>`).join('')}
    </div>
  </div>`
  $('#dark-mode').onchange = e => changeLook({dark:e.target.checked})
  body.querySelectorAll('[data-choice]').forEach(b=>{ b.onclick = () => changeLook({tone:b.dataset.choice}) })
  applyAppearance()
}
