// Canvas infinito com as janelas do projeto nas posições do PC. Só olha: nunca mexe em terminal.

import { invocar, glifo, reconciliar, texto, criar, guardar, ler, aoTocar, fontePronta, TEMA_XTERM } from './comum.js'
import { seloTipo, textoEstado, itensDoProjeto } from './barra.js'

const ZOOM_MIN = 0.1
const ZOOM_MAX = 2
const BARRA = 34 // altura da barra de título, em pixels do mundo
const LARGURA_LETRA = 1200 / 2048 // Caskaydia
const ALTURA_LINHA = 2380 / 2048
const LETRA_LEGIVEL = 3 // abaixo disso na tela, mostra título grande em vez do texto
// Antes da primeira foto não se sabem as colunas: o PC costuma dar uns 8 px do canvas a cada uma.
const LETRA_ESTIMADA = 8 / LARGURA_LETRA
const RENOVACOES = 6 // fotos refeitas a cada atualização da lista; as mais velhas primeiro

const OUTROS = {
  note: ['note', 'Nota'],
  website: ['website', 'Página web'],
  document: ['document', 'Documento'],
  task: ['task', 'Tarefa'],
  image: ['image', 'Imagem'],
}

const limitar = (v, min, max) => Math.min(max, Math.max(min, v))
const ehTerminal = j => j.tipo === 'agente' || j.tipo === 'terminal'

