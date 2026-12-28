// Chromium sem tela pelo protocolo CDP, com toque de verdade.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'

const CHROME = os.homedir() + '/.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'
export const dormir = ms => new Promise(r => setTimeout(r, ms))

export async function abrirNavegador(perfil) {
  const processo = spawn(CHROME, ['--headless', '--remote-debugging-port=0', '--user-data-dir=' + perfil, '--no-first-run', 'about:blank'])
  const endereco = await new Promise((pronto, falha) => {
    let saida = ''
    processo.stderr.on('data', d => { saida += d; const m = saida.match(/ws:\/\/\S+/); if (m) pronto(m[0]) })
    processo.on('exit', () => falha(new Error('o navegador não abriu')))
  })
  const ws = new WebSocket(endereco)
  await new Promise(r => { ws.onopen = r })
  let n = 0
  const esperas = new Map()
  const erros = []
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id) { esperas.get(m.id)(m); esperas.delete(m.id) }
    else if (m.method === 'Runtime.exceptionThrown') erros.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
  }
  const cru = (method, params = {}, sessionId) => new Promise((pronto, falha) => {
    esperas.set(++n, m => (m.error ? falha(new Error(method + ': ' + m.error.message)) : pronto(m.result)))
    ws.send(JSON.stringify({ id: n, method, params, sessionId }))
  })
  const { targetId } = await cru('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cru('Target.attachToTarget', { targetId, flatten: true })
  const cdp = (m, p) => cru(m, p, sessionId)
  for (const d of ['Page', 'Runtime', 'Network']) await cdp(d + '.enable')
  const nav = { cdp, erros }

  nav.tamanho = (width, height) => cdp('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 3, mobile: true,
    screenOrientation: width > height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 },
  })
  nav.avaliar = async expressao => {
    const r = await cdp('Runtime.evaluate', { expression: expressao, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  nav.ate = async (expressao, ms = 6000, nome = expressao) => {
    const fim = Date.now() + ms
    for (;;) {
      const v = await nav.avaliar(expressao).catch(() => false)
      if (v) return v
      if (Date.now() > fim) throw new Error('não aconteceu: ' + nome)
      await dormir(50)
    }
  }
  const tocarEm = (type, pontos) => cdp('Input.dispatchTouchEvent', { type, touchPoints: pontos })
  nav.centro = async seletor => nav.avaliar(`(() => { const no = ${seletor.startsWith('(') ? seletor : `document.querySelector(${JSON.stringify(seletor)})`}
    const r = no.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null })()`)
  nav.tocarPonto = async ({ x, y }, segurar = 30) => {
    await tocarEm('touchStart', [{ x, y }])
    await dormir(segurar)
    await tocarEm('touchEnd', [])
    await dormir(30)
  }
  nav.tocar = async (seletor, segurar) => {
    const p = await nav.centro(seletor)
    if (!p) throw new Error('invisível: ' + seletor)
    await nav.tocarPonto(p, segurar)
  }
  nav.tecla = rotulo => nav.tocar(`([...document.querySelectorAll('.digitar button')].find(b => b.textContent === ${JSON.stringify(rotulo)} && b.offsetParent))`)
  nav.arrastar = async (x, y, dy, passos = 10, dx = 0) => {
    await tocarEm('touchStart', [{ x, y }])
    for (let i = 1; i <= passos; i++) { await tocarEm('touchMove', [{ x: x + (dx * i) / passos, y: y + (dy * i) / passos }]); await dormir(16) }
    await dormir(150) // parado antes de soltar: sem inércia
    await tocarEm('touchEnd', [])
    await dormir(100)
  }
  nav.escrever = texto => cdp('Input.insertText', { text: texto })
  nav.captura = async arquivo => {
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(arquivo, Buffer.from(data, 'base64'))
  }
  nav.fechar = () => { ws.close(); processo.kill() }
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
  return nav
}
