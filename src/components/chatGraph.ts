import type { GraphViewNode, GraphViewEdge } from '../types'

export type GraphPart = {
  query: string; status: 'ok' | 'empty' | 'unavailable' | 'stale' | 'skipped'; text: string; truncated: boolean
  entities: Array<{ name: string; type?: string | null; description?: string | null }>
  relations: Array<{ source: string; target: string; relation: string; documentId: string; chunkId: string }>
  documents: Array<{ documentId: string; title: string }>
  mentions: Array<{ documentId: string; entity: string; chunkId: string }>
}

/** 只画后端核验的提及；不通过文档×实体组合补画连线。 */
export function graphView(data: GraphPart | null) {
  const nodes: GraphViewNode[] = [], edges: GraphViewEdge[] = []
  const ids = new Set<string>(), edgeIds = new Set<string>()
  const addNode = (node: GraphViewNode) => { if (!ids.has(node.id)) { ids.add(node.id); nodes.push(node) } }
  for (const row of data?.entities ?? []) if (typeof row.name === 'string') addNode({ id: `entity:${row.name}`, name: row.name, kind: 'entity', type: row.type, description: row.description })
  for (const row of data?.documents ?? []) if (/^[1-9]\d*$/.test(row.documentId)) addNode({ id: `doc:${row.documentId}`, name: row.title, kind: 'document', documentId: row.documentId })
  const addEdge = (edge: GraphViewEdge) => {
    const key = JSON.stringify([edge.source, edge.target, edge.relation, edge.kind])
    if (ids.has(edge.source) && ids.has(edge.target) && !edgeIds.has(key)) { edgeIds.add(key); edges.push(edge) }
  }
  for (const row of data?.relations ?? []) addEdge({ source: `entity:${row.source}`, target: `entity:${row.target}`, relation: row.relation, kind: 'related' })
  for (const row of data?.mentions ?? []) addEdge({ source: `doc:${row.documentId}`, target: `entity:${row.entity}`, relation: '提及', kind: 'mentions' })
  return { nodes, edges }
}
