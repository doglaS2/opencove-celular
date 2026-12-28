// Terminal em tela cheia: protocolo /pty (spec §4.2 e §6.2), tamanho, rolagem e estados.

import {
  invocar, aoMudarEstado, irParaLogin, guardar, ler, medirVista, aoMudarVista,
  corProjeto, iconeProjeto, fontePronta, TEMA_XTERM,
} from './comum.js'
import { criarDigitar } from './digitar.js'

const ENDERECO = new URL('pty', import.meta.url).href.replace(/^http/, 'ws')
const CORES = { blue: '--azul', purple: '--roxo', green: '--verde', orange: '--laranja' }
const ESTADOS = { working: 'trabalhando', waiting: 'esperando você', idle: 'parado' }
const FONTE = { menor: 11, padrao: 13, maior: 16 }
const PRAZO_DO_ENVIO = 5000
const FILA_MAXIMA = 1_500_000 // caracteres ainda não desenhados antes de desistir e tirar uma foto nova
const PEDACO = 16_000

// Símbolos que o iPhone pode desenhar como emoji colorido: pede a forma de texto.
const limpar = texto => texto.replace(/([\u2714\u2716\u2733\u2734\u2747\u2611\u26a0\u23ed-\u23ef\u23f1\u23f2\u23f8-\u23fa])(?![\ufe0e\ufe0f])/g, '$1\ufe0e')

// Em pedaços: o xterm só devolve a vez ao navegador entre um e outro.
function escrever(term, dados, feito) {
  const texto = limpar(dados)
  let i = 0
  for (; i + PEDACO < texto.length; i += PEDACO) term.write(texto.slice(i, i + PEDACO))
  term.write(texto.slice(i), feito)
}

function criar(marca, classe, texto) {
  const no = document.createElement(marca)
  if (classe) no.className = classe
  if (texto !== undefined) no.textContent = texto
  return no
}

function botao(classe, texto, rotulo, aoClicar) {
  const no = criar('button', classe, texto)
  no.type = 'button'
  if (rotulo) no.setAttribute('aria-label', rotulo)
  // Sem isto o toque tira o foco do campo e fecha o teclado.
  no.addEventListener('mousedown', evento => evento.preventDefault())
  no.addEventListener('click', aoClicar)
  return no
}

