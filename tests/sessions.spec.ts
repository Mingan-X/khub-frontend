import { test, expect, type Page } from '@playwright/test'

const stamp = '2026-11-20T00:00:00Z'
const session = (id: string, title: string) => ({ id, title, createdAt: stamp, updatedAt: stamp })
const pair = (id: string, text: string) => [
  { id: id + '1', sessionId: id, role: 'user', content: text, sources: null, createdAt: stamp },
  { id: id + '2', sessionId: id, role: 'assistant', content: text + '的回答', sources: [], createdAt: stamp },
]

function streamAnswer(answer: string, sessionId = '101', reasoning?: string) {
  const events: object[] = [{ type: 'start', messageId: 'assistant-stream' }]
  if (reasoning) events.push({ type: 'reasoning-start', id: 'r' }, { type: 'reasoning-delta', id: 'r', delta: reasoning }, { type: 'reasoning-end', id: 'r' })
  events.push({ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: answer }, { type: 'text-end', id: 't' },
    { type: 'data-final', data: { answer } }, { type: 'data-saved', data: { sessionId } }, { type: 'finish' })
  return { contentType: 'text/event-stream', headers: { 'x-vercel-ai-ui-message-stream': 'v1' },
    body: events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n' }
}

async function setup(page: Page) {
  const rows = [session('101', '会话甲'), session('102', '会话乙')]
  const history: Record<string, ReturnType<typeof pair>> = { '101': pair('101', '甲问题'), '102': pair('102', '乙问题') }
  await page.route(/^http:\/\/127\.0\.0\.1:5173\/api\//, async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname.replace('/api', '')
    if (path === '/auth/me') return route.fulfill({ json: { userId: '9', username: 'test', roles: ['ROLE_USER'], permissions: ['search'] } })
    if (path === '/users/me/stats') return route.fulfill({ json: {} })
    if (path === '/ai/sessions' && req.method() === 'GET') return route.fulfill({ json: { items: rows, total: rows.length, page: 1, pageSize: 50 } })
    if (path === '/ai/sessions' && req.method() === 'POST') {
      const row = session(String(103 + rows.length), '新对话'); rows.unshift(row); history[row.id] = []
      return route.fulfill({ status: 201, json: row })
    }
    const match = path.match(/^\/ai\/sessions\/(\d+)(\/messages)?$/)
    if (match && match[2]) return route.fulfill({ json: history[match[1]] || [] })
    if (match && req.method() === 'PATCH') {
      const row = rows.find(item => item.id === match[1])!; row.title = req.postDataJSON().title
      return route.fulfill({ json: row })
    }
    if (match && req.method() === 'DELETE') {
      const index = rows.findIndex(item => item.id === match[1]); if (index >= 0) rows.splice(index, 1)
      delete history[match[1]]
      return route.fulfill({ json: { message: '已删除' } })
    }
    return route.fulfill({ status: 404, json: { detail: 'not found' } })
  })
  await page.goto('/login')
  await page.evaluate(async () => {
    const { setAuth } = await import('/src/auth.ts')
    setAuth({ accessToken: 'controlled-access', refreshToken: 'controlled-refresh', user: { userId: '9', username: 'test', roles: ['ROLE_USER'], permissions: ['search'] } })
  })
  await page.goto('/chat?session=101')
  await expect(page.locator('.kh-bubble.user')).toHaveText('甲问题')
  return { rows, history }
}

test('session selection, reload, rename and confirmed delete', async ({ page }) => {
  await setup(page)
  await page.getByRole('button', { name: '会话乙', exact: true }).click()
  await expect(page.locator('.kh-bubble.user')).toHaveText('乙问题')
  await page.reload()
  await expect(page.locator('.kh-bubble.assistant')).toHaveText('乙问题的回答')
  await page.getByRole('button', { name: '重命名 会话乙' }).click()
  await page.getByRole('textbox', { name: '会话名称' }).fill('改名后的乙')
  await page.getByRole('dialog').getByRole('button', { name: /^确\s*定$/ }).click()
  await expect(page.getByRole('button', { name: '改名后的乙', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '删除 改名后的乙' }).click()
  await expect(page.getByText('永久删除这段对话和全部消息？')).toBeVisible()
  await page.getByRole('button', { name: /^确\s*定$/ }).click()
  await expect(page).toHaveURL(/\/chat$/)
  await expect(page.getByRole('button', { name: '改名后的乙', exact: true })).toHaveCount(0)
})

test('late answer remains in original session without changing current URL', async ({ page }) => {
  const { history } = await setup(page)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/ai/chat/stream', async route => {
    const input = route.request().postDataJSON(); expect(input.sessionId).toBe('101')
    await gate
    history['101'].push(...pair('103', '甲追加问题').map(row => ({ ...row, sessionId: '101' })))
    await route.fulfill(streamAnswer('甲追加问题的回答'))
  })
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('甲追加问题')
  const sent = page.waitForRequest('**/api/ai/chat/stream')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
  await sent
  await page.getByRole('button', { name: '会话乙', exact: true }).click()
  await expect(page).toHaveURL(/session=102$/)
  await expect(page.locator('.kh-bubble.user')).toHaveCount(1)
  await expect(page.locator('.kh-bubble.user')).toHaveText('乙问题')
  release()
  await expect(page.getByText('原会话的回答已完成，可从左侧查看')).toBeVisible()
  await expect(page).toHaveURL(/session=102$/)
  await expect(page.locator('.kh-chat-log')).not.toContainText('甲追加问题')
  await page.getByRole('button', { name: '会话甲', exact: true }).click()
  await expect(page.locator('.kh-chat-log')).toContainText('甲追加问题的回答')
})

