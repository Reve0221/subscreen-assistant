import { cpus, freemem, totalmem } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { MetricsSnapshot } from '../../shared/contracts'

const run = promisify(execFile)
const gib = 1024 ** 3
const networkScript = [
  '$ErrorActionPreference = "Stop"',
  '$rx = $tx = 0L',
  'foreach ($nic in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {',
  'if ($nic.OperationalStatus -eq "Up" -and $nic.NetworkInterfaceType -notin "Loopback","Tunnel") {',
  '$stats = $nic.GetIPStatistics()',
  '$rx += $stats.BytesReceived',
  '$tx += $stats.BytesSent',
  '}}',
  'Write-Output "$rx $tx"'
].join('\n')

function cpuTimes() {
  let idle = 0
  let total = 0
  for (const { times: t } of cpus()) {
    idle += t.idle
    total += t.user + t.nice + t.sys + t.irq + t.idle
  }
  return { idle, total }
}

export class MetricsService {
  private last = cpuTimes()
  private previous?: { down: number; up: number; time: number }
  private net = { netDownMbps: 0, netUpMbps: 0 }
  private gpu: Pick<MetricsSnapshot, 'gpuPercent' | 'gpuTempC'> = { gpuPercent: null, gpuTempC: null }
  private gpuMissing = false
  private timer?: NodeJS.Timeout
  private probes?: NodeJS.Timeout
  private abort = new AbortController()
  private latest = this.sample()

  constructor(private publish: (data: MetricsSnapshot) => void) {}

  getLatest(): MetricsSnapshot { return this.latest }

  start(): void {
    this.probe()
    this.probes = setInterval(() => this.probe(), 3000)
    this.timer = setInterval(() => {
      this.latest = this.sample()
      this.publish(this.latest)
    }, 1500)
  }

  stop(): void {
    clearInterval(this.timer)
    clearInterval(this.probes)
    this.abort.abort()
  }

  private sample(): MetricsSnapshot {
    const now = cpuTimes()
    const ticks = now.total - this.last.total
    const busy = ticks ? 1 - (now.idle - this.last.idle) / ticks : 0
    this.last = now
    const total = totalmem()
    const used = total - freemem()
    return {
      timestamp: Date.now(), cpuPercent: Math.max(0, Math.min(100, busy * 100)), cpuTempC: null,
      memUsedGb: used / gib, memTotalGb: total / gib, memPercent: used * 100 / total,
      ...this.net, ...this.gpu
    }
  }

  private probe(): void {
    const options = { windowsHide: true, timeout: 2600, signal: this.abort.signal }
    if (process.platform === 'win32') {
      void run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', networkScript], options)
        .then(({ stdout }) => {
          const [down, up] = stdout.trim().split(/\s+/).map(Number)
          if (![down, up].every(Number.isFinite)) throw new Error()
          const time = performance.now()
          const prev = this.previous
          if (prev) {
            const rate = 8 / (time - prev.time) / 1000
            this.net = {
              netDownMbps: Math.max(0, down - prev.down) * rate,
              netUpMbps: Math.max(0, up - prev.up) * rate
            }
          }
          this.previous = { down, up, time }
        }).catch(() => {
          this.previous = undefined
          this.net = { netDownMbps: 0, netUpMbps: 0 }
        })
    }
    if (!this.gpuMissing) {
      void run('nvidia-smi', ['--query-gpu=utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], options)
        .then(({ stdout }) => {
          const [usage, temp] = stdout.trim().split(/\r?\n/)[0].split(',').map(Number.parseFloat)
          this.gpu = {
            gpuPercent: Number.isFinite(usage) ? usage : null, gpuTempC: Number.isFinite(temp) ? temp : null
          }
        }).catch(error => {
          this.gpuMissing = error?.code === 'ENOENT'
          this.gpu = { gpuPercent: null, gpuTempC: null }
        })
    }
  }
}
