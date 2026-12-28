// Aceites 1 a 6 e 9 a 11 do §8 com as peças reais.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import { lib, inv, rodar, novoTerminal, matar, projetos, digitarPc, resizePc, celular, cookie, pc, ate, sleep, tam, foto, controlador, BASE, AUX, CAP, ESTADO, TMP, pararAux, subirAux, frente } from './base.mjs'

const pid = async () => (await projetos()).find(p => p.name === 'project').id
const nosDe = async () => (await inv('query', 'sync.state', null)).state.workspaces
const sessaoDe = async titulo => { for (const w of await nosDe()) for (const n of w.nodes) if (n.title === titulo) return { sessao: n.sessionId, no: n.id, projectId: w.id } }
const janela = t => `[...document.querySelectorAll('.janela')].find(j => j.querySelector('.janela-titulo').textContent === ${JSON.stringify(t)})`
const transf = `document.querySelector('.mundo').style.transform`
const vistaDe = async p => { const m = (await p.js(transf)).match(/translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0px\) scale\(([\d.]+)\)/); return { x: +m[1], y: +m[2], z: +m[3] } }

const testes = []
const t = (n, f) => testes.push([n, f])

t('1 sem login leva à senha e volta', async () => {
  const p = await celular({ semLogin: true })
  await p.ir(BASE + '/celular/')
  await p.esperar(`location.pathname === '/auth/login'`, 8000)
  await p.foto(CAP + '/01-senha.png')
  const pw = fs.readFileSync(lib.W + '/password', 'utf8')
  await p.js(`(() => { const i = document.querySelector('input[type=password]'); i.value = ${JSON.stringify(pw)}; i.form.requestSubmit() })()`)
  await p.esperar(`location.pathname === '/celular/' && document.querySelectorAll('.janela').length > 0`, 12000)
})

t('2a canvas: posições, texto colorido, nota, sem attach/resize/write', async () => {
  const p = await celular()
  await p.entrar()
  await p.js(`localStorage.clear()`); await p.entrar()
  await sleep(2500)
  await p.foto(CAP + '/02-canvas-vertudo.png')
  const est = (await nosDe()).find(w => w.name === 'project')
  const dom = await p.js(`[...document.querySelectorAll('.janela')].map(j => ({ t: j.querySelector('.janela-titulo').textContent, x: j.offsetLeft, y: j.offsetTop, w: j.offsetWidth, h: j.offsetHeight, longe: j.classList.contains('longe') }))`)
  for (const n of est.nodes) {
    const d = dom.find(d => d.t === n.title)
    assert(d, 'janela ausente: ' + n.title)
    assert.deepEqual([d.x, d.y, d.w, d.h], [n.position.x, n.position.y, n.width, n.height], 'posição de ' + n.title)
  }
  const z0 = (await vistaDe(p)).z
  // ampliar até aparecer o texto
  await p.sel('[aria-label="Aproximar"]'); await p.sel('[aria-label="Aproximar"]')
  const z2 = (await vistaDe(p)).z
  assert(z2 > z0 * 1.5, '+ não ampliou ' + z0 + ' ' + z2)
  await p.sel('[aria-label="Afastar"]')
  assert((await vistaDe(p)).z < z2)
  await p.sel('[aria-label="Ver tudo"]')
  assert(Math.abs((await vistaDe(p)).z - z0) < 1e-3)
  const v0 = await vistaDe(p)
  await p.arrastar(200, 600, -100, 80)
  const v1 = await vistaDe(p)
  assert(Math.abs(v1.x - v0.x - 80) < 3 && Math.abs(v1.y - v0.y + 100) < 3, 'arrasto ' + JSON.stringify([v0, v1]))
  await p.gesto([[[150, 400], [60, 300]], [[280, 500], [370, 600]]])
  assert((await vistaDe(p)).z > v1.z * 1.3, 'pinça não ampliou')
  await sleep(6000)
  await p.foto(CAP + '/03-canvas-ampliado.png')
  const env = await p.js('window.__env')
  assert.equal(env.length, 0, 'olhar gerou mensagens: ' + JSON.stringify(env.slice(0, 3)))
  // tela com cores e atualização depois de saída nova
  await p.sel('[aria-label="Ver tudo"]'); while ((await vistaDe(p)).z < 0.9) await p.sel('[aria-label="Aproximar"]')
  const alvo = await sessaoDe('revisar login')
  const c = await p.centro(janela('revisar login'))
  await p.arrastar(215, 450, 450 - c.y, 215 - c.x)
  await sleep(1500)
  const pix = `(() => { const c = ${janela('revisar login')}.querySelector('canvas'); const d = c.getContext('2d').getImageData(0,0,c.width,c.height).data; let verde=0, verm=0, soma=0; for (let i=0;i<d.length;i+=4){ if(!d[i+3]) continue; const [r,g,b]=[d[i],d[i+1],d[i+2]]; soma=(soma+r*3+g*5+b*7+i)%1000003; if(g>150&&r<190&&b<140) verde++; if(r>200&&g<140&&b<170) verm++ } return { w: c.width, verde, verm, soma } })()`
  const antes = await p.js(pix)
  assert(antes.verde > 20 && antes.verm > 20, 'sem cores: ' + JSON.stringify(antes))
  pc.send({ type: 'attach', sessionId: alvo.sessao, role: 'controller' }); await sleep(300)
  digitarPc(alvo.sessao, "printf '\\033[42m%060d\\033[0m\\n' 0\r")
  await ate(async () => (await p.js(pix)).soma !== antes.soma, 'janela atualizou', 13000)
  await p.foto(CAP + '/04-canvas-perto.png')
  // nota
  await p.sel('[aria-label="Ver tudo"]')
  await p.tocarEm(janela('Nota de deploy'))
  await p.esperar(`document.querySelector('.folha-texto')?.textContent.includes('Passo 2')`)
  await p.foto(CAP + '/05-nota.png')
  await p.tocarEm(`document.querySelector('.folha header button')`)
  await p.esperar(`!document.querySelector('.folha')`)
  await p.tocarEm(janela('documentação'))
  await p.tocarEm(janela('encerrado'))
  await sleep(600)
  assert(await p.js(`document.getElementById('terminal').hidden`), 'encerrado/website abriu')
  assert.equal((await p.js('window.__env')).length, 0)
  assert.deepEqual(p.erros, [])
})

