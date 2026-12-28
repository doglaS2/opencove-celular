// Liga tudo: decide o que está na tela (canvas, terminal, gaveta, nota).

import { aoMudarEstado, aoFalhar, aoMudarVista, medirVista, guardar, ler, texto, criar, aoTocar } from './comum.js'
import { criarBarra, seloProjeto, itensDoProjeto, esperando } from './barra.js'
import { criarCanvas } from './canvas.js'
import { criarTerminal } from './terminal.js'

const $ = id => document.getElementById(id)
const raiz = $('app')
const gaveta = $('gaveta')
const telaCanvas = $('tela-canvas')
const telaTerminal = $('terminal')
const larga = matchMedia('(min-width: 900px) and (min-height: 600px)')
const semMovimento = matchMedia('(prefers-reduced-motion: reduce)')

let estado = null
let projetoId = ler('projeto')
let aberto = null // { sessao, projetoId }

const projetoDe = id => estado?.projetos.find(p => p.id === id)

/* ---------- topo do canvas ---------- */

const topo = $('topo')
const botaoMenu = criar('button', 'botao-menu')
botaoMenu.type = 'button'
botaoMenu.setAttribute('aria-label', 'Projetos')
const contadorMenu = criar('span', 'contador')
contadorMenu.hidden = true
botaoMenu.append(criar('span', 'riscos'), contadorMenu)
const seloTopo = criar('span', 'topo-selo')
const nomeTopo = criar('h1')
const aviso = criar('p', 'aviso')
aviso.setAttribute('role', 'status')
const linhaTopo = criar('div', 'topo-linha')
linhaTopo.append(botaoMenu, seloTopo, nomeTopo)
topo.append(linhaTopo, aviso)

/* ---------- barra ---------- */

const elementoBarra = criar('div')
const barra = criarBarra(elementoBarra, {
  aoEscolherProjeto(id) {
    projetoId = id
    guardar('projeto', id)
    desenhar()
  },
  aoAbrirTerminal(idProjeto, sessao) {
    fecharGaveta()
    abrirTerminal(idProjeto, sessao)
  },
})

function acomodarBarra() {
  fecharGaveta()
  const destino = larga.matches ? $('barra-fixa') : $('gaveta-painel')
  destino.append(elementoBarra)
  raiz.classList.toggle('larga', larga.matches)
}

function abrirGaveta() {
  if (larga.matches) return
  document.activeElement?.blur()
  gaveta.hidden = false
}

function fecharGaveta() {
  gaveta.hidden = true
}

aoTocar(botaoMenu, abrirGaveta)
gaveta.addEventListener('click', e => e.target === gaveta && fecharGaveta())
larga.addEventListener('change', acomodarBarra)

/* ---------- canvas, terminal e nota ---------- */

const canvas = criarCanvas($('canvas'), {
  aoAbrir: (janela, origem) => abrirTerminal(projetoId, janela.sessao, origem),
  aoNota: abrirNota,
})

const terminal = criarTerminal(telaTerminal, {
  aoSair: voltar,
  aoTrocar(passo) {
    const itens = itensDoProjeto(projetoDe(aberto?.projetoId))
    const i = itens.findIndex(item => item.sessao === aberto.sessao)
    const vizinho = itens[(i + passo + itens.length) % itens.length]
    if (vizinho && vizinho.sessao !== aberto.sessao) abrirTerminal(aberto.projetoId, vizinho.sessao)
  },
  aoAbrirBarra: abrirGaveta,
})

let crescendo = null

async function abrirTerminal(idProjeto, sessao, origem) {
  const projeto = projetoDe(idProjeto)
  const itens = itensDoProjeto(projeto)
  const posicao = itens.findIndex(item => item.sessao === sessao)
  if (posicao < 0 || crescendo || aberto?.sessao === sessao) return
  // Ao trocar de terminal não há fechar(): o abrir() reaproveita a tela e o teclado continua aberto.
  if (!aberto && !history.state?.terminal) history.pushState({ terminal: true }, '')
  const atual = (aberto = { sessao, projetoId: idProjeto })
  projetoId = idProjeto
  guardar('projeto', idProjeto)
  guardar('terminal', aberto)
  if (origem && !semMovimento.matches) await crescer(origem)
  if (aberto !== atual) return
  telaTerminal.hidden = false
  telaCanvas.classList.add('coberta')
  canvas.mostrar(false)
  terminal.abrir({
    sessao,
    titulo: itens[posicao].titulo,
    projeto: { id: projeto.id, nome: projeto.nome, icone: projeto.icone },
    posicao: posicao + 1,
    total: itens.length,
  })
  desenhar()
}

