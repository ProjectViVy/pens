export function createService({ token }, { action, fail, number, request, segment, text }) {
  const authorize = () => token || fail('AUTH_REQUIRED')
  const api = (path, query, body) => request('https://api.github.com/' + path, { token: authorize(), query, body })
  function repo({ repository }) {
    const parts = repository.split('/')
    if (parts.length !== 2 || parts.some(p => !/^[\w.-]+$/.test(p))) fail('INVALID_ARGUMENTS', 'Expected owner/repo')
    return 'repos/' + parts.map(segment).join('/')
  }
  const project = { repository: { ...text, description: 'owner/repo' } }
  const item = { ...project, number }
  const kind = { type: 'string', enum: ['issues', 'pulls'] }
  const paging = { page: number }
  const page = ({ page = 1 }) => ({ page, per_page: 20 })
  const resource = a => repo(a) + '/' + a.kind + '/' + a.number
  return {
    id: 'github', authorize,
    actions: {
      github_user: action('当前已认证的 GitHub 用户', {}, {}, async () => {
        const { login, id, html_url } = await api('user')
        if (!login) fail('INVALID_PROVIDER_RESPONSE')
        return { login, id, html_url }
      }),
      github_repositories: action('列出可访问仓库，每页 20 项', {}, paging, async a =>
        (await api('user/repos', { ...page(a), sort: 'updated' })).map(({ full_name, html_url, description, default_branch }) =>
          ({ full_name, html_url, description, default_branch }))),
      github_list: action('列出议题（包含 PR）或拉取请求', { ...project, kind },
        { ...paging, state: { type: 'string', enum: ['open', 'closed', 'all'] } },
        a => api(repo(a) + '/' + a.kind, { ...page(a), state: a.state })),
      github_get: action('读取议题或 PR 详情', { ...item, kind }, {}, a => api(resource(a))),
      github_comments: action('读取会话评论用 issues，读取行评审评论用 pulls，可按 in_reply_to_id 追踪讨论',
        { ...item, kind }, paging, a => api(resource(a) + '/comments', page(a))),
      github_reviews: action('读取 PR 评审', item, paging,
        a => api(repo(a) + '/pulls/' + a.number + '/reviews', page(a))),
      github_checks: action('读取 PR 最新提交的 CI 检查和状态', item, paging, async a => {
        const root = repo(a)
        const { head } = await api(root + '/pulls/' + a.number)
        const commit = root + '/commits/' + segment(head.sha)
        return { sha: head.sha, checks: await api(commit + '/check-runs', page(a)),
          status: await api(commit + '/status', page(a)) }
      }),
      github_comment: action('在指定议题或 PR 会话发表评论', { ...item, body: text }, {},
        a => api(repo(a) + '/issues/' + a.number + '/comments', null, { body: a.body }), 'network'),
      github_review_reply: action('回复 PR 行评审根评论', { ...item, comment_id: number, body: text }, {},
        a => api(repo(a) + '/pulls/' + a.number + '/comments/' + a.comment_id + '/replies', null, { body: a.body }), 'network'),
    },
  }
}
