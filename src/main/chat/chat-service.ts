import { safeStorage, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import type {
  ChatMode, ChatProfile, ChatProfileInput, ChatSendRequest, ChatStateSnapshot, ChatStreamEvent
} from '../../shared/contracts'
import { readJson, writeJson } from '../storage'

type Profile = Omit<ChatProfile, 'hasKey'>
type Config = Omit<ChatStateSnapshot, 'profiles' | 'encryptionAvailable'> & { profiles: Profile[] }
const configFile = 'chat-config.json'
const secretsFile = 'chat-secrets.json'
const encryptionError = '系统安全存储不可用，无法加密保存或读取 API Key'
const defaults: Config = {
  mode: 'api',
  activeProfileId: 'gemini-flash',
  activeWebSiteId: 'deepseek-web',
  profiles: [
    {
      id: 'gemini-flash', name: 'Gemini Flash (AI Studio)', provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash'
    },
    {
      id: 'deepseek-chat', name: 'DeepSeek Chat (API)', provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat'
    },
    {
      id: 'openai-custom', name: 'OpenAI 兼容渠道', provider: 'openai-compatible',
      baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.0-flash-exp:free'
    }
  ],
  webBookmarks: [
    { id: 'deepseek-web', label: 'DeepSeek 网页', url: 'https://chat.deepseek.com/' },
    { id: 'kimi-web', label: 'Kimi', url: 'https://kimi.moonshot.cn/' },
    { id: 'doubao-web', label: '豆包', url: 'https://www.doubao.com/chat/' },
    { id: 'qwen-web', label: '通义千问', url: 'https://chat.qwen.ai/' }
  ]
}

class ChatError extends Error {}

function safeUrl(value: string, local = false): URL {
  let url: URL | undefined
  try { if (typeof value === 'string') url = new URL(value) } catch { /* 统一返回脱敏提示 */ }
  const loopback = local && url?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
  if (!url || url.username || url.password || (url.protocol !== 'https:' && !loopback)) {
    throw new ChatError('请使用不含登录信息的 HTTPS 地址' + (local ? '，仅本机允许 HTTP' : ''))
  }
  return url
}

// 只接收契约中的公开字段，避免表单附带的密钥进入配置或状态推送。
function cleanProfile(input: ChatProfileInput): Profile {
  const { provider, systemPrompt } = input
  const id = input.id || randomUUID()
  if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id) ||
    !['gemini', 'deepseek', 'openai-compatible'].includes(provider) ||
    typeof input.name !== 'string' || !input.name.trim() ||
    typeof input.model !== 'string' || !input.model.trim() ||
    (systemPrompt !== undefined && typeof systemPrompt !== 'string')) {
    throw new ChatError('请检查渠道名称、类型和模型')
  }
  const url = safeUrl(input.baseUrl, true)
  if (/[?#]/.test(url.href)) throw new ChatError('渠道地址不能包含查询参数或片段')
  const baseUrl = url.href.replace(/\/+$/, '')
  return { id, name: input.name.trim(), provider, baseUrl, model: input.model.trim(), systemPrompt }
}

function loadConfig(): Config {
  const saved = readJson<Config | null>(configFile, null)
  if (!saved || !Array.isArray(saved.profiles)) {
    try { writeJson(configFile, defaults) } catch { /* 只读环境仍可使用默认配置 */ }
    return defaults
  }
  const profiles: Profile[] = []
  for (const entry of saved.profiles) {
    try {
      const profile = cleanProfile(entry)
      if (!profiles.some(p => p.id === profile.id)) profiles.push(profile)
    } catch { /* 跳过无效渠道，保留其余配置 */ }
  }
  return {
    mode: ['api', 'desktop', 'web'].includes(saved.mode) ? saved.mode : 'api',
    profiles,
    activeProfileId: profiles.find(p => p.id === saved.activeProfileId)?.id ?? profiles[0]?.id ?? '',
    webBookmarks: defaults.webBookmarks,
    activeWebSiteId: defaults.webBookmarks.find(b => b.id === saved.activeWebSiteId)?.id ?? defaults.activeWebSiteId
  }
}

function completionBase(profile: Profile): string {
  return profile.baseUrl.replace(/\/chat\/completions$/i, '')
}

function geminiModel(profile: Profile): string {
  return profile.baseUrl + '/v1beta/models/' + encodeURIComponent(profile.model)
}

async function readStream(response: Response, gemini: boolean, delta: (text: string) => void): Promise<void> {
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new ChatError('请求失败，HTTP ' + response.status + '，请检查密钥、模型和渠道地址')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  let received = false
  function consume(line: string): boolean {
    if (!line.startsWith('data:')) return false
    const data = line.slice(5).trim()
    if (!data) return false
    if (data === '[DONE]') return true
    const packet = JSON.parse(data)
    if (packet.error) throw new ChatError('渠道返回错误，请检查密钥、模型和额度')
    const parts = gemini
      ? packet.candidates?.[0]?.content?.parts ?? []
      : [{ text: packet.choices?.[0]?.delta?.content }]
    for (const part of parts) {
      if (typeof part.text === 'string' && part.text) {
        received = true
        delta(part.text)
      }
    }
    return false
  }
  try {
    while (true) {
      const { done, value } = await reader.read()
      pending += decoder.decode(value, { stream: !done })
      const lines = pending.split(/\r\n|[\r\n]/)
      pending = done ? '' : lines.pop()!
      for (const line of lines) if (consume(line)) return
      if (done) break
    }
    if (!received) throw new ChatError('未收到回复，请检查模型与流式接口设置')
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export class ChatService {
  private config = loadConfig()
  private secrets = new Map(Object.entries(readJson<Record<string, string>>(secretsFile, {})))
  private requests = new Map<string, AbortController>()
  private probes = new Set<AbortController>()
  private disposed = false

  constructor(
    private publish: (state: ChatStateSnapshot) => void,
    private emit: (event: ChatStreamEvent) => void
  ) {}

  getState(): ChatStateSnapshot {
    return {
      ...this.config,
      profiles: this.config.profiles.map(p => ({ ...p, hasKey: this.secrets.has(p.id) })),
      encryptionAvailable: safeStorage.isEncryptionAvailable()
    }
  }

  private changed(): ChatStateSnapshot {
    const state = this.getState()
    this.publish(state)
    return state
  }

  private save(patch: Partial<Config>): ChatStateSnapshot {
    const next = { ...this.config, ...patch }
    writeJson(configFile, next)
    this.config = next
    return this.changed()
  }

  private profile(id: string): Profile {
    const profile = this.config.profiles.find(p => p.id === id)
    if (!profile) throw new ChatError('未找到指定渠道')
    return profile
  }

  setMode(mode: ChatMode): ChatStateSnapshot {
    if (!['api', 'desktop', 'web'].includes(mode)) throw new ChatError('无效的对话模式')
    return this.save({ mode })
  }

  setActiveProfile(id: string): ChatStateSnapshot {
    return this.save({ activeProfileId: this.profile(id).id })
  }

  setActiveWeb(id: string): ChatStateSnapshot {
    if (!this.config.webBookmarks.some(b => b.id === id)) throw new ChatError('未找到指定书签')
    return this.save({ activeWebSiteId: id })
  }

  saveProfile(input: ChatProfileInput): ChatStateSnapshot {
    const profile = cleanProfile(input)
    const previous = this.config.profiles.find(p => p.id === profile.id)
    // 先删除密钥，再提交新地址。两次写入之间异常退出也不会将旧密钥发送到新地址。
    if (previous?.baseUrl !== profile.baseUrl) this.writeSecret(profile.id)
    const profiles = previous
      ? this.config.profiles.map(p => p.id === profile.id ? profile : p)
      : [...this.config.profiles, profile]
    return this.save({ profiles, activeProfileId: profile.id })
  }

  deleteProfile(id: string): ChatStateSnapshot {
    this.profile(id)
    this.writeSecret(id)
    const profiles = this.config.profiles.filter(p => p.id !== id)
    const activeProfileId = this.config.activeProfileId === id ? profiles[0]?.id ?? '' : this.config.activeProfileId
    return this.save({ profiles, activeProfileId })
  }

  private writeSecret(id: string, encrypted?: string): void {
    if (!encrypted && !this.secrets.has(id)) return
    const next = new Map(this.secrets)
    if (encrypted) next.set(id, encrypted)
    else next.delete(id)
    writeJson(secretsFile, Object.fromEntries(next))
    this.secrets = next
  }

  setKey(id: string, apiKey: string) {
    try {
      this.profile(id)
      if (!safeStorage.isEncryptionAvailable()) throw new ChatError(encryptionError)
      if (typeof apiKey !== 'string' || !/^[!-~]+$/.test(apiKey.trim())) throw new ChatError('请输入有效 API Key')
      this.writeSecret(id, safeStorage.encryptString(apiKey.trim()).toString('base64'))
      return { ok: true, state: this.changed() }
    } catch (err) {
      return { ok: false, state: this.getState(), error: err instanceof ChatError ? err.message : '无法加密保存密钥' }
    }
  }

  clearKey(id: string): ChatStateSnapshot {
    this.writeSecret(this.profile(id).id)
    return this.changed()
  }

  private headers(profile: Profile): Record<string, string> {
    const url = safeUrl(profile.baseUrl, true)
    const encrypted = this.secrets.get(profile.id)
    if (!encrypted) {
      if (url.protocol === 'http:') return {}
      throw new ChatError('请为当前渠道绑定 API Key')
    }
    if (!safeStorage.isEncryptionAvailable()) throw new ChatError(encryptionError)
    const key = safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
    return profile.provider === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: 'Bearer ' + key }
  }

  async testConnection(id: string) {
    const controller = new AbortController()
    this.probes.add(controller)
    const timeout = setTimeout(() => controller.abort(), 8000)
    try {
      if (this.disposed) throw new ChatError('对话服务已停止')
      const profile = this.profile(id)
      const gemini = profile.provider === 'gemini'
      const headers = this.headers(profile)
      const options = { headers, redirect: 'error' as const, signal: controller.signal }
      let response = await fetch(gemini ? geminiModel(profile) : completionBase(profile) + '/models', options)
      await response.body?.cancel()
      if (!gemini && [404, 405, 501].includes(response.status)) {
        response = await fetch(completionBase(profile) + '/chat/completions', {
          ...options, method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: profile.model, messages: [{ role: 'user', content: 'Hi' }], max_tokens: 1 })
        })
        await response.body?.cancel()
      }
      if (!response.ok) throw new ChatError('连接失败，HTTP ' + response.status + '，请检查密钥和渠道设置')
      return { ok: true, message: '连接成功' }
    } catch (err) {
      const error = err instanceof ChatError ? err.message : controller.signal.aborted ? '连接超时或已取消' : '连接失败，请检查网络和渠道设置'
      return { ok: false, error }
    } finally {
      clearTimeout(timeout)
      this.probes.delete(controller)
    }
  }

  send(request: ChatSendRequest) {
    const id = request?.requestId
    if (this.disposed) return { ok: false, error: '对话服务已停止' }
    if (typeof id !== 'string' || !id.trim() || this.requests.has(id)) return { ok: false, error: '无效或重复的请求编号' }
    try {
      const profile = this.profile(request.profileId)
      if (!Array.isArray(request.messages) || !request.messages.length ||
        request.messages.some(m => !['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string')) {
        throw new ChatError('无效的对话消息')
      }
      const messages = request.messages.map(({ role, content }) => ({ role, content }))
      const gemini = profile.provider === 'gemini'
      const url = gemini ? geminiModel(profile) + ':streamGenerateContent?alt=sse' : completionBase(profile) + '/chat/completions'
      const system = profile.systemPrompt
      const body = gemini ? {
        contents: messages.map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.content }] })),
        systemInstruction: system ? { parts: [{ text: system }] } : undefined
      } : {
        model: profile.model, stream: true,
        messages: system ? [{ role: 'system', content: system }, ...messages] : messages
      }
      const headers = { ...this.headers(profile), 'Content-Type': 'application/json' }
      const controller = new AbortController()
      this.requests.set(id, controller)
      void this.stream(id, controller, url, headers, JSON.stringify(body), gemini)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof ChatError ? err.message : '请求准备失败，请检查渠道并重新绑定密钥' }
    }
  }

  private async stream(id: string, controller: AbortController, url: string, headers: Record<string, string>, body: string, gemini: boolean) {
    const signal = controller.signal
    let result: ChatStreamEvent = { type: 'done', requestId: id }
    try {
      const response = await fetch(url, { method: 'POST', headers, body, signal, redirect: 'error' })
      await readStream(response, gemini, text => {
        if (!signal.aborted) this.emit({ type: 'delta', requestId: id, text })
      })
    } catch (err) {
      const message = err instanceof ChatError ? err.message : '对话中断，请检查网络和流式接口设置'
      result = { type: 'error', requestId: id, message }
    }
    // 取消时已同步发出终止事件，同编号的新请求不受旧请求影响。
    if (this.requests.get(id) === controller) {
      this.requests.delete(id)
      this.emit(result)
    }
  }

  cancel(requestId: string) {
    const controller = this.requests.get(requestId)
    if (!controller) return { ok: false }
    this.requests.delete(requestId)
    controller.abort()
    this.emit({ type: 'cancelled', requestId })
    return { ok: true }
  }

  async openExternal(url: string) {
    try {
      await shell.openExternal(safeUrl(url).href)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof ChatError ? err.message : '无法打开网页' }
    }
  }

  dispose(): void {
    this.disposed = true
    for (const controller of this.requests.values()) controller.abort()
    this.requests.clear()
    for (const controller of this.probes) controller.abort()
    this.probes.clear()
  }
}
