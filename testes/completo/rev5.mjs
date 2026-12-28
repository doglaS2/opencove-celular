// Verificação da revisão 5: defeitos 1, 2, 3 e a troca de terminal com o teclado aberto.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { rodar, inv, lib, cookie, pc, frente, novoTerminal, matar, projetos, celular, ate, sleep, tam, digitarPc, resizePc, pararAux, subirAux, TMP, CAP } from './base.mjs'

const testes = []
const t = (n, f) => testes.push([n, f])
const linhas = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : [])
const campo = p => p.js(`document.querySelector('.digitar textarea').value`)
const aviso = p => p.js(`(a => a.hidden ? '' : a.textContent)(document.querySelector('.digitar-aviso'))`)
const tela = async s => (await inv('query', 'session.presentationSnapshot', { sessionId: s })).serializedScreen

let n = 0
async function corte(p, x, como, atraso, multi) {
  const arq = `${TMP}/e${++n}`, marca = `m${n}z`
  const texto = multi ? `echo ${marca} >> ${arq}\necho ${marca}b >> ${arq}` : `echo ${marca} >> ${arq}`
  await p.sel('.digitar textarea'); await p.escrever(texto)
  const c = await p.centro(`document.querySelector('.digitar .enviar')`)
  await p.tocar(c.x, c.y) // tocar() volta ~60 ms depois do fim do toque
  const t0 = Date.now() - 60
  if (atraso > 60) await sleep(atraso - (Date.now() - t0))
  if (como === 'corta') await p.js('window.__socks.at(-1).close()')
  else if (como === 'esconde') { await p.esconder(true); await sleep(700); await p.esconder(false) }
  else if (como === 'mudo') { frente.kill('SIGSTOP'); await sleep(6000); frente.kill('SIGCONT') }
  else if (como === 'sigterm') { await pararAux('SIGTERM'); await subirAux() }
  await sleep(1800)
  const antes = linhas(arq).length, ficou = await campo(p), av = await aviso(p)
  let toques = 0
  while (await campo(p) && toques < 4) {
    await ate(async () => (await p.veu()) === '', 'reconectou', 40000)
    await sleep(500); await p.sel('.digitar .enviar'); toques++; await sleep(1500)
  }
  const final = linhas(arq)
  const esperado = multi ? [marca, marca + 'b'] : [marca]
  const naTela = (await tela(x.sessao)).split(`echo ${marca} >>`).length - 1
  const ok = JSON.stringify(final) === JSON.stringify(esperado) && !(await campo(p)) && !(await aviso(p)) && naTela === 1
  const r = { como, atraso, multi, ok, antes, avisou: !!av, ficou: !!ficou, toques, final: final.length, naTela }
  if (!ok) { await p.foto(`${CAP}/r5-envio-${como}-${atraso}-${n}.png`); r.tela = (await tela(x.sessao)).slice(-500) }
  digitarPc(x.sessao, '\x03clear\r'); await sleep(400)
  if (await p.faixa()) { await p.sel('.term-aviso button'); await sleep(900) }
  if (await campo(p)) await p.js(`(c => { c.value = ''; c.dispatchEvent(new Event('input')) })(document.querySelector('.digitar textarea'))`)
  return r
}
for (const [como, atrasos, voltas] of [['corta', [0, 50, 100, 200, 250, 300, 400], 3], ['esconde', [0, 50, 100, 200, 250, 300, 400], 3], ['mudo', [0, 100, 300], 1], ['sigterm', [0, 100, 250], 1]]) {
  for (const multi of [false, true]) t(`1 ${como} ${multi ? 'várias linhas' : 'uma linha'}`, async () => {
    const x = await novoTerminal('envio')
    const p = await celular(); await p.abrirTerminal(x); await p.ajustado(x.sessao); await sleep(500)
    const rs = []
    for (let v = 0; v < voltas; v++) for (const a of atrasos) rs.push(await corte(p, x, como, a, multi))
    await p.fecharPagina(); await matar(x)
    const ruins = rs.filter(r => !r.ok)
    assert.equal(ruins.length, 0, `${ruins.length}/${rs.length}: ` + JSON.stringify(ruins.slice(0, 3)))
    return `${rs.length}/${rs.length} uma execução; reenvios necessários em ${rs.filter(r => r.toques).length}, já executados antes do reenvio em ${rs.filter(r => r.toques && r.antes).length}`
  })
}

