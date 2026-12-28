// Monta a cena no OpenCove de teste: espaços com cor, subespaço, fixado, nota, outras janelas,
// terminais com texto colorido, um encerrado, um agente-like e um segundo projeto.
import fs from 'node:fs'
import { lib, inv, rodar, novoTerminal, projetos, digitarPc, sleep } from './base.mjs'

await rodar([['semear', async () => {
  // OpenCove de teste recém-criado: ainda não tem projeto nem espaço
  if (!(await projetos()).length) await inv('command', 'project.add', { path: lib.W + '/project' })
  const pid = (await projetos())[0].id
  if (!(await inv('query', 'sync.state', null)).state.workspaces[0].spaces.length)
    await inv('command', 'space.create', { projectId: pid, name: 'Espaço 1' })
  const t = []
  for (const nome of ['revisar login', 'terminal-2', 'encerrado', 'testes unitários']) t.push(await novoTerminal(nome, pid))
  digitarPc(t[0].sessao, "clear; printf '\\033[32mverde ok\\033[0m \\033[31mvermelho erro\\033[0m ação é útil\\n'; ls -la /usr | head -20\r")
  digitarPc(t[1].sessao, "printf '\\033]0;vim notas.md\\007'; clear; seq -f 'linha-%g' 1 300\r")
  digitarPc(t[3].sessao, 'clear; echo rodando testes\r')
  await sleep(500)
  fs.mkdirSync(lib.W + '/project/outro', { recursive: true })
  await inv('command', 'project.add', { path: lib.W + '/project/outro' })
  await sleep(500)
  const { revision, state } = await inv('query', 'sync.state', null)
  const w = state.workspaces.find(x => x.id === pid)
  const no = id => w.nodes.find(n => n.id === id)
  const molde = w.spaces[0]
  const posicoes = [[0, 0], [560, 0], [0, 420], [560, 420]]
  t.forEach((x, i) => { no(x.no).position = { x: posicoes[i][0], y: posicoes[i][1] } })
  no(t[0].no).labelColorOverride = 'red'
  no(t[1].no).labelColorOverride = 'green'
  const base = no(t[0].no)
  const extra = (id, kind, x, y, mais) => ({ ...base, id, kind, sessionId: '', title: id, position: { x, y }, width: 420, height: 300,
    labelColorOverride: null, task: null, agent: null, startedAt: null, ...mais })
  w.nodes.push(extra('Nota de deploy', 'note', 1140, 0, { task: { text: 'Passo 1: conferir a fila.\nPasso 2: publicar só depois do aceite.\nAção irreversível: apagar índice.' } }))
  w.nodes.push(extra('documentação', 'website', 1140, 420, { task: { url: 'https://example.invalid', pinned: false, sessionMode: 'shared', profileId: null } }))
  w.spaces = [
    { ...molde, id: molde.id, name: 'Backend', labelColor: 'blue', nodeIds: [t[0].no, t[1].no], rect: { x: -30, y: -40, width: 1130, height: 420 }, sortOrder: 1, pinned: false },
    { ...molde, id: 'esp-fix', name: 'Fixado', labelColor: 'purple', nodeIds: [t[3].no], rect: { x: 540, y: 400, width: 560, height: 400 }, sortOrder: 5, pinned: true },
  ]
  await inv('command', 'sync.writeState', { state, baseRevision: revision })
  await lib.invoke((await lib.login()).cookie, 'command', 'session.kill', { sessionId: t[2].sessao })
  await sleep(500)
  const depois = (await inv('query', 'sync.state', null)).state.workspaces.find(x => x.id === pid)
  return JSON.stringify({ espacos: depois.spaces.map(e => e.name), nos: depois.nodes.map(n => n.kind + ':' + n.title) })
}]])
