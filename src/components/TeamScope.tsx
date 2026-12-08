import { useEffect, useState } from 'react'
import { Alert, Button, Select, Tag } from 'antd'
import { teamApi } from '../api'
import { useAuth } from '../auth'
import { flattenTeams, isAdmin } from '../utils'
import type { TeamItem } from '../types'

/** 请求绑定当前用户；失败明确展示，旧账号的团队结果不能污染新账号。 */
export function useTeams(allForAdmin = false) {
  const user = useAuth()
  const identity = user?.userId
  const admin = allForAdmin && isAdmin(user)
  const [refresh, setRefresh] = useState(0)
  const [state, setState] = useState<{ identity?: string; items: TeamItem[]; loading: boolean; error: string }>({ items: [], loading: true, error: '' })
  useEffect(() => {
    let cancelled = false
    setState({ identity, items: [], loading: true, error: '' })
    if (!identity) { setState({ items: [], loading: false, error: '' }); return }
    const task = admin ? teamApi.tree().then(flattenTeams) : teamApi.mine()
    task.then(items => { if (!cancelled) setState({ identity, items: items.filter(row => row.status === 1), loading: false, error: '' }) })
      .catch(() => { if (!cancelled) setState({ identity, items: [], loading: false, error: '团队列表加载失败' }) })
    return () => { cancelled = true }
  }, [identity, admin, refresh])
  return { ...(state.identity === identity ? state : { items: [], loading: Boolean(identity), error: '' }), reload: () => setRefresh(v => v + 1) }
}

export function TeamSelect({ value, onChange, currentId }: { value?: string | null; onChange?: (value: string | null) => void; currentId?: string | null }) {
  const teams = useTeams(true)
  const options = teams.items.map(row => ({ value: row.id, label: row.teamName }))
  if (currentId && !options.some(row => row.value === currentId)) options.push({ value: currentId, label: '当前团队（原关联，可保留或清空）' })
  return <>
    {teams.error && <Alert type="error" title={teams.error} action={<Button onClick={teams.reload}>重试</Button>} />}
    <Select aria-label="所属团队" allowClear loading={teams.loading} disabled={teams.loading || Boolean(teams.error)} value={value || undefined}
      options={options} onChange={next => onChange?.(next || null)} placeholder="不指定团队" />
  </>
}

export function MyTeams({ compact = false }: { compact?: boolean }) {
  const teams = useTeams()
  if (teams.loading) return compact ? null : <span>正在加载团队…</span>
  if (teams.error) return <Button type="link" onClick={teams.reload}>团队加载失败，重试</Button>
  if (!teams.items.length) return compact ? null : <span>暂无有效团队</span>
  return <>{(compact ? teams.items.slice(0, 2) : teams.items).map(team => <Tag key={team.id}>{team.teamName}</Tag>)}</>
}
