import { DefaultChatTransport } from 'ai'
import { clearAuth, getAccessToken } from '../auth'
import { ApiError, errorMessage } from './client'
import type { KhUIMessage } from '../components/ChatMessageParts'

/** 写入流不自动刷新重发；SSE分块与协议解析交给AI SDK。 */
export function chatTransport() {
  return new DefaultChatTransport<KhUIMessage>({
    api: `${import.meta.env.VITE_API_BASE || '/api'}/ai/chat/stream`,
    headers: (): Record<string, string> => {
      const token = getAccessToken()
      return token ? { Authorization: `Bearer ${token}` } : {}
    },
    prepareSendMessagesRequest: ({ messages, body, id }) => ({
      body: { id, messages: messages.filter(item => item.role === 'user').slice(-1).map(item => ({
        id: item.id, role: item.role, parts: item.parts.filter(part => part.type === 'text'),
      })), ...body },
    }),
    fetch: async (input, init) => {
      const token = getAccessToken()
      const response = await fetch(input, init)
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        if (response.status === 401 && token === getAccessToken()) clearAuth()
        throw new ApiError(response.status, errorMessage(body, '本轮请求失败，请稍后重试'))
      }
      return response
    },
  })
}
