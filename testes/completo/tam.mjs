// Aceite 7 inteiro: página real + um segundo cliente no papel do PC.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { inv, rodar, novoTerminal, matar, celular, pc, ate, sleep, tam, controlador, resizePc, digitarPc, pararAux, subirAux, servidor, frente, ESTADO, CAP } from './base.mjs'

const PC = '120x40'
const registro = () => { try { return JSON.parse(fs.readFileSync(ESTADO + '/tamanhos.json', 'utf8')) } catch { return {} } }
const voltou = async (s, ms = 6000, esperado = PC) => {
  const t = Date.now()
  await ate(async () => (await tam(s)) === esperado, `tamanho ${esperado} (está ${await tam(s)})`, ms).catch(async e => { throw new Error(e.message + ' — atual ' + await tam(s) + ', registro ' + JSON.stringify(registro()[s])) })
  return Date.now() - t
}
// o tamanho tem de continuar o mesmo, não só passar por ele
const fica = async (s, esperado, ms = 2500) => { await sleep(ms); assert.equal(await tam(s), esperado, 'não ficou em ' + esperado + ', registro ' + JSON.stringify(registro()[s])) }
const abrir = async (opcoes) => {
  const t = await novoTerminal('t7')
  const p = await celular(opcoes)
  await p.abrirTerminal(t)
  const d = await p.ajustado(t.sessao)
  await sleep(500)
  return { t, p, d, s: t.sessao }
}
const fim = async (...xs) => { for (const x of xs) { await x.p?.fecharPagina().catch(() => {}); } await sleep(300); for (const x of xs) if (x.t) await matar(x.t) }

const testes = []
const t = (n, f) => testes.push([n, f])

t('7a sair pelo botão', async () => {
  const x = await abrir()
  await x.p.sel('.term-voltar')
  const ms = await voltou(x.s); await fica(x.s, PC, 1000)
  assert.deepEqual(registro()[x.s], undefined)
  await fim(x); return `${x.d} -> ${PC} em ${ms} ms`
})

t('7b trocar com ‹ ›', async () => {
  const a = await novoTerminal('t7b1'), b = await novoTerminal('t7b2')
  const antes = {}
  for (const w of (await inv('query', 'sync.state', null)).state.workspaces) for (const n of w.nodes) if (n.sessionId) antes[n.sessionId] = await tam(n.sessionId).catch(() => null)
  const p = await celular(); await p.abrirTerminal(a); await p.ajustado(a.sessao)
  const nomes = []
  for (let i = 0; i < 8; i++) { await p.sel(i % 3 ? '.term-seguinte' : '.term-anterior'); await sleep([0, 40, 150, 400][i % 4]) }
  await sleep(1500)
  const atual = (await p.enviadas('attach')).at(-1).sessionId
  const todas = [...new Set((await p.enviadas('attach')).map(m => m.sessionId))]
  for (const s of todas) if (s !== atual) { assert.equal(await tam(s), antes[s], 'não devolveu ' + s.slice(0, 4) + ' ' + JSON.stringify(registro()[s])); nomes.push(antes[s]) }
  await p.sel('.term-voltar'); await sleep(2500)
  const resto = Object.keys(registro())
  assert.equal(resto.length, 0, 'sobrou registro ' + JSON.stringify(registro()))
  for (const s of todas) assert.equal(await tam(s), antes[s], 'final ' + s.slice(0, 4))
  await p.fecharPagina(); await matar(a); await matar(b)
  return `${todas.length} terminais visitados, outros: ${nomes.join(',')}`
})

t('7c fechar a página', async () => {
  const x = await abrir()
  await x.p.fecharPagina()
  const ms = await voltou(x.s); await fica(x.s, PC, 1000)
  await matar(x.t); return ms + ' ms'
})

t('7c2 fechar a página logo depois de abrir (corrida), vários atrasos', async () => {
  const t0 = await novoTerminal('t7c2'); const ruins = []
  for (const atraso of [0, 30, 60, 90, 120, 160, 200, 260, 320, 450]) {
    await resizePc(t0.sessao, 120, 40)
    const p = await celular(); await p.abrirTerminal(t0); await sleep(atraso)
    await p.fecharPagina(); await sleep(2500)
    if (await tam(t0.sessao) !== PC) ruins.push(`${atraso}ms:${await tam(t0.sessao)} reg=${JSON.stringify(registro()[t0.sessao])}`)
  }
  await matar(t0); assert.deepEqual(ruins, [])
})

t('7d queda silenciosa (frente congelada)', async () => {
  const x = await abrir()
  frente.kill('SIGSTOP')
  let ms
  try { ms = await voltou(x.s, 30000) } finally { frente.kill('SIGCONT') }
  const t1 = Date.now()
  await ate(async () => (await tam(x.s)) === x.d, 'celular volta a ajustar depois que a rede volta', 45000)
  const volta = Date.now() - t1
  await x.p.sel('.term-voltar'); await voltou(x.s)
  await fim(x); return `devolveu em ${ms} ms; reajustou ${volta} ms após a rede voltar`
})

