import type { AuthUser, DocumentItem, TeamItem, TeamTreeNode } from './types'

export function visibilityMeta(doc: { isPublic?: boolean; teamId?: string | null; teamAvailable?: boolean | null; status?: number | null }) {
  if (doc.status != null && doc.status !== 1) return { label: '未发布，仅作者及管理角色', color: 'default' }
  if (doc.isPublic) return { label: '公开', color: 'success' }
  if (doc.teamId) return doc.teamAvailable === false
    ? { label: '团队不可用，仅作者及管理角色', color: 'default' }
    : { label: '团队可见', color: 'blue' }
  return { label: '仅自己', color: 'default' }
}

export function flattenTeams(nodes: TeamTreeNode[]): TeamItem[] {
  return nodes.flatMap(node => [node, ...flattenTeams(node.children || [])])
}

export const DOC_STATUS: Record<number, { label: string; color: string }> = {
  0: { label: '草稿', color: 'default' },
  1: { label: '已发布', color: 'success' },
  2: { label: '已归档', color: 'warning' },
  3: { label: '待审核', color: 'processing' },
}

export function formatTime(value?: string | null) {
  if (!value) return '-'
  // PG文档时间不带时区，后端约定Asia/Shanghai；认证时间自带时区。
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && !/(Z|[+-]\d{2}:\d{2})$/i.test(value)
    ? value + '+08:00' : value
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function can(user: AuthUser | null, code: string) {
  if (!user) return false
  if (user.roles.includes('ROLE_ADMIN')) return true
  return user.permissions.includes(code)
}

export function isAdmin(user: AuthUser | null) {
  return Boolean(user?.roles.includes('ROLE_ADMIN'))
}

export function isReviewer(user: AuthUser | null) {
  return Boolean(
    user && can(user, 'document:review') && (isAdmin(user) || user.roles.includes('ROLE_REVIEWER')),
  )
}

export function displayName(user: AuthUser | null) {
  if (!user) return '未登录'
  return user.realName?.trim() || user.username
}

export function canWriteDocument(user: AuthUser | null, document: DocumentItem, code = 'document:edit') {
  return can(user, code) && (isAdmin(user) || user?.userId === document.authorId)
}

/** 源文优先，禁止将临时签名图片地址回写。 */
export function editableContent(document: DocumentItem) {
  return document.sourceContent ?? document.content ?? ''
}

export function publicationMessage(document: DocumentItem) {
  if (document.status === 3) return '已提交审核'
  if (document.status !== 1) return '状态已更新'
  if ([document.indexTaskStatus, document.searchTaskStatus, document.kgTaskStatus].includes('unconfirmed')) {
    return '文档已发布，部分检索更新暂未确认，请稍后检查'
  }
  return '文档已发布，搜索和图谱正在更新'
}

export function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Python ES已编码原文；只保留em标签和安全字符实体，禁止任意HTML。 */
export function safeHighlight(html?: string) {
  if (!html) return ''
  return html
    .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/&lt;em&gt;/g, '<em>')
    .replace(/&lt;\/em&gt;/g, '</em>')
}

export function flattenCategories(nodes: import('./types').CategoryNode[], depth=0): {id:string;name:string;label:string}[] { return nodes.flatMap(n => [{id:n.id,name:n.name,label:'—'.repeat(depth)+n.name},...flattenCategories(n.children || [],depth+1)]) }
