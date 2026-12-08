import { test, expect, type Page } from '@playwright/test'

const user = { userId: '11', username: 'synthetic', roles: ['ROLE_USER'], permissions: ['document:list', 'document:create', 'document:edit', 'document:version', 'document:category', 'search'] }
const doc = { id: '123', title: '协作文档', authorId: '11', status: 0, isPublic: false, content: '# 初稿\n\n$x^2$', sourceContent: '# 初稿\n\n$x^2$', categoryId: '7', categoryName: '技术文档', commentCount: 0, likeCount: 0, favouriteCount: 0 }
async function setup(page: Page, changes = {}) {
  const actor = { ...user, ...changes }
  await page.route(/^http:\/\/127\.0\.0\.1:5173\/api\//, route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/me') return route.fulfill({ json: actor })
    if (path === '/api/categories/tree') return route.fulfill({ json: [{ id: '7', name: '技术文档', parentId: '0', sort: 1, children: [] }] })
    if (path === '/api/documents/123') return route.fulfill({ json: doc })
    if (path.endsWith('/comments') || path.includes('/teams/')) return route.fulfill({ json: [] })
    if (path === '/api/notifications/unread-count') return route.fulfill({ json: { count: 0 } })
    return route.fulfill({ json: { items: [], total: 0 } })
  })
  await page.goto('/login')
  await page.evaluate(async actor => { (await import('/src/auth.ts')).setAuth({ accessToken: 'synthetic', refreshToken: 'synthetic-refresh', user: actor }) }, actor)
}

test('mine route sends server mine flag and category selector is usable', async ({ page }) => {
  await setup(page)
  const query = page.waitForRequest(r => r.url().includes('/api/documents?') && new URL(r.url()).searchParams.get('mine') === '1')
  await page.goto('/documents/mine'); await query
  await expect(page.getByRole('heading', { name: '我的文档' })).toBeVisible()
  await page.getByRole('combobox', { name: '分类' }).click()
  await expect(page.locator('.ant-select-item-option-content').getByText('技术文档')).toBeVisible()
})

test('assigned category manager can open management without admin role', async ({ page }) => {
  await setup(page)
  await page.goto('/admin/categories')
  await expect(page.getByRole('button', { name: '新建分类' })).toBeVisible()
  await expect(page.getByRole('cell', { name: '技术文档' })).toBeVisible()
})

test('like response updates count without waiting for notification', async ({ page }) => {
  await setup(page)
  let writes = 0
  await page.route('**/api/documents/123/likes', route => { writes++; return route.fulfill({ json: { liked: true, likeCount: 1 } }) })
  await page.goto('/documents/123')
  await page.getByRole('button', { name: '点赞 0' }).click()
  await expect(page.getByRole('button', { name: '已赞 1' })).toBeVisible()
  expect(writes).toBe(1)
})

test('root comment renders null parent and replies as plain text', async ({ page }) => {
  await setup(page)
  await page.route('**/api/documents/123/comments**', route => route.fulfill({ json: [
    { id: '1', documentId: '123', userId: '22', userName: '同事', parentId: null, content: '<script>alert(1)</script>', createdAt: '2026-11-21T00:00:00Z' },
    { id: '2', documentId: '123', userId: '11', userName: '作者', parentId: '1', content: '回复', createdAt: '2026-11-21T00:00:00Z' },
  ] }))
  await page.goto('/documents/123')
  await expect(page.getByText('<script>alert(1)</script>', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^回\s*复$/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: '删除评论' })).toHaveCount(1)
})

