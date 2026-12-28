'use strict'

function mountAccounts(body) {
  const services = [
    ['google-workspace', 'Google Workspace', 'Gmail、日历、云端硬盘、文档、表格和联系人', 'Gmail 标签',
      '<path fill="#4285F4" d="M45 24.5c0-1.6-.15-3.1-.42-4.5H24v8.5h11.77a10 10 0 0 1-4.35 6.57l7.04 5.45C42.57 36.72 45 31.13 45 24.5Z"/><path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.46-5.48l-7.04-5.45C29.44 36.39 26.9 37.2 24 37.2c-5.74 0-10.62-3.88-12.37-9.1L4.4 33.72A22 22 0 0 0 24 46Z"/><path fill="#FBBC05" d="M11.63 28.1a13.19 13.19 0 0 1 0-8.2L4.4 14.28a22 22 0 0 0 0 19.44Z"/><path fill="#EA4335" d="M24 10.8c3.24 0 6.13 1.1 8.42 3.29l6.27-6.27A21.33 21.33 0 0 0 24 2 22 22 0 0 0 4.4 14.28l7.23 5.62c1.75-5.22 6.63-9.1 12.37-9.1Z"/>'],
    ['feishu', '飞书', '以机器人身份访问群聊、话题消息和云文档', '群列表',
      '<path fill="#00B6C9" d="M3 17c7 1 15 2 25-5L42 3c-3 12-8 22-20 26z"/><path fill="#3370FF" d="M3 17c7 6 18 9 29 4 5-2 9-5 13-9-3 15-10 25-22 29C13 39 6 30 3 17Z"/><path fill="#154DAE" d="M3 17q12 13 25 15l-5 9Q7 37 3 17Z"/>'],
    ['github', 'GitHub', '使用本机 GitHub CLI 或已配置的令牌', '当前用户',
      '<path fill="#232936" d="M24 3a21 21 0 0 0-6.63 40.94c1.05.18 1.43-.46 1.43-1.01v-3.91c-5.84 1.27-7.07-2.48-7.07-2.48-1-2.4-2.35-3.03-2.35-3.03-1.88-1.29.15-1.26.15-1.26 2.08.15 3.17 2.14 3.17 2.14 1.87 3.18 4.89 2.26 6.09 1.73.19-1.36.73-2.28 1.33-2.81-4.66-.53-9.56-2.33-9.56-10.39 0-2.29.82-4.17 2.16-5.64-.22-.53-.93-2.67.21-5.56 0 0 1.76-.56 5.77 2.15a20 20 0 0 1 10.5 0c4.01-2.71 5.77-2.15 5.77-2.15 1.14 2.89.43 5.03.21 5.56a8.15 8.15 0 0 1 2.16 5.64c0 8.08-4.91 9.85-9.59 10.37.75.65 1.43 1.93 1.43 3.9v5.74c0 .56.38 1.2 1.45 1A21 21 0 0 0 24 3Z"/>'],
  ]
  const root = document.createElement('div')
  root.className = 'accounts'
  root.innerHTML = `<div class="ac-heading"><h2>外部服务</h2><span class="ac-count" aria-live="polite">正在检查</span></div>
    <div class="ac-grid"></div>
    <p class="ac-privacy"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>
    凭据保存在本机。验证只读取数据，发送消息或修改内容仍需在 DIVA 中审批。</p>`
  body.append(root)
  const cards = new Map()
  let configured = false, timer, version = 0
  for (const [id, title, scope, probe, svg] of services) {
    const g = id === 'google-workspace'
    const card = document.createElement('section')
    card.className = 'ac-card' + (id === 'github' ? ' ac-compact' : '')
    card.dataset.provider = id
    card.innerHTML = `<div class="ac-brand"><div class="ac-mark"><svg viewBox="0 0 48 48" aria-hidden="true">${svg}</svg></div>
        <h3>${title}</h3><span class="ac-badge" role="status">检查中</span></div>
      <p class="ac-scope">${scope}</p>
      <p class="ac-note" aria-live="polite">正在通过 PENS 读取${probe}…</p>
      <div class="ac-link" hidden>
        <input readonly aria-label="${title} 本机授权链接">
        <button class="ac-alt" type="button">复制链接</button>
      </div>
      <div class="ac-actions">
        <button class="ac-main" type="button" disabled>正在验证</button>
        <button class="ac-alt" type="button" hidden></button>
      </div>`
    const input = card.querySelector('.ac-link input')
    const copy = card.querySelector('.ac-link button')
    input.onclick = () => input.select()
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(input.value)
        copy.textContent = '已复制'
      } catch {
        input.select()
        copy.textContent = '按 Ctrl+C'
      }
      setTimeout(() => { copy.textContent = '复制链接' }, 2200)
    }
    if (id !== 'github') {
      const form = document.createElement('form')
      form.hidden = true
      form.autocomplete = 'off'
      form.innerHTML = `<div class="ac-fields">
        <label>${g ? '桌面 OAuth 客户端 ID' : 'App ID'}<input required name="client" maxlength="1024" spellcheck="false"></label>
        <label>${g ? '客户端密钥' : 'App Secret'}<input required name="secret" type="password" maxlength="1024" autocomplete="new-password"></label>
        </div><div class="ac-actions"><button type="submit" class="ac-main">${g ? '在浏览器中授权' : '验证并连接'}</button>
        <button type="button" class="ac-alt">取消</button></div>`
      const hide = () => { form.reset(); form.hidden = true; card.querySelector('.ac-actions').hidden = false }
      form.querySelector('.ac-alt').onclick = hide
      form.onsubmit = event => {
        event.preventDefault()
        const values = { id: form.elements.client.value, secret: form.elements.secret.value }
        hide()
        command('connect', id, values)
      }
      card.append(form)
    }
    root.querySelector('.ac-grid').append(card)
    cards.set(id, card)
  }

  function describe(id, service, probe) {
    const { status, reason, checked, saved } = service
    if (status === 'verified') return ['已连接', probe + '读取成功 · ' + new Date(checked).toLocaleTimeString('zh-CN', { hour12: false })]
    if (status === 'checking') return ['检查中', '正在通过 PENS 读取' + probe + '…']
    if (status === 'opening') return ['连接中', '正在准备授权…']
    if (status === 'waiting') {
      if (service.visited) return ['等待确认', '浏览器已访问授权链接，请在官方页面确认。']
      const expiry = id === 'feishu' ? '完成扫码和应用确认。' : '5 分钟内有效。'
      return ['等待打开', (service.openFailed ? '浏览器启动失败。' : '若浏览器没有打开，') + '请复制链接到本机浏览器，' + expiry]
    }
    if (reason === 'FEISHU_21001') {
      return ['策略限制', '飞书平台策略拒绝访问（21001）。请联系管理员或飞书支持核查，处理后重新验证。']
    }
    if (reason === 'AUTH_REQUIRED' || reason === 'GOOGLE_CLIENT_REQUIRED') {
      if (id === 'github') return ['待登录', '请先在本机运行 gh auth login。']
      if (id === 'feishu') return ['待授权', '在飞书官方页面确认应用，或使用已有应用凭据。']
      return ['待授权', configured ? '在浏览器中选择 Google 账号并授权。' : '请先填写 Google 桌面应用的 OAuth 客户端信息。']
    }
    const reasons = {
      PENS_UNAVAILABLE: '无法连接 PENS Host，请检查服务后重试。',
      MSP_DISCONNECTED: '节点已断开，请重新验证。',
      PROVIDER_UNREACHABLE: '无法连接服务，请检查网络后重试。',
      PROVIDER_FORBIDDEN: '请检查 API 是否启用，并确认读取权限。',
      GOOGLE_API_DISABLED: '请在该 OAuth 客户端所属的 Google Cloud 项目中启用 Gmail API，再重新验证。',
      FEISHU_ONLY: '请选择飞书国内版账号。',
      DENIED: '你已拒绝授权。', CANCELLED: '已取消授权。', EXPIRED: '授权已过期，请重试。',
      INVALID_ARGUMENTS: '请检查客户端编号和密钥。',
    }
    return [saved ? '待验证' : '未连接', (saved ? '已保存授权。' : '') +
      (reasons[reason] || '未能连接，请重试。' + (reason ? '（' + reason + '）' : ''))]
  }

  function render(id, state, probe) {
    const card = cards.get(id)
    const { status, reason } = state
    const [label, note] = describe(id, state, probe)
    card.dataset.status = status
    card.querySelector('.ac-badge').textContent = label
    card.querySelector('.ac-note').textContent = note
    const link = card.querySelector('.ac-link')
    link.hidden = status !== 'waiting'
    const input = link.querySelector('input')
    if (input.value !== (state.link || '')) input.value = state.link || ''
    const main = card.querySelector('.ac-main'), alt = card.querySelector('.ac-actions .ac-alt')
    main.disabled = status === 'opening' || status === 'checking'
    alt.hidden = true
    const configure = () => {
      card.querySelector('.ac-actions').hidden = true
      card.querySelector('form').hidden = false
      card.querySelector('form input').focus()
    }
    const g = id === 'google-workspace'
    if (main.disabled) { main.textContent = label; return }
    if (status === 'waiting') {
      main.textContent = '重新打开浏览器'
      main.onclick = () => command('reopen', id)
      alt.hidden = false
      alt.textContent = '取消授权'
      alt.onclick = () => command('cancel', id)
      return
    }
    main.textContent = '重新验证'
    main.onclick = () => command('retry', id)
    if (id === 'github') return
    alt.hidden = false
    if (reason === 'FEISHU_21001') {
      alt.textContent = '使用已有应用'
      alt.onclick = configure
    } else if (status === 'verified' || state.saved || ['PENS_UNAVAILABLE', 'PROVIDER_UNREACHABLE', 'GOOGLE_API_DISABLED', 'MSP_DISCONNECTED'].includes(reason)) {
      alt.textContent = '重新授权'
      alt.onclick = () => g && !configured ? configure() : command('connect', id)
    } else {
      main.textContent = g ? (configured ? '连接 Google' : '配置 Google') : '连接飞书'
      main.onclick = () => g && !configured ? configure() : command('connect', id)
      alt.hidden = g && !configured
      alt.textContent = g ? '更换客户端' : '使用已有应用'
      alt.onclick = configure
    }
  }

  async function command(op, id, form) {
    clearTimeout(timer)
    const seq = ++version
    if (!root.isConnected) return
    try {
      const response = await window.pens.accounts(op, id, form)
      if (seq !== version || !root.isConnected) return
      if (!response?.services) throw Error()
      configured = response.configured
      let count = 0, active = false
      for (const [key, , , probe] of services) {
        const state = response.services[key] || { status: 'checking' }
        render(key, state, probe)
        if (state.status === 'verified') count++
        if (['checking', 'opening', 'waiting'].includes(state.status)) active = true
      }
      root.querySelector('.ac-count').textContent = count + ' / 3 已验证'
      if (active) timer = setTimeout(() => command('status'), 650)
    } catch {
      root.querySelector('.ac-count').textContent = '请在 PENS 桌面应用中打开'
      for (const card of cards.values()) {
        card.querySelector('.ac-note').textContent = '账号连接服务不可用。'
        card.querySelector('.ac-badge').textContent = '离线'
        card.querySelector('.ac-main').textContent = '重试'
        card.querySelector('.ac-main').disabled = false
        card.querySelector('.ac-main').onclick = () => command('list')
      }
    }
  }
  command('list')
}
