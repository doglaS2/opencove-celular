// Peças reais juntas: OpenCove de teste (já no ar, 47904), servidor.py (47914), testes/frente.py (47924)
// e a página inteira de web/. O segundo cliente (PC) fala o /pty direto com o OpenCove.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { abrirNavegador, sleep } from '../canvas/cdp.mjs'

export const S = path.join(process.env.XDG_CACHE_HOME ?? path.join(process.env.HOME, '.cache'), 'opencove-celular')
const lib = await import(S + '/mundo-T/lib.mjs')
export { sleep, lib }
export const CAP = S + '/capturas/completo'
export const RAIZ = path.resolve(import.meta.dirname, '../..')
export const AUX = 47914, FRENTE = 47924, BASE = `http://127.0.0.1:${FRENTE}`
fs.mkdirSync(S + '/tmp-T', { recursive: true })
export const TMP = fs.mkdtempSync(S + '/tmp-T/r-')
export const ESTADO = TMP + '/estado'

export const ok = r => { if (!r.ok) throw new Error(JSON.stringify(r.error ?? r)); return r.value }
export let cookie, pc, nav, servidor, frente
export const inv = (kind, id, payload) => lib.invoke(cookie, kind, id, payload).then(ok)
export const foto = sessionId => inv('query', 'session.presentationSnapshot', { sessionId })
export const tam = async s => { const f = await foto(s); return f.cols + 'x' + f.rows }
export const controlador = async s => (await inv('query', 'session.list', null)).sessions.find(x => x.sessionId === s)?.controller?.kind ?? null

export async function ate(fn, nome, ms = 8000) {
  const fim = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > fim) throw new Error('não aconteceu em ' + ms + ' ms: ' + nome)
    await sleep(60)
  }
}

export async function subirAux() {
  servidor = spawn('/usr/bin/python3', [RAIZ + '/servidor.py', '--porta', String(AUX), '--opencove', lib.BASE, '--estado-dir', ESTADO], { stdio: ['ignore', 'pipe', 'pipe'] })
  servidor.saida = ''
  servidor.stdout.on('data', d => (servidor.saida += d))
  servidor.stderr.on('data', d => (servidor.saida += d))
  await ate(async () => (await fetch(`http://127.0.0.1:${AUX}/celular/`).catch(() => null))?.ok, 'auxiliar no ar')
  return servidor
}
export async function pararAux(sinal = 'SIGTERM') {
  if (!servidor || servidor.exitCode !== null || servidor.signalCode) return
  const fim = new Promise(r => servidor.on('exit', r))
  servidor.kill(sinal)
  await fim
}