t('1b toque duplo, e falha num terminal com troca antes do reenvio', async () => {
  const a = await novoTerminal('dup-a'), b = await novoTerminal('dup-b')
  const p = await celular(); await p.abrirTerminal(a); await p.ajustado(a.sessao); await sleep(500)
  const arq = TMP + '/dup'
  await p.sel('.digitar textarea'); await p.escrever(`echo d >> ${arq}`)
  const c = await p.centro(`document.querySelector('.digitar .enviar')`)
  await p.tocar(c.x, c.y); await p.tocar(c.x, c.y); await p.tocar(c.x, c.y); await sleep(1500)
  assert.equal(linhas(arq).length, 1, 'toque triplo')
  await p.sel('.digitar textarea'); await p.escrever(`echo e >> ${arq}`)
  await p.sel('.digitar .enviar'); await p.js('window.__socks.at(-1).close()')
  await p.sel('.term-seguinte'); await sleep(1500)
  const outro = { aviso: await aviso(p), campo: await campo(p) }
  await p.sel('.term-anterior'); await p.ajustado(a.sessao); await sleep(1200)
  const volta = { aviso: await aviso(p), campo: await campo(p) }
  if (volta.campo) { await p.sel('.digitar .enviar'); await sleep(1500) }
  const fim = linhas(arq)
  await p.fecharPagina(); await matar(a); await matar(b)
  assert.deepEqual(outro, { aviso: '', campo: '' }); assert.deepEqual(fim, ['d', 'e'])
  return JSON.stringify(volta)
})

