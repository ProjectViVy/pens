function readMessage(message) {
  const parts = []
  function walk(part) {
    if (!part) return
    const { mimeType, filename, body } = part
    if (body?.attachmentId) parts.push({ filename, mimeType, attachment_id: body.attachmentId, size: body.size })
    else if (body?.data && mimeType?.startsWith('text/')) {
      parts.push({ mimeType, text: Buffer.from(body.data, 'base64url').toString('utf8') })
    }
    part.parts?.forEach(walk)
  }
  walk(message.payload)
  const headers = Object.fromEntries((message.payload?.headers ?? [])
    .map(h => [h.name.toLowerCase(), h.value])
    .filter(([key]) => ['from', 'to', 'cc', 'date', 'subject', 'reply-to', 'references', 'message-id'].includes(key)))
  return { id: message.id, thread_id: message.threadId, labels: message.labelIds, headers, parts }
}

export function createService(credentials, { accessToken, action, fail, pageSize, request, segment, strings, text }) {
  const authorize = accessToken(credentials.access_token, async () => {
    const { client_id, client_secret, refresh_token } = credentials
    if (!client_id || !client_secret || !refresh_token) fail('AUTH_REQUIRED')
    const result = await request('https://oauth2.googleapis.com/token', {
      form: { client_id, client_secret, refresh_token, grant_type: 'refresh_token' },
    })
    return { token: result.access_token, expires: result.expires_in }
  })
  const api = async (url, query, body, method) => request(url, { token: await authorize(), query, body, method })
  const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me/'
  const messages = gmail + 'messages'
  const message = a => messages + '/' + segment(a.message_id)
  const events = a => 'https://www.googleapis.com/calendar/v3/calendars/' + segment(a.calendar || 'primary') + '/events'
  const drive = 'https://www.googleapis.com/drive/v3/files'
  const fields = 'id,name,mimeType,modifiedTime,webViewLink'
  const paging = { max: pageSize, page_token: text }
  const page = a => ({ pageSize: a.max || 20, pageToken: a.page_token })
  const mailId = { message_id: text }
  const changes = { add_labels: strings, remove_labels: strings }
  function labels(a) {
    if (!a.add_labels && !a.remove_labels) fail('INVALID_ARGUMENTS', 'Supply label IDs to add or remove')
    return { addLabelIds: a.add_labels, removeLabelIds: a.remove_labels }
  }
  async function send({ to, subject, body }, reply) {
    const headers = ['To: ' + to, 'Subject: =?UTF-8?B?' + Buffer.from(subject).toString('base64') + '?=',
      'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64']
    if (reply) {
      const id = reply.headers['message-id']
      if (!id || !reply.thread_id) fail('MISSING_THREAD_HEADERS')
      headers.push('In-Reply-To: ' + id, 'References: ' + [reply.headers.references, id].filter(Boolean).join(' '))
    }
    if (headers.some(h => /[\r\n]/.test(h))) fail('INVALID_ARGUMENTS', 'Invalid mail header')
    const encoded = Buffer.from(body).toString('base64').match(/.{1,76}/g)
    const raw = Buffer.from([...headers, '', ...encoded].join('\r\n')).toString('base64url')
    return api(messages + '/send', null, { raw, threadId: reply?.thread_id })
  }
  function dateTime(value) {
    if (!/(?:Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value))) {
      fail('INVALID_ARGUMENTS', 'Use an ISO timestamp with timezone')
    }
    return new Date(value).toISOString()
  }
  return {
    id: 'google-workspace', authorize,
    actions: {
      gmail_search: action('按 Gmail 搜索语法列出邮件 ID', {}, { query: text, ...paging },
        a => api(messages, { q: a.query, maxResults: a.max || 20, pageToken: a.page_token })),
      gmail_get: action('读取邮件正文、头字段和附件 ID', mailId, {},
        async a => readMessage(await api(message(a), { format: 'full' }))),
      gmail_attachment: action('读取小附件的 base64url 数据', { ...mailId, attachment_id: text }, {},
        a => api(message(a) + '/attachments/' + segment(a.attachment_id))),
      gmail_labels: action('列出邮箱标签及 ID', {}, {}, () => api(gmail + 'labels')),
      gmail_modify: action('修改单封邮件的标签', mailId, changes,
        a => api(message(a) + '/modify', null, labels(a)), 'save'),
      gmail_bulk_modify: action('修改指定邮件的标签，最多 100 封', { message_ids: strings }, changes,
        a => api(messages + '/batchModify', null, { ids: a.message_ids, ...labels(a) }), 'save'),
      gmail_send: action('向指定收件人发送纯文本邮件', { to: text, subject: text, body: text }, {},
        a => send(a), 'network'),
      gmail_reply: action('在原线程回复，须明确填写收件人', { ...mailId, to: text, body: text }, {}, async a => {
        const original = readMessage(await api(message(a), { format: 'metadata' }))
        return send({ ...a, subject: original.headers.subject ?? '' }, original)
      }, 'network'),
      gmail_trash: action('将指定邮件移到垃圾箱', mailId, {},
        a => api(message(a) + '/trash', null, {}), 'save'),
      calendar_list: action('读取日程，可按含时区的 ISO 时间筛选', {},
        { calendar: text, start: text, end: text, ...paging },
        a => api(events(a), { timeMin: a.start && dateTime(a.start), timeMax: a.end && dateTime(a.end),
          singleEvents: true, orderBy: 'startTime', maxResults: a.max || 20, pageToken: a.page_token })),
      calendar_create: action('创建日程，起止时间使用含时区的 ISO 格式', { summary: text, start: text, end: text },
        { calendar: text, location: text, description: text },
        a => api(events(a), null, { summary: a.summary, location: a.location, description: a.description,
          start: { dateTime: dateTime(a.start) }, end: { dateTime: dateTime(a.end) } }), 'save'),
      calendar_delete: action('删除指定日程', { event_id: text }, { calendar: text },
        a => api(events(a) + '/' + segment(a.event_id), null, null, 'DELETE'), 'save'),
      drive_search: action('按文本搜索云端硬盘文件', { query: text }, paging, a => api(drive, {
        ...page(a), fields: 'nextPageToken,files(' + fields + ')',
        q: "trashed = false and fullText contains '" + a.query.replace(/['\\]/g, "\\$&") + "'",
      })),
      drive_get: action('读取文件元数据', { file_id: text }, {},
        a => api(drive + '/' + segment(a.file_id), { fields })),
      docs_get: action('读取 Google 文档内容', { doc_id: text }, {},
        a => api('https://docs.googleapis.com/v1/documents/' + segment(a.doc_id), { fields: 'title,body' })),
      sheets_get: action('读取表格区域（A1 表示法）', { sheet_id: text, range: text }, {},
        a => api('https://sheets.googleapis.com/v4/spreadsheets/' + segment(a.sheet_id) + '/values/' + segment(a.range))),
      contacts_list: action('列出联系人', {}, paging,
        a => api('https://people.googleapis.com/v1/people/me/connections', { ...page(a), personFields: 'names,emailAddresses' })),
    },
  }
}
