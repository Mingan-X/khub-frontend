import { useRequestScope } from '../../components/useRequestScope'
import { useAuth } from '../../auth'
import { useEffect, useRef, useState } from 'react'
import { Button, Form, Input, InputNumber, Modal, Popconfirm, Select, Table, message } from 'antd'
import { categoryApi } from '../../api'
import { ApiError } from '../../api/client'
import type { CategoryNode } from '../../types'
import { flattenCategories } from '../../utils'

function stripEmpty(nodes: CategoryNode[]): CategoryNode[] {
  return nodes.map((node) => {
    const children = node.children?.length ? stripEmpty(node.children) : undefined
    return { ...node, children }
  })
}

export default function CategoriesPage() {
  const user=useAuth(), guard=useRequestScope('CategoriesPage'+user?.userId)

  const [tree, setTree] = useState<CategoryNode[]>([])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<CategoryNode | null>(null)
  const [form] = Form.useForm()
  const [busy,setBusy]=useState(false)
  const writeLock=useRef(false)

  async function load() {
    const active=guard()
    try {
      const rows=await categoryApi.tree(); if (!active()) return; setTree(rows)
    } catch (error) {
      if(active()) message.error(error instanceof ApiError ? error.message : '加载失败')
    }
  }

  useEffect(() => {
    setTree([]);setOpen(false);void load()
  }, [user?.userId])

  const parentOptions = flattenCategories(tree)
    .filter((item) => item.id !== editing?.id)
    .map((item) => ({ value: item.id, label: item.label }))

  return (
    <div className="kh-page">
      <Button
        type="primary"
        style={{ marginBottom: 16 }}
        onClick={() => {
          setEditing(null)
          form.resetFields()
          setOpen(true)
        }}
      >
        新建分类
      </Button>
      <Table
        scroll={{ x: 540 }}
        rowKey="id"
        dataSource={stripEmpty(tree)}
        pagination={false}
        columns={[
          { title: '名称', dataIndex: 'name' },
          { title: '排序', dataIndex: 'sort', width: 80 },
          { title: '说明', dataIndex: 'description', render: (v?: string) => v || '-' },
          {
            title: '操作',
            width: 180,
            render: (_: unknown, row: CategoryNode) => (
              <>
                <a
                  onClick={() => {
                    setEditing(row)
                    form.setFieldsValue({
                      name: row.name,
                      parentId: row.parentId && row.parentId !== '0' ? row.parentId : undefined,
                      sort: row.sort,
                      description: row.description,
                    })
                    setOpen(true)
                  }}
                >
                  编辑
                </a>
                <Popconfirm
                  title="确认删除该分类？"
                  onConfirm={async () => {
                    if(writeLock.current)return
                    writeLock.current=true;setBusy(true);const active=guard()
                    try {
                      await categoryApi.remove(row.id)
                      if(!active())return
                      message.success('已删除')
                      void load()
                    } catch (error) {
                      if(active())message.error(error instanceof ApiError ? error.message : '删除失败')
                    } finally { writeLock.current=false;if(active())setBusy(false) }
                  }}
                >
                  <a style={{ marginLeft: 12 }}>删除</a>
                </Popconfirm>
              </>
            ),
          },
        ]}
      />
      <Modal
        title={editing ? '编辑分类' : '新建分类'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={busy}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={async (values: {
            name: string
            parentId?: string
            sort?: number
            description?: string
          }) => {
            if(writeLock.current)return
            writeLock.current=true;setBusy(true);const active=guard()
            try {
              const body = {
                name: values.name,
                parentId: values.parentId || '0',
                sort: values.sort ?? 0,
                description: values.description,
              }
              if (editing) await categoryApi.update(editing.id, body)
              else await categoryApi.create(body)
              if(!active())return
              message.success('已保存')
              setOpen(false)
              void load()
            } catch (error) {
              if(active())message.error(error instanceof ApiError ? error.message : '保存失败')
            } finally { writeLock.current=false;if(active())setBusy(false) }
          }}
        >
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item name="parentId" label="上级分类">
            <Select allowClear placeholder="不选则为一级分类" options={parentOptions} />
          </Form.Item>
          <Form.Item name="sort" label="排序">
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
