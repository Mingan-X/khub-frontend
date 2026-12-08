import { useEffect, useState } from 'react'
import { Button, Select } from 'antd'
import { categoryApi } from '../api'
import { flattenCategories } from '../utils'
import { useRequestScope } from './useRequestScope'
import { useAuth } from '../auth'

export function CategorySelect({ value, onChange, currentId }: { value?: string | null; onChange?: (value: string | null) => void; currentId?: string | null }) {
  const user = useAuth(), guard = useRequestScope('category:' + user?.userId)
  const [options, setOptions] = useState<{ value: string; label: string }[]>([]), [error, setError] = useState(false), [loading, setLoading] = useState(true)
  async function load() { const active = guard(); setLoading(true); try { const tree = await categoryApi.tree(); if(!Array.isArray(tree)) throw new Error('分类返回格式不正确'); if (active()) { setOptions(flattenCategories(tree).map(n => ({ value: n.id, label: n.label }))); setError(false) } } catch { if (active()) setError(true) } finally { if (active()) setLoading(false) } }
  useEffect(() => { void load() }, [user?.userId])
  const items = currentId && !options.some(o => o.value === currentId) ? [...options, { value: currentId, label: '原分类不可用（可清除）' }] : options
  return <><Select aria-label="分类" allowClear placeholder="选择分类" style={{ minWidth: 180 }} loading={loading} disabled={error} value={value} onChange={v => onChange?.(v || null)} options={items} />{error && <Button onClick={() => void load()}>分类加载失败，重试</Button>}</>
}
