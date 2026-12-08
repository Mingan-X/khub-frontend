/** 只允许公开HTTP(S)来源导航；Markdown图片不会自动发起外部请求。 */
export function safeWebUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\]/.test(value)) return undefined
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        (url.port && !['80', '443'].includes(url.port)) ||
        !host.includes('.') || /(^localhost$|\.localhost$|\.local$|\.internal$)/.test(host) ||
        /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host)) return undefined
    return value
  } catch { return undefined }
}
