import React, { useState } from 'react'
import { Check, Copy } from 'lucide-react'

interface MarkdownLiteProps {
  text: string
  onOpenExternal?: (url: string) => void
}

interface CodeBlockProps {
  lang: string
  code: string
}

const CodeBlock: React.FC<CodeBlockProps> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false)

  const handleCopy = (): void => {
    void navigator.clipboard?.writeText(code)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="md-code-block">
      <div className="md-code-header">
        <span>{lang || 'code'}</span>
        <button className="md-copy-btn" onClick={handleCopy} title="复制代码">
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="md-pre">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function renderInline(
  line: string,
  keyPrefix: string,
  onOpenExternal?: (url: string) => void
): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  // Match inline code, bold, or markdown https links without allowing raw HTML
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[([^\]]+)\]\((https:\/\/[^\s)]+)\))/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let idx = 0

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index))
    }
    const token = match[0]
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={`${keyPrefix}-c-${idx++}`} className="md-inline-code">
          {token.slice(1, -1)}
        </code>
      )
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>)
    } else if (match[2] && match[3]) {
      const label = match[2]
      const href = match[3]
      nodes.push(
        <button
          key={`${keyPrefix}-a-${idx++}`}
          type="button"
          className="md-link-btn"
          onClick={() => onOpenExternal?.(href)}
          title={href}
        >
          {label}
        </button>
      )
    }
    lastIndex = pattern.lastIndex
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex))
  }
  return nodes
}

export const MarkdownLite: React.FC<MarkdownLiteProps> = ({ text, onOpenExternal }) => {
  const segments: Array<{ type: 'text' | 'code'; lang?: string; content: string }> = []
  const fenceRegex = /```([A-Za-z0-9_+-]*)\r?\n([\s\S]*?)```/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = fenceRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', content: text.slice(lastIndex, match.index) })
    }
    segments.push({ type: 'code', lang: match[1] ?? '', content: match[2].replace(/\n$/, '') })
    lastIndex = fenceRegex.lastIndex
  }
  if (lastIndex < text.length) {
    segments.push({ type: 'text', content: text.slice(lastIndex) })
  }

  return (
    <div className="md-root">
      {segments.map((seg, sIdx) => {
        if (seg.type === 'code') {
          return <CodeBlock key={`seg-${sIdx}`} lang={seg.lang ?? ''} code={seg.content} />
        }

        const lines = seg.content.split(/\r?\n/)
        return (
          <div key={`seg-${sIdx}`} className="md-text-seg">
            {lines.map((rawLine, lIdx) => {
              const line = rawLine.trimEnd()
              if (!line.trim()) {
                return <div key={`l-${lIdx}`} className="md-spacer" />
              }
              const hMatch = line.match(/^(#{1,3})\s+(.*)$/)
              if (hMatch) {
                return (
                  <div key={`l-${lIdx}`} className={`md-heading h${hMatch[1].length}`}>
                    {renderInline(hMatch[2], `${sIdx}-${lIdx}`, onOpenExternal)}
                  </div>
                )
              }
              const ulMatch = line.match(/^\s*[-*•]\s+(.*)$/)
              if (ulMatch) {
                return (
                  <div key={`l-${lIdx}`} className="md-list-item">
                    <span className="md-bullet">•</span>
                    <span>{renderInline(ulMatch[1], `${sIdx}-${lIdx}`, onOpenExternal)}</span>
                  </div>
                )
              }
              const olMatch = line.match(/^\s*(\d+\.)\s+(.*)$/)
              if (olMatch) {
                return (
                  <div key={`l-${lIdx}`} className="md-list-item">
                    <span className="md-bullet">{olMatch[1]}</span>
                    <span>{renderInline(olMatch[2], `${sIdx}-${lIdx}`, onOpenExternal)}</span>
                  </div>
                )
              }
              return (
                <div key={`l-${lIdx}`} className="md-para">
                  {renderInline(line, `${sIdx}-${lIdx}`, onOpenExternal)}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
