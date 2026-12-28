// Campo de texto e barra de teclas (spec §6.3).

import { medirVista } from './comum.js'

const NAO_ENVIADO = 'Não foi enviado. Toque em Enviar de novo.'

export function sanear(texto) {
  return texto
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[—―]/g, '--')
    .replace(/[‐‑‒–−]/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '')
    .replace(/\n+$/, '')
}

const seta = letra => alvo => (alvo.cursorDeAplicacao() ? '\x1bO' : '\x1b[') + letra

// [rótulo, sequência, repete, nome para leitor de tela]
const LINHA1 = [
  ['Esc', '\x1b'], ['⇧Tab', '\x1b[Z'], ['↑', seta('A'), true, 'Seta para cima'], ['↓', seta('B'), true, 'Seta para baixo'],
  ['Enter', '\r'], ['/', '/'],
]
const LINHA2 = [
  ['1', '1'], ['2', '2'], ['3', '3'], ['←', seta('D'), true, 'Seta para a esquerda'], ['→', seta('C'), true, 'Seta para a direita'],
  ['⌫', '\x7f', true, 'Apagar'], ['Tab', '\t'], ['Nova linha', '\n'], ['PgUp', '\x1b[5~'], ['PgDn', '\x1b[6~'], ['Ctrl C', '\x03'],
]

function criar(marca, classe, texto) {
  const no = document.createElement(marca)
  if (classe) no.className = classe
  if (texto !== undefined) no.textContent = texto
  return no
}

// Botão que age ao soltar o dedo, não tira o foco do campo e, se pedido, repete ao segurar.
function tecla(texto, rotulo, acao, repete) {
  const no = criar('button', 'tecla', texto)
  no.type = 'button'
  if (rotulo) no.setAttribute('aria-label', rotulo)
  let toque = null
  const soltar = () => {
    clearTimeout(toque?.relogio)
    no.classList.remove('apertada')
    toque = null
  }
  no.addEventListener('pointerdown', evento => {
    evento.preventDefault()
    soltar()
    toque = { x: evento.clientX, y: evento.clientY, repetiu: false }
    no.classList.add('apertada')
    if (!repete) return
    const repetir = atraso => {
      toque.relogio = setTimeout(() => {
        toque.repetiu = true
        acao()
        repetir(60)
      }, atraso)
    }
    repetir(400)
  })
  no.addEventListener('pointermove', evento => {
    if (toque && Math.hypot(evento.clientX - toque.x, evento.clientY - toque.y) > 12) soltar()
  })
  no.addEventListener('pointerup', () => {
    const vale = toque && !toque.repetiu
    soltar()
    if (vale) acao()
  })
  no.addEventListener('pointercancel', soltar)
  no.addEventListener('pointerleave', soltar)
  no.addEventListener('contextmenu', evento => evento.preventDefault())
  no.addEventListener('mousedown', evento => evento.preventDefault())
  no.addEventListener('touchend', evento => evento.preventDefault())
  no.addEventListener('click', evento => evento.detail === 0 && acao()) // teclado físico e leitor de tela
  return no
}

