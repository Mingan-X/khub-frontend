import { test, expect, type Page } from '@playwright/test'

type Event = Record<string, unknown>
const frame = (e: Event) => 'data: ' + JSON.stringify(e) + '\n\n'

async function setup(page: Page, intent = 'kb', events: Event[] = [], answer = '本轮答案') {
  let saved = false
  await page.route(/^http:\/\/127\.0\.0\.1:5173\/api\//, route => {
    const path = new URL(route.request().url()).pathname.replace('/api', '')
    if (path === '/auth/me') return route.fulfill({ json: { userId: '9', username: 'v17-test', roles: ['ROLE_USER'], permissions: ['search'] } })
    if (path === '/ai/memory') return route.fulfill({ json: { enabled: false, pendingCleanup: 0 } })
    if (path === '/ai/sessions') return route.fulfill({ json: { items: [{ id: '101', title: 'V17过程验收' }], total: 1, page: 1, pageSize: 50 } })
    if (path === '/ai/sessions/101/messages') return route.fulfill({ json: saved ? [
      { id: '1', role: 'user', content: '测试问题' }, { id: '2', role: 'assistant', content: answer, sources: [] },
    ] : [] })
    if (path === '/ai/chat/stream') {
      saved = true
      return route.fulfill({ contentType: 'text/event-stream', headers: { 'x-vercel-ai-ui-message-stream': 'v1' }, body: [
        { type: 'start', messageId: 'a17' },
        { type: 'data-intent', data: { intent, label: ({ kb: '知识库', chitchat: '闲聊', profile: '个人偏好', web: '联网搜索', kb_then_web: '知识库，不足则联网' } as Record<string, string>)[intent], query: '独立查询', allowRetrieve: ['kb', 'kb_then_web'].includes(intent), allowWeb: ['web', 'kb_then_web'].includes(intent), webAvailable: true } },
        ...events,
        { type: 'text-start', id: 't17' }, { type: 'text-delta', id: 't17', delta: answer }, { type: 'text-end', id: 't17' },
        { type: 'data-final', data: { answer } }, { type: 'data-saved', data: { sessionId: '101' } }, { type: 'finish' },
      ].map(frame).join('') + 'data: [DONE]\n\n' })
    }
    return route.fulfill({ status: 404, json: { detail: 'not found' } })
  })
  await page.goto('/login')
  await page.evaluate(async () => {
    const { setAuth } = await import('/src/auth.ts')
    setAuth({ accessToken: 'test', refreshToken: 'test', user: { userId: '9', username: 'v17-test', roles: ['ROLE_USER'], permissions: ['search'] } })
  })
  await page.goto('/chat?session=101')
  await expect(page.getByPlaceholder('例如：上线前如何做金丝雀验证？')).toBeEnabled()
}

async function send(page: Page) {
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('测试问题')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
}

for (const intent of ['chitchat', 'profile', 'web', 'kb', 'kb_then_web']) {
  test(`intent ${intent} renders actual scope and final survives refresh`, async ({ page }) => {
    await setup(page, intent)
    await send(page)
    await expect(page.getByRole('region', { name: '意图识别' })).toBeVisible()
    const label = page.getByRole('region', { name: '意图识别' })
    if (['chitchat', 'profile'].includes(intent)) await expect(label).toContainText('依据当前对话与个人偏好回应')
    else if (intent === 'web') await expect(label).toContainText('公开信息搜索')
    else await expect(label).toContainText('建议检索词')
    await expect(page.locator('.kh-bubble.assistant')).toContainText('本轮答案')
    await expect(page.getByText('思考过程', { exact: true })).toHaveCount(0)
    await expect(page.getByText('已保存', { exact: true })).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.kh-bubble.assistant')).toContainText('本轮答案')
    await expect(page.getByRole('region', { name: '意图识别' })).toHaveCount(0)
  })
}