test('late history request cannot replace a newly selected conversation', async ({ page }) => {
  await setup(page)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/ai/sessions/101/messages', async route => {
    await gate
    try { await route.fulfill({ json: pair('101', '迟到甲') }) } catch { /* request cancelled */ }
  })
  await page.getByRole('button', { name: '刷新记录' }).click()
  await page.getByRole('button', { name: '会话乙', exact: true }).click()
  release()
  await expect(page.locator('.kh-bubble.user')).toHaveText('乙问题')
  await expect(page.locator('.kh-chat-log')).not.toContainText('迟到甲')
})

test('failed write preserves input, marks unconfirmed and never invents saved messages', async ({ page }) => {
  await setup(page)
  let attempts = 0
  await page.route('**/api/ai/chat/stream', route => { attempts++; return route.fulfill({ status: 503, json: { detail: '保存失败' } }) })
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('失败问题')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
  await expect(page.getByText('保存失败', { exact: true })).toBeVisible()
  await expect(page.getByPlaceholder('例如：上线前如何做金丝雀验证？')).toHaveValue('失败问题')
  await page.getByRole('button', { name: '刷新记录' }).click()
  await expect(page.locator('.kh-chat-log')).not.toContainText('失败问题')
  expect(attempts).toBe(1)
})

test('retrieval-only stays temporary and disappears on reload', async ({ page }) => {
  await setup(page)
  let chats = 0
  await page.route('**/api/ai/chat/stream', route => { chats++; return route.abort() })
  await page.route('**/api/rag/search', route => route.fulfill({ json: [{ chunkId: 'x', documentId: '123', documentTitle: '临时资料', content: '仅检索正文', heading: null, score: 1 }] }))
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('临时问题')
  await page.getByRole('button', { name: '仅检索' }).click()
  await expect(page.locator('.kh-chat-log')).toContainText('仅检索（不保存）')
  await expect(page.locator('.kh-chat-log')).toContainText('仅检索正文')
  await page.reload()
  await expect(page.locator('.kh-bubble.user')).toHaveText('甲问题')
  expect(chats).toBe(0)
})

test('full conversation disables generating and list supports more pages', async ({ page }) => {
  await setup(page)
  const many = Array.from({ length: 200 }, (_, index) => pair(String(index + 200), '历史' + index)).flat()
  await page.route('**/api/ai/sessions/101/messages', route => route.fulfill({ json: many }))
  await page.route('**/api/ai/sessions?*', route => {
    const pageNo = new URL(route.request().url()).searchParams.get('page')
    return route.fulfill({ json: { items: pageNo === '2' ? [session('999', '第二页会话')] : [session('101', '会话甲')], total: 2, page: Number(pageNo), pageSize: 50 } })
  })
  await page.reload()
  await expect(page.getByText('这段对话已保存200轮，请新建对话继续提问。')).toBeVisible()
  await expect(page.getByRole('button', { name: /^发\s*送$/ })).toBeDisabled()
  await page.getByRole('button', { name: '加载更多' }).click()
  await expect(page.getByRole('button', { name: '第二页会话', exact: true })).toBeVisible()
})

test('reasoning stays for current answer, disappears on refresh, no save badges or extra search input', async ({ page }) => {
  const { history } = await setup(page)
  await page.route('**/api/ai/chat/stream', async route => {
    const body = route.request().postDataJSON()
    expect(body.messages).toHaveLength(1)
    expect(body.messages[0].role).toBe('user')
    expect(body.topK).toBe(5)
    history['101'].push(...pair('107', '思考验收'))
    await route.fulfill(streamAnswer('思考验收的回答', '101', '受控模型思考文本'))
  })
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('思考验收')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
  await expect(page.getByText('受控模型思考文本')).toBeVisible()
  await expect(page.locator('.kh-chat-log')).toContainText('思考验收的回答')
  await expect(page.getByText('已保存', { exact: true })).toHaveCount(0)
  await expect(page.getByText('尚未保存', { exact: true })).toHaveCount(0)
  await expect(page.getByPlaceholder(/搜索词/)).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.kh-chat-log')).toContainText('思考验收的回答')
  await expect(page.locator('.kh-think')).toHaveCount(0)
})

