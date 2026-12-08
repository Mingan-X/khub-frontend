import { test, expect, type Page } from '@playwright/test'

const team = (id: string, status = 1) => ({ id, teamName: id === '7' ? '研发团队' : '停用团队', status, parentId: '0' })
const doc = { id: '123', title: '团队指南', authorId: '11', teamId: '7', teamAvailable: true, isPublic: false, status: 1, content: '原正文', sourceContent: '原正文' }
async function setup(page: Page, admin = false) {
  await page.route(/^http:\/\/127\.0\.0\.1:5173\/api\//, route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/me') return route.fulfill({ json: { userId: '11', username: 'tester', roles: [admin ? 'ROLE_ADMIN' : 'ROLE_USER'], permissions: ['document:list', 'document:create', 'document:edit', 'search'], teamIds: ['7'] } })
    if (path === '/api/teams/mine' || path === '/api/teams/tree') return route.fulfill({ json: [team('7'), team('8', 0)] })
    if (path === '/api/documents/123') return route.fulfill({ json: doc })
    if (path === '/api/users/me/stats') return route.fulfill({ json: {} })
    return route.fulfill({ json: { items: [], total: 0 } })
  })
  await page.goto('/login')
  await page.evaluate(async admin => {
    const { setAuth } = await import('/src/auth.ts')
    setAuth({ accessToken: 'controlled', refreshToken: 'controlled-refresh', user: { userId: '11', username: 'tester', roles: [admin ? 'ROLE_ADMIN' : 'ROLE_USER'], permissions: ['document:list', 'document:create', 'document:edit', 'search'], teamIds: ['7'] } })
  }, admin)
}

test('published visibility sends only two fields, retains published and source', async ({ page }) => {
  await setup(page)
  let sent: unknown
  await page.route('**/api/documents/123', route => {
    if (route.request().method() === 'PATCH') { sent = route.request().postDataJSON(); return route.fulfill({ json: { ...doc, visibilitySync: { search: 'synced', rag: 'synced', graph: 'synced' } } }) }
    return route.fulfill({ json: doc })
  })
  await page.goto('/documents/123')
  await page.getByRole('button', { name: '修改可见范围' }).click()
  await expect(page.getByRole('dialog')).toContainText('正文和发布状态保持')
  await page.getByRole('dialog').getByRole('switch').click()
  await page.getByRole('dialog').getByRole('button', { name: /^确\s*定$/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent).toEqual({ isPublic: true, teamId: '7' })
  await expect(page.getByText('已发布', { exact: true })).toBeVisible()
  await expect(page.getByText('原正文', { exact: true })).toBeVisible()
})

test('team selector filters disabled and failed load is not no teams', async ({ page }) => {
  await setup(page)
  await page.goto('/documents/new')
  await page.getByRole('combobox', { name: '所属团队' }).click()
  await expect(page.locator('.ant-select-item-option-content').getByText('研发团队', { exact: true })).toBeVisible()
  await expect(page.locator('.ant-select-item-option-content').getByText('停用团队', { exact: true })).toHaveCount(0)
  await page.route('**/api/teams/mine', route => route.fulfill({ status: 503, json: { detail: 'unavailable' } }))
  await page.reload()
  await expect(page.getByText('团队列表加载失败', { exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: '所属团队' })).toBeDisabled()
})

test('team reader cannot change visibility and pending author has no shortcut', async ({ page }) => {
  await setup(page)
  await page.route('**/api/documents/123', route => route.fulfill({ json: { ...doc, authorId: '22' } }))
  await page.goto('/documents/123')
  await expect(page.getByRole('heading', { name: '团队指南', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '修改可见范围' })).toHaveCount(0)
  await page.route('**/api/documents/123', route => route.fulfill({ json: { ...doc, status: 3 } }))
  await page.reload()
  await expect(page.getByText('待审核', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '修改可见范围' })).toHaveCount(0)
})

test('partial visibility sync shows recoverable warning instead of false full success', async ({ page }) => {
  await setup(page)
  await page.route('**/api/documents/123', route => route.fulfill({ json: { ...doc, visibilitySync: { search: 'unconfirmed' } } }))
  await page.goto('/documents/123')
  await page.getByRole('button', { name: '修改可见范围' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^确\s*定$/ }).click()
  await expect(page.getByText('可见范围已保存，部分检索更新未确认；可再次保存同一范围重试同步。')).toBeVisible()
})

test('my-only filter sends actor ID and unavailable team label is honest', async ({ page }) => {
  await setup(page)
  const requests: string[] = []
  await page.route(/\/api\/documents\?/, route => { requests.push(route.request().url()); return route.fulfill({ json: { items: [{ ...doc, teamAvailable: false }], total: 1, page: 1, pageSize: 10 } }) })
  await page.goto('/documents')
  await expect(page.getByText('团队不可用，仅作者及管理角色')).toBeVisible()
  await page.getByRole('checkbox', { name: '仅我的' }).check()
  await page.getByRole('button', { name: /^查\s*询$/ }).click()
  await expect.poll(() => requests.some(url => url.includes('authorId=11'))).toBe(true)
})
