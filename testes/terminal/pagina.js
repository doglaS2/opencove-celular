// Faz o papel do app.js do B1: abre o terminal pedido e registra o que ele chama.
import { criarTerminal } from './terminal.js'

window.chamadas = []
const terminal = criarTerminal(document.getElementById('palco'), {
  aoSair: () => { window.chamadas.push('sair'); terminal.fechar() },
  aoTrocar: passo => {
    window.chamadas.push('trocar ' + passo)
    const i = (window.indice + passo + window.lista.length) % window.lista.length
    window.abrir(window.lista, i)
  },
  aoAbrirBarra: () => window.chamadas.push('barra'),
})
window.terminal = terminal
window.abrir = (lista, indice = 0) => {
  window.lista = lista
  window.indice = indice
  terminal.abrir({
    sessao: lista[indice].sessao, titulo: lista[indice].titulo,
    projeto: { id: 'p1', nome: 'Projeto', icone: 'code' }, posicao: indice + 1, total: lista.length,
  })
}
