import { test, expect, type Page } from '@playwright/test'

const graph = {
  query: '审批员 / 财务部', status: 'ok', text: '已检索经来源核验的实体关系', truncated: false,
  entities: [{ name: '审批员', type: 'PERSON', description: '<img src=x onerror=alert(1)>' }, { name: '财务部', type: 'ORGANIZATION' }],
  relations: [{ source: '审批员', target: '财务部', relation: 'BELONGS_TO', documentId: '11', chunkId: 'a'.repeat(64) }],
  documents: [{ documentId: '11', title: '岗位说明' }, { documentId: '12', title: '其他说明' }],
  mentions: [{ documentId: '11', entity: '审批员', chunkId: 'a'.repeat(64) }, { documentId: '11', entity: '财务部', chunkId: 'a'.repeat(64) }],
}
const source = { kind: 'graph', index: 1, documentId: '11', documentTitle: '岗位说明', heading: null, excerpt: '图谱抽取：审批员属于财务部', chunkIds: ['a'.repeat(64)] }

async function setup(page: Page, status = 'ok') {
  let saved = false
  await page.route(/^http:\/\/127\.0\.0\.1:5173\/api\//, route => {
    const path = new URL(route.request().url()).pathname.replace('/api', '')
    if (path === '/auth/me') return route.fulfill({ json: { userId: '9', username: 'v18-test', roles: ['ROLE_USER'], permissions: ['search'] } })
    if (path === '/teams/mine') return route.fulfill({ json: [] })
    if (path === '/ai/memory') return route.fulfill({ json: { enabled: false, pendingCleanup: 0 } })
    if (path === '/ai/sessions') return route.fulfill({ json: { items: [{ id: '101', title: '图谱测试' }], total: 1, page: 1, pageSize: 50 } })
    if (path === '/ai/sessions/101/messages') return route.fulfill({ json: saved ? [{ id: '1', role: 'user', content: '审批员属于哪里' }, { id: '2', role: 'assistant', content: '审批员属于财务部[G1]。', sources: [source] }] : [] })
    if (path === '/ai/chat/stream') {
      saved = true
      const data = status === 'ok' ? graph : { ...graph, status, text: status === 'unavailable' ? '图谱暂不可用，本轮继续使用其他资料' : status === 'stale' ? '图谱与当前正文不一致，本轮未使用图结果' : '图谱中没有匹配实体', entities: [], relations: [], documents: [], mentions: [] }
      const events = [
        { type: 'start', messageId: 'graph-answer' },
        { type: 'data-intent', data: { intent: 'kb', label: '知识库', query: '审批员归属', graphQueries: ['审批员', '财务部'], allowRetrieve: true, allowGraph: true, allowWeb: false, webAvailable: true, graphAvailable: true } },
        { type: 'tool-input-available', toolCallId: 'graph-tool', toolName: 'retrieve_graph', input: { query: '审批员 / 财务部' } },
        { type: 'tool-output-available', toolCallId: 'graph-tool', output: data }, { type: 'data-graph', data },
        { type: 'data-sources', id: 'sources', data: [source] },
        { type: 'text-start', id: 'answer' }, { type: 'text-delta', id: 'answer', delta: '审批员属于财务部[G1]。' }, { type: 'text-end', id: 'answer' },
        { type: 'data-final', data: { answer: '审批员属于财务部[G1]。' } }, { type: 'data-saved', data: { sessionId: '101' } }, { type: 'finish' },
      ]
      return route.fulfill({ contentType: 'text/event-stream', headers: { 'x-vercel-ai-ui-message-stream': 'v1' }, body: events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n' })
    }
    return route.fulfill({ status: 404, json: { detail: 'not found' } })
  })
  await page.goto('/login')
  await page.evaluate(async () => {
    const { setAuth } = await import('/src/auth.ts')
    setAuth({ accessToken: 'test', refreshToken: 'test', user: { userId: '9', username: 'v18-test', roles: ['ROLE_USER'], permissions: ['search'] } })
  })
  await page.goto('/chat?session=101')
  await page.getByPlaceholder('例如：上线前如何做金丝雀验证？').fill('审批员属于哪里')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
}

test('real mentions only; no cross product fabricated links', async ({ page }) => {
  await page.goto('/login')
  const result = await page.evaluate(async data => {
    const { graphView } = await import('/src/components/chatGraph.ts')
    return graphView(data)
  }, graph)
  expect(result.edges).toHaveLength(3)
  expect(result.edges.filter(e => e.kind === 'mentions')).toHaveLength(2)
  expect(result.edges.some(e => e.source === 'doc:12')).toBe(false)
})

test('graph tool card de-duplicates data event, G citation anchors and survives history refresh', async ({ page }) => {
  await setup(page)
  await expect(page.getByRole('region', { name: '知识图谱', exact: true })).toHaveCount(1)
  await expect(page.locator('.kh-chat-graph-canvas canvas')).toHaveCount(1)
  await expect(page.getByRole('button', { name: '[G1]', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '[G1]', exact: true }).click()
  await expect(page.locator('.kh-cite.active')).toContainText('图谱抽取')
  await expect(page.locator('.kh-cite').getByRole('link', { name: '查看原文' })).toHaveAttribute('href', '/documents/11')
  await page.locator('.kh-chat-graph-details > summary').click()
  await expect(page.locator('.kh-chat-graph-canvas')).not.toBeVisible()
  await page.locator('.kh-chat-graph-details > summary').click()
  await expect(page.locator('.kh-chat-graph-canvas canvas')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: '[G1]', exact: true })).toBeVisible()
  await expect(page.locator('.kh-chat-graph-canvas')).toHaveCount(0)
})

