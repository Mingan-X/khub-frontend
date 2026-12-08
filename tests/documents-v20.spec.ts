import { test, expect, type Page } from '@playwright/test'

const user = { userId: '11', username: 'v20-synthetic', roles: ['ROLE_USER'], permissions: ['document:list', 'document:create', 'document:edit'] }
const content = '# V20 文档验收\n\n行内 $E=mc^2$。\n\n$$\n\\frac{a}{b}=c\n$$\n\n```math\nx^2+y^2=z^2\n```\n\n<table><tr><th colspan="2">合并标题</th></tr><tr><td rowspan="2">跨行</td><td>正文</td></tr><tr><td>第二行</td></tr></table>'
const document = { id: '123', title: 'V20 合成文档', authorId: '11', status: 0, isPublic: false, content, sourceContent: content }

async function setup(page: Page, body = content) {
  await page.route(/^http:\/\/127\.0\.0\.1:5173\/api\//, route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/me') return route.fulfill({ json: user })
    if (path === '/api/documents/123') return route.fulfill({ json: { ...document, content: body, sourceContent: body } })
    if (path.includes('/teams/')) return route.fulfill({ json: [] })
    return route.fulfill({ json: { items: [], total: 0 } })
  })
  await page.goto('/login')
  await page.evaluate(async user => { (await import('/src/auth.ts')).setAuth({ accessToken: 'controlled', refreshToken: 'controlled-refresh', user }) }, user)
}

test('inline, display, fenced formulas and merged HTML table preserve source editing', async ({ page }) => {
  await setup(page)
  await page.goto('/documents/123')
  await expect(page.locator('.kh-doc .katex')).toHaveCount(3)
  await expect(page.locator('.kh-doc .katex-display')).toHaveCount(2)
  await expect(page.locator('th')).toHaveAttribute('colspan', '2')
  await expect(page.locator('td').first()).toHaveAttribute('rowspan', '2')
  await page.getByRole('button', { name: /^编\s*辑$/ }).click()
  await expect(page.getByLabel('正文（Markdown）')).toHaveValue(content)
})

test('raw HTML and untrusted formula commands cannot inject active content', async ({ page }) => {
  const unsafe = content + '\n\n<script>alert("bad")</script><iframe src="https://bad.invalid"></iframe><img src="javascript:alert(1)" onerror="alert(1)"><a href="javascript:alert(1)" onclick="alert(1)" style="position:fixed">危险链接</a>\n\n$\\href{javascript:alert(1)}{bad}$\n\n$\\includegraphics{https://bad.invalid/evil.png}$'
  let requests = 0, dialogs = 0
  page.on('dialog', async d => { dialogs++; await d.dismiss() })
  await page.route('https://bad.invalid/**', route => { requests++; return route.abort() })
  await setup(page, unsafe)
  await page.goto('/documents/123')
  await expect(page.locator('.kh-doc')).toContainText('危险链接')
  await expect(page.locator('.kh-doc script,.kh-doc iframe,.kh-doc [onclick],.kh-doc [onerror],.kh-doc [href^="javascript:"],.kh-doc [src^="javascript:"]')).toHaveCount(0)
  await expect(page.getByText('危险链接')).not.toHaveAttribute('style')
  expect(requests).toBe(0); expect(dialogs).toBe(0)
})

test('malformed and recursive formulas degrade, large sizes remain bounded', async ({ page }) => {
  await setup(page, '$\\frac{$\n\n$\\def\\a{\\a}\\a$\n\n$\\rule{999em}{999em}$')
  await page.goto('/documents/123')
  await expect(page.locator('.kh-doc')).toBeVisible()
  await expect(page.locator('.kh-doc .katex-error')).toHaveCount(2)
  const largest = await page.locator('.kh-doc .katex').evaluateAll(nodes => Math.max(...nodes.map(n => n.getBoundingClientRect().width)))
  expect(largest).toBeLessThan(500)
})

test('narrow viewport scrolls wide tables within document', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page, content + '\n\n<table><tr>' + '<td>长表头ABC12345678901234567890</td>'.repeat(12) + '</tr></table>')
  await page.goto('/documents/123')
  const sizes = await page.locator('.kh-md-table-wrap').last().evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth, overflow: getComputedStyle(el).overflowX }))
  expect(sizes.scroll).toBeGreaterThan(sizes.client); expect(sizes.overflow).toBe('auto')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('upload waits, disables repeat, accepts above old limit, and opens detail', async ({ page }) => {
  await setup(page)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let count = 0
  await page.route('**/api/documents/upload/parse', async route => { count++; await gate; return route.fulfill({ status: 201, json: { documentId: '123' } }) })
  await page.goto('/documents')
  await page.locator('input[type=file]').setInputFiles({ name: 'large.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(3 * 1024 * 1024, 120) })
  await expect(page.getByText('正在解析，请留在此页')).toBeVisible()
  await expect(page.locator('input[type=file]')).toBeDisabled()
  release()
  await expect(page).toHaveURL(/\/documents\/123$/)
  await expect(page.locator('.kh-doc .katex')).toHaveCount(3)
  expect(count).toBe(1)
})

test('upload failure closes pending indicator and allows explicit retry', async ({ page }) => {
  await setup(page)
  let count = 0
  await page.route('**/api/documents/upload/parse', route => { count++; return route.fulfill({ status: 502, json: { detail: '合成解析失败' } }) })
  await page.goto('/documents')
  const file = { name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from('synthetic') }
  await page.locator('input[type=file]').setInputFiles(file)
  await expect(page.getByText('合成解析失败')).toBeVisible()
  await expect(page.getByText('正在解析，请留在此页')).toHaveCount(0)
  await expect(page.locator('input[type=file]')).toBeEnabled()
  expect(count).toBe(1)
})

test('leaving during upload does not navigate back on late success', async ({ page }) => {
  await setup(page)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/documents/upload/parse', async route => { await gate; return route.fulfill({ status: 201, json: { documentId: '123' } }) })
  await page.goto('/documents')
  await page.locator('input[type=file]').setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from('synthetic') })
  await expect(page.getByText('正在解析，请留在此页')).toBeVisible()
  await page.getByRole('button', { name: '新建文档' }).click()
  const response = page.waitForResponse('**/api/documents/upload/parse')
  release(); await response
  await expect(page).toHaveURL(/\/documents\/new$/)
  await expect(page.getByText('正在解析，请留在此页')).toHaveCount(0)
})

test('switching identity during upload ignores the previous user success', async ({ page }) => {
  await setup(page)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/documents/upload/parse', async route => { await gate; return route.fulfill({ status: 201, json: { documentId: '123' } }) })
  await page.goto('/documents')
  await page.locator('input[type=file]').setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from('synthetic') })
  await expect(page.getByText('正在解析，请留在此页')).toBeVisible()
  await page.evaluate(async user => {
    (await import('/src/auth.ts')).setAuth({ accessToken: 'controlled-peer', refreshToken: 'controlled-peer-refresh', user: { ...user, userId: '22' } })
  }, user)
  const response = page.waitForResponse('**/api/documents/upload/parse')
  release(); await response
  await expect(page).toHaveURL(/\/documents$/)
  await expect(page.getByText('已解析为草稿', { exact: true })).toHaveCount(0)
  await expect(page.locator('input[type=file]')).toBeEnabled()
})
