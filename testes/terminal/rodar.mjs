// Testes do terminal e da digitação (spec §8: 3, 4, 5, 6, 8, 9, 13 e 14) no OpenCove de teste.
// O último teste usa a página inteira com o servidor.py e o testes/frente.py.
// Uso: node testes/terminal/rodar.mjs [filtro]   (MUNDO=pasta do OpenCove isolado; CAPTURAS=pasta)
import assert from 'node:assert/strict'
import { spawn as iniciar } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { abrirNavegador, dormir } from './cdp.mjs'
import { iniciarRepasse } from './repasse.mjs'

const SCRATCH = path.join(process.env.XDG_CACHE_HOME ?? path.join(process.env.HOME, '.cache'), 'opencove-celular')
fs.mkdirSync(SCRATCH, { recursive: true })
const MUNDO = process.env.MUNDO ?? SCRATCH + '/mundo-B2'
const CAPTURAS = process.env.CAPTURAS ?? SCRATCH + '/capturas/b2'
const PORTA_OPENCOVE = 47903
const PORTA = 47923
const BASE = `http://127.0.0.1:${PORTA}`
const AQUI = import.meta.dirname
const TMP = fs.mkdtempSync(SCRATCH + '/teste-terminal-')
const lib = await import(MUNDO + '/lib.mjs')

/* ---------- ambiente ---------- */

const opencove = iniciar(MUNDO + '/start.sh', { detached: true, stdio: 'ignore' })
let repasse, nav, pc, cookie
const reais = []
const limpar = () => {
  nav?.fechar()
  repasse?.parar()
  reais.forEach(p => p.kill())
  try { process.kill(-opencove.pid) } catch {}
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
process.on('SIGINT', () => { limpar(); process.exit(1) })

async function ligar() {
  for (let i = 0; ; i++) {
    const r = await lib.login().catch(() => null)
    if (r?.cookie) return r.cookie
    if (i > 100) throw new Error('OpenCove de teste não respondeu na porta ' + PORTA_OPENCOVE)
    await dormir(100)
  }
}

const invocar = (kind, id, payload) => lib.invoke(cookie, kind, id, payload).then(r => {
  assert(r.ok, `${id}: ${r.error?.code}`)
  return r.value
})
const tela = async sessao => invocar('query', 'session.presentationSnapshot', { sessionId: sessao })
const digitarNoPc = (sessao, data) => pc.send({ type: 'write', sessionId: sessao, data })
const esperarAte = async (fn, nome, ms = 6000) => {
  const fim = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > fim) throw new Error('não aconteceu: ' + nome)
    await dormir(60)
  }
}

// Um terminal com o PC anexado em 120x40.
async function novoTerminal() {
  const sessao = await lib.spawn(cookie)
  pc.send({ type: 'attach', sessionId: sessao, role: 'controller' })
  pc.send({ type: 'resize', sessionId: sessao, cols: 120, rows: 40, reason: 'frame_commit' })
  await esperarAte(async () => (await tela(sessao)).cols === 120, 'terminal pronto')
  digitarNoPc(sessao, "PS1='$ '; clear\r")
  return sessao
}

async function programa(sessao, opcoes = '') {
  const log = path.join(TMP, sessao + '.log')
  fs.writeFileSync(log, '')
  digitarNoPc(sessao, `python3 ${AQUI}/tui.py --log ${log} ${opcoes}\r`)
  await esperarAte(async () => (await tela(sessao)).serializedScreen.includes('programa de teste'), 'programa de teste')
  return () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map(JSON.parse).join('')
}

const textoDaTela = `(() => [...document.querySelectorAll('.xterm-rows > div')].map(d => d.textContent.replaceAll('\\u00a0', ' ').replaceAll('\\ufe0e', '')).join('\\n'))()`
const temNaTela = (texto, ms) => nav.ate(`${textoDaTela}.includes(${JSON.stringify(texto)})`, ms, 'na tela: ' + texto)
const enviadas = tipo => repasse.enviadas.filter(m => m.type === tipo)
const geometria = () => nav.avaliar(`(() => {
  const s = document.querySelector('.xterm-screen'), t = document.querySelector('.term-tela')
  const linhas = document.querySelectorAll('.xterm-rows > div')
  return { largura: s.offsetWidth, altura: s.offsetHeight, telaL: t.clientWidth, telaA: t.clientHeight, linhas: linhas.length,
    esquerda: s.getBoundingClientRect().left, direita: s.getBoundingClientRect().right, topo: s.getBoundingClientRect().top,
    telaTopo: t.getBoundingClientRect().top, janela: innerWidth,
    letra: parseFloat(getComputedStyle(document.querySelector('.xterm-rows')).fontSize) } })()`)

// Abre a página limpa no tamanho pedido, já no terminal.
async function abrir(lista, { largura = 430, altura = 932 } = {}) {
  await nav.cdp('Page.navigate', { url: 'about:blank' })
  await nav.tamanho(largura, altura)
  await nav.cdp('Page.navigate', { url: BASE + '/celular/' })
  await nav.ate('!!window.abrir', 6000, 'página carregada')
  await nav.avaliar(`localStorage.clear(); localStorage.setItem('celular:aviso-estreita', 'true'); window.abrir(${JSON.stringify(lista.map((sessao, i) => ({ sessao, titulo: 'terminal-' + (i + 1) })))})`)
  repasse.enviadas.length = 0
  await ajustado(lista[0])
}
// Espera o PC enxergar o tamanho do celular e a tela da página acompanhar.
async function ajustado(sessao) {
  return esperarAte(async () => {
    const r = enviadas('resize').filter(m => m.sessionId === sessao).at(-1)
    if (!r) return false
    const t = await tela(sessao)
    const linhas = await nav.avaliar(`document.querySelectorAll('.xterm-rows > div').length`)
    return t.cols === r.cols && t.rows === r.rows && linhas === r.rows && r
  }, 'terminal ajustado ao celular')
}