test('two retrievals grade and rewrite stay in sequence with distinct queries', async ({ page }) => {
  await setup(page, 'kb', [
    { type: 'tool-input-available', toolCallId: 'r1', toolName: 'retrieve_knowledge', input: { query: '餐补报销' } },
    { type: 'tool-output-available', toolCallId: 'r1', output: { query: '餐补报销', items: [], insufficient: true } },
    { type: 'data-eval', data: { ok: false, reason: 'irrelevant', text: '差旅报销不能回答加班餐补', query: '餐补报销', retried: false } },
    { type: 'tool-input-available', toolCallId: 'w1', toolName: 'rewrite_query', input: {} },
    { type: 'tool-output-available', toolCallId: 'w1', output: { query: '员工加班餐费补贴', previousQuery: '餐补报销' } },
    { type: 'tool-input-available', toolCallId: 'r2', toolName: 'retrieve_knowledge', input: { query: '员工加班餐费补贴' } },
    { type: 'tool-output-available', toolCallId: 'r2', output: { query: '员工加班餐费补贴', items: [{ index: 1, documentId: '22', documentTitle: '加班餐补办法', heading: '标准' }] } },
    { type: 'data-eval', data: { ok: true, reason: 'retried_ok', text: '资料包含餐补标准', query: '餐补报销', retryQuery: '员工加班餐费补贴', retried: true } },
  ])
  await send(page)
  await expect(page.getByRole('region', { name: '知识库检索' })).toHaveCount(2)
  await expect(page.getByRole('region', { name: '检索评估' }).first()).toContainText('资料不足')
  await expect(page.getByRole('region', { name: '检索评估' }).last()).toContainText('切题')
  await expect(page.getByRole('region', { name: '改写检索词' })).toContainText('员工加班餐费补贴')
  const order = await page.locator('.kh-trace-step').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label')))
  expect(order).toEqual(['意图识别', '知识库检索', '检索评估', '改写检索词', '知识库检索', '检索评估'])
})

test('unchecked evaluation is not labelled relevant and legal answer JSON survives', async ({ page }) => {
  await setup(page, 'kb', [{ type: 'data-eval', data: { ok: true, reason: 'unchecked', text: '评估未完成，按检索结果继续', query: '测试问题', retried: false } }], '{"query":"示例"}')
  await send(page)
  const card = page.getByRole('region', { name: '检索评估' })
  await expect(card).toContainText('评估未完成')
  await expect(card).not.toContainText('切题')
  await expect(page.locator('.kh-bubble-md')).toContainText('{"query":"示例"}')
})

test('rewrite exhaustion and retrieval failure are distinct from irrelevant', async ({ page }) => {
  await setup(page, 'kb', [
    { type: 'tool-input-available', toolCallId: 'w', toolName: 'rewrite_query', input: {} },
    { type: 'tool-output-available', toolCallId: 'w', output: { query: '', previousQuery: '相同问题', exhausted: true } },
    { type: 'data-eval', data: { ok: false, reason: 'error', text: '检索未完成', query: '相同问题', retried: false } },
  ])
  await send(page)
  await expect(page.getByRole('region', { name: '改写检索词' })).toContainText('无法生成不同检索词')
  await expect(page.getByRole('region', { name: '检索评估' })).toContainText('检索失败')
})

test('wheel and touch pause following while new chunks arrive; jump restores it', async ({ page }) => {
  await setup(page, 'chitchat')
  // Native fetch streaming exercises the same AI SDK transport, with finite synthetic text.
  await page.evaluate(() => {
    const previous = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      if (!String(input).includes('/ai/chat/stream')) return previous(input, init)
      const encoder = new TextEncoder()
      const stream = new ReadableStream({ async start(controller) {
        const put = (event: Record<string, unknown>) => controller.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n'))
        put({ type: 'start', messageId: 'scroll' }); put({ type: 'text-start', id: 'scroll-text' })
        for (let i = 0; i < 110; i++) {
          put({ type: 'text-delta', id: 'scroll-text', delta: `第 ${i} 行：这是用于检查上翻阅读位置的合成回答。\n\n` })
          await new Promise(resolve => setTimeout(resolve, 65))
        }
        put({ type: 'text-end', id: 'scroll-text' })
        put({ type: 'data-failure', data: { stage: 'save', text: '滚动契约仅使用合成流' } })
        controller.enqueue(encoder.encode('data: [DONE]\n\n')); controller.close()
      } })
      return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } })
    }
  })
  await send(page)
  const log = page.locator('.kh-chat-log')
  await expect.poll(() => log.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(900)
  await log.hover(); await page.mouse.wheel(0, -500)
  await expect(page.getByRole('button', { name: '回到底部' })).toBeVisible()
  const top = await log.evaluate(el => el.scrollTop)
  await expect.poll(() => log.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeGreaterThan(600)
  expect(Math.abs(await log.evaluate(el => el.scrollTop) - top)).toBeLessThan(50)
  await page.getByRole('button', { name: '回到底部' }).click()
  await expect.poll(() => log.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(50)
  await log.evaluate(el => el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [new Touch({ identifier: 1, target: el, clientY: 100 })] })))
  await log.evaluate(el => { el.scrollTop -= 400 })
  await log.evaluate(el => el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [new Touch({ identifier: 1, target: el, clientY: 200 })] })))
  await expect(page.getByRole('button', { name: '回到底部' })).toBeVisible()
  await page.getByRole('button', { name: '回到底部' }).click()
  await expect(page.getByRole('button', { name: '回到底部' })).toHaveCount(0)
})