// A janela tocada cresce até ocupar o lugar do terminal.
async function crescer(de) {
  const para = $('principal').getBoundingClientRect()
  const bloco = criar('div', 'crescer')
  $('principal').append(bloco)
  crescendo = bloco
  const animacao = bloco.animate(
    [
      { transform: `translate(${de.left - para.left}px, ${de.top - para.top}px) scale(${de.width / para.width}, ${de.height / para.height})`, opacity: 0.5 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 180, easing: 'ease-out', fill: 'forwards' },
  )
  await animacao.finished.catch(() => {})
  crescendo = null
  requestAnimationFrame(() => bloco.remove())
}

function fecharTerminal() {
  if (!aberto) return
  aberto = null
  guardar('terminal', null)
  terminal.fechar()
  document.activeElement?.blur()
  telaTerminal.hidden = true
  telaCanvas.classList.remove('coberta')
  fecharGaveta()
  canvas.mostrar(true)
  desenhar()
}

function voltar() {
  if (history.state?.terminal) history.back()
  else fecharTerminal()
}
window.addEventListener('popstate', () => !history.state?.terminal && fecharTerminal())

function abrirNota(janela) {
  const fundo = criar('div', 'folha-fundo')
  const folha = criar('article', 'folha')
  folha.setAttribute('role', 'dialog')
  folha.setAttribute('aria-modal', 'true')
  const cabeca = criar('header')
  const fechar = criar('button', null, 'Fechar')
  fechar.type = 'button'
  fechar.addEventListener('click', () => fundo.remove())
  cabeca.append(criar('h2', null, janela.titulo || 'Nota'), fechar)
  folha.append(cabeca, criar('div', 'folha-texto', janela.texto || 'Nota vazia.'))
  fundo.append(folha)
  fundo.addEventListener('click', e => e.target === fundo && fundo.remove())
  raiz.append(fundo)
}

/* ---------- desenho ---------- */

let seloAtual = ''

function desenhar() {
  if (!estado) return
  if (!projetoDe(projetoId)) projetoId = estado.projetos[0]?.id ?? null
  const projeto = projetoDe(projetoId)
  barra.atualizar({ estado, projetoId, sessao: aberto?.sessao })
  const chaveSelo = projeto ? projeto.id + projeto.icone : ''
  if (chaveSelo !== seloAtual) {
    seloAtual = chaveSelo
    seloTopo.replaceChildren(...(projeto ? [seloProjeto(projeto, true)] : []))
  }
  texto(nomeTopo, projeto?.nome ?? 'OpenCove')
  const total = estado.projetos.reduce((n, p) => n + esperando(p), 0)
  contadorMenu.hidden = !total
  texto(contadorMenu, total > 99 ? '99+' : String(total))
  botaoMenu.setAttribute('aria-label', total ? `Projetos, ${total} esperando` : 'Projetos')
  canvas.atualizar(projeto ?? null)
  if (!estado.projetos.length) {
    texto(aviso, 'Nenhum projeto aberto no OpenCove.')
    aviso.hidden = false
  }
}

let primeira = true
aoMudarEstado(novo => {
  estado = novo
  desenhar()
  if (!primeira) return
  primeira = false
  const salvo = ler('terminal')
  if (salvo && itensDoProjeto(projetoDe(salvo.projetoId)).some(i => i.sessao === salvo.sessao)) {
    abrirTerminal(salvo.projetoId, salvo.sessao)
  } else {
    guardar('terminal', null)
    if (history.state?.terminal) history.replaceState(null, '')
  }
})

let semRedeDesde = 0
aoFalhar(codigo => {
  if (codigo !== 'rede') semRedeDesde = 0
  else semRedeDesde ||= Date.now()
  let mensagem = ''
  if (codigo === 'login') mensagem = 'Sua sessão acabou. Digite a senha de novo.'
  else if (codigo === 'opencove') mensagem = 'O OpenCove não respondeu. Veja se ele está aberto no PC.'
  else if (codigo === 'rede') {
    mensagem = Date.now() - semRedeDesde < 15000
      ? 'Sem conexão. Tentando de novo…'
      : 'Não achei o seu PC. Veja se ele está ligado e com internet.'
  } else if (estado && !estado.projetos.length) mensagem = 'Nenhum projeto aberto no OpenCove.'
  texto(aviso, mensagem)
  aviso.hidden = !mensagem
})
texto(aviso, 'Conectando…')

/* ---------- tamanho da página ---------- */

function acomodarVista({ topo: deslocamento, altura, teclado } = medirVista()) {
  raiz.style.top = deslocamento + 'px'
  raiz.style.height = altura + 'px'
  if (teclado) document.documentElement.style.setProperty('--base-segura', '0px')
  else document.documentElement.style.removeProperty('--base-segura')
}
aoMudarVista(acomodarVista)
acomodarVista()
acomodarBarra()