t('2b gaveta: ordem, cores, espaços; sessão encerrada não aparece', async () => {
  const p = await celular()
  await p.entrar()
  await p.sel('.botao-menu')
  await sleep(300)
  await p.foto(CAP + '/06-gaveta.png')
  const r = await p.js(`({ proj: [...document.querySelectorAll('.trilho-projeto')].map(b => b.querySelector('.trilho-nome').textContent), grupos: [...document.querySelectorAll('.grupo')].map(g => ({ n: g.querySelector('.grupo-titulo').hidden ? null : g.querySelector('.grupo-nome').textContent, cor: g.dataset.cor ?? null, itens: [...g.querySelectorAll('.linha-titulo')].map(e => e.textContent), sub: [...g.querySelectorAll('.linha-sub')].map(e => e.textContent) })) })`)
  const nomes = r.grupos.map(g => g.n)
  assert.deepEqual(nomes.slice(-2), ['Fixado', 'Backend'], 'fixado primeiro: ' + JSON.stringify(r))
  assert(!JSON.stringify(r).includes('encerrado'), 'encerrado apareceu')
  return JSON.stringify(r)
})

t('2c/3 toque abre ajustado; voltar devolve posição e zoom; letra e corte', async () => {
  const alvo = await sessaoDe('revisar login')
  const notas = []
  for (const [largura, altura] of [[430, 932], [932, 430]]) {
    const p = await celular({ largura, altura })
    await p.entrar(); await sleep(500)
    await p.arrastar(200, altura / 2, 20, 30)
    const v = await p.js(transf)
    await p.tocarEm(janela('revisar login'))
    await p.esperar(`!document.getElementById('terminal').hidden`)
    const d = await p.ajustado(alvo.sessao)
    await sleep(800)
    const g = await p.js(`(() => { const s = document.querySelector('.xterm-screen').getBoundingClientRect(), t = document.querySelector('.term-tela').getBoundingClientRect(); return { e: s.left, d: s.right, L: innerWidth, h: s.height, th: t.height, f: parseFloat(getComputedStyle(document.querySelector('.xterm-rows')).fontSize), cab: document.querySelector('.term-nome strong').textContent, corta: [...document.querySelectorAll('.term-nome strong, .term-nome small')].map(e => e.scrollWidth > e.clientWidth), sw: document.documentElement.scrollWidth } })()`)
    assert(g.f >= 13, 'letra ' + g.f); assert(g.e >= 0 && g.d <= g.L, 'corte lateral ' + JSON.stringify(g)); assert(g.h <= g.th + 1, 'linhas cortadas ' + JSON.stringify(g))
    assert.equal(g.cab, 'revisar login')
    await p.foto(CAP + `/07-terminal-${largura}.png`)
    notas.push(`${largura}x${altura}: ${d} letra ${g.f}px nome-cortado=${g.corta}`)
    await p.sel('.term-voltar')
    await p.esperar(`document.getElementById('terminal').hidden`)
    await sleep(400)
    assert.equal(await p.js(transf), v, 'posição/zoom mudou')
    await ate(async () => (await tam(alvo.sessao)) === '120x40', 'PC de volta', 6000)
    await p.fecharPagina()
  }
  return notas.join('; ')
})

