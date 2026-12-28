// Base da página: chamadas ao PC, estado, login, armazenamento, medida da vista e identidade do OpenCove.

export function irParaLogin() {
  if (saindo) return
  saindo = true
  location.assign('/auth/login?redirectPath=' + encodeURIComponent('/celular/'))
}
let saindo = false

function erro(code, causa) {
  return Object.assign(new Error(code, { cause: causa }), { code })
}

async function pedir(url, opcoes) {
  let resposta
  try {
    resposta = await fetch(url, { ...opcoes, signal: AbortSignal.timeout(10000) })
  } catch (causa) {
    throw erro('rede', causa)
  }
  if (resposta.status === 401) {
    irParaLogin()
    throw erro('login')
  }
  let corpo
  try {
    corpo = await resposta.json()
  } catch (causa) {
    throw erro('opencove', causa)
  }
  return { resposta, corpo }
}

/** invocar('query', 'session.presentationSnapshot', { sessionId }) devolve o `value`. */
export async function invocar(tipo, id, dados) {
  const { corpo } = await pedir('/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: tipo, id, payload: dados ?? null }),
  })
  if (!corpo?.ok) throw erro(corpo?.error?.code || 'opencove')
  return corpo.value
}

/* ---------- estado (a cada 5 s, só com a página visível) ---------- */

const ouvintesEstado = new Set()
const ouvintesFalha = new Set()
let ultimo = null
let falha = null
let relogio = 0
let buscando = false

async function buscarEstado() {
  clearTimeout(relogio)
  if (buscando || saindo || document.hidden || !ouvintesEstado.size) return
  buscando = true
  try {
    const { resposta, corpo } = await pedir('/celular/estado')
    if (!resposta.ok || !Array.isArray(corpo?.projetos)) throw erro('opencove')
    ultimo = corpo
    falha = null
    for (const fn of ouvintesEstado) chamar(fn, ultimo)
  } catch (e) {
    falha = e.code || 'opencove'
  }
  for (const fn of ouvintesFalha) chamar(fn, falha)
  buscando = false
  clearTimeout(relogio)
  if (!saindo) relogio = setTimeout(buscarEstado, 5000)
}

function chamar(fn, valor) {
  try {
    fn(valor)
  } catch (e) {
    console.error(e)
  }
}

export function aoMudarEstado(fn) {
  ouvintesEstado.add(fn)
  if (ultimo) chamar(fn, ultimo)
  buscarEstado()
  return () => ouvintesEstado.delete(fn)
}

/** fn(null | 'rede' | 'opencove' | 'login') depois de cada tentativa de ler o estado. */
export function aoFalhar(fn) {
  ouvintesFalha.add(fn)
  return () => ouvintesFalha.delete(fn)
}

document.addEventListener('visibilitychange', buscarEstado)
window.addEventListener('pageshow', () => {
  saindo = false
  buscarEstado()
})
window.addEventListener('online', buscarEstado)

/* ---------- guardar no celular ---------- */

export function guardar(chave, valor) {
  try {
    if (valor == null) localStorage.removeItem('celular:' + chave)
    else localStorage.setItem('celular:' + chave, JSON.stringify(valor))
  } catch {
    // Sem espaço ou em aba privada: a página funciona, só não lembra.
  }
}

export function ler(chave) {
  try {
    return JSON.parse(localStorage.getItem('celular:' + chave))
  } catch {
    return null
  }
}

/* ---------- vista (o teclado do iPhone só encolhe o visualViewport) ---------- */

// Maior altura vista em cada orientação (vem da largura, que o teclado não muda).
const alturaMaior = {}

export function medirVista() {
  const vv = window.visualViewport
  const topo = vv ? vv.offsetTop : 0
  const altura = vv ? vv.height : window.innerHeight
  const lado = window.innerWidth > 600 ? 'deitado' : 'retrato'
  const digitando = !!document.activeElement?.matches('textarea, input')
  if (!digitando || !alturaMaior[lado]) alturaMaior[lado] = altura
  else alturaMaior[lado] = Math.max(alturaMaior[lado], altura)
  return { topo, altura, teclado: digitando && alturaMaior[lado] - altura > 150 }
}

const ouvintesVista = new Set()
let quadroVista = 0

function avisarVista() {
  cancelAnimationFrame(quadroVista)
  quadroVista = requestAnimationFrame(() => {
    const vista = medirVista()
    for (const fn of ouvintesVista) chamar(fn, vista)
  })
}

window.visualViewport?.addEventListener('resize', avisarVista)
window.visualViewport?.addEventListener('scroll', avisarVista)
for (const nome of ['resize', 'pageshow', 'focusin', 'focusout']) window.addEventListener(nome, avisarVista)
document.addEventListener('visibilitychange', avisarVista)

export function aoMudarVista(fn) {
  ouvintesVista.add(fn)
  return () => ouvintesVista.delete(fn)
}

/* ---------- identidade do OpenCove ---------- */

// Mesma conta de shell/utils/projectAccent.ts (OpenCove, MIT).
const ACENTOS = ['blue', 'purple', 'green', 'orange']

export function corProjeto(id) {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0
  return ACENTOS[hash % ACENTOS.length]
}

/*
 * Ícones 9×9 de components/ui/pixelGlyphs.ts do OpenCove.
 * MIT License, Copyright (c) OpenCove contributors. O aviso de licença acompanha a cópia.
 */