for (const status of ['empty', 'unavailable', 'stale']) {
  test(`graph status ${status} is explicit without fake canvas`, async ({ page }) => {
    await setup(page, status)
    await expect(page.locator('.kh-chat-graph-canvas')).toHaveCount(0)
    const card = page.getByRole('region', { name: '知识图谱', exact: true })
    await expect(card).toContainText(status === 'empty' ? '没有匹配实体' : status === 'unavailable' ? '暂不可用' : '不一致')
  })
}

test('ForceGraph keeps its instance on content updates, refreshes same-topology labels, escapes tooltip and disposes', async ({ page }) => {
  await page.goto('/login')
  const result = await page.evaluate(async () => {
    const React = (await import('/node_modules/.vite/deps/react.js')).default
    const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default
    const { default: ForceGraph } = await import('/src/components/ForceGraph.tsx')
    const echarts = await import('/node_modules/.vite/deps/echarts_core.js')
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:10px;width:600px;height:400px;z-index:1000;background:white'
    document.body.append(host)
    const root = createRoot(host)
    const nodes = [{ id: 'a', name: '旧名称', kind: 'entity' }, { id: 'b', name: '部门', kind: 'entity' }]
    const edge = { source: 'a', target: 'b', relation: '旧关系', kind: 'related' }
    const wait = () => new Promise(resolve => setTimeout(resolve, 180))
    root.render(React.createElement(ForceGraph, { nodes, edges: [edge], compact: true }))
    await wait()
    const element = host.querySelector('.kh-force-wrap')!
    const chart = echarts.getInstanceByDom(element)!
    const id = chart.id
    root.render(React.createElement(ForceGraph, { nodes: [{ ...nodes[0], name: '<img src=x onerror=alert(1)>', description: '<script>bad</script>' }, nodes[1]], edges: [{ ...edge, relation: '新关系' }], compact: true }))
    await wait()
    const updated = echarts.getInstanceByDom(element)!
    const option = updated.getOption()
    const series = option.series[0]
    const tooltip = option.tooltip[0].formatter({ dataType: 'node', data: { id: 'a' } })
    const output = { same: id === updated.id, name: series.data[0].name, relation: series.links[0].relation, tooltip }
    root.unmount(); await wait(); host.remove()
    return { ...output, disposed: chart.isDisposed() }
  })
  expect(result.same).toBe(true)
  expect(result.relation).toBe('新关系')
  expect(result.tooltip).toContain('&lt;img')
  expect(result.tooltip).not.toContain('<script>')
  expect(result.disposed).toBe(true)
})


test('narrow graph card has a stable readable canvas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page)
  const card = page.getByRole('region', { name: '知识图谱', exact: true })
  await expect(card.locator('canvas')).toBeVisible()
  await card.locator('.kh-chat-graph-canvas').scrollIntoViewIfNeeded()
  await expect.poll(() => card.locator('.kh-chat-graph-canvas').evaluate(el => el.clientWidth)).toBeGreaterThan(240)
  await card.screenshot({ path: 'test-results/graph-mobile-contract.jpg', type: 'jpeg', quality: 85 })
})