const tecladoAberto = async (largura = 430, altura = 596) => {
  await nav.tocar('.digitar textarea')
  await nav.ate(`document.activeElement?.tagName === 'TEXTAREA'`)
  await nav.tamanho(largura, altura)
  await nav.ate(`document.querySelector('.term').classList.contains('teclado')`, 3000, 'teclado aberto')
  await dormir(400)
}
const enviarTexto = async texto => {
  await nav.tocar('.digitar textarea')
  await nav.escrever(texto)
  await nav.tocar('.digitar .enviar')
}
const campo = `document.querySelector('.digitar textarea')`
const faixa = `(document.querySelector('.term-aviso').hidden ? '' : document.querySelector('.term-aviso span').textContent)`
const veu = `(document.querySelector('.term-veu').hidden ? '' : document.querySelector('.term-veu').textContent)`
const esconder = sim => nav.avaliar(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${sim} }); document.dispatchEvent(new Event('visibilitychange'))`)

/* ---------- testes ---------- */

const testes = []
const teste = (nome, fn) => testes.push({ nome, fn })

teste('3: abre ajustado, letra de 13 px, sem corte à direita', async () => {
  const s = await novoTerminal()
  await programa(s, '--mouse')
  for (const [largura, altura, nome] of [[430, 932, 'retrato'], [932, 430, 'deitado']]) {
    await abrir([s], { largura, altura })
    await temNaTela('programa de teste')
    await dormir(300)
    const g = await geometria()
    const r = enviadas('resize').at(-1)
    assert(g.letra >= 13, 'letra ' + g.letra)
    assert(g.esquerda >= 0 && g.direita <= g.janela, `corte: tela de ${g.esquerda} a ${g.direita} em ${g.janela}`)
    assert(g.telaL - g.largura < 24, `sobra de largura ${g.telaL - g.largura}`)
    assert(g.altura <= g.telaA + 1, `linhas cortadas: ${g.altura} em ${g.telaA}`)
    assert(largura === 430 ? r.cols >= 50 && r.rows >= 40 : r.cols >= 100 && r.rows >= 18, `${nome}: ${r.cols}x${r.rows}`)
    console.log(`     ${nome}: ${r.cols}x${r.rows}, letra ${g.letra}px, célula ${(g.largura / r.cols).toFixed(2)}px`)
    // Símbolos que faltam na Caskaydia não podem desalinhar: cada trecho ocupa exatamente as suas colunas.
    const desvio = await nav.avaliar(`(() => {
      const linha = [...document.querySelectorAll('.xterm-rows > div')].find(d => d.textContent.includes('Símbolos'))
      const celula = document.querySelector('.xterm-screen').offsetWidth / ${r.cols}
      return Math.max(...[...linha.querySelectorAll('span')].map(s => Math.abs(s.getBoundingClientRect().width - [...s.textContent.replaceAll('\\ufe0e', '')].length * celula)))
    })()`)
    assert(desvio < 4, 'linha dos símbolos desalinhada em ' + desvio + 'px')
    await nav.captura(`${CAPTURAS}/1-terminal-${nome}.png`)
  }
})

teste('4: envia sem alterar o texto; várias linhas chegam como um bloco', async () => {
  const s = await novoTerminal()
  await abrir([s])
  const atributos = await nav.avaliar(`['spellcheck','autocorrect','autocapitalize','autocomplete'].map(a => ${campo}.getAttribute(a)).join() + ',' + getComputedStyle(${campo}).fontSize`)
  assert.equal(atributos, 'false,off,off,off,16px')
  await enviarTexto('echo “a—b” ‘c’')
  await nav.ate(`${campo}.value === ''`)
  await temNaTela('a--b c')
  assert.deepEqual(enviadas('enviar').map(m => [m.texto, m.sessionId]), [['\x1b[200~echo "a--b" \'c\'\x1b[201~', s]])
  assert.equal(enviadas('write').length, 0)

  const log = await programa(s)
  await nav.ate(`${textoDaTela}.includes('programa de teste')`)
  await enviarTexto('primeira\nsegunda\x1b[201~')
  await esperarAte(() => log().endsWith('\r'), 'Enter no programa')
  assert.equal(log(), '\x1b[200~primeira\rsegunda[201~\x1b[201~\r')

  // Sem colagem entre marcas, várias linhas não são enviadas.
  digitarNoPc(s, 'Q')
  await dormir(300)
  digitarNoPc(s, "bind 'set enable-bracketed-paste off'; clear\r")
  await nav.tocar('.term-aviso button')
  await ajustado(s)
  await dormir(500)
  repasse.enviadas.length = 0
  await enviarTexto('um\ndois')
  await nav.ate(`document.querySelector('.digitar-aviso').textContent.includes('várias linhas')`)
  assert.equal(enviadas('write').length + enviadas('enviar').length, 0)
  assert.equal(await nav.avaliar(`${campo}.value`), 'um\ndois')
})

teste('4: sem conexão o texto fica no campo e não é reenviado sozinho', async () => {
  const s = await novoTerminal()
  await abrir([s])
  repasse.fora = true
  repasse.cortar()
  await nav.ate(`!!${veu}`, 4000, 'aviso de conexão')
  await nav.captura(`${CAPTURAS}/6-sem-conexao.png`)
  await enviarTexto('echo nao-pode')
  await nav.ate(`document.querySelector('.digitar-aviso').textContent === 'Não foi enviado. Toque em Enviar de novo.'`)
  assert.equal(await nav.avaliar(`${campo}.value`), 'echo nao-pode')
  repasse.fora = false
  repasse.enviadas.length = 0
  await nav.ate(`!${veu}`, 12000, 'reconexão')
  await dormir(500)
  assert.equal(enviadas('write').length + enviadas('enviar').length, 0, 'reenviou sozinho')
  await nav.tocar('.digitar .enviar')
  await temNaTela('nao-pode')
})

teste('5: trocar de terminal nunca manda texto para o errado', async () => {
  const a = await novoTerminal()
  const b = await novoTerminal()
  await abrir([a, b])
  await nav.tocar('.digitar textarea')
  await nav.escrever('echo so-no-A')
  await nav.tocar('.term-seguinte')
  await ajustado(b)
  assert.equal(await nav.avaliar(`${campo}.value`), '', 'rascunho do A apareceu no B')
  await nav.tocar('.term-anterior')
  await ajustado(a)
  assert.equal(await nav.avaliar(`${campo}.value`), 'echo so-no-A')
  repasse.enviadas.length = 0
  // Troca no meio do envio: o Enter ainda vai para o A.
  await nav.tocar('.digitar .enviar')
  await nav.tocar('.term-seguinte')
  await ajustado(b)
  await esperarAte(async () => (await tela(a)).serializedScreen.includes('\nso-no-A'), 'executou no A')
  assert.deepEqual(enviadas('enviar').map(m => m.sessionId), [a])
  assert(!(await tela(b)).serializedScreen.includes('so-no-A'))
  assert.equal(await nav.avaliar(`document.querySelector('.term-nome small').textContent`), '2 de 2 · Projeto')
  // ☰ e voltar chegam a quem abriu.
  await nav.tocar('.term-barra')
  await nav.tocar('.term-voltar')
  assert.deepEqual(await nav.avaliar('window.chamadas.slice(-2)'), ['barra', 'sair'])
  await esperarAte(() => repasse.conexoes.size === 0, 'conexões fechadas ao sair')
})

teste('6: teclado não muda o tamanho e o cursor fica à vista', async () => {
  const s = await novoTerminal()
  await programa(s, '--mouse')
  await abrir([s])
  await temNaTela('programa de teste')
  repasse.enviadas.length = 0
  await tecladoAberto()
  const cursor = await nav.avaliar(`(() => { const c = document.querySelector('.xterm-rows .xterm-cursor') ?? [...document.querySelectorAll('.xterm-rows > div')].find(d => d.textContent.includes('>'))
    const r = c.getBoundingClientRect(), t = document.querySelector('.term-tela').getBoundingClientRect(), e = document.querySelector('.digitar').getBoundingClientRect()
    return { acima: r.top - t.top, abaixo: t.bottom - r.bottom, fundo: e.bottom, janela: innerHeight } })()`)
  assert(cursor.acima >= 0 && cursor.abaixo >= 0, 'cursor fora da vista ' + JSON.stringify(cursor))
  assert(cursor.fundo <= cursor.janela + 1, 'campo escondido pelo teclado')
  assert((await geometria()).telaA > 250)
  await nav.captura(`${CAPTURAS}/2-teclado-retrato.png`)
  // Arrastar para baixo mostra o topo da própria tela antes de rolar o programa.
  await nav.arrastar(200, 150, 500)
  const g = await geometria()
  assert(Math.abs(g.topo - g.telaTopo) < 2, 'não chegou ao topo da tela')
  await nav.tocar('.digitar textarea')
  await dormir(100)
  assert.equal(await nav.avaliar('document.activeElement?.tagName'), 'TEXTAREA')
  // Tocar no terminal não fecha o teclado.
  await nav.tocarPonto({ x: 200, y: 200 })
  assert.equal(await nav.avaliar('document.activeElement?.tagName'), 'TEXTAREA', 'toque no terminal tirou o foco')
  await nav.tecla('…')
  await dormir(300)
  assert.equal(await nav.avaliar('document.activeElement?.tagName'), 'TEXTAREA', 'tecla tirou o foco')
  await nav.captura(`${CAPTURAS}/3-teclado-mais-teclas.png`)
  await nav.tamanho(430, 932)
  await dormir(600)
  assert.equal(enviadas('resize').length, 0, 'teclado gerou resize')

  await abrir([s], { largura: 932, altura: 430 })
  await temNaTela('programa de teste')
  repasse.enviadas.length = 0
  await tecladoAberto(932, 215)
  assert((await geometria()).telaA > 100, 'deitado com teclado sobrou pouco')
  await nav.captura(`${CAPTURAS}/4-teclado-deitado.png`)
  assert.equal(enviadas('resize').length, 0, 'teclado gerou resize deitado')
})

teste('letra e giro mudam o tamanho; copiar mostra o texto', async () => {
  const s = await novoTerminal()
  digitarNoPc(s, 'clear; seq -f "linha-%g" 1 80\r')
  await abrir([s])
  const antes = enviadas('resize').at(-1) ?? (await ajustado(s))
  await nav.tocar('.term-opcoes')
  await nav.captura(`${CAPTURAS}/7-menu.png`)
  await nav.tocar('.term-maior')
  await nav.tocar('.term-maior')
  const maior = await esperarAte(async () => { const t = await tela(s); return t.cols < antes.cols && t }, 'letra maior')
  assert.equal((await geometria()).letra, 15)
  console.log(`     15px: ${maior.cols}x${maior.rows}`)
  await nav.tocar('.term-copiar')
  const copiado = await nav.avaliar(`document.querySelector('.term-copia pre').textContent`)
  assert(copiado.includes('linha-1\n') && copiado.includes('linha-80'), 'histórico incompleto')
  await nav.captura(`${CAPTURAS}/8-copiar.png`)
  await nav.tocar('.term-fechar')
  await nav.tamanho(932, 430)
  await esperarAte(async () => (await tela(s)).cols > 80, 'girou')
})

teste('13: cada tecla da barra manda a sequência certa; setas repetem; Ctrl C pede confirmação', async () => {
  const s = await novoTerminal()
  const log = await programa(s, '--mouse')
  await abrir([s])
  await temNaTela('programa de teste')
  repasse.enviadas.length = 0
  const manda = async (rotulo, esperado) => {
    const antes = enviadas('write').length
    await nav.tecla(rotulo)
    await esperarAte(() => enviadas('write').length > antes, rotulo)
    assert.equal(enviadas('write').slice(antes).map(m => m.data).join(''), esperado, rotulo)
  }
  for (const [r, e] of [['Esc', '\x1b'], ['⇧Tab', '\x1b[Z'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['Enter', '\r'], ['/', '/']]) await manda(r, e)
  await nav.tecla('…')
  await nav.captura(`${CAPTURAS}/5-mais-teclas.png`)
  for (const [r, e] of [['1', '1'], ['2', '2'], ['3', '3'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['⌫', '\x7f'], ['Tab', '\t'], ['Nova linha', '\n'], ['PgUp', '\x1b[5~'], ['PgDn', '\x1b[6~']]) await manda(r, e)
  const alturas = await nav.avaliar(`[...document.querySelectorAll('.tecla, .enviar, .term-topo > button')].filter(b => b.offsetParent).map(b => Math.min(b.offsetWidth, b.offsetHeight))`)
  assert(Math.min(...alturas) >= 44, 'alvo menor que 44px: ' + Math.min(...alturas))

  const antesDaSeta = enviadas('write').length
  await nav.tocar(`([...document.querySelectorAll('.tecla')].find(b => b.textContent === '↑'))`, 800)
  const repetidas = enviadas('write').length - antesDaSeta
  assert(repetidas >= 4, 'seta não repetiu: ' + repetidas)
  await dormir(300)
  assert.equal(enviadas('write').length - antesDaSeta, repetidas, 'continuou repetindo depois de soltar')

  await manda('Ctrl C', '\x03')
  const antes = enviadas('write').length
  await nav.tecla('Ctrl C')
  await nav.ate(`!document.querySelector('.digitar-confirma').hidden`)
  await nav.captura(`${CAPTURAS}/9-ctrl-c.png`)
  assert.equal(enviadas('write').length, antes, 'segundo Ctrl C saiu sem confirmar')
  await nav.tecla('Apertar de novo')
  await esperarAte(() => enviadas('write').length === antes + 1, 'Ctrl C confirmado')
  await esperarAte(() => log().includes('\x1b[Z') && log().split('\x03').length === 3, 'chegou ao programa')
  // Arrasto começado numa tecla não digita.
  const p = await nav.centro(`([...document.querySelectorAll('.tecla')].find(b => b.textContent === 'Esc'))`)
  await nav.arrastar(p.x, p.y, -200)
  assert.equal(enviadas('write').length, antes + 1)
})

teste('13: agente esperando resposta abre a segunda linha', async () => {
  const s = await novoTerminal()
  await abrir([s])
  const estado = e => ({ projetos: [{ id: 'p1', nome: 'x', icone: null, grupos: [{ id: null, itens: [{ sessao: s, titulo: 'revisar', estado: e }] }] }] })
  repasse.estado = estado('waiting')
  await nav.ate(`!document.querySelector('.teclas-extras').hidden`)
  assert.equal(await nav.avaliar(`document.querySelector('.term-nome small').textContent`), '1 de 1 · esperando você')
  assert.equal(await nav.avaliar(`document.querySelector('.term-barra b').textContent`), '1')
  await nav.captura(`${CAPTURAS}/10-esperando.png`)
  repasse.estado = estado('working')
  await nav.ate(`document.querySelector('.teclas-extras').hidden`)
  repasse.estado = { projetos: [] }
})

teste('13: arrastar rola na tela normal, com mouse e na tela alternada', async () => {
  const s = await novoTerminal()
  digitarNoPc(s, 'clear; seq -f "linha-%g" 1 200\r')
  await abrir([s])
  await temNaTela('linha-200')
  repasse.enviadas.length = 0
  await nav.arrastar(200, 300, 300)
  assert(!(await nav.avaliar(textoDaTela)).includes('linha-200'), 'não rolou o histórico')
  assert.equal(enviadas('write').length, 0)
  await nav.tocar('.term-fim')
  await temNaTela('linha-200')

  for (const [opcoes, esperado, contrario] of [['--mouse', /^(\x1b\[<64;\d+;\d+M)+$/, /^(\x1b\[<65;\d+;\d+M)+$/], ['', /^(\x1b\[5~)+$/, /^(\x1b\[6~)+$/]]) {
    const log = await programa(s, opcoes)
    await temNaTela('programa de teste')
    await nav.tocar('.term-aviso button').catch(() => {}) // o PC digitou para abrir o programa
    await ajustado(s)
    await dormir(400)
    repasse.enviadas.length = 0
    const escrito = () => enviadas('write').map(m => m.data).join('')
    await nav.arrastar(200, 300, 300)
    assert.match(escrito(), esperado)
    repasse.enviadas.length = 0
    await nav.arrastar(200, 500, -300)
    assert.match(escrito(), contrario)
    assert(log().length > 0)
    digitarNoPc(s, 'Q')
    await dormir(300)
  }
})

teste('PC assume: o celular avisa, não briga, e volta a ajustar quando se digita', async () => {
  const s = await novoTerminal()
  await abrir([s])
  digitarNoPc(s, 'echo do-pc\r')
  pc.send({ type: 'resize', sessionId: s, cols: 110, rows: 30, reason: 'frame_commit' })
  await nav.ate(`${faixa} === 'Em uso no PC. Se você digitar, o celular assume.'`)
  repasse.enviadas.length = 0
  await dormir(800)
  assert.equal(enviadas('resize').length + enviadas('request_control').length, 0, 'brigou pelo controle')
  assert.equal((await tela(s)).cols, 110)
  await nav.arrastar(200, 300, 200) // rolar não toma o controle
  await nav.captura(`${CAPTURAS}/11-em-uso-no-pc.png`)
  // Volta do segundo plano continua sem assumir.
  await esconder(true)
  await esperarAte(() => repasse.conexoes.size === 0, 'fechou ao esconder')
  await esconder(false)
  await esperarAte(() => enviadas('attach').length === 1, 'reconectou')
  await dormir(600)
  assert.equal(enviadas('resize').length, 0)
  assert.equal(enviadas('attach')[0].role, 'viewer')
  await nav.ate(`!!${faixa}`)
  // Ao digitar, assume e ajusta uma vez.
  repasse.enviadas.length = 0
  await nav.tecla('Enter')
  await ajustado(s)
  assert.equal(enviadas('resize').length, 1)
  await nav.ate(`!${faixa}`)
})

teste('volta do segundo plano e queda: reassume e ajusta se tinha o controle', async () => {
  const s = await novoTerminal()
  await abrir([s])
  const meu = enviadas('resize').at(-1) ?? (await ajustado(s))
  for (const volta of [
    async () => { await esconder(true); await esperarAte(() => repasse.conexoes.size === 0, 'fechou'); return () => esconder(false) },
    async () => { repasse.cortar(); return () => {} },
  ]) {
    const mostrar = await volta()
    // O PC fica com o controle no intervalo e devolve o tamanho, como o auxiliar faz.
    pc.send({ type: 'request_control', sessionId: s })
    pc.send({ type: 'resize', sessionId: s, cols: 120, rows: 40, reason: 'frame_commit' })
    await esperarAte(async () => (await tela(s)).cols === 120, 'tamanho do PC')
    repasse.enviadas.length = 0
    await mostrar()
    await esperarAte(async () => (await tela(s)).cols === meu.cols, 'reassumiu', 10000)
    await nav.ate(`!${faixa} && !${veu}`)
  }
})

teste('25 s sem mensagem: conexão morta é trocada', async () => {
  const s = await novoTerminal()
  await abrir([s])
  const [velha] = repasse.conexoes
  velha.muda = true
  repasse.enviadas.length = 0
  await nav.avaliar(`(() => { const agora = Date.now; Date.now = () => agora() + 26000; setTimeout(() => { Date.now = agora }, 1500) })()`)
  await esperarAte(() => enviadas('attach').length === 1, 'nova conexão')
  velha.tela.destroy()
  velha.opencove.destroy()
})

teste('8: saída contínua ao abrir e reconectar, sem linha perdida ou repetida', async () => {
  const s = await novoTerminal()
  digitarNoPc(s, 'clear; i=0; while [ $i -lt 1500 ]; do i=$((i+1)); echo "n-$i"; sleep 0.002; done; echo pronto\r')
  await nav.cdp('Page.navigate', { url: 'about:blank' })
  await abrir([s])
  for (let i = 0; i < 2; i++) {
    await dormir(500)
    repasse.cortar()
    await nav.ate(`!!${veu}`, 3000)
    await nav.ate(`!${veu}`, 6000)
  }
  await temNaTela('pronto', 20000)
  await nav.tocar('.term-opcoes')
  await nav.tocar('.term-copiar')
  const numeros = (await nav.avaliar(`document.querySelector('.term-copia pre').textContent`)).split('\n').filter(l => /^n-\d+$/.test(l)).map(l => +l.slice(2))
  assert.equal(numeros.at(-1), 1500)
  const furos = numeros.filter((n, i) => i && n !== numeros[i - 1] + 1)
  assert.deepEqual(furos, [], `linhas fora de ordem (de ${numeros[0]} a ${numeros.at(-1)})`)
  assert(numeros.length > 1000, 'poucas linhas: ' + numeros.length)
})

teste('14: saída contínua sem tarefa acima de 200 ms', async () => {
  const s = await novoTerminal()
  await abrir([s])
  // Tarefas longas do navegador. A espera ocupada no começo prova que a medida está funcionando.
  await nav.avaliar(`window.longas = []; new PerformanceObserver(l => window.longas.push(...l.getEntries().map(e => e.duration))).observe({ entryTypes: ['longtask'] })`)
  await nav.avaliar(`setTimeout(() => { const fim = performance.now() + 80; while (performance.now() < fim); })`)
  await nav.ate('window.longas.length > 0', 3000, 'medida de tarefas funcionando')
  await nav.avaliar('window.longas.length = 0')
  await nav.cdp('Emulation.setCPUThrottlingRate', { rate: 4 })
  try {
    digitarNoPc(s, 'timeout 2 yes "uma linha de saída contínua com alguma largura para encher a tela ✻ ⏺"; echo fim-$((40+2))\r')
    await temNaTela('fim-42', 60000)
    const maior = await nav.avaliar('window.longas.reduce((a, b) => Math.max(a, b), 0)')
    console.log(`     maior tarefa: ${Math.round(maior)} ms (processador 4x mais lento; 0 = nenhuma acima de 50 ms)`)
    assert(maior < 200, 'tarefa de ' + maior + ' ms')
  } finally {
    await nav.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
})

teste('9: terminal encerrado fica só leitura; inexistente volta à lista', async () => {
  const s = await novoTerminal()
  await abrir([s])
  digitarNoPc(s, 'echo tchau; exit\r')
  await nav.ate(`${faixa} === 'Este terminal foi encerrado.'`)
  assert(await nav.avaliar(`${campo}.disabled && [...document.querySelectorAll('.digitar button')].every(b => b.disabled)`))
  await temNaTela('tchau')
  await nav.captura(`${CAPTURAS}/12-encerrado.png`)

  await nav.avaliar(`window.chamadas.length = 0; window.abrir([{ sessao: 'nao-existe', titulo: 'sumido' }])`)
  await nav.ate(`${faixa} === 'Este terminal não existe mais.'`)
  await nav.captura(`${CAPTURAS}/13-inexistente.png`)
  repasse.enviadas.length = 0
  await nav.ate(`window.chamadas.includes('sair')`, 5000)
  await dormir(1200)
  assert.equal(enviadas('hello').length, 0, 'repetiu depois de não achar')
})

teste('9: OpenCove fora do ar espaça as tentativas; sem login vai para a senha', async () => {
  const s = await novoTerminal()
  await abrir([s])
  repasse.fora = true
  repasse.cortar()
  await nav.ate(`${veu}.startsWith('O OpenCove não está respondendo')`)
  await nav.captura(`${CAPTURAS}/14-opencove-fora.png`)
  let tentativas = 0
  const contar = setInterval(() => {}, 1000)
  await nav.avaliar(`window.tentativas = 0; const W = WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); window.tentativas++ } }`)
  await dormir(3000)
  clearInterval(contar)
  tentativas = await nav.avaliar('window.tentativas')
  assert(tentativas <= 3, 'tentou ' + tentativas + ' vezes em 3 s')
  repasse.fora = false
  repasse.semLogin = true
  await nav.ate(`location.pathname === '/auth/login' && location.search.includes('celular')`, 12000, 'página de senha')
  repasse.semLogin = false
})

/* ---------- revisão 5 ---------- */

// Cada execução acrescenta um "x": texto repetido ou emendado muda o conteúdo.
const execucoes = arquivo => fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8') : ''
async function cortarNoEnvio(sessao, cortar) {
  for (const atraso of [0, 100, 250]) {
    const arquivo = path.join(TMP, `corte-${sessao}-${atraso}`)
    await nav.tocar('.digitar textarea')
    await nav.escrever('echo x >> ' + arquivo)
    await nav.tocar('.digitar .enviar')
    await dormir(atraso)
    cortar()
    await nav.ate(`document.querySelector('.digitar-aviso').textContent === 'Não foi enviado. Toque em Enviar de novo.'`, 7000, 'aviso no corte a ' + atraso)
    assert.equal(await nav.avaliar(`${campo}.value`), 'echo x >> ' + arquivo)
    await nav.ate(`!${veu}`, 10000, 'reconexão')
    await dormir(600)
    await nav.tocar('.digitar .enviar')
    await nav.ate(`${campo}.value === ''`, 7000, 'campo limpo no corte a ' + atraso)
    await dormir(700)
    assert.equal(execucoes(arquivo), 'x\n', `corte a ${atraso} ms: esperava uma execução`)
  }
}

teste('4: cortar a conexão a 0, 100 e 250 ms e reenviar executa uma vez', async () => {
  const s = await novoTerminal()
  await abrir([s])
  await cortarNoEnvio(s, () => repasse.cortar())
})

teste('aviso e rascunho ficam na sessão que enviou', async () => {
  const a = await novoTerminal()
  const b = await novoTerminal()
  await abrir([a, b])
  const aviso = `document.querySelector('.digitar-aviso').textContent`
  // Falha de A depois de ir para B: nada aparece em B.
  repasse.envioMudo = true
  await nav.tocar('.digitar textarea')
  await nav.escrever('echo do-A')
  await nav.tocar('.digitar .enviar')
  await nav.tocar('.term-seguinte')
  await ajustado(b)
  await dormir(5500)
  assert.equal(await nav.avaliar(aviso), '')
  assert.equal(await nav.avaliar(`${campo}.value`), '')
  assert(!(await nav.avaliar(`document.querySelector('.digitar .enviar').disabled`)), 'B travado')
  await nav.tocar('.term-anterior')
  await ajustado(a)
  assert.equal(await nav.avaliar(aviso), 'Não foi enviado. Toque em Enviar de novo.')
  assert.equal(await nav.avaliar(`${campo}.value`), 'echo do-A')
  repasse.envioMudo = false

  // Sucesso com texto novo digitado durante a espera, já em outro terminal.
  repasse.atrasoDoEnvio = 1500
  await dormir(300)
  await nav.tocar('.digitar .enviar')
  await nav.tocar('.digitar textarea')
  await nav.escrever(' e-mais')
  await nav.tocar('.term-seguinte')
  await ajustado(b)
  await dormir(2000)
  await nav.tocar('.term-anterior')
  await ajustado(a)
  assert.equal(await nav.avaliar(`${campo}.value`), ' e-mais')
  assert.equal(await nav.avaliar(aviso), '')
  const ids = enviadas('enviar').map(m => m.id)
  assert.equal(ids.at(-1), ids.at(-2), 'mesmo texto, outro id')
  repasse.atrasoDoEnvio = 300
})

teste('outro aparelho: avisa e, quando o controle volta, ajusta de novo', async () => {
  const s = await novoTerminal()
  pc.send({ type: 'detach', sessionId: s }) // sem o PC, o controle volta para a primeira página
  await abrir([s])
  const meu = await ajustado(s)
  const outro = await lib.pty(cookie, 'web').ready
  outro.send({ type: 'attach', sessionId: s, role: 'controller' })
  outro.send({ type: 'request_control', sessionId: s })
  outro.send({ type: 'resize', sessionId: s, cols: 40, rows: 20, reason: 'frame_commit' })
  await nav.ate(`${faixa} === 'Em uso em outro aparelho.'`)
  await nav.captura(`${CAPTURAS}/19-outro-aparelho.png`)
  outro.ws.close()
  await esperarAte(async () => { const t = await tela(s); return t.cols === meu.cols && t.rows === meu.rows }, 'ajustou de novo')
  await nav.ate(`!${faixa}`)
})

teste('fonte que não carrega: abre com a reserva, sem ciclo de reconexão', async () => {
  const s = await novoTerminal()
  await nav.cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await nav.cdp('Network.setBlockedURLs', { urls: ['*.woff2'] })
  try {
    repasse.enviadas.length = 0
    await abrir([s])
    await nav.avaliar(`window.dispatchEvent(new Event('pageshow'))`)
    await temNaTela('$')
    await dormir(1500)
    assert.equal(enviadas('hello').length <= 1, true, 'reconectou ' + enviadas('hello').length + ' vezes')
    assert.equal(await nav.avaliar(veu), '')
  } finally {
    await nav.cdp('Network.setBlockedURLs', { urls: [] })
    await nav.cdp('Network.setCacheDisabled', { cacheDisabled: false })
  }
})

teste('abrir() outro terminal: teclado fica e o estado do novo aparece na hora', async () => {
  const a = await novoTerminal()
  const b = await novoTerminal()
  repasse.estado = { projetos: [{ id: 'p1', nome: 'x', icone: null, grupos: [{ id: null, itens: [{ sessao: a, titulo: 'um', estado: 'working' }, { sessao: b, titulo: 'dois', estado: 'waiting' }] }] }] }
  await abrir([a, b])
  const detalhe = `document.querySelector('.term-nome small').textContent`
  await nav.ate(`${detalhe} === '1 de 2 · trabalhando'`, 7000)
  await tecladoAberto()
  await nav.tocar('.term-seguinte')
  await nav.ate(`${detalhe} === '2 de 2 · esperando você'`, 700)
  assert.equal(await nav.avaliar('document.activeElement?.tagName'), 'TEXTAREA')
  await ajustado(b)
  assert(!(await nav.avaliar(`document.querySelector('.teclas-extras').hidden`)))
  repasse.estado = { projetos: [] }
})

teste('deitado com teclado e mais teclas: uma linha só, rolando para o lado', async () => {
  const s = await novoTerminal()
  await programa(s, '--mouse')
  await abrir([s], { largura: 932, altura: 430 })
  await temNaTela('programa de teste')
  await tecladoAberto(932, 215)
  await nav.tecla('…')
  await dormir(300)
  const linhas = await nav.avaliar(`new Set([...document.querySelectorAll('.digitar .tecla')].filter(b => b.offsetParent).map(b => Math.round(b.getBoundingClientRect().top))).size`)
  const g = await geometria()
  await nav.captura(`${CAPTURAS}/20-deitado-mais-teclas.png`)
  assert.equal(linhas, 1, linhas + ' linhas de teclas')
  assert(g.telaA >= 150, 'terminal com ' + g.telaA + 'px')
  repasse.enviadas.length = 0
  const p = await nav.centro(`([...document.querySelectorAll('.digitar .tecla')].find(b => b.textContent === '3'))`)
  const posicao = `document.querySelector('.teclas-caixa').scrollLeft`
  await nav.arrastar(p.x, p.y, 0, 10, -150)
  await dormir(300)
  assert(await nav.avaliar(posicao) > 50, 'a linha não rolou: ' + await nav.avaliar(`(() => { const c = document.querySelector('.teclas-caixa'); return [c.scrollWidth, c.clientWidth, c.scrollLeft, getComputedStyle(c).touchAction, getComputedStyle(c).display].join() })()`))
  assert.equal(enviadas('write').length, 0, 'rolar digitou')
  await nav.avaliar(`document.querySelector('.teclas-caixa').scrollLeft = 0`)
  await nav.tecla('1')
  await esperarAte(() => enviadas('write').at(-1)?.data === '1', 'tecla 1')
  assert.equal(await nav.avaliar('document.activeElement?.tagName'), 'TEXTAREA')
})

/* ---------- com a página inteira, o auxiliar e a frente de verdade ---------- */

// Fica por último: troca o repasse pelo servidor.py atrás do testes/frente.py.
teste('real: página, auxiliar e frente juntos; o tamanho volta ao PC', async () => {
  await nav.cdp('Page.navigate', { url: 'about:blank' })
  repasse.parar()
  const raiz = path.join(AQUI, '../..')
  const subir = (arquivo, ...args) => {
    const p = iniciar('/usr/bin/python3', [path.join(raiz, arquivo), ...args], { stdio: 'ignore' })
    reais.push(p)
  }
  subir('servidor.py', '--porta', '47913', '--opencove', 'http://127.0.0.1:' + PORTA_OPENCOVE, '--estado-dir', TMP + '/estado')
  const frente = iniciar('/usr/bin/python3', [path.join(raiz, 'testes/frente.py'), '--porta', '0', '--opencove', '127.0.0.1:' + PORTA_OPENCOVE, '--auxiliar', '127.0.0.1:47913'], { stdio: ['ignore', 'pipe', 'ignore'] })
  reais.push(frente)
  const portaDaFrente = await new Promise(pronto => frente.stdout.once('data', d => pronto(Number(String(d).match(/:(\d+)\//)[1]))))
  const fios = new Set()
  const fio = net.createServer(a => {
    const b = net.connect(portaDaFrente, '127.0.0.1')
    fios.add(a)
    a.on('close', () => { fios.delete(a); b.destroy() })
    b.on('close', () => a.destroy())
    a.on('error', () => {})
    b.on('error', () => {})
    a.pipe(b)
    b.pipe(a)
  })
  await new Promise(pronto => fio.listen(PORTA, '127.0.0.1', pronto))
  reais.push({ kill: () => { fios.forEach(f => f.destroy()); fio.close() } })
  await esperarAte(async () => (await fetch(BASE + '/celular/').catch(() => null))?.ok, 'auxiliar no ar')

  const projeto = (await invocar('query', 'project.list', null)).projects[0] ??
    (await invocar('command', 'project.add', { path: MUNDO + '/project' }), (await invocar('query', 'project.list', null)).projects[0])
  const nos = () => invocar('query', 'node.list', { projectId: projeto.id }).then(v => v.nodes)
  await invocar('command', 'node.create', { kind: 'terminal', projectId: projeto.id, title: 'terminal-1' })
  const sessao = (await nos()).at(-1).sessionId
  pc.send({ type: 'attach', sessionId: sessao, role: 'controller' })
  pc.send({ type: 'resize', sessionId: sessao, cols: 120, rows: 40, reason: 'frame_commit' })
  const tamanho = async () => { const t = await tela(sessao); return t.cols + 'x' + t.rows }
  await esperarAte(async () => (await tamanho()) === '120x40', 'PC em 120x40')
  digitarNoPc(sessao, "PS1='$ '; clear\r")
  await programa(sessao, '--mouse')

  await nav.tamanho(430, 932)
  await nav.cdp('Page.navigate', { url: BASE + '/celular/' })
  await nav.ate(`document.readyState === 'complete'`)
  await nav.avaliar(`localStorage.clear(); localStorage.setItem('celular:terminal', JSON.stringify(${JSON.stringify({ sessao, projetoId: projeto.id })}))`)
  await nav.cdp('Page.reload')
  await temNaTela('programa de teste', 10000)
  const meu = await esperarAte(async () => (await tamanho()) !== '120x40' && tamanho(), 'ajustou ao celular')
  console.log('     na página inteira: ' + meu)
  await dormir(300)
  await nav.captura(`${CAPTURAS}/15-real-terminal.png`)

  await esconder(true)
  await esperarAte(async () => (await tamanho()) === '120x40', 'voltou ao PC ao esconder', 10000)
  await esconder(false)
  await esperarAte(async () => (await tamanho()) === meu, 'voltou ao celular ao mostrar', 10000)

  await tecladoAberto()
  await nav.captura(`${CAPTURAS}/16-real-teclado.png`)
  assert.equal(await tamanho(), meu, 'teclado mudou o tamanho')
  const fundo = await nav.avaliar(`[document.querySelector('.digitar').getBoundingClientRect().bottom, innerHeight]`)
  assert(Math.abs(fundo[0] - fundo[1]) < 2, 'campo fora do lugar com teclado: ' + fundo)
  await nav.tamanho(430, 932)
  await dormir(400)
  // Com o auxiliar de verdade, no shell: cortar no meio do envio e reenviar executa uma vez.
  digitarNoPc(sessao, 'Q')
  await nav.ate(`!!${faixa}`)
  await nav.tocar('.term-aviso button')
  await nav.ate(`!${faixa}`)
  await cortarNoEnvio(sessao + '-real', () => fios.forEach(f => f.destroy()))

  await nav.tocar('.term-barra')
  await nav.ate(`!document.getElementById('gaveta').hidden`)
  await dormir(300)
  await nav.captura(`${CAPTURAS}/17-real-gaveta.png`)
  await nav.tocarPonto({ x: 415, y: 500 })
  await nav.ate(`document.getElementById('gaveta').hidden`)
  await nav.tocar('.term-voltar')
  await nav.ate(`document.getElementById('terminal').hidden`)
  await esperarAte(async () => (await tamanho()) === '120x40', 'voltou ao PC ao sair', 10000)
  await dormir(500)
  await nav.captura(`${CAPTURAS}/18-real-canvas.png`)
})

/* ---------- execução ---------- */

let falhas = 0
const inicio = Date.now()
try {
  fs.mkdirSync(CAPTURAS, { recursive: true })
  cookie = await ligar()
  pc = await lib.pty(cookie, 'desktop').ready
  repasse = await iniciarRepasse({ porta: PORTA, destino: PORTA_OPENCOVE })
  nav = await abrirNavegador(TMP + '/perfil')
  await nav.tamanho(430, 932)
  const [nomeDoCookie, valor] = cookie.split(/=(.*)/s)
  await nav.cdp('Network.setCookie', { name: nomeDoCookie, value: valor, url: BASE })
  for (const { nome, fn } of testes.filter(t => t.nome.includes(process.argv[2] ?? ''))) {
    const t = Date.now()
    nav.erros.length = 0
    try {
      await fn()
      assert.deepEqual(nav.erros, [], 'erro na página')
      console.log(`ok   ${nome} (${((Date.now() - t) / 1000).toFixed(1)}s)`)
    } catch (erro) {
      falhas++
      console.log(`FALHA ${nome}\n     ${erro.message.split('\n').slice(0, 6).join('\n     ')}`)
      if (nav.erros.length) console.log('     página:', nav.erros.slice(0, 3))
      await nav.captura(`${SCRATCH}/falha-${falhas}.png`).catch(() => {})
    }
  }
} finally {
  limpar()
}
console.log(`${falhas ? falhas + ' falha(s)' : 'tudo passou'} em ${((Date.now() - inicio) / 1000).toFixed(0)}s`)
process.exit(falhas ? 1 : 0)