t('7e SIGTERM no auxiliar, duas páginas em terminais diferentes', async () => {
  const x = await abrir(), y = await abrir()
  const t0 = Date.now(); const sv = servidor
  await pararAux('SIGTERM')
  const ms = Date.now() - t0
  const a = await tam(x.s), b = await tam(y.s)
  const reg = JSON.stringify(registro())
  await subirAux()
  assert.deepEqual([a, b], [PC, PC], reg)
  assert(ms < 5500, 'demorou ' + ms); assert.equal(sv.exitCode, 0)
  await ate(async () => (await tam(x.s)) === x.d && (await tam(y.s)) === y.d, 'reajustam após o auxiliar voltar', 30000)
  await fim(x, y); await voltou(x.s).catch(() => {})
  return `saiu em ${ms} ms`
})

t('7e2 SIGKILL no auxiliar: sobra resolvida na conexão seguinte', async () => {
  const x = await abrir()
  await x.p.fecharPagina().catch(() => {}); await voltou(x.s)
  const y = await abrir()
  await pararAux('SIGKILL')
  await y.p.fecharPagina()
  assert.equal(await tam(y.s), y.d)
  await subirAux()
  const p = await celular(); await p.entrar()
  const ms = await voltou(y.s, 12000)
  await p.fecharPagina(); await matar(x.t); await matar(y.t); return ms + ' ms após abrir a página'
})

for (const primeiro of ['A', 'B']) t(`7f duas páginas no mesmo terminal, fecha ${primeiro} primeiro`, async () => {
  const x = await abrir()
  const b = await celular({ largura: 932, altura: 430 }); await b.abrirTerminal(x.t); const db = await b.ajustado(x.s); await sleep(700)
  const faixaA = await x.p.faixa()
  const [sai, resta] = primeiro === 'A' ? [x.p, b] : [b, x.p]
  await sai.fecharPagina(); await sleep(2000)
  const meio = await tam(x.s), faixaResta = await resta.faixa()
  assert.notEqual(meio, PC, 'devolveu com um celular ainda aberto')
  await resta.foto(CAP + `/20-duas-paginas-resta-${primeiro === 'A' ? 'B' : 'A'}.png`)
  await resta.fecharPagina()
  await voltou(x.s); await fica(x.s, PC, 1500)
  await matar(x.t)
  return `A=${x.d} B=${db}; faixa na A: "${faixaA}"; após fechar ${primeiro}: ${meio}, faixa: "${faixaResta}"`
})

t('7f2 mesmo terminal: um sai pelo botão e outro some em silêncio/esconde', async () => {
  const x = await abrir()
  const b = await celular(); await b.abrirTerminal(x.t); await sleep(1500)
  await b.esconder(true); await sleep(1500); const m1 = await tam(x.s)
  await x.p.esconder(true)
  await voltou(x.s)
  await b.esconder(false); await x.p.esconder(false); await sleep(3000)
  const m2 = await tam(x.s)
  await x.p.fecharPagina(); await sleep(1000); await b.fecharPagina()
  await voltou(x.s); await matar(x.t); return `um escondido: ${m1}; os dois de volta: ${m2}`
})

t('7g PC muda o tamanho no meio e é respeitado', async () => {
  const x = await abrir()
  await resizePc(x.s, 100, 30)
  await ate(async () => (await x.p.faixa()).startsWith('Em uso no PC'), 'faixa')
  await x.p.foto(CAP + '/21-em-uso-no-pc.png')
  await fica(x.s, '100x30')
  await x.p.sel('.term-voltar'); await fica(x.s, '100x30')
  await fim(x)
})

t('7g2 PC muda, celular digita (assume), sai: volta ao novo tamanho do PC', async () => {
  const x = await abrir()
  await resizePc(x.s, 100, 30); await sleep(500)
  await x.p.enviarTexto('echo de volta')
  await ate(async () => (await tam(x.s)) === x.d, 'assumiu', 5000)
  await x.p.sel('.term-voltar'); await voltou(x.s, 6000, '100x30'); await fica(x.s, '100x30', 1000)
  await fim(x)
})

t('7g3 PC muda para um tamanho que o celular já usou', async () => {
  const x = await abrir()
  await x.p.sel('.term-opcoes'); await x.p.sel('.term-maior'); await sleep(1200)
  const [c, r] = x.d.split('x').map(Number)
  await resizePc(x.s, c, r); await sleep(800)
  await x.p.sel('.term-voltar'); await sleep(3000)
  const final = await tam(x.s); await fim(x)
  return `PC escolheu ${x.d} (tamanho antigo do celular); depois de sair ficou ${final}`
})