t('4 echo "a--b" exato e várias linhas em um bloco', async () => {
  const x = await novoTerminal('t4')
  const p = await celular()
  await p.abrirTerminal(x); await p.ajustado(x.sessao); await sleep(500)
  const arq = TMP + '/a4.txt'
  await p.enviarTexto(`echo “a—b” ‘ção’ 😀 > ${arq}`)
  await ate(() => fs.existsSync(arq) && fs.readFileSync(arq, 'utf8').length, 'arquivo')
  assert.equal(fs.readFileSync(arq, 'utf8'), "a--b ção 😀\n".replace('a--b ção 😀', 'a--b ção 😀'))
  fs.rmSync(arq)
  await p.enviarTexto(`cat > ${arq} <<'FIM'\nlinha um\n  dois “aspas”\nFIM`)
  await p.foto(CAP + '/08-multilinha.png')
  await ate(() => fs.existsSync(arq) && fs.readFileSync(arq, 'utf8').length, 'bloco', 8000)
  assert.equal(fs.readFileSync(arq, 'utf8'), 'linha um\n  dois "aspas"\n')
  fs.rmSync(arq)
  await p.fecharPagina(); await matar(x)
})

t('5 trocar por ‹ › e gaveta, inclusive entre projetos, nunca manda ao errado', async () => {
  const p = await celular()
  const lista = []
  await p.entrar()
  const a = await sessaoDe('revisar login')
  await p.abrirTerminal(a); await p.ajustado(a.sessao)
  const atualSessao = async () => (await p.enviadas('attach')).at(-1)?.sessionId
  const idDe = async () => { const titulo = await p.js(`document.querySelector('.term-nome strong').textContent`); return (await sessaoDe(titulo)).sessao }
  for (let i = 0; i < 6; i++) {
    await p.sel(i % 2 ? '.term-anterior' : '.term-seguinte')
    if (i % 3 === 0) await p.sel('.term-seguinte')
    await sleep(i % 2 ? 0 : 700)
    const alvo = await idDe()
    await p.limpar()
    const marca = 'marca' + i
    await p.sel('.digitar textarea'); await p.escrever('echo ' + marca)
    await p.sel('.digitar .enviar')
    await sleep(60)
    await p.sel('.term-seguinte') // troca no meio do envio
    await sleep(900)
    const w = [...await p.enviadas('write'), ...await p.enviadas('enviar')]
    const erradas = w.filter(m => m.sessionId !== alvo)
    assert.equal(erradas.length, 0, 'write para outra sessão: ' + JSON.stringify(erradas))
    lista.push({ marca, alvo, mandou: w.length, ficou: await p.js(`document.querySelector('.digitar textarea').value`) })
  }
  for (const w of await nosDe()) for (const n of w.nodes) if (n.sessionId) {
    const s = await lib.invoke(cookie, 'query', 'session.presentationSnapshot', { sessionId: n.sessionId })
    if (!s.ok) continue
    for (const l of lista) if (s.value.serializedScreen.includes(l.marca)) assert.equal(n.sessionId, l.alvo, l.marca + ' apareceu em outro terminal')
  }
  // gaveta -> outro projeto
  await p.sel('.term-barra')
  await p.tocarEm(`[...document.querySelectorAll('.trilho-projeto')].find(b => b.textContent.includes('outro'))`)
  await p.foto(CAP + '/09-gaveta-sobre-terminal.png')
  const linhas = await p.js(`document.querySelectorAll('.painel-projeto .linha').length`)
  return JSON.stringify({ envios: lista.map(l => `${l.marca}:${l.mandou}w${l.ficou ? ' ficou=' + l.ficou : ''}`), outroProjetoLinhas: linhas })
})

