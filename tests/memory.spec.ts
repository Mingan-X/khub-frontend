import { test, expect, type Page } from '@playwright/test'

async function setup(page: Page, enabled = false) {
  const calls: string[] = []
  await page.route(/^http:\/\/127\.0\.0\.1:5173\/api\//, route => {
    const req = route.request(), path = new URL(req.url()).pathname.replace('/api', '')
    if (path === '/auth/me') return route.fulfill({ json: { userId: '9', username: 'v16-test', roles: ['ROLE_USER'], permissions: ['search'] } })
    if (path === '/ai/memory') {
      calls.push(req.method())
      return route.fulfill({ json: { enabled, pendingCleanup: req.method() === 'DELETE' ? 2 : 0, message: '长期记忆已停用，聊天记录保留；服务端清理结果仍待确认' } })
    }
    if (path === '/ai/memory/cleanup') { calls.push('cleanup'); return route.fulfill({ json: { enabled, pendingCleanup: 2, message: '已安排一次服务端清理核查' } }) }
    if (path === '/ai/sessions') return route.fulfill({ json: { items: [{ id: '101', title: '记忆测试', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' }], total: 1, page: 1, pageSize: 50 } })
    if (path === '/ai/sessions/101/messages') return route.fulfill({ json: [
      { id: '1', role: 'user', content: '以后回答简短些' }, { id: '2', role: 'assistant', content: '好的，我会简短回答。', sources: [] },
    ] })
    return route.fulfill({ status: 404, json: { detail: 'not found' } })
  })
  await page.goto('/login')
  await page.evaluate(async () => {
    const { setAuth } = await import('/src/auth.ts')
    setAuth({ accessToken: 'test', refreshToken: 'test', user: { userId: '9', username: 'v16-test', roles: ['ROLE_USER'], permissions: ['search'] } })
  })
  await page.goto('/chat?session=101')
  await expect(page.locator('.kh-bubble.assistant')).toContainText('我会简短回答')
  return calls
}

test('disabled long memory explains current-conversation continuity', async ({ page }) => {
  await setup(page)
  await expect(page.getByText('跨会话记忆未开启，当前对话仍可连续追问')).toBeVisible()
  await expect(page.getByRole('button', { name: '清除我的长期记忆' })).toHaveCount(0)
  await expect(page.getByText(/完整记录仍可查看/)).toBeVisible()
  await page.getByRole('button', { name: '删除 记忆测试' }).click()
  await expect(page.getByText(/跨会话偏好保留，原知识库文档不受影响/)).toBeVisible()
})

test('clear confirmation preserves transcript and only explicit retry cleans cloud', async ({ page }) => {
  const calls = await setup(page, true)
  await page.getByRole('button', { name: '清除我的长期记忆' }).click()
  await expect(page.getByText('清除我的长期记忆？')).toBeVisible()
  expect(calls.filter(x => x === 'DELETE')).toHaveLength(0)
  await page.getByRole('button', { name: /^确\s*定$/ }).click()
  await expect(page.getByText('服务端清理仍待确认', { exact: true })).toBeVisible()
  await expect(page.locator('.kh-bubble.assistant')).toContainText('我会简短回答')
  expect(calls.filter(x => x === 'DELETE')).toHaveLength(1)
  expect(calls.filter(x => x === 'cleanup')).toHaveLength(0)
  await page.getByRole('button', { name: '重试服务端清理' }).click()
  await expect.poll(() => calls.filter(x => x === 'cleanup').length).toBe(1)
})

test('rewritten retrieval query renders and no raw planner JSON or empty reasoning block', async ({ page }) => {
  await setup(page)
  await page.route('**/api/ai/chat/stream', route => {
    const request = route.request().postDataJSON()
    expect(request.messages).toHaveLength(1)
    const events = [
      { type: 'start', messageId: 'a' }, { type: 'data-status', data: { stage: 'rewrite', text: '正在理解问题…' } },
      { type: 'data-retrieve', data: { query: 'VPN连接流程的第二步', items: [] } },
      { type: 'data-memory-notice', data: { text: '历史摘要暂不可用，本轮使用近期对话' } },
      { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: '请检查连接状态。' }, { type: 'text-end', id: 't' },
      { type: 'data-failure', data: { stage: 'save', text: '本次受控流保留过程展示' } },
    ]
    return route.fulfill({ contentType: 'text/event-stream', headers: { 'x-vercel-ai-ui-message-stream': 'v1' },
      body: events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n' })
  })
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('第二步呢')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
  await expect(page.getByText('VPN连接流程的第二步')).toBeVisible()
  await expect(page.getByText('历史摘要暂不可用，本轮使用近期对话')).toBeVisible()
  await expect(page.locator('.kh-chat-log')).not.toContainText('standalone_query')
  await expect(page.getByText('思考过程', { exact: true })).toHaveCount(0)
})