t('7g4 PC muda o tamanho várias vezes enquanto o celular abre', async () => {
  const x0 = await novoTerminal('t7g4'); const ruins = []
  for (const atraso of [0, 100, 250, 400, 700]) {
    await resizePc(x0.sessao, 120, 40)
    const p = await celular(); await p.abrirTerminal(x0); await sleep(atraso)
    pc.send({ type: 'request_control', sessionId: x0.sessao }); pc.send({ type: 'resize', sessionId: x0.sessao, cols: 111, rows: 33, reason: 'frame_commit' })
    await sleep(1500); const meio = await tam(x0.sessao)
    await p.fecharPagina(); await sleep(2500)
    const depois = await tam(x0.sessao)
    ruins.push(`${atraso}:${meio}>${depois}`)
    if (!['111x33', '120x40'].includes(depois)) throw new Error('ficou estreito: ' + ruins.join(' '))
  }
  await matar(x0); return ruins.join(' ')
})

t('7h esconder e mostrar com o PC anexado (inclusive rápido)', async () => {
  const x = await abrir(); const tempos = []
  for (const pausa of [3000, 1000, 400, 150, 50, 0, 0, 0]) {
    await x.p.esconder(true); await sleep(pausa); await x.p.esconder(false); await sleep(pausa < 200 ? 30 : 100)
  }
  await sleep(4000)
  assert.equal(await tam(x.s), x.d, 'depois de mostrar; faixa=' + await x.p.faixa())
  assert.equal(await x.p.faixa(), '')
  for (let i = 0; i < 3; i++) {
    await x.p.esconder(true); tempos.push(await voltou(x.s)); await sleep(300)
    await x.p.esconder(false); await ate(async () => (await tam(x.s)) === x.d, 'celular de novo ' + i, 8000); await sleep(400)
  }
  await x.p.sel('.term-voltar'); await voltou(x.s); await fim(x); return 'devoluções ms ' + tempos.join(',')
})

t('7h2 PC que reajusta sozinho quando o controle volta para ele', async () => {
  const x = await abrir()
  const ouvir = e => { const m = JSON.parse(e.data); if (m.type === 'control_changed' && m.sessionId === x.s && m.role === 'controller') pc.send({ type: 'resize', sessionId: x.s, cols: 120, rows: 40, reason: 'frame_commit' }) }
  pc.ws.addEventListener('message', ouvir)
  const vistos = []
  for (let i = 0; i < 4; i++) {
    await x.p.esconder(true); await sleep(1500); vistos.push(await tam(x.s)); await x.p.esconder(false); await sleep(2500); vistos.push(await tam(x.s))
  }
  pc.ws.removeEventListener('message', ouvir)
  await x.p.sel('.term-voltar'); await voltou(x.s); await fim(x)
  assert(vistos.every((v, i) => v === (i % 2 ? x.d : PC)), vistos.join(' '))
})

t('7i PC digitando no meio', async () => {
  const x = await abrir(); await x.p.limpar()
  for (const c of 'echo do-pc\r') { digitarPc(x.s, c); await sleep(40) }
  await sleep(1200)
  const faixa = await x.p.faixa(), meio = await tam(x.s), ctl = await controlador(x.s)
  const viu = (await x.p.tela()).includes('do-pc')
  await x.p.enviarTexto('echo do-celular'); await x.p.temTexto('do-celular'); await sleep(800)
  const depois = await tam(x.s)
  await x.p.sel('.term-voltar'); await voltou(x.s); await fim(x)
  return `após PC digitar: ${meio}, controle=${ctl}, faixa="${faixa}", celular viu=${viu}; após celular digitar: ${depois}`
})

t('7j A+ duas vezes, sair e voltar em menos de 1 s, 8 voltas', async () => {
  const x0 = await novoTerminal('t7j')
  const p = await celular(); await p.abrirTerminal(x0); await p.ajustado(x0.sessao)
  const ruins = []
  for (let i = 0; i < 8; i++) {
    await p.sel('.term-opcoes'); await p.sel(i % 2 ? '.term-menor' : '.term-maior'); await p.sel(i % 2 ? '.term-menor' : '.term-maior')
    await p.sel('.term-voltar'); await sleep([0, 50, 150, 400][i % 4])
    await p.tocarEm(`[...document.querySelectorAll('.janela')].find(j => j.querySelector('.janela-titulo').textContent === 't7j')`).catch(async () => {
      await p.sel('.botao-menu'); await p.tocarEm(`[...document.querySelectorAll('.linha')].find(l => l.textContent.includes('t7j'))`)
    })
    await p.esperar(`document.querySelector('.term')?.hidden === false && !document.getElementById('terminal').hidden`, 4000)
    await sleep(700)
    const r = registro()[x0.sessao]
    if (r && r.original.join('x') !== PC) ruins.push(`volta ${i}: original=${r.original}`)
  }
  await sleep(1500)
  const atual = await tam(x0.sessao), ultimo = (await p.enviadas('resize')).at(-1)
  await p.sel('.term-voltar'); await voltou(x0.sessao); await fica(x0.sessao, PC, 1500)
  await p.fecharPagina(); await matar(x0); assert.deepEqual(ruins, [])
  return `celular no fim ${atual} (pedido ${ultimo.cols}x${ultimo.rows})`
})

await rodar(testes)
