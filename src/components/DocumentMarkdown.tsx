import type { ComponentProps } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

// 先清洗原始HTML，只保留公式识别标记和表格必要属性。
// KaTeX随后生成自己的HTML/MathML，不对原文开放任意style或SVG。
const schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [['className', /^language-./, 'math-inline', 'math-display']],
    td: [...(defaultSchema.attributes?.td || []), 'colSpan', 'rowSpan'],
    th: [...(defaultSchema.attributes?.th || []), 'colSpan', 'rowSpan'],
  },
}

const components: ComponentProps<typeof Markdown>['components'] = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  img: ({ src, alt }) => src ? <img src={src} alt={alt || ''} loading="lazy" /> : null,
  table: ({ children }) => <div className="kh-md-table-wrap"><table>{children}</table></div>,
}

/** 仅渲染文档展示正文；不会把清洗/签名/公式HTML写回sourceContent。 */
export function DocumentMarkdown({ content }: { content: string }) {
  return <div className="kh-md kh-doc">
    <Markdown remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeRaw, [rehypeSanitize, schema],
        [rehypeKatex, { trust: false, strict: 'ignore', maxExpand: 1000, maxSize: 20 }]]}
      components={components}>{content}</Markdown>
  </div>
}