export async function subir() {
  cookie = (await lib.login()).cookie
  pc = await lib.pty(cookie, 'desktop').ready
  await subirAux()
  frente = spawn('/usr/bin/python3', [RAIZ + '/testes/frente.py', '--porta', String(FRENTE), '--opencove', '127.0.0.1:47904', '--auxiliar', '127.0.0.1:' + AUX], { stdio: 'ignore' })
  await ate(async () => (await fetch(BASE + '/celular/').catch(() => null))?.ok, 'frente no ar')
  process.env.TMPDIR = TMP
  nav = await abrirNavegador()
  fs.mkdirSync(CAP, { recursive: true })
}
export async function descer() {
  await nav?.fechar().catch(() => {})
  frente?.kill('SIGCONT'); frente?.kill()
  await pararAux()
  pc?.ws.close()
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

/* ---------- PC ---------- */
export const digitarPc = (s, data) => pc.send({ type: 'write', sessionId: s, data })
export async function resizePc(s, cols, rows) {
  pc.send({ type: 'request_control', sessionId: s })
  pc.send({ type: 'resize', sessionId: s, cols, rows, reason: 'frame_commit' })
  await ate(async () => (await tam(s)) === `${cols}x${rows}`, `PC em ${cols}x${rows}`)
}
export async function projetos() { return (await inv('query', 'project.list', null)).projects }
// Terminal que aparece na lista (node.create), com o PC anexado em 120x40.
export async function novoTerminal(titulo = 'terminal-1', projectId) {
  projectId ??= (await projetos())[0].id
  const r = await inv('command', 'node.create', { kind: 'terminal', projectId, title: titulo })
  const s = r.node.sessionId
  pc.send({ type: 'attach', sessionId: s, role: 'controller' })
  await resizePc(s, 120, 40)
  digitarPc(s, "PS1='$ '; clear\r")
  await sleep(200)
  return { sessao: s, no: r.node.id, projectId }
}
export async function matar(t) {
  await lib.invoke(cookie, 'command', 'session.kill', { sessionId: t.sessao })
  await lib.invoke(cookie, 'command', 'node.delete', { nodeId: t.no })
}

/* ---------- celular ---------- */
const ESPIAO = `(() => {
  window.__env = []; window.__rec = []; window.__socks = [];
  const W = WebSocket
  window.WebSocket = class extends W {
    constructor(...a) { super(...a); window.__socks.push(this)
      this.addEventListener('message', e => window.__rec.push({ t: performance.now(), m: e.data.length > 4000 ? e.data.slice(0, 200) : e.data, n: e.data.length }))
      this.addEventListener('close', e => window.__rec.push({ t: performance.now(), m: '{"type":"fechou","code":' + e.code + '}' })) }
    send(d) { window.__env.push(JSON.parse(d)); super.send(d) }
  }
})()`

export async function celular({ largura = 430, altura = 932, semLogin = false, escala = 3, espiao = true } = {}) {
  const p = await nav.pagina({ largura, altura, escala })
  if (espiao) await p.c('Page.addScriptToEvaluateOnNewDocument', { source: ESPIAO })
  if (!semLogin) {
    const [nome, valor] = cookie.split(/=(.*)/s)
    await p.c('Network.setCookie', { name: nome, value: valor, url: BASE })
  }
  p.centro = expr => p.js(`(() => { const e = ${expr}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height } })()`)
  p.tocarEm = async expr => {
    const c = await p.centro(expr)
    if (!c || !c.w) throw new Error('não achei na tela: ' + expr)
    await p.tocar(c.x, c.y)
  }
  p.sel = s => p.tocarEm(`document.querySelector(${JSON.stringify(s)})`)
  p.tecla = t => p.tocarEm(`[...document.querySelectorAll('.tecla, .enviar')].find(b => b.textContent === ${JSON.stringify(t)} && b.offsetParent)`)
  p.arrastar = (x, y, dy, dx = 0, o) => p.gesto([[[x, y], [x + dx, y + dy]]], o)
  p.escrever = texto => p.c('Input.insertText', { text: texto })
  p.enviarTexto = async texto => { await p.sel('.digitar textarea'); await p.escrever(texto); await p.sel('.digitar .enviar') }
  p.tela = () => p.js(`[...document.querySelectorAll('.xterm-rows > div')].map(d => d.textContent.replaceAll('\\u00a0', ' ').replaceAll('\\ufe0e', '')).join('\\n')`)
  p.temTexto = (t, ms) => ate(async () => (await p.tela()).includes(t), 'na tela do celular: ' + t, ms)
  p.visivel = async () => (await p.tela())
  p.enviadas = tipo => p.js(`window.__env.filter(m => m.type === ${JSON.stringify(tipo)})`)
  p.limpar = () => p.js('window.__env.length = 0')
  p.esconder = sim => p.js(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${sim} }); document.dispatchEvent(new Event('visibilitychange'))`)
  p.faixa = () => p.js(`document.querySelector('.term-aviso')?.hidden === false ? document.querySelector('.term-aviso span').textContent : ''`)
  p.veu = () => p.js(`document.querySelector('.term-veu')?.hidden === false ? document.querySelector('.term-veu').textContent : ''`)
  p.fecharPagina = () => p.c('Page.close')
  p.entrar = async () => {
    await p.ir(BASE + '/celular/')
    await p.esperar(`document.querySelectorAll('.janela').length > 0`, 10000)
  }
  // Abre a página já dentro do terminal (como quem volta à página).
  p.abrirTerminal = async t => {
    await p.ir(BASE + '/celular/')
    await p.esperar(`document.readyState === 'complete'`)
    await p.js(`localStorage.setItem('celular:aviso-estreita','true'); localStorage.setItem('celular:projeto', JSON.stringify(${JSON.stringify(t.projectId)})); localStorage.setItem('celular:terminal', JSON.stringify(${JSON.stringify({ sessao: t.sessao, projetoId: t.projectId })}))`)
    await p.c('Page.reload')
    await sleep(200)
    await p.esperar(`document.querySelector('.term') && !document.querySelector('.term').hidden`, 10000)
  }
  // Tamanho pedido pelo último resize desta página já valendo no OpenCove.
  p.ajustado = (s, ms) => ate(async () => {
    const r = (await p.enviadas('resize')).filter(m => m.sessionId === s).at(-1)
    return r && (await tam(s)) === `${r.cols}x${r.rows}` && `${r.cols}x${r.rows}`
  }, 'ajustado ao celular', ms)
  return p
}

/* ---------- roteiro ---------- */
export async function rodar(testes, filtro = process.argv[2] ?? '') {
  let falhas = 0
  try {
    await subir()
    for (const [nome, fn] of testes.filter(t => t[0].includes(filtro))) {
      const t = Date.now()
      try {
        const nota = await fn()
        console.log(`ok    ${nome} (${((Date.now() - t) / 1000).toFixed(1)}s)${nota ? '  ' + nota : ''}`)
      } catch (e) {
        falhas++
        console.log(`FALHA ${nome} (${((Date.now() - t) / 1000).toFixed(1)}s)\n      ${String(e.message).split('\n').slice(0, 5).join('\n      ')}`)
      }
    }
  } finally {
    await descer()
  }
  console.log(falhas ? falhas + ' falha(s)' : 'tudo passou')
  process.exit(falhas ? 1 : 0)
}
