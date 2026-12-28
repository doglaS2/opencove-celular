// Tira do OpenCove de teste os nós que outros roteiros deixaram.
import { inv, rodar, matar } from './base.mjs'
await rodar([['limpa', async () => {
  const fica = ['terminal-1', 'revisar login', 'terminal-2', 'encerrado', 'testes unitários', 'Nota de deploy', 'documentação']
  const vistos = new Set()
  let n = 0
  for (const w of (await inv('query', 'sync.state', null)).state.workspaces) for (const no of w.nodes) {
    const chave = w.id + no.title
    if (!fica.includes(no.title) || vistos.has(chave)) { await matar({ sessao: no.sessionId || 'x', no: no.id }); n++ }
    vistos.add(chave)
  }
  return n + ' removidos'
}]])