const GLIFOS = {
  ai: '....#.... ....#.... ...###... ..#####.. ######### ..#####.. ...###... ....#.... ....#....',
  terminal: '......... ##....... .##...... ..##..... .##...... ##....... ......... ....##### .........',
  task: '######### #.......# #......## #.....#.# ##...#..# #.#.#...# #..#....# #.......# #########',
  note: '######### #.......# #.#####.# #.......# #.####..# #.......# #....#### #....#.#. ######...',
  document: '######... #....##.. #....#.#. #....#### #.##....# #.......# #.####..# #.......# #########',
  website: '..#####.. .#..#..#. #..#.#..# ######### #.#...#.# ######### #..#.#..# .#..#..#. ..#####..',
  image: '......... ######### #.......# #.....#.# #.......# #..#....# #.###.#.# ######### .........',
  folder: '......... ####..... #..#####. #.......# ######### #.......# #.......# ######### .........',
  database: '..#####.. .#.....#. .#######. .#.....#. .#######. .#.....#. .#######. .#.....#. ..#####..',
  code: '......... ...#.#... ..#...#.. .#.....#. #.......# .#.....#. ..#...#.. ...#.#... .........',
  package: '..#####.. .#..#..#. ######### #...#...# #...#...# #...#...# #...#...# ######### .........',
  bot: '....#.... ....#.... .#######. .#.....#. ##.#.#.## .#.....#. .#.###.#. .#######. .........',
  briefcase: '......... ...###... ...#.#... ######### #.......# ####.#### #.......# ######### .........',
  book: '......... .##...##. #..#.#..# #...#...# #...#...# #...#...# #...#...# .###.###. .........',
}

const SVG = 'http://www.w3.org/2000/svg'

export function glifo(nome) {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 9 9')
  svg.setAttribute('class', 'glifo')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('shape-rendering', 'crispEdges')
  let traco = ''
  ;(GLIFOS[nome] || GLIFOS.folder).split(' ').forEach((linha, y) => {
    for (const m of linha.matchAll(/#+/g)) traco += `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`
  })
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', traco)
  path.setAttribute('fill', 'currentColor')
  svg.append(path)
  return svg
}

const ICONE_GLIFO = { globe: 'website', 'book-open': 'book' }

export function iconeProjeto(icone) {
  return glifo(ICONE_GLIFO[icone] || icone || 'folder')
}

/* ---------- terminal ---------- */

export const fontePronta = Promise.all(
  ['400', '700'].map(peso => document.fonts.load(`${peso} 13px Caskaydia`, 'Wm─⏺⎿✻✔')),
).catch(e => console.error(e))

// Tema vidro:noite (cores do terminal).
export const TEMA_XTERM = Object.freeze({
  background: '#11121c',
  foreground: '#c0caf5',
  cursor: '#7aa2f7',
  cursorAccent: '#11121c',
  selectionBackground: 'rgba(122, 162, 247, 0.28)',
  black: '#363b54',
  red: '#f7768e',
  green: '#9ece6a',
  yellow: '#e0af68',
  blue: '#7aa2f7',
  magenta: '#bb9af7',
  cyan: '#7dcfff',
  white: '#a9b1d6',
  brightBlack: '#737aa2',
  brightRed: '#ff899d',
  brightGreen: '#9fe044',
  brightYellow: '#faba4a',
  brightBlue: '#8db0ff',
  brightMagenta: '#c7a9ff',
  brightCyan: '#a4daff',
  brightWhite: '#c0caf5',
})

/* ---------- atualizar listas no lugar ---------- */

/**
 * Deixa os filhos de `pai` iguais a `dados`, na ordem, sem recriar o que já existe (o dedo pode estar em cima).
 * criar(dado) devolve o elemento; atualizar(elemento, dado) só mexe no que mudou.
 */
export function reconciliar(pai, dados, chave, criar, atualizar) {
  const antigos = new Map([...pai.children].map(el => [el.dataset.chave, el]))
  dados.forEach((dado, i) => {
    const id = String(chave(dado))
    let el = antigos.get(id)
    if (!el) {
      el = criar(dado)
      el.dataset.chave = id
    }
    antigos.delete(id)
    atualizar(el, dado)
    if (pai.children[i] !== el) pai.insertBefore(el, pai.children[i] ?? null)
  })
  for (const el of antigos.values()) el.remove()
}

/**
 * Botão que responde também no primeiro toque depois de um arremesso, quando o Chromium não gera `click`.
 * O toque age no pointerup; `click` sem ponteiro (teclado, leitor de tela) continua valendo.
 */
export function aoTocar(botao, fn) {
  let dedo = null
  botao.addEventListener('pointerdown', e => (dedo = e.button === 0 ? e.pointerId : null))
  botao.addEventListener('pointercancel', () => (dedo = null))
  botao.addEventListener('pointerup', e => {
    if (e.pointerId !== dedo) return
    dedo = null
    const r = botao.getBoundingClientRect()
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) fn()
  })
  // Sem os cliques de mouse que o navegador inventa depois do toque (cairiam no que acabou de aparecer).
  botao.addEventListener('touchend', e => e.cancelable && e.preventDefault(), { passive: false })
  botao.addEventListener('click', e => e.detail || fn())
}

export function texto(el, valor) {
  const t = valor ?? ''
  if (el.textContent !== t) el.textContent = t
}

export function criar(tag, classe, conteudo) {
  const el = document.createElement(tag)
  if (classe) el.className = classe
  if (conteudo != null) el.textContent = conteudo
  return el
}
