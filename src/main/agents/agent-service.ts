import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import type { AgentProvider, AgentSession, AgentStatus } from '../../shared/contracts'
import { enumTopLevelWindows, focusWindow, windowPid } from '../windows/win32'

const tools: [RegExp, AgentProvider][] = [
  [/\bt3[\s-]*code\b/i, 't3'],
  [/\bantigravity\b/i, 'antigravity'],
  [/\bcodex\b/i, 'codex'],
  [/\bclaude\b/i, 'claude'],
  [/\bdsh\b|deepseek[\s-]*harness/i, 'dsh'],
  [/\bcursor\b/i, 'cursor'],
  [/\b(windsurf|trae|kiro|opencode)\b/i, 'other']
]

const statuses: AgentStatus[] = [
  'waiting_approval',
  'waiting_input',
  'running',
  'completed',
  'error',
  'idle',
  'unknown'
]
const capabilities = { focus: false, sendMessage: false, approve: false }
const text = (value: unknown, limit: number) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : ''

function providerOf(name: string): AgentProvider | undefined {
  return tools.find(([pattern]) => pattern.test(name))?.[1]
}

function parseProjectAndTitle(rawTitle: string, provider: AgentProvider): { project?: string; title: string } {
  const clean = rawTitle.trim()
  if (provider === 't3' && clean.includes(' / ')) {
    const [proj, ...rest] = clean.split(' / ')
    const restTitle = rest.join(' / ').trim()
    return { project: proj.trim(), title: restTitle || clean }
  }
  return { title: clean }
}

export class AgentService {
  private timer?: NodeJS.Timeout
  private events = new Map<string, AgentSession>()
  private processes: AgentSession[] = []
  private pids = new Map<string, number>()
  private server?: ReturnType<typeof createServer>
  private webhookEnabled = true
  private webhookPort = 18421

  constructor(private publish: (sessions: AgentSession[]) => void) {}

  start(options?: { webhookEnabled?: boolean; webhookPort?: number }): void {
    this.webhookEnabled = options?.webhookEnabled ?? true
    this.webhookPort = options?.webhookPort ?? 18421
    this.scan()
    this.timer = setInterval(() => this.scan(), 2500)
    this.reconfigureWebhook(this.webhookEnabled, this.webhookPort)
  }

  reconfigureWebhook(enabled: boolean, port: number): void {
    this.webhookEnabled = enabled
    this.webhookPort = port
    if (this.server) {
      this.server.close()
      this.server.closeAllConnections()
      this.server = undefined
    }
    if (!enabled) return
    const srv = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, (req, res) => {
      void this.receive(req, res)
    })
    srv.on('error', () => console.warn(`Agent 事件端口 ${port} 不可用，仍将扫描本地窗口`))
    srv.listen(port, '127.0.0.1')
    this.server = srv
  }

  stop(): void {
    clearInterval(this.timer)
    this.server?.close()
    this.server?.closeAllConnections()
    this.server = undefined
  }

  private scan(): void {
    this.pids.clear()
    this.processes = []
    for (const w of enumTopLevelWindows(true)) {
      if (w.pid === process.pid || !w.title) continue
      if (
        /^subscreenassistant\.exe$/i.test(w.executable) ||
        /^副屏助手(\s*·\s*Subscreen Assistant)?$/i.test(w.title.trim())
      ) {
        continue
      }
      const provider = providerOf(w.executable) ?? providerOf(w.title)
      if (!provider) continue
      const { project, title } = parseProjectAndTitle(w.title, provider)
      this.pids.set(w.hwnd, w.pid)
      this.processes.push({
        id: 'process:' + w.pid + ':' + w.hwnd,
        provider,
        hwnd: w.hwnd,
        project: project ?? w.executable.replace(/\.exe$/i, ''),
        title,
        summary: (w.executable || w.className) + ' · 点击即可在左侧+中栏展开并与 QQ 并排',
        status: 'running',
        source: 'process',
        updatedAt: Date.now(),
        capabilities: { ...capabilities, focus: true }
      })
    }
    this.publish(this.list())
  }

  list(): AgentSession[] {
    const events = Array.from(this.events.values())
      .reverse()
      .map(event => {
        const match = this.processes.find(p => p.hwnd === event.hwnd && p.provider === event.provider)
        return { ...event, hwnd: match?.hwnd ?? event.hwnd, capabilities: { ...capabilities, focus: !!match } }
      })
    return [...events, ...this.processes]
  }

  focus(id: string): { ok: boolean; error?: string } {
    const hwnd = this.list().find(s => s.id === id)?.hwnd
    if (!hwnd || windowPid(hwnd) !== this.pids.get(hwnd)) {
      return { ok: false, error: '未找到对应窗口' }
    }
    return focusWindow(hwnd) ? { ok: true } : { ok: false, error: 'Windows 未允许切换前台窗口' }
  }

  private async receive(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const finish = (code: number) => {
      res.writeHead(code, { 'Content-Type': 'application/json', Connection: 'close' })
      res.end(JSON.stringify({ ok: code === 200 }))
    }
    if (req.method !== 'POST' || req.url !== '/events/agent') return finish(404)
    const hostRegex = new RegExp(`^(127\\.0\\.0\\.1|localhost):${this.webhookPort}$`, 'i')
    if (req.headers.origin || !hostRegex.test(req.headers.host ?? '')) {
      return finish(403)
    }
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return finish(415)
    try {
      const chunks: Buffer[] = []
      let bytes = 0
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 16384) return finish(413)
        chunks.push(chunk)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!statuses.includes(body?.status)) return finish(400)
      const provider: AgentProvider = tools.some(([, key]) => key === body.provider)
        ? body.provider
        : 'other'
      const id = 'hook:' + provider + ':' + (text(body.id ?? body.sessionId, 128) || randomUUID())
      const previous = this.events.get(id)
      const link = text(body.deepLink, 2048)
      const event: AgentSession = {
        id,
        provider,
        status: body.status,
        source: 'hook',
        updatedAt: Date.now(),
        capabilities,
        title: text(body.title, 180) || previous?.title || provider,
        summary: text(body.summary, 600) || previous?.summary || '',
        project: text(body.project, 256) || previous?.project,
        hwnd: text(body.hwnd, 24) || previous?.hwnd,
        deepLink: /^https?:\/\//i.test(link) ? link : previous?.deepLink
      }
      this.events.delete(id)
      this.events.set(id, event)
      if (this.events.size > 100) this.events.delete(this.events.keys().next().value!)
      this.publish(this.list())
      finish(200)
    } catch {
      if (!res.headersSent) finish(400)
    }
  }
}
