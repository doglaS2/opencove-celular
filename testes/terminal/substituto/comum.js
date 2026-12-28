// Substituto mínimo do comum.js do B1, com a mesma interface (spec §6.7). Só para os testes.
export async function invocar(kind, id, payload) {
  let resposta, corpo
  try {
    resposta = await fetch('/invoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, id, payload }) })
    corpo = resposta.status === 401 ? null : await resposta.json()
  } catch {
    throw Object.assign(new Error('rede'), { code: 'rede' })
  }
  if (resposta.status === 401) throw Object.assign(new Error('login'), { code: 'login' })
  if (!corpo.ok) throw Object.assign(new Error(corpo.error?.code), { code: corpo.error?.code ?? 'opencove' })
  return corpo.value
}

const ouvintes = new Set()
export function aoMudarEstado(fn) {
  ouvintes.add(fn)
  return () => ouvintes.delete(fn)
}
setInterval(async () => {
  if (document.hidden || !ouvintes.size) return
  const r = await fetch('estado').catch(() => null)
  if (r?.ok) {
    const estado = await r.json()
    ouvintes.forEach(fn => fn(estado))
  }
}, 500)

export const irParaLogin = () => location.assign('/auth/login?redirectPath=' + encodeURIComponent('/celular/'))
export const guardar = (chave, valor) => localStorage.setItem('celular:' + chave, JSON.stringify(valor))
export const ler = chave => JSON.parse(localStorage.getItem('celular:' + chave) ?? 'null')

let maior = {}
export function medirVista() {
  const v = window.visualViewport
  maior[v.width] = Math.max(maior[v.width] ?? 0, v.height)
  const focado = document.activeElement?.tagName === 'TEXTAREA'
  return { topo: v.offsetTop, altura: v.height, teclado: focado && maior[v.width] - v.height > 120 }
}
export function aoMudarVista(fn) {
  const chamar = () => fn(medirVista())
  window.visualViewport.addEventListener('resize', chamar)
  window.visualViewport.addEventListener('scroll', chamar)
  document.addEventListener('focusin', chamar)
  document.addEventListener('focusout', chamar)
}

export const corProjeto = id => ['blue', 'purple', 'green', 'orange'][id.length % 4]
export function iconeProjeto() {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 8 8')
  const r = document.createElementNS(ns, 'rect')
  for (const [k, v] of Object.entries({ x: 1, y: 1, width: 6, height: 6, fill: 'currentColor' })) r.setAttribute(k, v)
  svg.append(r)
  return svg
}
export const fontePronta = Promise.all([document.fonts.load('400 13px Caskaydia'), document.fonts.load('700 13px Caskaydia')])
export const TEMA_XTERM = { background: '#0d1218', foreground: '#e4eaf0', cursor: '#5ed6be' }