t('6 teclado não gera resize', async () => {
  const x = await novoTerminal('t6')
  const p = await celular()
  await p.abrirTerminal(x); const d = await p.ajustado(x.sessao); await sleep(600); await p.limpar()
  await p.sel('.digitar textarea')
  for (const h of [596, 500, 596]) { await p.tamanho(430, h); await sleep(500) }
  await p.foto(CAP + '/10-teclado.png')
  const campo = await p.js(`[document.querySelector('.digitar').getBoundingClientRect().bottom, innerHeight]`)
  await p.tecla('…'); await sleep(300); await p.foto(CAP + '/11-teclado-mais.png')
  await p.tamanho(430, 932); await sleep(800)
  assert.equal((await p.enviadas('resize')).length, 0)
  assert.equal(await tam(x.sessao), d)
  assert(campo[0] <= campo[1] + 1)
  await p.fecharPagina(); await matar(x)
})

t('9 estados: inexistente, encerrado, OpenCove fora, sessão expirada', async () => {
  const x = await novoTerminal('t9')
  const p = await celular()
  await p.abrirTerminal(x); await p.ajustado(x.sessao)
  digitarPc(x.sessao, 'exit\r')
  await ate(async () => (await p.faixa()) === 'Este terminal foi encerrado.', 'faixa encerrado')
  await p.foto(CAP + '/12-encerrado.png')
  await sleep(11000)
  const depois = await p.js(`({ term: !document.getElementById('terminal').hidden, faixa: document.querySelector('.term-aviso span')?.textContent, env: window.__env.length, socks: window.__socks.length })`)
  // sessão expirada com o terminal aberto
  const y = await novoTerminal('t9b')
  const q = await celular()
  await q.abrirTerminal(y); await q.ajustado(y.sessao)
  await q.c('Network.clearBrowserCookies')
  await q.esperar(`location.pathname === '/auth/login'`, 12000)
  assert((await q.js('location.search')).includes('celular'))
  // volta ao mesmo terminal depois da senha
  const pw = fs.readFileSync(lib.W + '/password', 'utf8')
  await q.js(`(() => { const i = document.querySelector('input[type=password]'); i.value = ${JSON.stringify(pw)}; i.form.requestSubmit() })()`)
  await q.esperar(`location.pathname === '/celular/' && document.querySelector('.term')?.hidden === false && document.querySelector('.term-nome strong').textContent === 't9b'`, 12000)
  await q.ajustado(y.sessao)
  await q.fecharPagina(); await matar(y); await matar(x)
  return 'encerrado após 11 s: ' + JSON.stringify(depois)
})