export function criarCanvas(elemento, { aoAbrir, aoNota }) {
  const pontos = criar('div', 'canvas-pontos')
  const mundo = criar('div', 'mundo')
  const camadaEspacos = criar('div')
  const camadaJanelas = criar('div')
  mundo.append(camadaEspacos, camadaJanelas)
  const controles = criar('div', 'canvas-controles')
  const vazio = criar('p', 'canvas-vazio')
  vazio.hidden = true
  elemento.append(pontos, mundo, vazio, controles)

  let projeto = null
  let vista = { x: 0, y: 0, z: 1 }
  let tamanho = null // do elemento, na última vez em que estava à mostra
  let ajustarPendente = false
  let mostrando = true
  let pendente = null
  let gesto = false
  const telas = new Map() // sessao -> { linhas, cols, rows, seq }

  /* ---------- conteúdo ---------- */

  function atualizar(novo) {
    if (gesto) {
      pendente = novo
      return
    }
    const trocou = novo?.id !== projeto?.id
    projeto = novo
    if (trocou) {
      camadaEspacos.replaceChildren()
      camadaJanelas.replaceChildren()
      const salva = projeto && ler('vista:' + projeto.id)
      ajustarPendente = !salva
      if (salva) vista = salva
    }
    for (const tela of telas.values()) tela.falhou = false
    renovadas = 0
    desenharEspacos()
    desenharJanelas()
    vazio.hidden = !projeto || projeto.janelas.length > 0 || projeto.espacos.length > 0
    texto(vazio, 'Nenhum terminal neste projeto.')
    controles.hidden = !projeto
    if (ajustarPendente && mostrando && elemento.clientWidth && projeto?.janelas.length) verTudo()
    else aplicar()
    assentar()
  }

  const recolhidosEspacos = () => projeto?.espacos.filter(e => e.recolhido) ?? []

  // O contrato não diz de que espaço é cada janela: vale o centro dela dentro do retângulo.
  function dentro(item, espaco) {
    const cx = item.x + item.largura / 2
    const cy = item.y + item.altura / 2
    return cx >= espaco.x && cx <= espaco.x + espaco.largura && cy >= espaco.y && cy <= espaco.y + espaco.altura
  }

  const escondido = (item, proprio) =>
    recolhidosEspacos().some(e => e !== proprio && dentro(item, e) && item.largura * item.altura < e.largura * e.altura)

  function posicionar(el, { x, y, largura, altura }) {
    const s = el.style
    s.left = x + 'px'
    s.top = y + 'px'
    s.width = largura + 'px'
    s.height = altura + 'px'
  }

  function desenharEspacos() {
    const lista = (projeto?.espacos ?? []).filter(e => !escondido(e, e))
    reconciliar(camadaEspacos, lista, e => e.id, () => {
      const el = criar('div', 'espaco')
      el.append(criar('span', 'espaco-nome'))
      return el
    }, (el, e) => {
      posicionar(el, e)
      if (e.cor) el.dataset.cor = e.cor
      else delete el.dataset.cor
      el.classList.toggle('recolhido', !!e.recolhido)
      texto(el.firstElementChild, e.nome)
    })
  }

  function desenharJanelas() {
    const itens = new Map(itensDoProjeto(projeto).map(i => [i.sessao, i]))
    const lista = (projeto?.janelas ?? []).filter(j => !escondido(j))
    reconciliar(camadaJanelas, lista, j => j.id, criarJanela, (el, j) => {
      const item = itens.get(j.sessao)
      el.janela = j
      el.item = item
      if (el.dataset.tipo !== j.tipo) {
        // O terminal virou agente (ou o contrário) com a página aberta.
        el.dataset.tipo = j.tipo
        el.querySelector('.selo').replaceWith(seloTipo(j.tipo))
      }
      posicionar(el, { ...j, altura: j.recolhida ? BARRA : j.altura })
      el.classList.toggle('recolhida', !!j.recolhida)
      if (j.cor) el.dataset.cor = j.cor
      else delete el.dataset.cor
      el.dataset.estado = item?.estado ?? ''
      const encerrada = ehTerminal(j) && !j.sessao
      el.classList.toggle('encerrada', encerrada)
      const estado = encerrada ? 'Encerrado' : item ? textoEstado(item) : ''
      const q = seletor => el.querySelector(seletor)
      texto(q('.janela-titulo'), j.titulo)
      texto(q('.janela-estado'), estado)
      texto(q('.longe-titulo'), j.titulo || OUTROS[j.tipo]?.[1])
      texto(q('.longe-estado'), estado || OUTROS[j.tipo]?.[1] || '')
      if (j.tipo === 'note') texto(q('.janela-nota'), j.texto)
    })
  }

  function criarJanela(j) {
    const el = criar('div', 'janela')
    el.dataset.tipo = j.tipo
    const barra = criar('div', 'janela-barra')
    let selo
    if (ehTerminal(j)) selo = seloTipo(j.tipo)
    else {
      selo = criar('span', 'selo outro')
      selo.append(glifo(OUTROS[j.tipo]?.[0] ?? 'document'))
    }
    barra.append(selo, criar('span', 'janela-titulo'), criar('span', 'janela-estado'))
    const corpo = criar('div', 'janela-corpo')
    if (ehTerminal(j)) corpo.append(criar('canvas', 'janela-tela'))
    else if (j.tipo === 'note') corpo.append(criar('div', 'janela-nota'))
    else {
      const tipo = criar('div', 'janela-outro')
      tipo.append(glifo(OUTROS[j.tipo]?.[0] ?? 'document'), criar('span', null, OUTROS[j.tipo]?.[1] ?? 'Janela'))
      corpo.append(tipo)
    }
    const longe = criar('div', 'janela-longe')
    longe.append(criar('strong', 'longe-titulo'), criar('span', 'longe-estado'))
    el.append(barra, corpo, longe)
    return el
  }

  /* ---------- vista ---------- */

  function aplicar() {
    mundo.style.transform = `translate3d(${vista.x}px, ${vista.y}px, 0) scale(${vista.z})`
    pontos.style.transform = `translate3d(${vista.x % 24}px, ${vista.y % 24}px, 0)`
  }

  // Depois de um gesto (ou de dados novos): nitidez, nível de detalhe e telas.
  function assentar() {
    if (!mostrando || !projeto) return
    mundo.style.setProperty('--inv', String(1 / vista.z))
    for (const el of camadaJanelas.children) {
      const j = el.janela
      classificar(el)
      el.style.setProperty('--cabe', (j.recolhida ? 22 : Math.max(8, Math.min(j.largura / 9, j.altura / 4.5))) + 'px')
    }
    pintar()
    buscarTelas()
  }

  const legivel = letra => letra * vista.z >= LETRA_LEGIVEL
  const temFoto = j => !!telas.get(j.sessao)?.linhas.length

  // Terminal só troca o título pelo texto quando a foto chegou, já decidido com as colunas reais:
  // assim o texto nunca aparece para sumir logo depois.
  function classificar(el) {
    const j = el.janela
    const comTela = ehTerminal(j) && j.sessao && !j.recolhida
    el.classList.toggle('longe', comTela ? !(temFoto(j) && legivel(letraDa(el))) : !legivel(13))
  }

  function moverPara(nova) {
    vista = nova
    aplicar()
    salvar()
    assentar()
  }

  function salvar() {
    if (projeto) guardar('vista:' + projeto.id, vista)
  }

  function zoomEm(fator, px, py) {
    const z = limitar(vista.z * fator, ZOOM_MIN, ZOOM_MAX)
    moverPara({ z, x: px - ((px - vista.x) * z) / vista.z, y: py - ((py - vista.y) * z) / vista.z })
  }

  function verTudo() {
    const caixas = [...camadaEspacos.children, ...camadaJanelas.children].map(el => [
      el.offsetLeft, el.offsetTop, el.offsetLeft + el.offsetWidth, el.offsetTop + el.offsetHeight,
    ])
    const { clientWidth: largura, clientHeight: altura } = elemento
    if (!caixas.length || !largura) return
    ajustarPendente = false
    const x0 = Math.min(...caixas.map(c => c[0]))
    const y0 = Math.min(...caixas.map(c => c[1])) - 14 // o nome do espaço passa da borda
    const x1 = Math.max(...caixas.map(c => c[2]))
    const y1 = Math.max(...caixas.map(c => c[3]))
    const util = altura - 64 // controles embaixo
    const z = limitar(Math.min((largura - 24) / (x1 - x0), (util - 16) / (y1 - y0)), ZOOM_MIN, 1)
    moverPara({ z, x: (largura - (x1 - x0) * z) / 2 - x0 * z, y: (util - (y1 - y0) * z) / 2 - y0 * z })
  }

  for (const [rotulo, nome, acao] of [
    ['−', 'Afastar', () => zoomEm(1 / 1.4, elemento.clientWidth / 2, elemento.clientHeight / 2)],
    ['+', 'Aproximar', () => zoomEm(1.4, elemento.clientWidth / 2, elemento.clientHeight / 2)],
    ['Ver tudo', 'Ver tudo', verTudo],
  ]) {
    const botao = criar('button', null, rotulo)
    botao.type = 'button'
    botao.setAttribute('aria-label', nome)
    aoTocar(botao, () => {
      pararInercia()
      acao()
    })
    controles.append(botao)
  }

  /* ---------- gestos ---------- */

  const dedos = new Map()
  let inicio = null
  let quadro = 0
  let inercia = 0
  let amostras = []

  function comecarGesto() {
    gesto = true
    mundo.style.willChange = 'transform'
  }

  function fimDoGesto() {
    gesto = false
    mundo.style.willChange = ''
    cancelAnimationFrame(quadro)
    quadro = 0
    aplicar()
    salvar()
    if (pendente) {
      const novo = pendente
      pendente = null
      atualizar(novo)
    } else assentar()
  }

  function pararInercia() {
    if (!inercia) return false
    cancelAnimationFrame(inercia)
    inercia = 0
    fimDoGesto()
    return true
  }

  const ponto = e => {
    const r = elemento.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  // Referência do gesto atual: refeita sempre que um dedo entra ou sai.
  function ancorar() {
    const [a, b] = [...dedos.values()]
    if (!a) return
    const meio = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a
    inicio = { ...inicio, meio, distancia: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, vista: { ...vista } }
    amostras = []
  }

  elemento.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.target.closest('.canvas-controles')) return void pararInercia()
    const parou = pararInercia()
    elemento.setPointerCapture(e.pointerId)
    dedos.set(e.pointerId, ponto(e))
    if (dedos.size === 1) {
      // Segurar o dedo para parar a inércia não é um toque.
      inicio = { alvo: e.target, ponto: ponto(e), moveu: parou }
      comecarGesto()
    } else inicio.moveu = true
    ancorar()
  })

  elemento.addEventListener('pointermove', e => {
    if (!dedos.has(e.pointerId)) return
    const p = ponto(e)
    dedos.set(e.pointerId, p)
    if (!inicio.moveu) {
      if (Math.hypot(p.x - inicio.ponto.x, p.y - inicio.ponto.y) < 8) return
      inicio.moveu = true
    }
    const [a, b] = [...dedos.values()]
    const { meio, distancia, vista: v0 } = inicio
    if (b) {
      const z = limitar((v0.z * Math.hypot(a.x - b.x, a.y - b.y)) / (distancia || 1), ZOOM_MIN, ZOOM_MAX)
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      vista = { z, x: m.x - ((meio.x - v0.x) * z) / v0.z, y: m.y - ((meio.y - v0.y) * z) / v0.z }
    } else {
      vista = { z: v0.z, x: v0.x + a.x - meio.x, y: v0.y + a.y - meio.y }
      amostras.push({ t: e.timeStamp, x: a.x, y: a.y })
      while (amostras.length > 2 && e.timeStamp - amostras[0].t > 100) amostras.shift()
    }
    quadro ||= requestAnimationFrame(() => {
      quadro = 0
      aplicar()
    })
  })

  function soltar(e) {
    if (!dedos.delete(e.pointerId)) return
    if (dedos.size) return ancorar()
    if (e.type === 'pointerup' && !inicio.moveu) {
      fimDoGesto()
      return tocar(inicio.alvo)
    }
    const primeira = amostras[0]
    const ultima = amostras.at(-1)
    const dt = ultima && primeira ? ultima.t - primeira.t : 0
    if (e.type !== 'pointerup' || !dt || e.timeStamp - ultima.t > 60) return fimDoGesto()
    let vx = (ultima.x - primeira.x) / dt
    let vy = (ultima.y - primeira.y) / dt
    let antes = performance.now()
    const deslizar = agora => {
      const passo = Math.min(48, Math.max(0, agora - antes))
      antes = agora
      vista = { z: vista.z, x: vista.x + vx * passo, y: vista.y + vy * passo }
      aplicar()
      const freio = Math.pow(0.995, passo)
      vx *= freio
      vy *= freio
      if (Math.hypot(vx, vy) > 0.02) inercia = requestAnimationFrame(deslizar)
      else {
        inercia = 0
        fimDoGesto()
      }
    }
    inercia = requestAnimationFrame(deslizar)
  }
  elemento.addEventListener('pointerup', soltar)
  elemento.addEventListener('pointercancel', soltar)
  // Sem os cliques de mouse que o navegador inventa depois do toque (cairiam no terminal que abriu).
  elemento.addEventListener('touchend', e => {
    if (!e.target.closest('.canvas-controles') && e.cancelable) e.preventDefault()
  }, { passive: false })

  elemento.addEventListener('wheel', e => {
    e.preventDefault()
    const p = ponto(e)
    if (e.ctrlKey) zoomEm(Math.exp(-e.deltaY / 200), p.x, p.y)
    else moverPara({ z: vista.z, x: vista.x - e.deltaX, y: vista.y - e.deltaY })
  }, { passive: false })

  function tocar(alvo) {
    const el = alvo.closest('.janela')
    if (!el) return
    const j = el.janela
    if (j.tipo === 'note') aoNota(j)
    else if (ehTerminal(j) && j.sessao) aoAbrir(j, el.getBoundingClientRect())
  }

  /* ---------- telas dos terminais ---------- */

  let leitor = null
  let buscando = false
  let renovadas = 0

  function letraDa(el) {
    const j = el.janela
    if (!temFoto(j)) return LETRA_ESTIMADA
    const { cols, rows } = telas.get(j.sessao)
    return Math.min(16, (j.largura - 14) / (cols * LARGURA_LETRA), Math.max(1, j.altura - BARRA - 10) / (rows * ALTURA_LINHA))
  }

  function naTela(el) {
    const x = vista.x + el.offsetLeft * vista.z
    const y = vista.y + el.offsetTop * vista.z
    return x < elemento.clientWidth && y < elemento.clientHeight &&
      x + el.offsetWidth * vista.z > 0 && y + el.offsetHeight * vista.z > 0
  }

  const querTela = el => el.janela.sessao && ehTerminal(el.janela) && !el.janela.recolhida &&
    legivel(letraDa(el)) && naTela(el)

  // Primeiro quem nunca teve foto; depois quem mudou, da foto mais velha para a mais nova.
  function proxima() {
    const janelas = [...camadaJanelas.children].filter(querTela)
    const nova = janelas.find(el => !telas.has(el.janela.sessao))
    if (nova || renovadas >= RENOVACOES) return nova
    const velhas = janelas.filter(el => {
      const tela = telas.get(el.janela.sessao)
      return !tela.falhou && tela.seq !== (el.item?.seq ?? 0)
    })
    return velhas.sort((a, b) => telas.get(a.janela.sessao).quando - telas.get(b.janela.sessao).quando)[0]
  }

  async function buscarTelas() {
    if (buscando) return
    buscando = true
    await fontePronta
    while (mostrando && !gesto && !document.hidden) {
      const alvo = proxima()
      if (!alvo) break
      if (telas.has(alvo.janela.sessao)) renovadas++
      const sessao = alvo.janela.sessao
      const seq = alvo.item?.seq ?? 0
      try {
        const foto = await invocar('query', 'session.presentationSnapshot', { sessionId: sessao })
        telas.set(sessao, { ...(await lerTela(foto)), seq, quando: performance.now() })
        if (!gesto) {
          classificar(alvo)
          pintar()
        }
      } catch (e) {
        // Fica a última imagem; tenta de novo na próxima atualização da lista.
        telas.set(sessao, { cols: 80, rows: 24, linhas: [], quando: 0, ...telas.get(sessao), falhou: true })
        console.warn('tela', e.code || e)
      }
    }
    buscando = false
  }

  // Um único xterm fora da vista transforma a foto da tela em linhas com cores.
  async function lerTela({ serializedScreen, cols, rows }) {
    if (!leitor) {
      leitor = new window.Terminal({ cols, rows, scrollback: 0, allowProposedApi: true })
      leitor.loadAddon(new window.Unicode11Addon.Unicode11Addon())
      leitor.unicode.activeVersion = '11'
    }
    leitor.reset()
    leitor.resize(cols, rows)
    await new Promise(pronto => leitor.write(serializedScreen, pronto))
    const buffer = leitor.buffer.active
    const linhas = []
    for (let y = 0; y < rows; y++) linhas.push(trechos(buffer.getLine(buffer.baseY + y), cols))
    return { cols, rows, linhas }
  }

  function pintar() {
    for (const el of camadaJanelas.children) {
      const tela = telas.get(el.janela.sessao)
      const quadroTela = el.querySelector('.janela-tela')
      if (!tela || !quadroTela || el.classList.contains('longe') || el.janela.recolhida) continue
      const j = el.janela
      const largura = j.largura - 2
      const altura = j.altura - BARRA - 2
      // Nitidez do zoom atual, sem estourar a memória de desenho do iPhone.
      const alvo = naTela(el) ? vista.z * devicePixelRatio : 1
      const k = Math.max(0.25, Math.min(alvo, 3, 2048 / largura, Math.sqrt(3e6 / (largura * altura))))
      const chave = `${j.largura}x${j.altura}:${k.toFixed(2)}`
      if (quadroTela.tela === tela && quadroTela.chave === chave) continue
      quadroTela.tela = tela
      quadroTela.chave = chave
      quadroTela.width = Math.round(largura * k)
      quadroTela.height = Math.round(altura * k)
      desenharTela(quadroTela.getContext('2d'), tela, letraDa(el), k)
    }
  }

  new ResizeObserver(() => {
    const novo = { largura: elemento.clientWidth, altura: elemento.clientHeight }
    if (!novo.largura || !mostrando) return
    // Girar o celular mantém o mesmo ponto no meio.
    if (tamanho && projeto) {
      vista = { ...vista, x: vista.x + (novo.largura - tamanho.largura) / 2, y: vista.y + (novo.altura - tamanho.altura) / 2 }
    }
    tamanho = novo
    if (ajustarPendente) verTudo()
    else {
      aplicar()
      assentar()
    }
  }).observe(elemento)

  document.addEventListener('visibilitychange', () => !document.hidden && assentar())

  return {
    atualizar,
    mostrar(sim) {
      mostrando = sim
      if (!sim) return
      tamanho = { largura: elemento.clientWidth, altura: elemento.clientHeight }
      if (ajustarPendente) verTudo()
      else assentar()
    },
  }
}

