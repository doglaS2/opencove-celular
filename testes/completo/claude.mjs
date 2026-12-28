// Item 4: tela parecida com a do Claude Code, operada só pelo que há na tela do celular.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { rodar, novoTerminal, matar, celular, ate, sleep, digitarPc, TMP, CAP } from './base.mjs'

const eventos = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(JSON.parse)
await rodar([['claude', async () => {
  const t = await novoTerminal('claude falso')
  const log = TMP + '/claude.log'
  fs.writeFileSync(log, '')
  digitarPc(t.sessao, `python3 ${import.meta.dirname}/claude_falso.py --log ${log}\r`)
  const notas = []
  const p = await celular(); await p.abrirTerminal(t); await p.ajustado(t.sessao)
  await p.temTexto('Do you want to proceed?'); await sleep(4500)
  const tudo = await p.tela()
  notas.push('opções visíveis=' + ['1. Sim', '2. Sim', '3. Não'].every(x => tudo.includes(x)))
  await p.foto(CAP + '/40-claude-menu.png')
  // rolar a conversa com o dedo
  const topo = (await p.tela()).split('\n').find(l => l.includes('Passo'))
  await p.arrastar(215, 250, 350); await sleep(700)
  const topo2 = (await p.tela()).split('\n').find(l => l.includes('Passo'))
  const rodas = eventos(log).filter(e => e.roda).length
  notas.push(`arrasto: ${rodas} eventos de roda; 1ª linha "${topo.slice(0, 14)}" -> "${topo2.slice(0, 14)}"`)
  assert(rodas > 0 && topo !== topo2, 'não rolou')
  await p.foto(CAP + '/41-claude-rolado.png')
  await p.arrastar(215, 600, -450); await sleep(1200)
  // escolher a 2 com a seta e Enter
  await p.tecla('↓'); await sleep(300); await p.foto(CAP + '/42-claude-seta.png')
  await p.tecla('Enter')
  await ate(() => eventos(log).some(e => e.escolheu), 'escolheu')
  assert.equal(eventos(log).find(e => e.escolheu).escolheu, 2)
  await sleep(500)
  // mensagem de várias linhas com acentos e aspas
  const msg = 'Faça o seguinte:\n- não apague “nada”\n- rode os testes — todos\nobrigado 🙂'
  await p.sel('.digitar textarea'); await p.tamanho(430, 596); await p.escrever(msg); await sleep(500)
  await p.foto(CAP + '/43-claude-digitando.png')
  await p.sel('.digitar .enviar')
  await ate(() => eventos(log).some(e => e.enviou), 'enviou')
  assert.equal(eventos(log).find(e => e.enviou).enviou, 'Faça o seguinte:\n- não apague "nada"\n- rode os testes -- todos\nobrigado 🙂')
  await sleep(600); await p.foto(CAP + '/44-claude-enviado-teclado.png')
  notas.push('mensagem chegou em um bloco')
  // texto longo
  const longo = 'ação é útil, não é? '.repeat(600)
  await p.sel('.digitar textarea'); await p.escrever(longo); await sleep(300)
  await p.foto(CAP + '/45-texto-longo.png')
  const med = await p.js(`(() => { const c = document.querySelector('.digitar textarea').getBoundingClientRect(), e = document.querySelector('.digitar .enviar').getBoundingClientRect(), s = document.querySelector('.term-tela').getBoundingClientRect(); return { campo: Math.round(c.height), enviarDentro: e.bottom <= innerHeight && e.top >= 0, tela: Math.round(s.height) } })()`)
  notas.push('texto longo com teclado: ' + JSON.stringify(med))
  await p.sel('.digitar .enviar')
  await ate(() => eventos(log).filter(e => e.enviou !== undefined).length >= 2, 'enviou longo', 10000)
  const rec = eventos(log).filter(e => e.enviou !== undefined)[1].enviou
  notas.push(`longo: ${longo.length} enviados, ${rec.length} recebidos, igual=${rec === longo}`)
  await p.tamanho(430, 932); await sleep(600)
  // teclas da segunda linha num Claude: Esc, ⇧Tab, Nova linha, /
  await p.tecla('⇧Tab'); await p.tecla('Esc'); await p.tecla('/'); await p.tecla('…'); await p.tecla('Nova linha'); await p.tecla('⌫')
  await sleep(500); await p.foto(CAP + '/46-claude-teclas.png')
  notas.push('teclas: ' + eventos(log).slice(-6).map(e => JSON.stringify(e).slice(0, 60)).join(' '))
  // girar com o terminal aberto
  await p.tamanho(932, 430); await sleep(1500); await p.foto(CAP + '/47-claude-deitado.png')
  const d = await p.ajustado(t.sessao)
  await p.sel('.digitar textarea'); await p.tamanho(932, 215); await sleep(800); await p.foto(CAP + '/48-claude-deitado-teclado.png')
  await p.tamanho(932, 430); await sleep(400); await p.tamanho(430, 932); await sleep(1500)
  notas.push(`girou: ${d} e voltou ${await p.ajustado(t.sessao)}`)
  await p.fecharPagina(); await matar(t)
  return '\n      ' + notas.join('\n      ')
}]])