export function criarTerminal(elemento, { aoSair, aoTrocar, aoAbrirBarra }) {
  let atual = null // ligação com o terminal aberto
  let dados = null // dados do último abrir()
  let cancelarEstado = null
  let tamanhoFonte = Math.min(FONTE.maior, Math.max(FONTE.menor, ler('fonte') ?? FONTE.padrao))
  const alturasCheias = new Map() // largura da tela -> altura sem teclado
  let areaDeBaixo = 0
  let pedidos = 0

  function desenhoCanvas() {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 20 20')
    svg.setAttribute('aria-hidden', 'true')
    const caminho = document.createElementNS(ns, 'path')
    caminho.setAttribute('d', 'M2 3h7v6H2zM12 3h6v9h-6zM2 12h7v5H2zM12 15h6v2h-6z')
    caminho.setAttribute('fill', 'none')
    caminho.setAttribute('stroke', 'currentColor')
    caminho.setAttribute('stroke-width', '1.5')
    svg.append(caminho)
    return svg
  }

  /* ---------- montagem ---------- */

  const raiz = criar('div', 'term')
  raiz.hidden = true
  const topo = criar('header', 'term-topo')
  const icone = criar('span', 'term-icone')
  const titulo = criar('strong')
  const detalhe = criar('small')
  const nome = criar('div', 'term-nome')
  nome.append(icone, criar('div'))
  nome.lastChild.append(titulo, detalhe)
  const barra = botao('term-barra', '☰', 'Projetos e terminais', () => aoAbrirBarra())
  const esperando = criar('b')
  barra.append(esperando)
  const anterior = botao('term-anterior', '‹', 'Terminal anterior', () => aoTrocar(-1))
  const seguinte = botao('term-seguinte', '›', 'Próximo terminal', () => aoTrocar(1))
  const opcoes = botao('term-opcoes', 'Aa', 'Letra e texto', () => { menu.hidden = !menu.hidden })
  const voltarAoCanvas = botao('term-voltar', '', 'Voltar ao canvas', () => aoSair())
  voltarAoCanvas.append(desenhoCanvas())
  topo.append(voltarAoCanvas, barra, nome, anterior, seguinte, opcoes)

  const menu = criar('div', 'term-menu')
  menu.hidden = true
  const numero = criar('span', 'term-numero')
  const diminuir = botao('term-menor', 'A−', 'Diminuir a letra', () => mudarFonte(-1))
  const aumentar = botao('term-maior', 'A+', 'Aumentar a letra', () => mudarFonte(1))
  menu.append(diminuir, numero, aumentar, botao('term-copiar', 'Copiar texto', '', abrirCopia))

  const aviso = criar('div', 'term-aviso')
  const avisoTexto = criar('span')
  const avisoBotao = botao('', '', '', () => avisoAcao?.())
  let avisoAcao = null
  aviso.append(avisoTexto, avisoBotao)
  aviso.hidden = true

  const meio = criar('div', 'term-meio')
  const tela = criar('div', 'term-tela')
  tela.style.background = TEMA_XTERM.background
  const veu = criar('div', 'term-veu')
  veu.append(criar('span'))
  const fim = botao('term-fim', 'Ir para o fim ↓', '', irParaFim)
  const balao = criar('div', 'term-balao', 'A tela no PC fica estreita enquanto você está aqui.')
  fim.hidden = veu.hidden = balao.hidden = true
  meio.append(tela, veu, fim, balao)

  const digitar = criarDigitar({ alvo: () => atual?.alvo ?? null, aoEnviar: irParaFim })

  const copia = criar('div', 'term-copia')
  copia.hidden = true
  const copiaTexto = criar('pre')
  const copiaTopo = criar('div')
  const copiarTudo = botao('', 'Copiar tudo', '', async () => {
    try {
      await navigator.clipboard.writeText(copiaTexto.textContent)
      copiarTudo.textContent = 'Copiado'
    } catch {
      copiarTudo.textContent = 'Selecione e copie'
    }
  })
  copiaTopo.append(botao('term-fechar', 'Fechar', '', () => { copia.hidden = true }), copiarTudo)
  copia.append(copiaTopo, copiaTexto)

  const regua = criar('div', 'term-regua') // mede a área segura de baixo
  raiz.append(topo, menu, aviso, meio, digitar.no, copia, regua)
  elemento.append(raiz)

  /* ---------- abrir e fechar ---------- */

  async function abrir(pedido) {
    dados = pedido
    raiz.hidden = false
    cabecalho()
    if (atual?.id === pedido.sessao) return
    encerrar()
    const s = {
      id: pedido.sessao, term: null, caixa: null, ws: null, anexado: false,
      quer: true, controle: false, pedido: null, seq: 0, ultima: 0, falhas: 0, desde: 0,
      saiu: false, sumiu: false, fim: false, relogio: null, estado: null,
      x: 0, y: 0, seguir: true, fila: { tamanho: 0 }, envios: new Map(), outroAparelho: false,
    }
    s.alvo = alvoDe(s)
    atual = s
    digitar.mudar(s.id)
    cancelarEstado?.() // assina de novo: o estado conhecido chega na hora para o terminal novo
    cancelarEstado = aoMudarEstado(novoEstado)
    mostrar()
    // Sem a fonte, segue com a reserva.
    await fontePronta.catch(() => {})
    const familia = getComputedStyle(raiz).getPropertyValue('--fonte-terminal').trim() || 'Caskaydia'
    await Promise.allSettled([400, 700].map(peso => document.fonts.load(`${peso} ${tamanhoFonte}px ${familia}`)))
    if (atual !== s) return
    s.familia = familia
    criarXterm(s)
    acomodar()
    conectar(s)
  }

  function criarXterm(s) {
    s.caixa = criar('div', 'term-xterm')
    tela.replaceChildren(s.caixa)
    s.term = new window.Terminal({
      allowProposedApi: true,
      disableStdin: true,
      fontFamily: `${s.familia}, Menlo, "Apple Symbols", monospace`,
      fontSize: tamanhoFonte,
      scrollback: 3000,
      theme: TEMA_XTERM,
    })
    s.term.loadAddon(new window.Unicode11Addon.Unicode11Addon())
    s.term.unicode.activeVersion = '11'
    s.term.open(s.caixa)
    s.term.textarea.tabIndex = -1
    s.term.textarea.setAttribute('inputmode', 'none')
    s.term.onRender(posicionar)
    s.term.onScroll(posicionar)
  }

  // Encerra a conexão. Se um envio está no meio, espera o Enter sair para a mesma sessão.
  function encerrar() {
    const s = atual
    if (!s) return
    atual = null
    s.fim = true
    pararInercia()
    clearTimeout(s.relogio)
    clearTimeout(s.pedido?.prazo)
    const { ws, term } = s
    Promise.resolve(s.alvo.envio).finally(() => ws?.close(1000)) // o envio tem prazo próprio
    term?.dispose()
    tela.replaceChildren()
    menu.hidden = copia.hidden = fim.hidden = balao.hidden = true
  }

  function fechar() {
    encerrar()
    cancelarEstado?.()
    cancelarEstado = null
    document.activeElement?.blur?.()
    raiz.hidden = true
  }

  /* ---------- cabeçalho e estados ---------- */

  function cabecalho() {
    const { projeto, posicao, total } = dados
    titulo.textContent = dados.titulo
    const desenho = iconeProjeto(projeto.icone)
    icone.replaceChildren(...(desenho ? [desenho] : []))
    icone.style.color = `var(${CORES[corProjeto(projeto.id)] ?? '--acento'})`
    const estado = ESTADOS[atual?.id === dados.sessao ? atual.estado : null]
    detalhe.textContent = [`${posicao} de ${total}`, estado ?? projeto.nome].join(' · ')
    detalhe.classList.toggle('esperando', estado === ESTADOS.waiting)
    anterior.disabled = seguinte.disabled = total < 2
  }

  function novoEstado(estado) {
    const itens = (estado?.projetos ?? []).flatMap(p => p.grupos.flatMap(g => g.itens))
    const quantos = itens.filter(item => item.estado === 'waiting').length
    esperando.textContent = quantos || ''
    const s = atual
    if (!s) return
    const item = itens.find(i => i.sessao === s.id)
    if (!item) return
    if (dados.sessao === s.id) dados.titulo = item.titulo
    if (s.estado !== item.estado) {
      s.estado = item.estado
      digitar.esperando(item.estado === 'waiting')
    }
    cabecalho()
  }

  // Faixa de aviso e véu, a partir do estado da ligação.
  function mostrar() {
    const s = atual
    if (!s) return
    let faixa = null
    let coberto = ''
    avisoAcao = null
    if (s.sumiu) faixa = ['Este terminal não existe mais.', 'Voltar', () => aoSair()]
    else if (s.saiu) faixa = ['Este terminal foi encerrado.', 'Voltar', () => aoSair()]
    else if (!s.anexado) {
      if (!s.falhas && !s.desde) coberto = 'Conectando…'
      else if (s.codigo === 4503) coberto = 'O OpenCove não está respondendo. Veja se ele está aberto no PC.'
      else if (Date.now() - s.desde > 15000) coberto = 'Não achei o seu PC. Veja se ele está ligado e com internet.'
      else coberto = 'Sem conexão. Tentando de novo…'
    } else if (!s.quer && !s.controle) {
      const quem = s.outroAparelho ? 'Em uso em outro aparelho.' : 'Em uso no PC. Se você digitar, o celular assume.'
      faixa = [quem, 'Ajustar ao celular', () => assumir(s)]
    }
    aviso.hidden = !faixa
    if (faixa) {
      avisoTexto.textContent = faixa[0]
      avisoBotao.textContent = faixa[1]
      avisoAcao = faixa[2]
    }
    veu.hidden = !coberto
    veu.firstChild.textContent = coberto
    digitar.ligado(!s.saiu && !s.sumiu)
  }

  /* ---------- conexão ---------- */

  const enviar = (s, mensagem) => {
    if (s.ws?.readyState !== WebSocket.OPEN) return false
    s.ws.send(JSON.stringify({ sessionId: s.id, ...mensagem }))
    return true
  }

  // Quem espera resposta de um envio fica sabendo que ela não vem.
  const desistir = s => [...s.envios.values()].forEach(responder => responder(false))

  function soltar(s) {
    desistir(s)
    clearTimeout(s.relogio)
    clearTimeout(s.pedido?.prazo)
    const ws = s.ws
    s.ws = null
    s.anexado = s.controle = false
    s.pedido = null
    ws?.close(1000)
  }

  function conectar(s) {
    if (s.fim || s.sumiu || !s.term || atual !== s) return
    soltar(s)
    if (document.hidden) return
    const ws = new WebSocket(ENDERECO, 'opencove-pty.v1')
    s.ws = ws
    s.ultima = Date.now()
    let fila = Promise.resolve() // uma mensagem por vez: a foto termina antes dos dados seguintes
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', protocolVersion: 1, client: { kind: 'web', version: 'celular' } }))
    ws.onmessage = evento => {
      if (s.ws !== ws) return
      s.ultima = Date.now()
      const mensagem = JSON.parse(evento.data)
      // Resposta de envio vale mesmo depois de trocar de terminal, e não espera a fila da tela.
      if (mensagem.type === 'enviado' || mensagem.type === 'nao_enviado') {
        s.envios.get(mensagem.id)?.(mensagem.type === 'enviado')
        return
      }
      if (s.fim) return
      fila = fila.then(() => s.ws === ws && !s.fim && tratar(s, ws, mensagem)).catch(erro => {
        if (s.ws === ws && !s.fim) falhou(s, erro)
      })
    }
    ws.onclose = evento => {
      if (s.ws !== ws) return
      desistir(s)
      if (s.fim) return
      if (evento.code === 4401) return irParaLogin()
      s.ws = null
      s.anexado = s.controle = false
      tentarDeNovo(s, evento.code)
    }
    mostrar()
  }

  function tentarDeNovo(s, codigo) {
    soltar(s)
    s.codigo = codigo
    s.desde ||= Date.now()
    s.falhas += 1
    s.relogio = setTimeout(() => conectar(s), Math.min(15000, 500 * 2 ** (s.falhas - 1)))
    mostrar()
  }

  function falhou(s, erro) {
    if (erro.code === 'login') return irParaLogin()
    if (erro.code === 'session.not_found') return sumiu(s)
    console.warn('terminal:', erro.code ?? erro.message)
    tentarDeNovo(s, erro.code === 'opencove' ? 4503 : 0)
  }

  function sumiu(s) {
    soltar(s)
    s.sumiu = true
    mostrar()
    setTimeout(() => atual === s && aoSair(), 2500)
  }

  async function foto(s, ws) {
    const tirada = await invocar('query', 'session.presentationSnapshot', { sessionId: s.id }) // já tem prazo
    if (s.ws !== ws || s.fim) return
    // Na fila de escrita do xterm, para não passar na frente do que ainda está sendo lido.
    s.term.write('', () => {
      s.term.reset()
      s.term.resize(tirada.cols, tirada.rows)
    })
    escrever(s.term, tirada.serializedScreen, posicionar)
    s.seq = tirada.appliedSeq
  }

  const redimensionar = (s, cols, rows) => s.term.write('', () => {
    if (s.term.cols !== cols || s.term.rows !== rows) s.term.resize(cols, rows)
    posicionar()
  })

  async function tratar(s, ws, m) {
    if (m.type === 'hello_ack') {
      await foto(s, ws)
      if (s.ws === ws) enviar(s, { type: 'attach', role: s.quer ? 'controller' : 'viewer', afterSeq: s.seq })
      return
    }
    if (m.type === 'error' && m.code === 'session.not_found') return sumiu(s)
    if (m.sessionId !== s.id) return
    switch (m.type) {
      case 'attached':
        s.anexado = true
        s.falhas = s.desde = 0
        s.controle = m.role === 'controller'
        s.outroAparelho = !s.controle && m.controller?.kind === 'web'
        if (s.quer) ajustar(s)
        mostrar()
        break
      case 'control_changed': {
        const tinha = s.controle
        s.controle = m.role === 'controller'
        s.outroAparelho = !s.controle && m.controller?.kind === 'web'
        // Perda enquanto o ajuste está em andamento é a passagem automática, não uma tomada.
        if (tinha && !s.controle && !s.pedido) s.quer = false
        // O controle voltou sozinho (o outro aparelho ou o PC saiu): ajusta de novo.
        if (!tinha && s.controle && !s.quer && !s.saiu) {
          s.quer = true
          ajustar(s)
        }
        mostrar()
        break
      }
      case 'resize_result':
        resultado(s, m)
        break
      case 'geometry':
        redimensionar(s, m.cols, m.rows)
        break
      case 'data': {
        if (m.seq <= s.seq) break
        s.seq = m.seq
        const fila = s.fila
        fila.tamanho += m.data.length
        escrever(s.term, m.data, () => { fila.tamanho -= m.data.length })
        // Saída mais rápida que o celular: joga a fila fora e recomeça da tela atual, sem reconectar.
        if (fila.tamanho > FILA_MAXIMA) {
          s.fila = { tamanho: 0 }
          s.term.dispose()
          criarXterm(s)
          await foto(s, ws)
        }
        break
      }
      case 'overflow':
        await foto(s, ws)
        break
      case 'exit':
        s.saiu = true
        s.quer = false
        mostrar()
        break
    }
  }

  /* ---------- tamanho ---------- */

  const celula = term => {
    const desenho = term.element?.querySelector('.xterm-screen')
    return { largura: (desenho?.offsetWidth ?? 0) / term.cols, altura: (desenho?.offsetHeight ?? 0) / term.rows }
  }

  // Colunas e linhas que cabem sem o teclado, sem contar avisos nem a segunda linha de teclas.
  function medir(s) {
    const { largura, altura } = celula(s.term)
    const cheia = alturasCheias.get(raiz.clientWidth) ?? window.innerHeight
    if (!largura || !altura || !tela.clientWidth) return null
    const cromo = (topo.offsetHeight || 48) + digitar.alturaFixa() + areaDeBaixo
    return {
      cols: Math.max(20, Math.floor((tela.clientWidth - 8) / largura)),
      rows: Math.max(8, Math.floor((cheia - cromo) / altura)),
    }
  }

  function ajustar(s, tentativa = 0) {
    if (atual !== s || !s.anexado || !s.quer || s.saiu) return
    const tamanho = medir(s)
    if (!tamanho) return requestAnimationFrame(() => ajustar(s, tentativa))
    clearTimeout(s.pedido?.prazo)
    const operationId = `celular-${Date.now().toString(36)}-${++pedidos}`
    s.pedido = { operationId, tentativa, prazo: setTimeout(() => resultado(s, { operationId }), 5000) }
    enviar(s, { type: 'request_control' })
    enviar(s, { type: 'resize', ...tamanho, reason: 'frame_commit', operationId })
  }

  function resultado(s, m) {
    const pedido = s.pedido
    if (!pedido || m.operationId !== pedido.operationId) return
    clearTimeout(pedido.prazo)
    s.pedido = null
    if (m.status === 'accepted') {
      s.controle = true
      if (m.geometry) redimensionar(s, m.geometry.cols, m.geometry.rows)
      if (!ler('aviso-estreita')) {
        guardar('aviso-estreita', true)
        balao.hidden = false
        setTimeout(() => { balao.hidden = true }, 4000)
      }
    } else if (pedido.tentativa < 2) {
      setTimeout(() => !s.pedido && ajustar(s, pedido.tentativa + 1), 500)
    } else if (!s.controle) {
      s.quer = false
    }
    mostrar()
  }

  function assumir(s) {
    s.quer = true
    s.seguir = true
    ajustar(s)
    mostrar()
  }

  function mudarFonte(passo) {
    tamanhoFonte = Math.min(FONTE.maior, Math.max(FONTE.menor, tamanhoFonte + passo))
    guardar('fonte', tamanhoFonte)
    numeroDaFonte()
    const s = atual
    if (!s?.term) return
    s.term.options.fontSize = tamanhoFonte
    requestAnimationFrame(() => {
      if (s.controle) ajustar(s)
      posicionar()
    })
  }

  function numeroDaFonte() {
    numero.textContent = tamanhoFonte
    diminuir.disabled = tamanhoFonte <= FONTE.menor
    aumentar.disabled = tamanhoFonte >= FONTE.maior
  }
  numeroDaFonte()

  // O que o digitar.js enxerga. Fica preso a esta sessão, mesmo depois de trocar de terminal.
  function alvoDe(s) {
    const pronto = () => s.ws?.readyState === WebSocket.OPEN && s.anexado && !s.saiu &&
      navigator.onLine && Date.now() - s.ultima < 15000
    // Digitar com o PC no controle assume e ajusta uma vez.
    const tomar = () => {
      if (s.fim) return
      s.seguir = true
      if (!s.pedido && (!s.quer || !s.controle)) assumir(s)
    }
    return {
      id: s.id,
      envio: null,
      colagem: () => s.term?.modes.bracketedPasteMode === true,
      cursorDeAplicacao: () => s.term?.modes.applicationCursorKeysMode === true,
      escrever(data) {
        if (!pronto()) return false
        tomar()
        return enviar(s, { type: 'write', data })
      },
      // Texto e Enter são uma operação só do auxiliar (spec §4.2). Resolve true só com 'enviado'.
      enviar(id, texto) {
        if (!pronto()) return Promise.resolve(false)
        tomar()
        return new Promise(resolver => {
          const responder = ok => {
            clearTimeout(prazo)
            s.envios.delete(id)
            resolver(ok)
          }
          const prazo = setTimeout(() => responder(false), PRAZO_DO_ENVIO)
          s.envios.set(id, responder)
          if (!enviar(s, { type: 'enviar', id, texto })) responder(false)
        })
      },
    }
  }

  /* ---------- vista e rolagem ---------- */

  function acomodar() {
    if (raiz.hidden) return
    const vista = medirVista()
    // Quem segue o teclado é o elemento de fora (#app); aqui só se guarda a altura sem ele.
    if (!vista.teclado && raiz.clientHeight) {
      alturasCheias.set(raiz.clientWidth, raiz.clientHeight)
      areaDeBaixo = regua.offsetHeight
    }
    raiz.classList.toggle('teclado', vista.teclado)
    raiz.classList.toggle('apertado', vista.teclado && vista.altura < 330)
    if (atual && vista.teclado !== atual.teclado) {
      atual.teclado = vista.teclado
      atual.seguir = true
    }
    posicionar()
  }

  // Desliza a vista para o cursor ficar à mostra; o terminal não muda de tamanho.
  function posicionar() {
    const s = atual
    if (!s?.term || !s.caixa) return
    const { largura, altura } = celula(s.term)
    if (!altura) return
    const buffer = s.term.buffer.active
    const sobraY = Math.max(0, s.term.rows * altura - tela.clientHeight)
    const sobraX = Math.max(0, s.term.cols * largura + 8 - tela.clientWidth)
    if (s.seguir) {
      s.x = Math.min(sobraX, Math.max(0, (buffer.cursorX + 4) * largura - tela.clientWidth))
      s.y = (buffer.cursorY + 4) * altura - tela.clientHeight
    }
    s.x = Math.max(0, Math.min(sobraX, s.x))
    s.y = Math.max(0, Math.min(sobraY, s.y))
    s.caixa.style.transform = s.x || s.y ? `translate(${-s.x}px, ${-s.y}px)` : ''
    const acima = buffer.viewportY < buffer.baseY
    fim.hidden = !(acima || (!s.seguir && sobraY - s.y > altura))
  }

  function irParaFim() {
    pararInercia()
    if (!atual?.term) return
    atual.seguir = true
    atual.term.scrollToBottom()
    posicionar()
  }

  let resto = 0 // pixels ainda não convertidos em linha ou página

  // dx e dy em pixels de dedo: dy positivo (dedo descendo) mostra o que está acima.
  function rolar(dx, dy, ponto) {
    const s = atual
    if (!s?.term) return
    const { largura, altura } = celula(s.term)
    if (!altura) return
    s.seguir = false
    s.x -= dx
    const buffer = s.term.buffer.active
    const comMouse = s.term.modes.mouseTrackingMode !== 'none'
    const historico = !comMouse && buffer.type === 'normal'
    const sobraY = Math.max(0, s.term.rows * altura - tela.clientHeight)
    const deslizar = () => {
      const antes = Math.max(0, Math.min(sobraY, s.y))
      s.y = Math.max(0, Math.min(sobraY, antes - dy))
      dy -= antes - s.y
    }
    // Primeiro mostra o que está escondido da própria tela; o que sobra rola o conteúdo.
    if (!(historico && dy < 0 && buffer.viewportY < buffer.baseY)) deslizar()
    resto += dy
    const passo = historico || comMouse ? altura : altura * 6
    const linhas = Math.trunc(resto / passo)
    resto -= linhas * passo
    if (historico) {
      const antes = buffer.viewportY
      if (linhas) s.term.scrollLines(-linhas)
      if (linhas < 0) { // chegou ao fim do histórico no meio do gesto
        dy = (linhas + (buffer.viewportY - antes)) * altura
        if (dy < 0) deslizar()
      }
    } else if (linhas && s.controle) {
      // Sem o controle não manda nada: rolar não é digitar e não toma o terminal do PC.
      const vezes = Math.min(10, Math.abs(linhas))
      let sequencia
      if (comMouse) {
        const caixa = s.caixa.getBoundingClientRect()
        const col = Math.max(1, Math.min(s.term.cols, Math.ceil((ponto.x - caixa.left) / largura)))
        const lin = Math.max(1, Math.min(s.term.rows, Math.ceil((ponto.y - caixa.top) / altura)))
        sequencia = `\x1b[<${linhas > 0 ? 64 : 65};${col};${lin}M`
      } else {
        sequencia = linhas > 0 ? '\x1b[5~' : '\x1b[6~'
      }
      enviar(s, { type: 'write', data: sequencia.repeat(vezes) })
    }
    posicionar()
  }

  let dedo = null
  let quadro = 0
  const pararInercia = () => cancelAnimationFrame(quadro)

  // preventDefault: tocar no terminal não dá foco ao xterm nem abre ou fecha o teclado.
  const engolir = evento => {
    evento.preventDefault()
    evento.stopPropagation()
  }
  tela.addEventListener('mousedown', engolir, { capture: true })
  tela.addEventListener('touchstart', evento => {
    engolir(evento)
    pararInercia()
    menu.hidden = true
    const toque = evento.touches[0]
    dedo = evento.touches.length === 1 ? { x: toque.clientX, y: toque.clientY, rastro: [], moveu: false } : null
    resto = 0
  }, { capture: true, passive: false })
  tela.addEventListener('touchmove', evento => {
    engolir(evento)
    if (!dedo) return
    const { clientX: x, clientY: y } = evento.touches[0]
    const dx = x - dedo.x
    const dy = y - dedo.y
    if (!dedo.moveu && Math.hypot(dx, dy) < 8) return
    dedo.moveu = true
    dedo.x = x
    dedo.y = y
    dedo.rastro.push({ quando: evento.timeStamp, dy })
    rolar(dx, dy, { x, y })
  }, { capture: true, passive: false })
  tela.addEventListener('touchend', evento => {
    engolir(evento)
    if (!dedo?.moveu) return
    const ponto = { x: dedo.x, y: dedo.y }
    const recentes = dedo.rastro.filter(r => evento.timeStamp - r.quando < 100)
    let velocidade = recentes.reduce((soma, r) => soma + r.dy, 0) / 100 // pixels por milissegundo
    let antes = performance.now()
    const deslizar = agora => {
      const passou = Math.min(50, Math.max(0, agora - antes))
      antes = agora
      velocidade *= Math.exp(-passou / 250)
      if (Math.abs(velocidade) < 0.05) return
      rolar(0, velocidade * passou, ponto)
      quadro = requestAnimationFrame(deslizar)
    }
    quadro = requestAnimationFrame(deslizar)
    dedo = null
  }, { capture: true, passive: false })

  /* ---------- copiar ---------- */

  function abrirCopia() {
    menu.hidden = true
    const buffer = atual?.term?.buffer.active
    if (!buffer) return
    let texto = ''
    for (let i = 0; i < buffer.length; i += 1) {
      const continua = buffer.getLine(i + 1)?.isWrapped
      texto += buffer.getLine(i).translateToString(!continua) + (continua ? '' : '\n')
    }
    copiaTexto.textContent = texto.replace(/\ufe0e/g, '').trimEnd()
    copiarTudo.textContent = 'Copiar tudo'
    copia.hidden = false
    copiaTexto.scrollTop = copiaTexto.scrollHeight
  }

  /* ---------- mudanças de tela e de rede ---------- */

  aoMudarVista(acomodar)
  new ResizeObserver(() => {
    acomodar()
  }).observe(elemento)
  new ResizeObserver(posicionar).observe(tela)

  // Só girar muda o tamanho sozinho: compara a largura, que o teclado não altera.
  let largura = 0
  let giro = null
  new ResizeObserver(() => {
    const nova = tela.clientWidth
    if (!nova || nova === largura) return
    const primeira = !largura
    largura = nova
    if (primeira) return
    clearTimeout(giro)
    giro = setTimeout(() => {
      acomodar()
      if (atual?.controle) ajustar(atual)
    }, 250)
  }).observe(tela)

  const voltar = () => {
    if (atual && !atual.ws && !document.hidden) {
      clearTimeout(atual.relogio)
      atual.falhas = atual.desde = 0
      conectar(atual)
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return voltar()
    if (atual) {
      soltar(atual)
      mostrar()
    }
  })
  window.addEventListener('pageshow', voltar)
  window.addEventListener('pagehide', () => atual && soltar(atual))
  window.addEventListener('online', () => {
    if (!atual) return
    soltar(atual) // a rede mudou: a conexão antiga pode estar morta
    voltar()
  })
  window.addEventListener('offline', () => {
    if (atual) tentarDeNovo(atual, 0)
  })
  setInterval(() => {
    const s = atual
    if (!s || document.hidden) return
    if (s.ws && Date.now() - s.ultima > 25000) tentarDeNovo(s, 0)
    else if (!s.anexado) mostrar()
  }, 1000)

  return { abrir, fechar }
}