test('no reasoning returns no empty block; Markdown image never loads', async ({ page }) => {
  const { history } = await setup(page)
  let images = 0
  await page.route('https://outside.example/**', route => { images++; return route.abort() })
  await page.route('**/api/ai/chat/stream', async route => {
    const answer = '**回答** ![外图](https://outside.example/tracker.png) [危险](javascript:alert(1))'
    history['101'].push(...pair('108', '无思考'))
    history['101'][history['101'].length - 1].content = answer
    await route.fulfill(streamAnswer(answer))
  })
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('无思考')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
  await expect(page.locator('.kh-chat-log')).toContainText('外图')
  await expect(page.locator('.kh-think')).toHaveCount(0)
  await expect(page.locator('.kh-chat-log img')).toHaveCount(0)
  await expect(page.locator('.kh-chat-log a[href^="javascript:"]')).toHaveCount(0)
  expect(images).toBe(0)
})

test('stopping an in-flight stream preserves input and never retries', async ({ page }) => {
  await setup(page)
  let release!: () => void
  let attempts = 0
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/ai/chat/stream', async route => {
    attempts++; await gate
    try { await route.fulfill(streamAnswer('不应显示的迟到答案')) } catch { /* aborted */ }
  })
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('停止验收')
  const request = page.waitForRequest('**/api/ai/chat/stream')
  await page.getByRole('button', { name: /^发\s*送$/ }).click(); await request
  await page.getByRole('button', { name: /^停\s*止$/ }).click()
  release()
  await expect(page.getByText('已停止', { exact: true })).toBeVisible()
  await expect(page.getByPlaceholder('例如：上线前如何做金丝雀验证？')).toHaveValue('停止验收')
  await expect(page.locator('.kh-chat-log')).not.toContainText('不应显示的迟到答案')
  expect(attempts).toBe(1)
})

test('stream error invalidates partial answer and no finish cannot claim success', async ({ page }) => {
  await setup(page)
  await page.route('**/api/ai/chat/stream', route => route.fulfill({ contentType: 'text/event-stream', headers: { 'x-vercel-ai-ui-message-stream': 'v1' },
    body: [
      { type: 'start', messageId: 'a' }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: '过时的片段' },
      { type: 'data-failure', data: { stage: 'generate', text: '资料状态已变化' } }, { type: 'error', errorText: '资料状态已变化' },
    ].map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n' }))
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('异常验收')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
  await expect(page.getByText('资料状态已变化', { exact: true })).toBeVisible()
  await expect(page.locator('.kh-chat-log')).not.toContainText('过时的片段')
  await expect(page.getByPlaceholder('例如：上线前如何做金丝雀验证？')).toHaveValue('异常验收')
})

test('automatic web tool result displays verified source without manual query input', async ({ page }) => {
  const { history } = await setup(page)
  const answer = '参见[Python官方文档](https://docs.python.org/3/)'
  await page.route('**/api/ai/chat/stream', async route => {
    expect(route.request().postDataJSON()).not.toHaveProperty('webQuery')
    history['101'].push(...pair('109', '公开信息问题'))
    history['101'][history['101'].length - 1].content = answer
    const events = [{ type: 'start', messageId: 'web' },
      { type: 'tool-input-available', toolCallId: 'call', toolName: 'web_search', input: { query: 'Python 官方文档', count: 1 } },
      { type: 'tool-output-available', toolCallId: 'call', output: { query: 'Python 官方文档', items: [{ title: 'Python官方文档', url: 'https://docs.python.org/3/', snippet: '公开文档' }] } },
      { type: 'text-start', id: 'answer' }, { type: 'text-delta', id: 'answer', delta: answer }, { type: 'text-end', id: 'answer' },
      { type: 'data-final', data: { answer } }, { type: 'data-saved', data: { sessionId: '101' } }, { type: 'finish' }]
    await route.fulfill({ contentType: 'text/event-stream', headers: { 'x-vercel-ai-ui-message-stream': 'v1' },
      body: events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n' })
  })
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('公开信息问题')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
  await expect(page.locator('.kh-web-label')).toHaveText('已搜索')
  await page.locator('.kh-web summary').click()
  await expect(page.locator('.kh-web-list a')).toHaveAttribute('href', 'https://docs.python.org/3/')
  await expect(page.locator('.kh-bubble-md a')).toHaveAttribute('href', 'https://docs.python.org/3/')
})
