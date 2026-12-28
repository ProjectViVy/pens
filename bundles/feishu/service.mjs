export function createService(credentials, { accessToken, action, fail, pageSize, request, segment, text }) {
  const base = 'https://open.feishu.cn/open-apis/'
  const authorize = accessToken(credentials.tenant_access_token, async () => {
    const { app_id, app_secret } = credentials
    if (!app_id || !app_secret) fail('AUTH_REQUIRED')
    const res = await request(base + 'auth/v3/tenant_access_token/internal', { body: { app_id, app_secret } })
    // A completed app registration can still be denied a token by Feishu.
    if (res.code === 21001) fail('FEISHU_21001')
    if (res.code !== 0) fail('AUTH_REQUIRED')
    return { token: res.tenant_access_token, expires: res.expire }
  })
  async function api(path, query, body) {
    const result = await request(base + path, { token: await authorize(), query, body })
    if ([99991661, 99991663, 99991668].includes(result.code)) fail('AUTH_REQUIRED')
    if (result.code !== 0 || !result.data) {
      fail(Number.isInteger(result.code) ? 'FEISHU_' + result.code : 'INVALID_PROVIDER_RESPONSE')
    }
    return result.data
  }
  const paging = { page_size: pageSize, page_token: text }
  const content = text => ({ msg_type: 'text', content: JSON.stringify({ text }) })
  return {
    id: 'feishu', authorize,
    actions: {
      feishu_chats: action('列出应用所在的群', {}, paging, a => api('im/v1/chats', a)),
      feishu_message: action('读取单条消息，含话题、父消息和根消息标识', { message_id: text }, {},
        a => api('im/v1/messages/' + segment(a.message_id))),
      feishu_messages: action('按群或话题查询历史消息，可传起止时间（秒级时间戳）', {
        container_id_type: { type: 'string', enum: ['chat', 'thread'] }, container_id: text,
      }, { ...paging, start_time: text, end_time: text }, a => api('im/v1/messages', a)),
      feishu_document: action('读取有权限的飞书云文档纯文本', { document_id: text }, {},
        a => api('docx/v1/documents/' + segment(a.document_id) + '/raw_content')),
      feishu_send: action('向指定群发文本消息', { chat_id: text, text }, {},
        a => api('im/v1/messages', { receive_id_type: 'chat_id' },
          { receive_id: a.chat_id, ...content(a.text) }), 'network'),
      feishu_reply: action('回复指定消息', { message_id: text, text }, {},
        a => api('im/v1/messages/' + segment(a.message_id) + '/reply', null, content(a.text)), 'network'),
    },
  }
}