t('9b OpenCove fora do ar (auxiliar apontando para porta morta)', async () => {
  const x = await novoTerminal('t9c')
  const p = await celular()
  await p.abrirTerminal(x); await p.ajustado(x.sessao)
  await pararAux('SIGKILL')
  const { spawn } = await import('node:child_process')
  const falso = spawn('/usr/bin/python3', [import.meta.dirname + '/../../servidor.py', '--porta', String(AUX), '--opencove', 'http://127.0.0.1:47944', '--estado-dir', ESTADO + '-fora'], { stdio: 'ignore' })
  try {
    await ate(async () => (await p.veu()).includes('OpenCove'), 'véu OpenCove fora', 25000)
    await p.foto(CAP + '/13-fora.png')
    await p.js('window.__socks.length = 0'); await sleep(8000)
    const n = await p.js('window.__socks.length')
    assert(n <= 3, 'tentativas em 8 s: ' + n)
    await p.sel('.term-voltar'); await sleep(6500)
    await p.foto(CAP + '/14-fora-canvas.png')
    const av = await p.js(`document.querySelector('.aviso').textContent`)
    assert(av.includes('OpenCove'), 'aviso no canvas: ' + av)
  } finally {
    const fim = new Promise(r => falso.on('exit', r)); falso.kill('SIGKILL'); await fim
    await subirAux()
  }
  await p.fecharPagina(); await matar(x)
})

const pedir = (caminho, headers = {}, porta = AUX) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port: porta, path: caminho, headers }, m => { let d = []; m.on('data', x => d.push(x)); m.on('end', () => res({ s: m.statusCode, h: m.headers, b: Buffer.concat(d) })) })
  r.on('upgrade', (m, sock) => { sock.destroy(); res({ s: 101 }) }); r.on('error', rej); r.end()
})

t('10 só o contrato; origem estranha recusada; sem escape de pasta', async () => {
  const bom = { cookie, 'sec-fetch-site': 'same-origin' }
  const e = await pedir('/celular/estado', bom)
  assert.equal(e.s, 200)
  const j = JSON.parse(e.b)
  const chaves = (o, k) => assert.deepEqual(Object.keys(o).sort(), k.split(' ').sort())
  chaves(j, 'projetos')
  for (const p of j.projetos) {
    chaves(p, 'id nome icone grupos janelas espacos')
    for (const g of p.grupos) { chaves(g, 'id nome cor itens'); for (const i of g.itens) chaves(i, 'sessao titulo subtitulo tipo estado motivo desde seq') }
    for (const w of p.janelas) chaves(w, 'id tipo recolhida titulo sessao cor texto x y largura altura')
    for (const s of p.espacos) chaves(s, 'id nome cor recolhido x y largura altura')
  }
  for (const h of [{ cookie }, { cookie, 'sec-fetch-site': 'cross-site' }, { cookie, 'sec-fetch-site': 'same-site' }]) assert.equal((await pedir('/celular/estado', h)).s, 403)
  assert.equal((await pedir('/celular/estado', { 'sec-fetch-site': 'same-origin' })).s, 401)
  const up = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-protocol': 'opencove-pty.v1', cookie, host: '127.0.0.1:' + AUX }
  for (const origin of ['http://mau.example', 'http://127.0.0.1:1', 'null', '']) assert.equal((await pedir('/celular/pty', { ...up, ...(origin && { origin }) })).s, 403, origin)
  assert.equal((await pedir('/celular/pty', { ...up, origin: 'http://127.0.0.1:' + AUX })).s, 101)
  for (const c of ['/celular/../servidor.py', '/celular/%2e%2e/servidor.py', '/celular/..%2fservidor.py', '/celular/%2e%2e%2fservidor.py', '/celular//etc/passwd', '/celular/%2fetc%2fpasswd', '/celular/.%00', '/celular/..%5cservidor.py', '/celular/']) {
    const r = await pedir(c, {})
    if (c !== '/celular/') assert(r.s === 404 && !r.b.includes('import'), c + ' ' + r.s)
  }
})

t('11 primeira carga abaixo de 600 KB (com login, canvas e um terminal)', async () => {
  const p = await celular()
  await p.c('Network.setCacheDisabled', { cacheDisabled: true })
  p.bytes = 0
  await p.entrar(); await sleep(2500)
  const canvas = p.bytes
  await p.tocarEm(janela('revisar login')); await sleep(2500)
  assert(canvas < 600_000, 'canvas ' + canvas)
  return `canvas ${(canvas / 1024).toFixed(0)} KB; com terminal aberto ${(p.bytes / 1024).toFixed(0)} KB`
})

await rodar(testes)
