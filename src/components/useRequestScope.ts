import { useCallback, useLayoutEffect, useMemo } from 'react'
import { getUser } from '../auth'

/** 每次发请求时捕获身份/页面代；离开或换文档后忽略迟到结果。 */
export function useRequestScope(key: string) {
  const scope = useMemo(() => ({ active: false }), [key])
  useLayoutEffect(() => { scope.active = true; return () => { scope.active = false } }, [scope])
  return useCallback(() => { const user = getUser(); return () => scope.active && getUser()?.userId === user?.userId }, [scope])
}