t('2 texto da janela nunca some ao aproximar nem sozinho', async () => {
  const pid = (await projetos()).find(p => p.name === 'project').id
  const extra = []
  for (const [c, r] of [[40, 20], [200, 60], [80, 24]]) { const x = await novoTerminal(`cols-${c}`, pid); await resizePc(x.sessao, c, r); digitarPc(x.sessao, 'clear; ls /usr/bin | head -50\r'); extra.push(x) }
  const p = await celular(); await p.entrar(); await sleep(800)
  const ler = () => p.js(`Object.fromEntries([...document.querySelectorAll('.janela')].filter(j => j.querySelector('canvas') && !j.classList.contains('encerrada')).map(j => [j.querySelector('.janela-titulo').textContent, j.classList.contains('longe') ? 0 : 1]))`)
  const ruins = [], resumo = []
  let ant = await ler()
  const passo = async (botao, sentido) => {
    if (botao) await p.sel(`[aria-label="${botao}"]`)
    const hist = []
    for (let i = 0; i < 26; i++) { const v = await ler(); hist.push(v); await sleep(250) }
    for (const k of Object.keys(hist.at(-1))) {
      const seq = [ant[k], ...hist.map(h => h[k])]
      const trocas = seq.filter((v, i) => i && v !== seq[i - 1]).length
      if (trocas > 1 || (sentido > 0 && seq[0] && seq.includes(0)) || (sentido < 0 && !seq[0] && seq.includes(1)) || (sentido === 0 && seq[0] && !seq.at(-1))) ruins.push(`${botao ?? 'espera'} ${k}: ${seq.join('')}`)
    }
    ant = hist.at(-1)
    const z = (await p.js(`document.querySelector('.mundo').style.transform`)).match(/scale\(([\d.]+)/)[1]
    resumo.push(`z=${(+z).toFixed(2)} texto=${Object.values(ant).filter(Boolean).length}/${Object.keys(ant).length}`)
  }
  await passo(null, 0)
  await p.foto(CAP + '/r5-vertudo.png')
  for (let i = 0; i < 4; i++) { await passo('Aproximar', 1); await p.foto(CAP + `/r5-zoom${i + 1}.png`) }
  for (let i = 0; i < 4; i++) await passo('Afastar', -1)
  await p.fecharPagina()
  // recarregar já ampliado (sem foto nenhuma)
  const q = await celular(); await q.entrar(); for (let i = 0; i < 3; i++) await q.sel('[aria-label="Aproximar"]'); await q.entrar()
  const h = []; for (let i = 0; i < 40; i++) { h.push(await q.js(`[...document.querySelectorAll('.janela canvas')].map(c => c.closest('.janela').classList.contains('longe') ? 0 : 1).join('')`)); await sleep(300) }
  const mudancas = [...new Set(h)]
  await q.fecharPagina(); for (const x of extra) await matar(x)
  assert.deepEqual(ruins, [], ruins.join(' | '))
  return resumo.join('; ') + ' | recarga: ' + mudancas.join('>')
})

for (const comPc of [true, false]) t(`3 dois celulares ${comPc ? 'com' : 'sem'} PC anexado`, async () => {
  const x = await novoTerminal('dois')
  if (!comPc) pc.send({ type: 'detach', sessionId: x.sessao })
  const a = await celular(); await a.abrirTerminal(x); const da = await a.ajustado(x.sessao); await sleep(500)
  const b = await celular({ largura: 932, altura: 430 }); await b.abrirTerminal(x); const db = await b.ajustado(x.sessao); await sleep(1000)
  const faixa = await a.faixa()
  await a.foto(CAP + `/r5-outro-aparelho-${comPc}.png`)
  await b.fecharPagina(); await sleep(2500)
  const depois = { tam: await tam(x.sessao), faixa: await a.faixa() }
  if (depois.faixa) { await a.sel('.term-aviso button'); await sleep(1500); depois.aposAjustar = await tam(x.sessao) }
  await a.fecharPagina(); await sleep(1500)
  const final = await tam(x.sessao)
  await matar(x)
  assert.equal(faixa, 'Em uso em outro aparelho.'); assert.equal(depois.aposAjustar ?? depois.tam, da); assert.equal(final, '120x40')
  return `A=${da} B=${db} ${JSON.stringify(depois)}`
})

for (const [largura, altura, teclado] of [[430, 932, 596]]) t(`4 trocar com teclado aberto ${largura}x${altura} (‹ › e gaveta)`, async () => {
  const xs = []
  const pid = (await projetos()).find(p => p.name === 'outro').id
  for (const nome of ['kb-a', 'kb-b', 'kb-c']) xs.push(await novoTerminal(nome, pid))
  for (const [i, x] of xs.entries()) digitarPc(x.sessao, `clear; echo sou-${i}\r`)
  const p = await celular({ largura, altura }); await p.abrirTerminal(xs[0]); const d0 = await p.ajustado(xs[0].sessao); await sleep(600)
  await sleep(5500); await p.sel('.digitar textarea'); await p.tamanho(largura, teclado); await sleep(600)
  const nome = () => p.js(`document.querySelector('.term-nome strong').textContent`)
  const estado = async () => ({ nome: await nome(), foco: await p.js('document.activeElement?.tagName'), desab: await p.js(`document.querySelector('.digitar textarea').disabled`), campo: await campo(p), aviso: await aviso(p), faixa: await p.faixa() })
  const notas = [], ruins = []
  const conferir = async rot => {
    await sleep(1600)
    const e = await estado(); const x = xs.find(x => e.nome === ['kb-a', 'kb-b', 'kb-c'][xs.indexOf(x)])
    if (!x) return ruins.push(rot + ' nome ' + e.nome)
    const d = await tam(x.sessao)
    const outros = []; for (const o of xs) if (o !== x) outros.push(await tam(o.sessao))
    const cabe = await p.js(`(() => { const c = document.querySelector('.digitar').getBoundingClientRect().bottom; return c <= innerHeight + 1 })()`)
    const viu = (await p.tela()).includes('sou-' + xs.indexOf(x))
    if (d !== d0) ruins.push(`${rot}: tamanho ${d} != ${d0}`)
    if (outros.some(o => o !== '120x40')) ruins.push(`${rot}: PC não devolvido ${outros}`)
    if (e.desab || e.faixa || !viu || !cabe) ruins.push(`${rot}: ${JSON.stringify(e)} viu=${viu} cabe=${cabe}`)
    return e
  }
  // rascunho em a, trocar
  await p.escrever('rascunho-a')
  await p.sel('.term-seguinte'); const b = await conferir('seguinte')
  notas.push(`foco após ›: ${b.foco}; campo em ${b.nome}="${b.campo}"`)
  if (b.campo) ruins.push('rascunho vazou')
  if (b.foco !== 'TEXTAREA') ruins.push('teclado fechou ao trocar: ' + b.foco)
  await p.escrever('echo em-outro'); await p.sel('.digitar .enviar'); await sleep(900)
  await p.sel('.term-anterior'); const a = await conferir('anterior')
  if (a.campo !== 'rascunho-a') ruins.push('rascunho perdido: ' + a.campo)
  await p.foto(CAP + `/r5-troca-teclado-${largura}.png`)
  // rápido
  for (let i = 0; i < 9; i++) { await p.sel('.term-seguinte'); await sleep([0, 60, 250][i % 3]) }
  await conferir('rápido')
  // gaveta
  for (const alvo of ['kb-c', 'kb-b', 'kb-a']) {
    if ((await nome()) === alvo) continue
    if ((await p.js('document.activeElement?.tagName')) !== 'TEXTAREA') { await p.sel('.digitar textarea'); await p.tamanho(largura, teclado); await sleep(500) }
    // abrir a gaveta tira o foco: no iPhone o teclado fecha e a vista volta a crescer
    await p.sel('.term-barra'); await sleep(+(process.env.FECHA ?? 100)); if (!process.env.TARDE) await p.tamanho(largura, altura); await sleep(400)
    await p.tocarEm(`[...document.querySelectorAll('.linha')].find(l => l.textContent.includes('${alvo}'))`)
    if (process.env.TARDE) { await sleep(+process.env.TARDE); await p.tamanho(largura, altura) }
    const e = await conferir('gaveta ' + alvo)
    notas.push(`gaveta ${alvo}: foco=${e.foco}`)
  }
  // texto enviado vai só para o que está na tela
  for (const [i, x] of xs.entries()) { const tem = (await tela(x.sessao)).includes('\nem-outro'); if (tem !== (b.nome === 'kb-' + 'abc'[i])) ruins.push(`em-outro em kb-${'abc'[i]}=${tem}, b=${b.nome}`) }
  // PC assume um: o aviso não pode seguir para o outro
  const atual = xs['abc'.indexOf((await nome()).slice(-1))]
  await resizePc(atual.sessao, 100, 30); await ate(async () => !!(await p.faixa()), 'faixa')
  await p.sel('.term-seguinte'); await sleep(1600)
  if (await p.faixa()) ruins.push('faixa vazou: ' + await p.faixa())
  if ((await tam(atual.sessao)) !== '100x30') ruins.push('não respeitou o PC: ' + await tam(atual.sessao))
  // encerrado -> vivo: campo volta a funcionar
  const morre = xs['abc'.indexOf((await nome()).slice(-1))]
  digitarPc(morre.sessao, 'exit\r'); await ate(async () => (await p.faixa()).includes('encerrado'), 'encerrado')
  await p.sel('.term-seguinte'); await sleep(2000)
  const v = await estado()
  if (v.desab || v.faixa) ruins.push('depois do encerrado: ' + JSON.stringify(v))
  await p.sel('.term-voltar'); await sleep(2000)
  for (const x of xs) if (x !== morre && x !== atual && (await tam(x.sessao)) !== '120x40') ruins.push('ao sair: ' + await tam(x.sessao))
  assert.deepEqual(p.erros, [])
  await p.fecharPagina(); for (const x of xs) await matar(x)
  assert.deepEqual(ruins, [], ruins.join(' | '))
  return `tamanho ${d0}; ` + notas.join('; ')
})

await rodar(testes)