test('share page never sends login bearer and hides protected title', async ({ page }) => {
  await setup(page)
  const code = 'a'.repeat(43)
  const requests: string[] = []
  await page.route(`**/api/shares/${code}**`, route => {
    requests.push(route.request().headers()['authorization'] || '')
    return route.fulfill({ json: route.request().method() === 'GET' ? { code, title: '文档分享', needPassword: true } : { title: '受保护标题', content: '$x^2$' } })
  })
  await page.goto('/share/' + code)
  await expect(page.getByRole('heading', { name: '文档分享' })).toBeVisible()
  await expect(page.getByText('受保护标题')).toHaveCount(0)
  await page.getByLabel('访问密码').fill('synthetic')
  await page.getByRole('button', { name: '打开文档' }).click()
  await expect(page.getByRole('heading', { name: '受保护标题' })).toBeVisible()
  await expect(page.locator('.katex')).toHaveCount(1)
  expect(requests.length).toBeGreaterThanOrEqual(2); expect(requests.every(value => value === '')).toBe(true)
})

test('non-writer never gets create share control', async ({ page }) => {
  await setup(page, { userId: '22' })
  await page.route('**/api/documents/123', route => route.fulfill({ json: { ...doc, status: 1, isPublic: true } }))
  await page.goto('/documents/123')
  await expect(page.getByRole('button', { name: '分享', exact: true })).toHaveCount(0)
})

test('versions fetch content only after selecting and published restore is disabled', async ({ page }) => {
  await setup(page)
  await page.route('**/api/documents/123', route => route.fulfill({ json: { ...doc, status: 1 } }))
  await page.route('**/api/documents/123/versions?**', route => route.fulfill({ json: [{ id: '9', documentId: '123', version: 1, title: '旧稿', createdAt: '2026-11-21' }] }))
  let detail = 0
  await page.route('**/api/documents/123/versions/9', route => { detail++; return route.fulfill({ json: { id: '9', version: 1, title: '旧稿', content: '版本原文' } }) })
  await page.goto('/documents/123/versions')
  await expect(page.getByRole('button', { name: 'v1 旧稿' })).toBeVisible(); expect(detail).toBe(0)
  await page.getByRole('button', { name: 'v1 旧稿' }).click()
  await expect(page.getByText('版本原文')).toBeVisible()
  await expect(page.getByRole('button', { name: '恢复此版本' })).toBeDisabled()
})

test('broadcast empty selected recipients does not send anything', async ({ page }) => {
  await setup(page, { roles: ['ROLE_ADMIN'] })
  let sends = 0
  await page.route('**/api/notifications/broadcast', route => { sends++; return route.fulfill({ json: { count: 0 } }) })
  await page.goto('/admin/notifications')
  await page.getByLabel('标题', { exact: true }).fill('合成标题')
  await page.getByLabel('内容', { exact: true }).fill('合成内容')
  await page.getByRole('button', { name: /^发\s*送$/ }).click()
  await expect(page.getByText('请输入接收人', { exact: true })).toBeVisible(); expect(sends).toBe(0)
})

test('notification read updates badge and does not expose unavailable content', async ({ page }) => {
  await setup(page)
  let read = false
  await page.route('**/api/notifications/unread-count', route => route.fulfill({ json: { count: read ? 0 : 1 } }))
  await page.route('**/api/notifications?**', route => route.fulfill({ json: { items: [{ id: '1', userId: '11', title: '关联文档已不可访问', content: null, documentId: null, type: 'comment', isRead: false }], total: 1 } }))
  await page.route('**/api/notifications/read-all', route => { read = true; return route.fulfill({ json: { ok: true } }) })
  await page.goto('/notifications')
  await expect(page.getByText('关联文档已不可访问')).toBeVisible()
  await page.getByRole('button', { name: '全部已读' }).click()
  await expect(page.getByText('未读', { exact: true })).toHaveCount(0)
})

test('version page at 390px collapses navigation without page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page)
  await page.route('**/api/documents/123/versions?**', route => route.fulfill({ json: [{ id: '9', version: 1, title: '很长的合成文档标题'.repeat(4), createdAt: '2026-11-21' }] }))
  await page.route('**/api/documents/123/versions/9', route => route.fulfill({ json: { id: '9', version: 1, title: '长标题', content: '$x^2$' } }))
  await page.goto('/documents/123/versions')
  await page.getByRole('button', { name: /^v1 很长/ }).click()
  await expect(page.locator('.kh-doc .katex')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