/* ---------- desenho do texto ---------- */

const PALETA = (() => {
  const t = TEMA_XTERM
  const cores = [t.black, t.red, t.green, t.yellow, t.blue, t.magenta, t.cyan, t.white, t.brightBlack,
    t.brightRed, t.brightGreen, t.brightYellow, t.brightBlue, t.brightMagenta, t.brightCyan, t.brightWhite]
  const niveis = [0, 95, 135, 175, 215, 255]
  for (let i = 0; i < 216; i++) cores.push(`rgb(${niveis[(i / 36) | 0]},${niveis[((i / 6) | 0) % 6]},${niveis[i % 6]})`)
  for (let i = 0; i < 24; i++) cores.push(`rgb(${8 + i * 10},${8 + i * 10},${8 + i * 10})`)
  return cores
})()

const rgb = n => '#' + n.toString(16).padStart(6, '0')

function trechos(linha, cols) {
  const lista = []
  if (!linha) return lista
  let atual = null
  for (let x = 0; x < cols; x++) {
    const celula = linha.getCell(x)
    if (!celula || celula.getWidth() === 0) continue
    const larga = celula.getWidth() > 1
    let cor = null
    let fundo = null
    if (celula.isFgRGB()) cor = rgb(celula.getFgColor())
    else if (celula.isFgPalette()) {
      const i = celula.getFgColor()
      cor = PALETA[celula.isBold() && i < 8 ? i + 8 : i]
    }
    if (celula.isBgRGB()) fundo = rgb(celula.getBgColor())
    else if (celula.isBgPalette()) fundo = PALETA[celula.getBgColor()]
    if (celula.isInverse()) [cor, fundo] = [fundo ?? TEMA_XTERM.background, cor ?? TEMA_XTERM.foreground]
    cor ??= TEMA_XTERM.foreground
    const negrito = !!celula.isBold()
    const fraco = !!celula.isDim()
    const c = celula.isInvisible() ? ' ' : celula.getChars() || ' '
    if (atual && !larga && !atual.larga && atual.cor === cor && atual.fundo === fundo &&
        atual.negrito === negrito && atual.fraco === fraco) {
      atual.texto += c
      atual.colunas += 1
    } else {
      atual = { x, texto: c, colunas: larga ? 2 : 1, larga, cor, fundo, negrito, fraco }
      lista.push(atual)
    }
  }
  return lista.filter(t => t.fundo || t.texto.trim())
}

