// Chromium sem tela do Playwright, comandado por CDP, com gestos de toque de verdade.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const sleep = ms => new Promise(r => setTimeout(r, ms))

function acharNavegador() {
  const raiz = path.join(os.homedir(), '.cache/ms-playwright')
  const pasta = fs.readdirSync(raiz).filter(n => n.startsWith('chromium_headless_shell-')).sort().at(-1)
  return path.join(raiz, pasta, 'chrome-headless-shell-linux64/chrome-headless-shell')
}

export async function abrirNavegador() {
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'celular-cdp-'))
  const proc = spawn(acharNavegador(), ['--remote-debugging-port=0', '--user-data-dir=' + perfil,
    '--no-first-run', '--hide-scrollbars', '--font-render-hinting=none', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const url = await new Promise((ok, falha) => {
    let saida = ''
    proc.stderr.on('data', d => {
      saida += d
      const m = saida.match(/DevTools listening on (ws:\S+)/)
      if (m) ok(m[1])
    })
    proc.on('exit', () => falha(new Error('navegador não abriu: ' + saida)))
  })
  const ws = new WebSocket(url)
  await new Promise((ok, falha) => ((ws.onopen = ok), (ws.onerror = falha)))
  let id = 0
  const esperas = new Map()
  const ouvintes = []
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id) {
      const espera = esperas.get(m.id)
      esperas.delete(m.id)
      m.error ? espera.falha(new Error(m.error.message)) : espera.ok(m.result)
    } else ouvintes.forEach(fn => fn(m))
  }
  const enviar = (method, params, sessionId) => new Promise((ok, falha) => {
    esperas.set(++id, { ok, falha })
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })
  return {
    async pagina({ largura, altura, escala = 3, toque = true }) {
      const { browserContextId } = await enviar('Target.createBrowserContext')
      const { targetId } = await enviar('Target.createTarget', { url: 'about:blank', browserContextId })
      const { sessionId } = await enviar('Target.attachToTarget', { targetId, flatten: true })
      const c = (method, params) => enviar(method, params, sessionId)
      const p = { c, erros: [], bytes: 0 }
      ouvintes.push(m => {
        if (m.sessionId !== sessionId) return
        if (m.method === 'Runtime.exceptionThrown') p.erros.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
        if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && m.params.entry.source !== 'network') p.erros.push(m.params.entry.text)
        if (m.method === 'Network.loadingFinished') p.bytes += m.params.encodedDataLength
      })
      for (const d of ['Page', 'Runtime', 'Log', 'Network']) await c(d + '.enable')
      p.tamanho = async (w, h) => {
        await c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: escala, mobile: toque })
        if (toque) await c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
      }
      await p.tamanho(largura, altura)
      p.ir = async destino => {
        await c('Page.navigate', { url: destino })
        await sleep(150)
      }
      p.js = async expressao => {
        const r = await c('Runtime.evaluate', { expression: expressao, returnByValue: true, awaitPromise: true })
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
        return r.result.value
      }
      p.esperar = async (expressao, ms = 7000) => {
        const fim = Date.now() + ms
        while (Date.now() < fim) {
          const v = await p.js(expressao).catch(() => null)
          if (v) return v
          await sleep(80)
        }
        throw new Error('não aconteceu: ' + expressao)
      }
      const toquei = (type, pontos) => c('Input.dispatchTouchEvent', { type, touchPoints: pontos.map(([x, y], i) => ({ x, y, id: i })) })
      p.tocar = async (x, y) => {
        await toquei('touchStart', [[x, y]])
        await sleep(30)
        await toquei('touchEnd', [])
        await sleep(60)
      }
      /** dedos: [[de], [para]] para cada um. `parar` segura antes de soltar (sem inércia). */
      p.gesto = async (dedos, { passos = 12, parar = true, pausa = 8 } = {}) => {
        const em = t => dedos.map(([a, b]) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
        await toquei('touchStart', em(0))
        for (let i = 1; i <= passos; i++) {
          await toquei('touchMove', em(i / passos))
          await sleep(pausa)
        }
        if (parar) await sleep(120)
        if (parar) await toquei('touchMove', em(1.0001))
        await toquei('touchEnd', [])
        await sleep(80)
      }
      p.foto = async arquivo => {
        const { data } = await c('Page.captureScreenshot', { format: 'png' })
        fs.writeFileSync(arquivo, Buffer.from(data, 'base64'))
      }
      return p
    },
    async fechar() {
      const saiu = new Promise(r => proc.on('exit', r))
      proc.kill()
      await saiu
      fs.rmSync(perfil, { recursive: true, force: true })
    },
  }
}
