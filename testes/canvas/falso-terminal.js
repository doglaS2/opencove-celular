// Substituto mínimo de terminal.js (do outro executor): só registra o que o app pede.
export function criarTerminal(elemento, { aoSair, aoTrocar, aoAbrirBarra }) {
  window.falso = { abertos: [], fechou: 0, sair: aoSair, trocar: aoTrocar, barra: aoAbrirBarra }
  const caixa = document.createElement('div')
  caixa.style.cssText = 'padding: calc(var(--topo-seguro) + 16px) 16px; font: 13px var(--fonte-terminal)'
  elemento.append(caixa)
  return {
    abrir(pedido) {
      window.falso.abertos.push(pedido)
      caixa.textContent = `[terminal de teste] ${pedido.titulo} ${pedido.posicao} de ${pedido.total}`
    },
    fechar() {
      window.falso.fechou += 1
    },
  }
}
