'use strict'

function mountSkills(body) {
  const bridge = window.pens
  const root = document.createElement('div')
  root.className = 'skill-manager'
  const icon = path => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>'
  const folder = icon('M3 19V5h7l2 3h9v11zM12 11v5m-2.5-2.5h5')
  const layers = icon('m3 7 9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4')
  const pages = icon('M12 6c-3-2-7-2-10-1v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14')
  const next = icon('m10 6 6 6-6 6')
  root.innerHTML = `
    <div class="sk-head">
      <h2>外置技能</h2><span class="sk-count"></span>
      <button class="icon-button" data-sk="refresh" title="刷新技能" aria-label="刷新技能">${icon('M20 10a8.3 8.3 0 1 0-.7 7M20 4v6h-6')}</button>
      <button class="primary" data-sk="import">${folder}导入文件夹</button>
    </div>
    <p class="sk-info">选择含 SKILL.md 的文件夹或纯技能包。PENS 会复制并启用技能，请只导入可信来源。</p>
    <p class="sk-message" role="status">正在读取技能…</p>
    <div class="sk-packs"></div>
    <section class="sk-provided" hidden>
      <div class="sk-head"><h2>随应用提供</h2><span>只读</span></div>
      <div class="sk-list"></div>
    </section>
    <dialog aria-labelledby="sk-title" class="sk-detail">
      <div class="dialog-head"><h2 id="sk-title"></h2><button class="icon-button" data-sk="close" aria-label="关闭">${icon('M6 6l12 12M6 18 18 6')}</button></div>
      <p class="sk-meta"></p><pre tabindex="0"></pre><p class="sk-resources"></p>
    </dialog>`
  body.append(root)
  const find = query => root.querySelector(query)
  const message = find('.sk-message')
  const detail = find('dialog')
  const errors = {
    INVALID_BUNDLE:'请选择纯技能包。包含后端或界面的应用包无法在这里安装。',
    NO_SKILL:'未找到有效技能。请选择包含非空 SKILL.md 的文件夹或纯技能包。',
    UNSAFE_FOLDER:'此目录不适合导入。请选择独立的技能文件夹，移除其中的符号链接后重试。',
    DUPLICATE:'已存在同名技能包。可以直接启用，或先移除旧副本再导入。',
    NOT_MANAGED:'该技能包已变化或由应用管理，请刷新后重试。',
    SKILL_NOT_FOUND:'该技能已下线，请刷新列表。',
    SYNC_FAILED:'未能确认技能是否生效。请检查 PENS Host 版本并刷新。',
    UNAVAILABLE:'无法连接 PENS Host，请点刷新重试。',
    OPEN_FAILED:'无法打开技能目录。',
    BUSY:'另一项操作正在进行，请稍后重试。',
    ENOSPC:'磁盘空间不足，无法导入。',
  }

  function skillRow(sk, enabled) {
    const row = document.createElement(enabled ? 'button':'div')
    row.className = 'sk-row'
    row.innerHTML = '<span class="sk-icon">'+pages+'</span><span><strong></strong><small></small></span>'
    const labels = {'feishu/pens-feishu':'飞书','google-workspace/pens-google-workspace':'Google Workspace','github/pens-github':'GitHub'}
    row.querySelector('strong').textContent = labels[sk.id] || sk.name
    row.querySelector('small').textContent = sk.description
    if (enabled) {
      row.dataset.sk = 'read'
      row.title = '查看技能正文'
      row.insertAdjacentHTML('beforeend',next)
      row.onclick = () => command('read',sk.id,sk)
    }
    return row
  }

  function packView(pack) {
    const area = document.createElement('section')
    area.className = 'sk-pack'
    area.innerHTML = `<div class="sk-pack-head">
      <span class="sk-icon">${layers}</span><div><h3></h3><small></small></div>
      <button role="switch" class="sk-toggle"><span></span><i></i></button>
      </div>
      <div class="sk-actions">
        <button data-sk="reveal">打开文件夹</button><button data-sk="remove">移除</button>
      </div>`
    area.querySelector('h3').textContent = pack.title
    area.querySelector('small').textContent = 'v'+pack.version+' · '+pack.skills.length+' 个技能'
    const toggle = area.querySelector('.sk-toggle')
    toggle.dataset.sk = pack.enabled ? 'disable':'enable'
    toggle.setAttribute('aria-checked',String(pack.enabled))
    toggle.setAttribute('aria-label',(pack.enabled?'停用':'启用')+pack.title)
    toggle.querySelector('span').textContent = pack.ready ? '已启用' : pack.enabled ? '未同步' : '已停用'
    if (!pack.skills.length && !pack.enabled) toggle.disabled = true
    for (const button of area.querySelectorAll('button')) {
      button.onclick = () => command(button.dataset.sk,pack.id)
    }
    const actions = area.querySelector('.sk-actions')
    const single = pack.skills.length === 1 && pack.skills[0].name === pack.title
    if (single) {
      const skill = pack.skills[0]
      area.querySelector('small').textContent = 'v'+pack.version+' · '+skill.description
      if (pack.ready) {
        const read = document.createElement('button')
        read.dataset.sk = 'read'
        read.textContent = '查看正文'
        read.onclick = () => command('read',skill.id,skill)
        actions.prepend(read)
      }
    } else {
      for (const sk of pack.skills) actions.before(skillRow(sk,pack.ready))
    }
    return area
  }

  let lastView
  function render({packs,provided}) {
    const key = JSON.stringify([packs,provided])
    if (key === lastView) return
    lastView = key
    const target = find('.sk-packs')
    target.replaceChildren(...packs.map(packView))
    find('.sk-count').textContent = packs.filter(pack=>pack.ready).reduce((n,p)=>n+p.skills.length,0)+' 个已启用'
    if (!packs.length) {
      target.innerHTML = '<div class="sk-empty"><span class="sk-icon">'+layers+'</span><div><strong>还没有外置技能</strong><p>导入后可在这里启用、停用或移除，无需重启 DIVA。</p></div></div>'
    }
    find('.sk-provided').hidden = !provided.length
    find('.sk-list').replaceChildren(...provided.map(sk=>skillRow(sk,true)))
  }

  let busy = false, pending = false
  async function command(operation,id,sk) {
    if (busy) {
      if (operation === 'list') pending = true
      return
    }
    busy = true
    root.setAttribute('aria-busy','true')
    if (operation !== 'list') message.textContent = operation === 'import' ? '请选择技能文件夹…' : ''
    try {
      const result = await bridge.skills(operation,id)
      if (!root.isConnected) return
      if (result.error) {
        message.dataset.error = 'true'
        message.textContent = errors[result.error] || '无法操作，请检查目录的读写权限和文件占用情况。'
        return
      }
      if (message.dataset.error) message.textContent = ''
      delete message.dataset.error
      if (operation === 'read') {
        find('#sk-title').textContent = sk.name
        find('.sk-meta').textContent = sk.bundle_id+' · v'+sk.version
        find('pre').textContent = result.content
        find('.sk-resources').textContent = result.resources.length ? '附带文件 · '+result.resources.join('、') : ''
        detail.showModal()
        find('pre').scrollTop = 0
        return
      }
      if (result.packs) render(result)
      if (operation !== 'list' || message.textContent === '正在读取技能…') {
        message.textContent = result.cancelled ? '' : ({
          import:'已导入技能包。', disable:'已停用，文件仍保留在本机。', enable:'已启用技能包。',
          remove:'已移除技能包，副本保存在本机的 removed-skills 目录。',
        })[operation] || ''
      }
    } catch {
      message.dataset.error = 'true'
      message.textContent = errors.UNAVAILABLE
    } finally {
      busy = false
      root.removeAttribute('aria-busy')
      if (pending && root.isConnected) {
        pending = false
        command('list')
      }
    }
  }
  find('[data-sk=refresh]').onclick = () => command('refresh')
  find('[data-sk=import]').onclick = () => command('import')
  find('[data-sk=close]').onclick = () => detail.close()
  const unsubscribe = bridge?.onSkillsChanged?.(()=>command('list'))
  command('list')
  return () => { unsubscribe?.(); detail.close() }
}