// Na fonte, cada ─ soma a borda suavizada com a do vizinho e a linha sai pontilhada: vira um retângulo só.
const tracos = {}

function medidaTraco(ctx, c) {
  if (!tracos[c]) {
    ctx.font = '1000px Caskaydia'
    const m = ctx.measureText(c)
    tracos[c] = { topo: m.actualBoundingBoxAscent / 1000, altura: (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 1000 }
  }
  return tracos[c]
}

function desenharTela(ctx, { linhas }, letra, k) {
  const coluna = letra * LARGURA_LETRA
  const alturaLinha = letra * ALTURA_LINHA
  ctx.setTransform(k, 0, 0, k, 6 * k, 4 * k)
  ctx.textBaseline = 'alphabetic'
  linhas.forEach((linha, y) => {
    for (const t of linha) {
      if (t.fundo) {
        ctx.globalAlpha = 1
        ctx.fillStyle = t.fundo
        ctx.fillRect(t.x * coluna, y * alturaLinha, t.colunas * coluna + 0.5, alturaLinha + 0.5)
      }
      ctx.globalAlpha = t.fraco ? 0.55 : 1
      ctx.fillStyle = t.cor
      const base = y * alturaLinha + letra * 0.93
      const semTracos = t.texto.replace(/─+|━+/g, (trecho, i) => {
        const { topo, altura } = medidaTraco(ctx, trecho[0])
        ctx.fillRect((t.x + i) * coluna, base - topo * letra, trecho.length * coluna, altura * letra)
        return ' '.repeat(trecho.length)
      })
      ctx.font = `${t.negrito ? 700 : 400} ${letra}px Caskaydia, monospace`
      ctx.fillText(semTracos, t.x * coluna, base)
    }
  })
  ctx.globalAlpha = 1
}
