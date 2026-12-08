import { test, expect } from '@playwright/test'

test('login never pre-fills credentials', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByLabel('用户名')).toHaveValue('')
  await expect(page.getByLabel('密码', { exact: true })).toHaveValue('')
})

test('Python validation details and plain service errors remain readable', async ({ page }) => {
  await page.goto('/login')
  const values = await page.evaluate(async () => {
    const { errorMessage } = await import('/src/api/client.ts')
    return [
      errorMessage({ detail: '无权读取此文档' }, 'fallback'),
      errorMessage({ detail: [{ loc: ['body', 'password'], msg: '至少12位' }] }, 'fallback'),
      errorMessage({ message: ['one', 'two'] }, 'fallback'),
    ]
  })
  expect(values).toEqual(['无权读取此文档', 'password：至少12位', 'one；two'])
})

test('encoded highlights retain em only; raw tags cannot execute', async ({ page }) => {
  await page.goto('/login')
  const result = await page.evaluate(async () => {
    const { safeHighlight } = await import('/src/utils.ts')
    const element = document.createElement('div')
    element.innerHTML = safeHighlight('&lt;script&gt;<em>VPN</em>&lt;/script&gt;<img src=x onerror=alert(1)>')
    return { text: element.textContent, em: element.querySelectorAll('em').length, scripts: element.querySelectorAll('script,img').length }
  })
  expect(result.em).toBe(1)
  expect(result.scripts).toBe(0)
  expect(result.text).toContain('<script>VPN</script>')
})

test('editing prefers stable source including intentionally empty source', async ({ page }) => {
  await page.goto('/login')
  const result = await page.evaluate(async () => {
    const { editableContent, canWriteDocument, publicationMessage } = await import('/src/utils.ts')
    const user = { userId: '123', username: 'test', roles: ['ROLE_USER'], permissions: ['document:edit'] }
    const doc = { id: '456', title: 'T', status: 1, isPublic: true, authorId: '999', sourceContent: 'asset://stable', content: 'https://temporary-signature' }
    return [editableContent(doc), editableContent({ ...doc, sourceContent: '' }), canWriteDocument(user, doc),
      publicationMessage({ ...doc, status: 3 })]
  })
  expect(result).toEqual(['asset://stable', '', false, '已提交审核'])
})

test('parallel GET 401 refreshes once and repeats only reads', async ({ page }) => {
  await page.goto('/login')
  let refreshes = 0
  await page.route('**/api/auth/refresh', async route => {
    refreshes++
    await route.fulfill({ json: { accessToken: 'new', refreshToken: 'rotated', userInfo: { userId: '123', username: 'test', roles: [], permissions: [] } } })
  })
  await page.route('**/api/contract-read', route => route.fulfill(route.request().headers()['authorization'] === 'Bearer new'
    ? { status: 200, json: { ok: true } } : { status: 401, json: { detail: 'expired' } }))
  const result = await page.evaluate(async () => {
    const { setAuth } = await import('/src/auth.ts')
    const { get } = await import('/src/api/client.ts')
    setAuth({ accessToken: 'old', refreshToken: 'refresh', user: { userId: '123', username: 'test', roles: [], permissions: [] } })
    return await Promise.all([get('/contract-read'), get('/contract-read')])
  })
  expect(refreshes).toBe(1)
  expect(result).toEqual([{ ok: true }, { ok: true }])
})

test('a write rejected after work is not automatically replayed', async ({ page }) => {
  await page.goto('/login')
  let writes = 0
  await page.route('**/api/auth/refresh', route => route.fulfill({ json: { accessToken: 'new', refreshToken: 'new-refresh', userInfo: { userId: '123', username: 'test', roles: [], permissions: [] } } }))
  await page.route('**/api/contract-write', route => { writes++; return route.fulfill({ status: 401, json: { detail: 'revoked during work' } }) })
  const message = await page.evaluate(async () => {
    const { setAuth } = await import('/src/auth.ts')
    const { post } = await import('/src/api/client.ts')
    setAuth({ accessToken: 'old', refreshToken: 'refresh', user: { userId: '123', username: 'test', roles: [], permissions: [] } })
    try { await post('/contract-write', { content: 'work' }); return 'unexpected' } catch (error) { return (error as Error).message }
  })
  expect(writes).toBe(1)
  expect(message).toContain('确认操作结果')
})

test('late refresh cannot restore a logged-out identity', async ({ page }) => {
  await page.goto('/login')
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/auth/refresh', async route => {
    await gate
    await route.fulfill({ json: { accessToken: 'new', refreshToken: 'rotated', userInfo: { userId: '123', username: 'test', roles: [], permissions: [] } } })
  })
  await page.route('**/api/contract-read', route => route.fulfill({ status: 401, json: { detail: 'expired' } }))
  const pending = page.evaluate(async () => {
    const auth = await import('/src/auth.ts')
    const { get } = await import('/src/api/client.ts')
    auth.setAuth({ accessToken: 'old', refreshToken: 'refresh', user: { userId: '123', username: 'test', roles: [], permissions: [] } })
    try { await get('/contract-read') } catch { /* expected */ }
    return auth.getUser()
  })
  await page.waitForRequest('**/api/auth/refresh')
  await page.evaluate(async () => { (await import('/src/auth.ts')).clearAuth() })
  release()
  expect(await pending).toBeNull()
})

test('a refreshed but rejected read clears the invalid session', async ({ page }) => {
  await page.goto('/login')
  await page.route('**/api/auth/refresh', route => route.fulfill({ json: { accessToken: 'new', refreshToken: 'rotated', userInfo: { userId: '123', username: 'test', roles: [], permissions: [] } } }))
  await page.route('**/api/rejected-read', route => route.fulfill({ status: 401, json: { detail: 'revoked' } }))
  const user = await page.evaluate(async () => {
    const auth = await import('/src/auth.ts')
    const { get } = await import('/src/api/client.ts')
    auth.setAuth({ accessToken: 'old', refreshToken: 'refresh', user: { userId: '123', username: 'test', roles: [], permissions: [] } })
    try { await get('/rejected-read') } catch { /* rejected */ }
    return auth.getUser()
  })
  expect(user).toBeNull()
})