export function criarDigitar({ alvo, aoEnviar }) {
  const no = criar('div', 'digitar')
  const aviso = criar('div', 'digitar-aviso')
  aviso.hidden = true
  const confirma = criar('div', 'digitar-confirma')
  confirma.hidden = true
  const extras = criar('div', 'teclas teclas-extras')
  extras.hidden = true
  const linha = criar('div', 'teclas teclas-fixas')
  const formulario = criar('form')
  const campo = criar('textarea')
  campo.rows = 1
  campo.placeholder = 'Escreva aqui'
  campo.setAttribute('aria-label', 'Texto para o terminal')
  campo.spellcheck = false
  for (const [nome, valor] of Object.entries({ autocorrect: 'off', autocapitalize: 'off', autocomplete: 'off', enterkeyhint: 'enter' })) {
    campo.setAttribute(nome, valor)
  }
  const botaoEnviar = tecla('Enviar', '', () => formulario.requestSubmit())
  botaoEnviar.className = 'enviar'
  formulario.append(campo, botaoEnviar)
  const caixa = criar('div', 'teclas-caixa')
  caixa.append(extras, linha)
  const base = criar('div', 'digitar-base')
  base.append(caixa, formulario)
  no.append(aviso, confirma, base)

  let sessao = null
  let ultimoCtrlC = 0
  let abertaSozinha = false
  // Tudo do envio é por sessão: rascunho, aviso, o que está em andamento e o último que falhou.
  const rascunhos = new Map()
  const avisos = new Map()
  const enviando = new Set()
  const falhos = new Map()

  function avisar(texto, id = sessao) {
    if (texto) avisos.set(id, texto)
    else avisos.delete(id)
    if (id !== sessao) return
    aviso.textContent = texto
    aviso.hidden = !texto
  }

  const travar = () => { botaoEnviar.disabled = campo.disabled || enviando.has(sessao) }

  function mandar(sequencia) {
    const destino = alvo()
    if (!destino) return
    const ok = destino.escrever(typeof sequencia === 'function' ? sequencia(destino) : sequencia)
    avisar(ok ? '' : 'Sem conexão. A tecla não foi enviada.')
    if (ok) aoEnviar()
  }

  function ctrlC() {
    if (Date.now() - ultimoCtrlC < 1500) {
      confirma.hidden = false
      return
    }
    ultimoCtrlC = Date.now()
    mandar('\x03')
  }

  confirma.append(
    criar('span', '', 'Apertar de novo pode fechar o Claude.'),
    tecla('Apertar de novo', '', () => {
      confirma.hidden = true
      ultimoCtrlC = Date.now()
      mandar('\x03')
    }),
    tecla('Cancelar', '', () => { confirma.hidden = true }),
  )

  function barraDe(lista, destino) {
    for (const [rotulo, sequencia, repete, nome] of lista) {
      let acao = () => mandar(sequencia)
      if (rotulo === 'Ctrl C') acao = ctrlC
      // Com texto no campo, a barra entra no texto; vazio, vai para o terminal abrir o menu.
      if (rotulo === '/') acao = () => (campo.value ? inserir('/') : mandar('/'))
      const botao = tecla(rotulo, nome, acao, repete)
      if (rotulo === 'Nova linha') botao.classList.add('larga')
      destino.append(botao)
    }
  }
  barraDe(LINHA1, linha)
  barraDe(LINHA2, extras)
  const mais = tecla('…', 'Mais teclas', () => {
    abertaSozinha = false
    abrirExtras(extras.hidden)
  })
  linha.append(mais)

  function abrirExtras(abrir) {
    extras.hidden = !abrir
    no.classList.toggle('aberta', abrir)
    caixa.scrollLeft = 0
    mais.classList.toggle('ligada', abrir)
    mais.setAttribute('aria-expanded', abrir)
  }

  function inserir(texto) {
    campo.setRangeText(texto, campo.selectionStart, campo.selectionEnd, 'end')
    crescer()
  }

  function crescer() {
    campo.style.height = 'auto'
    if (campo.value) campo.style.height = `${campo.scrollHeight + 2}px`
  }
  campo.addEventListener('input', () => {
    avisar('')
    crescer()
  })

  formulario.addEventListener('submit', async evento => {
    evento.preventDefault()
    const destino = alvo() // tudo o que vem depois é desta sessão, mesmo que troquem de terminal
    const original = campo.value
    const texto = sanear(original)
    if (!destino || !texto || enviando.has(destino.id)) return
    const colagem = destino.colagem()
    if (texto.includes('\n') && !colagem) {
      avisar('Este programa não aceita várias linhas. Envie uma linha por vez.')
      return
    }
    // Repetir o mesmo texto usa o mesmo id: o auxiliar não escreve duas vezes.
    const falho = falhos.get(destino.id)
    const id = falho?.texto === texto ? falho.id : crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
    enviando.add(destino.id)
    travar()
    avisar('')
    destino.envio = destino.enviar(id, colagem ? `\x1b[200~${texto.replace(/\n/g, '\r')}\x1b[201~` : texto)
    const enviado = await destino.envio
    enviando.delete(destino.id)
    travar()
    if (!enviado) {
      falhos.set(destino.id, { id, texto })
      avisar(NAO_ENVIADO, destino.id)
      return
    }
    falhos.delete(destino.id)
    avisar('', destino.id)
    // Apaga só o que foi enviado: o que foi escrito durante a espera fica.
    const resto = valor => (valor.startsWith(original) ? valor.slice(original.length) : valor)
    if (sessao === destino.id) {
      campo.value = resto(campo.value)
      crescer()
      aoEnviar()
    } else {
      rascunhos.set(destino.id, resto(rascunhos.get(destino.id) ?? ''))
    }
  })

  return {
    no,
    // Altura das teclas fixas e do campo com uma linha só: o que entra na conta do tamanho.
    alturaFixa() {
      const deitado = getComputedStyle(base).display === 'flex' // teclas e campo na mesma linha
      return (deitado ? 0 : linha.offsetHeight) + formulario.offsetHeight - Math.max(0, campo.offsetHeight - parseFloat(getComputedStyle(campo).minHeight))
    },
    // Cada terminal tem o seu rascunho: o que foi escrito para um não vai para outro.
    mudar(id) {
      if (sessao) rascunhos.set(sessao, campo.value)
      sessao = id
      campo.value = rascunhos.get(id) ?? ''
      ultimoCtrlC = 0
      confirma.hidden = true
      abertaSozinha = false
      abrirExtras(false)
      aviso.textContent = avisos.get(id) ?? ''
      aviso.hidden = !aviso.textContent
      travar()
      crescer()
    },
    esperando(sim) {
      if (sim && extras.hidden) {
        abertaSozinha = true
        abrirExtras(true)
      } else if (!sim && abertaSozinha) {
        abertaSozinha = false
        abrirExtras(false)
      }
    },
    ligado(sim) {
      if (!sim && !campo.disabled && medirVista().teclado) campo.blur()
      campo.disabled = !sim
      for (const botao of no.querySelectorAll('button')) botao.disabled = !sim
      travar()
    },
  }
}
