// Aceites 1, 2, 9 (lista), 11 e 14 (canvas) da SPEC §8, com toques de verdade.
// Uso: node testes/canvas/teste.mjs [pasta-das-capturas]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { abrirNavegador, sleep } from './cdp.mjs'
import { servidorFalso, telaClaude } from './servidor-falso.mjs'

const CAPTURAS = process.argv[2] ?? null
if (CAPTURAS) fs.mkdirSync(CAPTURAS, { recursive: true })
const s = await servidorFalso(0)
const nav = await abrirNavegador()
let falhas = 0

async function caso(nome, fn) {
  const t = Date.now()
  try {
    const nota = await fn()
    console.log(`ok    ${nome}${nota ? ' — ' + nota : ''} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
  } catch (e) {
    falhas++
    console.log(`FALHA ${nome}\n      ${e.message.split('\n').join('\n      ')}`)
  }
}

const p = await nav.pagina({ largura: 430, altura: 932 })
const foto = async (nome, pagina = p) => CAPTURAS && (await pagina.foto(`${CAPTURAS}/${nome}.png`))
const vista = () => p.js(`(() => { const m = new DOMMatrix(document.querySelector('.mundo').style.transform); return { x: m.e, y: m.f, z: m.a } })()`)
const perto = (a, b, folga, oque) => assert.ok(Math.abs(a - b) <= folga, `${oque}: ${a} devia ser ${b} (±${folga})`)
const caixa = seletor => p.js(`(() => { const e = document.querySelector(${JSON.stringify(seletor)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 } })()`)
// Pede a lista agora, sem esperar os 5 s.
const atualizarJa = () => p.js(`window.dispatchEvent(new Event('online'))`)
const tocarEm = async seletor => {
  const c = await caixa(seletor)
  assert.ok(c, 'não achei ' + seletor)
  await p.tocar(c.cx, c.cy)
}
const janela = id => `.janela[data-chave="${id}"]`
const botao = nome => `.canvas-controles button[aria-label="${nome}"]`
// Assinatura do que está pintado na janela e quantidade de cores.
const pintura = id => p.js(`(() => { const c = document.querySelector('${janela(id)} canvas'); if (!c || !c.width) return null
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const cores = new Set(); let soma = 0, pintados = 0
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { pintados++; soma = (soma + i * (d[i] + 3 * d[i + 1] + 7 * d[i + 2])) % 1000000007; cores.add((d[i] >> 5) + ',' + (d[i + 1] >> 5) + ',' + (d[i + 2] >> 5)) }
  return pintados ? { soma, cores: cores.size } : null })()`)

await caso('aceite 1: sem login pede a senha e volta', async () => {
  await p.ir(s.url + '/celular/')
  await p.esperar(`location.pathname === '/auth/login' && !!document.querySelector('[type=password]')`)
  await p.js(`document.querySelector('[type=password]').value = '${s.senha}'; document.querySelector('form').submit()`)
  await p.esperar(`location.pathname === '/celular/' && document.querySelectorAll('.janela').length > 0`)
})

await caso('fonte: sinais do Claude com a largura de uma célula', async () => {
  const tortos = await p.js(`Promise.all([400, 700].map(w => document.fonts.load(w + ' 100px Caskaydia', '✻✽✶✳✢⏺⎿⏵⏸✔✘✗☐☒⚠★↯⌘⇧↵※'))).then(() => {
    const c = document.createElement('canvas').getContext('2d'); c.font = '100px Caskaydia'; const m = c.measureText('W').width
    return [...'✻✽✶✳✢⏺⎿⏵⏸✔✘✗☐☒⚠★↯⌘⇧↵※'].filter(x => Math.abs(c.measureText(x).width - m) > 0.01 || !document.fonts.check('100px Caskaydia', x)) })`)
  assert.deepEqual(tortos, [])
})

await caso('aceite 11: primeira carga abaixo de 600 KB', async () => {
  await p.esperar(`document.fonts.check('13px Caskaydia')`)
  await sleep(600)
  assert.ok(p.bytes < 600 * 1024, `${p.bytes} bytes`)
  return `${(p.bytes / 1024).toFixed(0)} KB transferidos`
})

await caso('aceite 2: janelas nas posições relativas do PC', async () => {
  const dados = s.estado.projetos[0]
  const { z, x, y } = await vista()
  const fundo = await caixa('#canvas')
  for (const j of dados.janelas) {
    if (j.id === 'n9') { assert.equal(await caixa(janela(j.id)), null, 'janela dentro de espaço recolhido aparece'); continue }
    const c = await caixa(janela(j.id))
    perto(c.x - fundo.x, x + j.x * z, 1, j.id + ' x')
    perto(c.y - fundo.y, y + j.y * z, 1, j.id + ' y')
    perto(c.w, j.largura * z, 1, j.id + ' largura')
    perto(c.h, (j.recolhida ? 34 : j.altura) * z, 1, j.id + ' altura')
    assert.ok(c.x >= -1 && c.x + c.w <= 431, 'Ver tudo deixou janela para fora: ' + j.id)
  }
  assert.equal(await p.js(`document.querySelector('.espaco[data-chave=e2]').classList.contains('recolhido')`), true)
  await foto('01-canvas-ver-tudo')
  return `zoom ${z.toFixed(3)}`
})

await caso('aceite 2: um dedo arrasta, dois ampliam, + − e Ver tudo', async () => {
  const tudo = await vista()
  await p.gesto([[[200, 500], [260, 380]]])
  let v = await vista()
  perto(v.x - tudo.x, 60, 2, 'arrasto x')
  perto(v.y - tudo.y, -120, 2, 'arrasto y')

  const antes = v
  const fundo = await caixa('#canvas')
  const meio = { x: 215 - fundo.x, y: 450 - fundo.y }
  await p.gesto([[[185, 450], [65, 450]], [[245, 450], [365, 450]]])
  v = await vista()
  perto(v.z, Math.min(2, antes.z * 5), antes.z * 0.3, 'zoom da pinça')
  perto((meio.x - v.x) / v.z, (meio.x - antes.x) / antes.z, 8, 'ponto sob os dedos (x)')
  perto((meio.y - v.y) / v.z, (meio.y - antes.y) / antes.z, 8, 'ponto sob os dedos (y)')

  for (let i = 0; i < 4; i++) await p.gesto([[[60, 450], [180, 450]], [[370, 450], [250, 450]]])
  perto((await vista()).z, 0.1, 1e-6, 'zoom mínimo')

  await tocarEm(botao('Ver tudo'))
  perto((await vista()).z, tudo.z, 1e-6, 'Ver tudo')
  await tocarEm(botao('Aproximar'))
  perto((await vista()).z, tudo.z * 1.4, 1e-6, '+')
  await tocarEm(botao('Afastar'))
  perto((await vista()).z, tudo.z, 1e-6, '−')

  const parado = await vista()
  await p.gesto([[[200, 600], [300, 600]]], { passos: 6, parar: false, pausa: 12 })
  await sleep(900)
  assert.ok((await vista()).x - parado.x > 115, 'sem inércia')
  await p.gesto([[[215, 500], [219, 503]]])
  assert.equal(await p.js('window.falso.abertos.length'), 0)
})

await caso('aceite 2: texto do terminal com cores, nota, e muda com saída nova', async () => {
  await tocarEm(botao('Ver tudo'))
  assert.equal(await p.js(`document.querySelector('${janela('n1')}').classList.contains('longe')`), true, 'vista de longe devia mostrar só o título')
  // Aproxima na primeira janela.
  for (let i = 0; i < 6; i++) {
    if ((await vista()).z >= 0.55) break
    const c = await caixa(janela('n1'))
    const x = Math.max(70, Math.min(360, c.cx)), y = c.cy
    await p.gesto([[[x - 30, y], [x - 70, y]], [[x + 30, y], [x + 70, y]]], { passos: 6 })
  }
  const c = await caixa(janela('n1'))
  const topo = await caixa('#canvas')
  await p.gesto([[[215, 500], [215 + (10 - c.x), 500 + (topo.y + 60 - c.y)]]])
  const antes = await p.esperar(`document.querySelector('${janela('n1')} canvas').width > 0`) && (await (async () => {
    for (let i = 0; i < 40; i++) { const r = await pintura('n1'); if (r) return r; await sleep(100) }
  })())
  assert.ok(antes, 'janela sem texto')
  assert.ok(antes.cores >= 4, 'sem cores: ' + antes.cores)
  await foto('02-canvas-perto')
  s.telas.s1 = telaClaude('SAÍDA NOVA ' + 'x'.repeat(30))
  s.estado.projetos[0].grupos[0].itens[0].seq = 2
  let depois = antes
  for (let i = 0; i < 80 && depois.soma === antes.soma; i++) { await sleep(100); depois = await pintura('n1') }
  assert.notEqual(depois.soma, antes.soma, 'a janela não mudou depois de saída nova')
  assert.equal(await p.js(`document.querySelector('${janela('n4')} .janela-nota').textContent`), s.estado.projetos[0].janelas[3].texto)
  assert.equal(await p.js(`document.querySelector('${janela('n4')} b')`), null, 'HTML da nota foi interpretado')
})

await caso('botões respondem logo depois de um arremesso, uma vez só', async () => {
  await tocarEm(botao('Ver tudo'))
  for (const [nome, fator] of [['Aproximar', 1.4], ['Afastar', 1 / 1.4], ['Ver tudo', null]]) {
    const b = await caixa(botao(nome))
    await p.gesto([[[120, 600], [300, 420]]], { passos: 5, parar: false, pausa: 8 })
    const antes = await vista()
    await p.tocar(b.cx, b.cy)
    await sleep(200)
    const depois = await vista()
    if (fator) perto(depois.z, antes.z * fator, 1e-6, nome)
    else assert.notDeepEqual(depois, antes, nome + ' não fez nada')
    await sleep(200)
    assert.deepEqual(await vista(), depois, nome + ': a vista continuou andando')
  }
})

await caso('texto não alterna com título quando o terminal tem mais colunas que o estimado', async () => {
  s.tamanhos.s1 = [200, 60]
  await p.js(`localStorage.removeItem('celular:vista:projeto-loja')`)
  await p.ir(s.url + '/celular/')
  await p.esperar(`document.querySelectorAll('.janela').length > 0`)
  await p.js(`window.trocas = {}
    for (const el of document.querySelectorAll('.janela')) new MutationObserver(() => {
      const t = (window.trocas[el.dataset.chave] ??= [false, el.classList.contains('longe')].slice(1))
      if (t.at(-1) !== el.classList.contains('longe')) t.push(el.classList.contains('longe'))
    }).observe(el, { attributes: true, attributeFilter: ['class'] })`)
  for (let i = 0; i < 3; i++) await tocarEm(botao('Aproximar'))
  await sleep(1500)
  s.estado.projetos[0].grupos[0].itens[0].seq += 1
  await atualizarJa()
  await sleep(700)
  const trocas = await p.js('window.trocas')
  for (const [id, t] of Object.entries(trocas)) {
    // Só pode ir de título para texto (true → false), nunca voltar com o zoom parado.
    assert.ok(!t.some((longe, i) => i && longe && !t[i - 1]), id + ' voltou de texto para título: ' + t)
  }
  assert.equal(await p.js(`document.querySelector('${janela('n1')}').classList.contains('longe')`), true, '200 colunas a 2,7 px devia ser título')
  delete s.tamanhos.s1
  s.estado.projetos[0].grupos[0].itens[0].seq += 1
  await atualizarJa()
})

await caso('linha das caixas sai contínua na prévia', async () => {
  await p.js(`localStorage.setItem('celular:vista:projeto-loja', '{"x":10,"y":40,"z":0.57}')`)
  await p.ir(s.url + '/celular/')
  await p.esperar(`document.querySelector('${janela('n1')} canvas')?.width > 0 && !document.querySelector('${janela('n1')}').classList.contains('longe')`)
  await sleep(300)
  // Borda de cima (só ╭─╮ na primeira linha): a tinta somada em cada coluna de pontos é a mesma.
  const r = await p.js(`(() => { const c = document.querySelector('${janela('n1')} canvas'), w = c.width
    const altura = Math.round(c.height * 19 / c.closest('.janela').janela.altura)
    const d = c.getContext('2d').getImageData(0, 0, w, altura).data, somas = []
    for (let x = Math.round(w * 0.1); x < w * 0.7; x++) { let n = 0; for (let y = 0; y < altura; y++) n += d[(y * w + x) * 4 + 3]; somas.push(n) }
    return { min: Math.min(...somas), max: Math.max(...somas) } })()`)
  assert.ok(r.max > 100 && r.max - r.min <= r.max * 0.03, `tinta por coluna varia de ${r.min} a ${r.max}`)
  await foto('02b-caixa')
  await tocarEm(botao('Ver tudo'))
})

await caso('aceite 2: toque abre o terminal certo e voltar devolve posição e zoom', async () => {
  const antes = await vista()
  const c = await caixa(janela('n1'))
  await p.tocar(c.x + 80, c.y + 60)
  await p.esperar(`window.falso.abertos.length === 1 && !document.querySelector('#terminal').hidden`)
  assert.deepEqual(await p.js('window.falso.abertos[0]'), {
    sessao: 's1', titulo: 'Revisar o checkout', projeto: { id: 'projeto-loja', nome: 'Loja', icone: 'package' }, posicao: 1, total: 5,
  })
  const fechou = await p.js('window.falso.fechou')
  await p.js('window.falso.trocar(1)')
  await p.esperar(`window.falso.abertos.length === 2`)
  assert.equal(await p.js('window.falso.fechou'), fechou, 'trocar de terminal fechou o anterior (o teclado fecharia)')
  assert.equal(await p.js('window.falso.abertos[1].sessao'), 's3')
  await p.js('window.falso.trocar(-1)')
  await p.js('window.falso.trocar(-1)')
  await p.esperar(`window.falso.abertos.length === 4`)
  assert.equal(await p.js('window.falso.abertos[3].sessao'), 's5')
  await p.js('window.falso.sair()')
  await p.esperar(`document.querySelector('#terminal').hidden`)
  assert.deepEqual(await vista(), antes)
  // Toque em sessão encerrada não abre; em nota abre a folha.
  await tocarEm(botao('Ver tudo'))
  await tocarEm(janela('n6'))
  await sleep(300)
  assert.equal(await p.js('window.falso.abertos.length'), 4)
  await tocarEm(janela('n4'))
  await p.esperar(`document.querySelector('.folha-texto')?.textContent.includes('PRIMEIRA10')`)
  await foto('03-nota')
  await tocarEm('.folha header button')
  await p.esperar(`!document.querySelector('.folha')`)
})

await caso('aceite 2: barra lateral com projetos, cores, ícones, espaços e ordem', async () => {
  await tocarEm('.botao-menu')
  await p.esperar(`!document.querySelector('#gaveta').hidden`)
  await sleep(250)
  const lista = await p.js(`[...document.querySelectorAll('.linha-titulo')].map(e => e.textContent)`)
  assert.deepEqual(lista, ['Revisar o checkout', 'terminal-1', 'Pix sem confirmação', 'terminal-2', 'Estorno duplicado'])
  assert.ok(!lista.includes('terminal encerrado'))
  assert.deepEqual(await p.js(`[...document.querySelectorAll('.grupo-nome')].filter(e => e.offsetParent).map(e => e.textContent)`), ['Pagamentos'])
  const trilho = await p.js(`import('./comum.js').then(m => [...document.querySelectorAll('.trilho-projeto')].map(b => [
    b.querySelector('.trilho-nome').textContent, b.querySelector('.selo-projeto').dataset.cor === m.corProjeto(b.dataset.chave),
    b.querySelector('path').getAttribute('d') === m.iconeProjeto({ 'projeto-loja': 'package', 'projeto-vinte': 'globe' }[b.dataset.chave]).firstChild.getAttribute('d')]))`)
  assert.deepEqual(trilho, [['Loja', true, true], ['Painel com nome comprido', true, true], ['Vazio', true, true]])
  assert.equal(await p.js(`document.querySelector('.trilho-projeto .contador').textContent`), '1')
  assert.equal(await p.js(`document.querySelector('.botao-menu .contador').textContent`), '1')
  assert.deepEqual(await p.js(`[...document.querySelectorAll('.linha-estado')].map(e => e.textContent)`), ['Trabalhando', '', 'Precisa de aprovação', '', 'Parado'])
  await foto('04-gaveta')
  // A lista se atualiza no lugar: a linha continua sendo o mesmo elemento.
  await p.js(`window.linha = document.querySelector('.linha[data-chave=s1]')`)
  s.estado.projetos[0].grupos[0].itens[0].estado = 'idle'
  await p.esperar(`window.linha.querySelector('.linha-estado').textContent === 'Parado'`)
  assert.equal(await p.js(`window.linha === document.querySelector('.linha[data-chave=s1]')`), true)
  // Terminal que vira agente troca ícone e cor sem trocar de projeto.
  const n3 = s.estado.projetos[0].janelas.find(j => j.id === 'n3')
  n3.tipo = 'agente'
  await atualizarJa()
  await p.esperar(`document.querySelector('${janela('n3')}').dataset.tipo === 'agente' && !!document.querySelector('${janela('n3')} .janela-barra .selo.ia')`)
  n3.tipo = 'terminal'
  await atualizarJa()
  await p.esperar(`!!document.querySelector('${janela('n3')} .janela-barra .selo.shell')`)
  await tocarEm('.linha[data-chave=s2]')
  await p.esperar(`window.falso.abertos.at(-1).sessao === 's2' && document.querySelector('#gaveta').hidden`)
  await p.js('window.falso.barra()')
  await p.esperar(`!document.querySelector('#gaveta').hidden`)
  await p.tocar(410, 500)
  await p.esperar(`document.querySelector('#gaveta').hidden`)
  // Recarregar reabre o mesmo terminal.
  await p.ir(s.url + '/celular/')
  await p.esperar(`window.falso?.abertos[0]?.sessao === 's2'`)
  await p.js('window.falso.sair()')
  await p.esperar(`document.querySelector('#terminal').hidden`)
})

await caso('aceite 2: olhar e mexer no canvas não toca em terminal', async () => {
  const outras = [...new Set(s.chamadas.map(c => c.id))].filter(id => id !== 'session.presentationSnapshot')
  assert.deepEqual(outras, [])
  assert.equal(s.upgrades, 0)
})

await caso('aceite 14: 20 janelas, arrastar a 50 quadros/s ou mais, parado sem animação', async () => {
  await tocarEm('.botao-menu')
  await sleep(250)
  await tocarEm('.trilho-projeto[data-chave=projeto-vinte]')
  await p.tocar(410, 500)
  await p.esperar(`document.querySelectorAll('.janela').length === 20`)
  await sleep(300)
  await foto('05-vinte-ver-tudo')
  // Aproxima até o texto aparecer: o arrasto é medido com telas pintadas.
  for (let i = 0; i < 8 && (await vista()).z < 0.6; i++) await tocarEm(botao('Aproximar'))
  await p.esperar(`[...document.querySelectorAll('.janela:not(.longe) .janela-tela')].filter(c => c.width > 300).length >= 3`)
  await sleep(1000)
  await foto('06-vinte-perto')
  const medir = () => p.js(`window.medida = { t: [], longas: [] }
    new PerformanceObserver(l => window.medida.longas.push(...l.getEntries().map(e => e.duration))).observe({ entryTypes: ['longtask'] })
    ;(function q(t) { window.medida.t.push(t); window.medida.id = requestAnimationFrame(q) })(performance.now())`)
  await medir()
  for (const [de, para] of [[[330, 700], [80, 260]], [[80, 260], [360, 640]], [[300, 500], [60, 500]]]) {
    await p.gesto([[de, para]], { passos: 60, pausa: 4 })
  }
  const m = await p.js(`cancelAnimationFrame(window.medida.id); window.medida`)
  const fps = (1000 * (m.t.length - 1)) / (m.t.at(-1) - m.t[0])
  const pior = Math.max(0, ...m.longas)
  assert.ok(fps >= 50, fps.toFixed(1) + ' quadros/s')
  assert.ok(pior <= 200, 'tarefa de ' + pior + ' ms')
  await sleep(800)
  assert.equal(await p.js('document.getAnimations().length'), 0, 'algo animando com a página parada')
  return `${fps.toFixed(0)} quadros/s, maior tarefa ${pior.toFixed(0)} ms`
})

await caso('aceite 14: prévias chegando, CPU 1x e 4x, uma foto por vez e poucas por atualização', async () => {
  const notas = []
  s.demora = 30
  for (const cpu of [1, 4]) {
    await p.js(`localStorage.removeItem('celular:vista:projeto-vinte')`)
    await p.ir(s.url + '/celular/')
    await p.esperar(`document.querySelectorAll('.janela').length === 20`)
    await p.c('Emulation.setCPUThrottlingRate', { rate: cpu })
    // Zoom em que já há texto (3 px) com muitas janelas à vista: o pior caso.
    s.maxEmVoo = 0
    await tocarEm(botao('Aproximar'))
    await tocarEm(botao('Aproximar'))
    await p.js(`window.medida = { t: [], longas: [] }
      new PerformanceObserver(l => window.medida.longas.push(...l.getEntries().map(e => e.duration))).observe({ entryTypes: ['longtask'] })
      ;(function q(t) { window.medida.t.push(t); window.medida.id = requestAnimationFrame(q) })(performance.now())`)
    for (const [de, para] of [[[330, 700], [80, 260]], [[80, 260], [360, 640]], [[300, 500], [60, 500]]]) {
      await p.gesto([[de, para]], { passos: 60, pausa: 4, parar: false })
    }
    await sleep(1500)
    const m = await p.js(`cancelAnimationFrame(window.medida.id); window.medida`)
    await p.c('Emulation.setCPUThrottlingRate', { rate: 1 })
    const fps = (1000 * (m.t.length - 1)) / (m.t.at(-1) - m.t[0])
    const pior = Math.max(0, ...m.longas)
    assert.ok(fps >= 50, `CPU ${cpu}x: ${fps.toFixed(1)} quadros/s, maior tarefa ${pior.toFixed(0)} ms`)
    assert.ok(pior <= 200, `CPU ${cpu}x: tarefa de ${pior} ms`)
    assert.equal(s.maxEmVoo, 1, 'fotos ao mesmo tempo')
    notas.push(`${cpu}x ${fps.toFixed(0)} q/s, tarefa ${pior.toFixed(0)} ms`)
  }
  s.demora = 0
  await tocarEm(botao('Ver tudo'))
  await tocarEm(botao('Aproximar'))
  await tocarEm(botao('Aproximar'))
  await sleep(2000)
  await foto('06b-vinte-previas')
  const de = s.chamadas.length
  for (const item of s.estado.projetos[1].grupos[0].itens) item.seq += 1
  await atualizarJa()
  await sleep(6500)
  const novas = s.chamadas.slice(de)
  const porRodada = s.estados.map((t, i) => novas.filter(c => c.t >= t && c.t < (s.estados[i + 1] ?? Infinity)).length)
  assert.ok(novas.length > 0, 'nada foi atualizado')
  assert.ok(Math.max(...porRodada) <= 6, 'fotos numa só atualização: ' + Math.max(...porRodada))
  return notas.join('; ')
})

await caso('aceite 2: cada projeto lembra posição e zoom', async () => {
  const vinte = await vista()
  await p.ir(s.url + '/celular/')
  await p.esperar(`document.querySelectorAll('.janela').length === 20`)
  assert.deepEqual(await vista(), vinte)
})

await caso('aceite 9: falhas mostram o estado certo, sem repetição sem fim', async () => {
  s.falha = 'opencove'
  await atualizarJa()
  await p.esperar(`document.querySelector('.aviso').textContent.startsWith('O OpenCove não respondeu')`)
  await foto('07-opencove-fora')
  s.falha = 'rede'
  await atualizarJa()
  await p.esperar(`document.querySelector('.aviso').textContent === 'Sem conexão. Tentando de novo…'`)
  s.falha = null
  await atualizarJa()
  await p.esperar(`document.querySelector('.aviso').hidden`)
  // Sessão de terminal que sumiu: a foto falha uma vez por atualização, não em laço.
  delete s.telas.v0
  await p.ir(s.url + '/celular/')
  await p.esperar(`document.querySelectorAll('.janela').length === 20`)
  const de = s.chamadas.length
  await sleep(2500)
  assert.ok(s.chamadas.slice(de).filter(c => c.sessao === 'v0').length <= 1, 'repetindo a foto da sessão que sumiu')
  // Terminal guardado que não existe mais: fica no canvas.
  await p.js(`localStorage.setItem('celular:terminal', JSON.stringify({ sessao: 'sumiu', projetoId: 'projeto-loja' }))`)
  await p.ir(s.url + '/celular/')
  await p.esperar(`document.querySelectorAll('.janela').length > 0 && localStorage.getItem('celular:terminal') === null`)
  assert.equal(await p.js('window.falso.abertos.length'), 0)
  // Login vencido: vai para a senha e para de perguntar.
  s.falha = 'login'
  await atualizarJa()
  await p.esperar(`location.pathname === '/auth/login'`)
  assert.equal(await p.js(`location.search`), '?redirectPath=%2Fcelular%2F')
  const pedidos = s.pedidos.length
  await sleep(1500)
  assert.equal(s.pedidos.length, pedidos, 'continuou pedindo depois do login')
  s.falha = null
})

await caso('telas: 932x430 com gaveta, 1280x800 com barra fixa', async () => {
  for (const [largura, altura, fixa] of [[932, 430, false], [1280, 800, true]]) {
    const q = await nav.pagina({ largura, altura, escala: fixa ? 1 : 3, toque: !fixa })
    await q.ir(s.url + '/celular/')
    await q.esperar(`!!document.querySelector('[type=password]')`)
    await q.js(`document.querySelector('[type=password]').value = '${s.senha}'; document.querySelector('form').submit()`)
    await q.esperar(`document.querySelectorAll('.janela').length > 0`)
    await sleep(700)
    const r = await q.js(`({ barra: !!document.querySelector('.barra').offsetParent, menu: !!document.querySelector('.botao-menu').offsetParent, sobra: document.documentElement.scrollWidth - innerWidth })`)
    assert.deepEqual(r, { barra: fixa, menu: !fixa, sobra: 0 })
    await foto(`08-canvas-${largura}x${altura}`, q)
    if (fixa) {
      await q.js(`document.querySelector('.linha[data-chave=s2]').click()`)
      await q.esperar(`window.falso.abertos.length === 1`)
      assert.equal(await q.js(`Math.round(document.querySelector('#terminal').getBoundingClientRect().x)`), 332)
    } else {
      const b = await q.js(`(() => { const r = document.querySelector('.botao-menu').getBoundingClientRect(); return [r.x + 20, r.y + 20] })()`)
      await q.tocar(...b)
      await q.esperar(`!document.querySelector('#gaveta').hidden`)
      await sleep(250)
      await foto(`09-gaveta-${largura}x${altura}`, q)
      // A lista rola com o dedo.
      await q.js(`document.querySelector('.trilho-projeto[data-chave=projeto-vinte]').click()`)
      await q.esperar(`document.querySelectorAll('.linha').length === 20`)
      await q.gesto([[[200, 380], [200, 80]]], { parar: false })
      await q.esperar(`document.querySelector('.painel-projeto').scrollTop > 100`)
      await q.js(`document.querySelector('.trilho-projeto[data-chave=projeto-loja]').click()`)
    }
    assert.deepEqual(q.erros, [])
  }
})

await caso('sem erros no console (inclui CSP)', async () => assert.deepEqual(p.erros, []))

await nav.fechar()
await s.fechar()
console.log(falhas ? `${falhas} falha(s)` : 'tudo passou')
process.exit(falhas ? 1 : 0)
