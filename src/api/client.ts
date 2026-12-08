import { clearAuth, getAccessToken, getRefreshToken, setAuth } from '../auth'
import type { AuthUser } from '../types'

const API_BASE = import.meta.env.VITE_API_BASE || '/api'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function errorMessage(body: unknown, fallback: string) {
  if (!body || typeof body !== 'object') return fallback
  const { detail, message } = body as { detail?: unknown; message?: unknown }
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map((item: { loc?: unknown[]; msg?: string }) =>
    `${item.loc?.slice(1).join('.') || '请求参数'}：${item.msg || '校验失败'}`).join('；')
  if (typeof message === 'string') return message
  if (Array.isArray(message)) return message.filter((item) => typeof item === 'string').join('；')
  return fallback
}

let refreshing: Promise<boolean> | null = null

async function tryRefresh() {
  const refreshToken = getRefreshToken()
  if (!refreshToken) return false
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        })
        if (!res.ok) return false
        const data = (await res.json()) as {
          accessToken: string
          refreshToken: string
          userInfo: AuthUser
        }
        // 退出或切换账号后，迟到的刷新响应不能恢复旧登录。
        if (getRefreshToken() !== refreshToken) return false
        setAuth({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          user: data.userInfo,
        })
        return true
      } catch {
        return false
      } finally {
        refreshing = null
      }
    })()
  }
  return refreshing
}

export async function request<T>(
  path: string,
  init: RequestInit = {},
  retry = true,
): Promise<T> {
  const headers = new Headers(init.headers)
  const isForm = init.body instanceof FormData
  if (!isForm && !headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json')
  }
  const token = getAccessToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers })
  } catch {
    throw new ApiError(0, '无法连接服务，请检查网络或稍后重试')
  }

  if (res.status === 401 && retry && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    const ok = await tryRefresh()
    if (ok) {
      // 后端可在模型生成/提交后撤销会话；仅只读请求自动重发。
      if (!init.method || init.method === 'GET' || init.method === 'HEAD') return request<T>(path, init, false)
      throw new ApiError(401, '登录已刷新，请确认操作结果后重新提交')
    }
    if (getAccessToken() === token) clearAuth()
    throw new ApiError(401, '未登录或登录已过期')
  }

  const text = await res.text()
  let data: unknown = null
  try { data = text ? JSON.parse(text) : null } catch {
    throw new ApiError(res.status, '服务返回了无法识别的响应，请稍后重试')
  }
  const retrievalMode = res.headers.get('X-RAG-Retrieval-Mode')
  if (res.ok && retrievalMode) window.dispatchEvent(new CustomEvent('kh-rag-status', { detail: {
    mode: retrievalMode, rerank: res.headers.get('X-RAG-Rerank'), stale: Number(res.headers.get('X-RAG-Stale-Candidates') || 0),
  } }))
  if (!res.ok) {
    if (res.status === 401 && !retry && getAccessToken() === token) clearAuth()
    throw new ApiError(res.status, errorMessage(data, res.statusText || '请求失败'))
  }
  return data as T
}

export function get<T>(path: string) {
  return request<T>(path)
}

export function post<T>(path: string, body?: unknown) {
  return request<T>(path, {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export function put<T>(path: string, body?: unknown) {
  return request<T>(path, {
    method: 'PUT',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export function patch<T>(path: string, body?: unknown) {
  return request<T>(path, {
    method: 'PATCH',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export function del<T>(path: string, body?: unknown) {
  return request<T>(path, {
    method: 'DELETE',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
