// Item 3: uso prolongado e apressado.
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import { rodar, inv, lib, cookie, pc, servidor, novoTerminal, matar, projetos, celular, ate, sleep, tam, digitarPc, resizePc, AUX, ESTADO, TMP, CAP } from './base.mjs'

const testes = []
const t = (n, f) => testes.push([n, f])
const conexoes = () => +execSync(`ss -Htn state established '( sport = :${AUX} )' | wc -l`).toString().trim()
const fds = () => fs.readdirSync(`/proc/${servidor.pid}/fd`).length
const rss = () => +fs.readFileSync(`/proc/${servidor.pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]
const janela = n => `[...document.querySelectorAll('.janela')].find(j => j.querySelector('.janela-titulo').textContent === ${JSON.stringify(n)})`
const medir = async p => {
  await p.c('HeapProfiler.enable'); await p.c('HeapProfiler.collectGarbage'); await p.c('HeapProfiler.collectGarbage'); await p.c('Performance.enable')
  const m = Object.fromEntries((await p.c('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  return { heapMB: +(m.JSHeapUsedSize / 1e6).toFixed(1), nos: m.Nodes, ouvintes: m.JSEventListeners }
}

t('A abrir e fechar 60 vezes em sequência rápida', async () => {
  const a = await novoTerminal('rapido')
  const p = await celular(); await p.entrar(); await sleep(1000)
  const volta = async i => {
    await p.tocarEm(janela('rapido')); await sleep([0, 30, 100, 250, 600][i % 5])
    if (await p.js(`!document.getElementById('terminal').hidden`)) { await p.sel('.term-voltar').catch(() => {}); }
    await p.esperar(`document.getElementById('terminal').hidden`, 4000); await sleep([0, 50, 120][i % 3])
  }
  for (let i = 0; i < 5; i++) await volta(i)
  await sleep(1500); const m0 = await medir(p), f0 = fds(), r0 = rss()
  for (let i = 0; i < 60; i++) await volta(i)
  await sleep(4000); const m1 = await medir(p), f1 = fds(), r1 = rss()
  const final = await tam(a.sessao), c = conexoes()
  const abertos = await p.js('window.__socks.filter(s => s.readyState < 2).length')
  const socks = await p.js('window.__socks.length')
  await p.foto(CAP + '/60-depois-60-voltas.png')
  assert.deepEqual(p.erros, [])
  await p.fecharPagina(); await matar(a)
  assert.equal(final, '120x40'); assert.equal(c, 0, 'conexões no auxiliar ' + c); assert.equal(abertos, 0)
  return JSON.stringify({ socks, pagina: [m0, m1], auxiliar: { fds: [f0, f1], rssKB: [r0, r1] } })
})

t('B enviar no instante em que a conexão cai', async () => {
  const a = await novoTerminal('cai')
  const p = await celular(); await p.abrirTerminal(a); await p.ajustado(a.sessao); await sleep(500)
  const res = []
  for (const [i, [como, atraso]] of [['cai', 0], ['cai', 100], ['cai', 250], ['esconde', 100], ['esconde', 500]].entries()) {
    const arq = TMP + '/cai' + i; const campo = () => p.js(`document.querySelector('.digitar textarea').value`)
    await p.sel('.digitar textarea'); await p.escrever(`echo x >> ${arq};`)
    await p.sel('.digitar .enviar'); await sleep(atraso)
    if (como === 'cai') await p.js('window.__socks.at(-1).close()')
    else { await p.esconder(true); await sleep(600); await p.esconder(false) }
    await sleep(2500)
    const ficou = await campo(), aviso = await p.js(`document.querySelector('.digitar-aviso').textContent`)
    const antes = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8').split('\n').length - 1 : 0
    if (ficou) await p.sel('.digitar .enviar')  // a pessoa obedece ao aviso
    await sleep(1500)
    const depois = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8').split('\n').length - 1 : 0
    res.push({ como, atraso, aviso, ficou: !!ficou, execucoes: [antes, depois], prompt: (await p.tela()).trimEnd().split('\n').at(-1).slice(-90) })
    if (ficou) await p.foto(CAP + `/61-nao-enviado-${como}-${atraso}.png`)
    await p.tecla('…'); await p.tecla('Ctrl C'); await p.tecla('…'); digitarPc(a.sessao, 'clear\r'); await sleep(600)
    await p.sel('.term-aviso button').catch(() => {}); await sleep(1700)
  }
  await p.fecharPagina(); await matar(a)
  return '\n      ' + res.map(r => JSON.stringify(r)).join('\n      ')
})

t('C gestos enquanto a lista muda; terminal criado e encerrado pelo PC', async () => {
  const p = await celular(); await p.entrar(); await sleep(1000)
  const transf = () => p.js(`document.querySelector('.mundo').style.transform`)
  const toque = (type, x, y) => p.c('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }] })
  await toque('touchStart', 200, 600); await toque('touchMove', 230, 620)
  const novo = await novoTerminal('nasceu no pc')
  await sleep(6000)
  const duranteGesto = await p.js(`!!${janela('nasceu no pc')}`)
  await toque('touchMove', 260, 640); await toque('touchEnd')
  await sleep(1200)
  const depoisGesto = await p.js(`!!${janela('nasceu no pc')}`)
  await p.sel('[aria-label="Ver tudo"]')
  await p.sel('.botao-menu'); await sleep(200)
  const linha = `[...document.querySelectorAll('.linha')].find(l => l.textContent.includes('nasceu no pc'))`
  const c = await p.centro(linha)
  await toque('touchStart', c.x, c.y)
  await lib.invoke(cookie, 'command', 'session.kill', { sessionId: novo.sessao })
  await sleep(6500)
  const linhaSegura = await p.js(`!!${linha}`)
  await toque('touchEnd'); await sleep(900)
  const abriu = await p.js(`document.querySelector('.term')?.hidden === false && !document.getElementById('terminal').hidden`)
  const estado = { duranteGesto, depoisGesto, linhaSegura, abriuMorto: abriu, faixa: abriu ? await p.faixa() : '', linhaDepois: await p.js(`!!${linha}`) }
  await p.foto(CAP + '/62-morto-tocado.png')
  assert.deepEqual(p.erros, [])
  await p.fecharPagina(); await matar(novo)
  return JSON.stringify(estado)
})

t('D projeto some enquanto está aberto', async () => {
  fs.mkdirSync(lib.W + '/project/some', { recursive: true })
  await inv('command', 'project.add', { path: lib.W + '/project/some' })
  const pid = (await projetos()).find(p => p.name === 'some').id
  const a = await novoTerminal('do projeto que some', pid)
  const p = await celular(); await p.abrirTerminal(a); await p.ajustado(a.sessao); await sleep(6000)
  const r = await lib.invoke(cookie, 'command', 'project.remove', { projectId: pid })
  await sleep(8000)
  const s = { removeu: r.ok, erro: r.error?.code, terminalAberto: await p.js(`!document.getElementById('terminal').hidden`), cab: await p.js(`document.querySelector('.term-nome').textContent`), faixa: await p.faixa(), veu: await p.veu(), tam: await tam(a.sessao).catch(e => 'sessão sumiu') }
  await p.foto(CAP + '/63-projeto-sumiu.png')
  if (s.terminalAberto) { await p.sel('.term-seguinte').catch(() => {}); await sleep(500); s.depoisSeta = await p.js(`document.querySelector('.term-nome').textContent`); await p.sel('.term-voltar'); await sleep(800) }
  s.topoCanvas = await p.js(`document.querySelector('#topo h1').textContent`)
  s.guardado = await p.js(`localStorage.getItem('celular:terminal')`)
  assert.deepEqual(p.erros, [])
  await p.fecharPagina()
  return JSON.stringify(s)
})

t('E uso prolongado: trocar de terminal 80 vezes e girar; memória e conexões', async () => {
  const a = await novoTerminal('troca-1'), b = await novoTerminal('troca-2')
  for (const x of [a, b]) digitarPc(x.sessao, 'clear; seq 1 3000\r')
  const p = await celular(); await p.abrirTerminal(a); await p.ajustado(a.sessao)
  for (let i = 0; i < 10; i++) { await p.sel('.term-seguinte'); await sleep(250) }
  await sleep(1500); const m0 = await medir(p), f0 = fds(), r0 = rss()
  for (let i = 0; i < 80; i++) { await p.sel(i % 5 ? '.term-seguinte' : '.term-anterior'); await sleep([20, 100, 300][i % 3]); if (i % 20 === 19) { await p.tamanho(932, 430); await sleep(500); await p.tamanho(430, 932); await sleep(200) } }
  await sleep(4000); const m1 = await medir(p), f1 = fds(), r1 = rss(), c = conexoes()
  const vivos = await p.js('window.__socks.filter(s => s.readyState < 2).length')
  const nosTerm = await p.js(`document.querySelectorAll('.xterm').length`)
  assert.deepEqual(p.erros, [])
  const ult = (await p.enviadas('attach')).at(-1).sessionId
  await p.sel('.term-voltar'); await sleep(3000)
  const reg = fs.readFileSync(ESTADO + '/tamanhos.json', 'utf8')
  await p.fecharPagina(); await matar(a); await matar(b)
  assert.equal(c, 1, 'conexões ' + c); assert.equal(vivos, 1); assert.equal(nosTerm, 1); assert.equal(reg, '{}', reg)
  return JSON.stringify({ pagina: [m0, m1], auxiliar: { fds: [f0, f1], rssKB: [r0, r1] } })
})

t('F memória ao longo de 200 trocas', async () => {
  const a = await novoTerminal('mem-1'), b = await novoTerminal('mem-2')
  for (const x of [a, b]) digitarPc(x.sessao, 'clear; seq 1 3000\r')
  const p = await celular({ espiao: false }); await p.abrirTerminal(a); await sleep(3000)
  const out = []
  for (let bloco = 0; bloco < 6; bloco++) {
    for (let i = 0; i < 40; i++) { await p.sel('.term-seguinte'); await sleep(120) }
    await sleep(2500); pc.log.length = 0
    out.push({ trocas: (bloco + 1) * 40, ...(await medir(p)) })
  }
  await p.sel('.term-voltar'); await sleep(3000); out.push({ fora: true, ...(await medir(p)) })
  await p.fecharPagina(); await matar(a); await matar(b)
  return JSON.stringify(out)
})

await rodar(testes)
