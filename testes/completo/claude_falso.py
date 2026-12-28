#!/usr/bin/python3
"""Tela parecida com a do Claude Code: alternada, mouse SGR capturado, menu numerado, colagem entre marcas,
conversa que rola com a roda e com PgUp/PgDn. Anota em --log os eventos entendidos. Sai com Ctrl D."""
import json, os, re, shutil, signal, sys, termios, textwrap, tty

log = open(sys.argv[sys.argv.index('--log') + 1], 'a', buffering=1)
conversa = [f'⏺ Passo {i}: li o arquivo web/terminal.js e ajustei a função número {i} sem mudar o resto.' for i in range(1, 41)]
opcoes = ['Sim', 'Sim, e não perguntar de novo para este comando', 'Não, e dizer o que fazer diferente (esc)']
escolha, menu, rolagem, texto = 0, True, 0, ''


def anota(**e):
    log.write(json.dumps(e, ensure_ascii=False) + '\n')


def desenhar(*_):
    cols, rows = shutil.get_terminal_size()
    baixo = ['╭' + '─' * (cols - 2) + '╮']
    if menu:
        baixo += ['│ Bash command', '│   rm -rf ./build && npm run build', '│ Do you want to proceed?']
        for i, o in enumerate(opcoes):
            marca = '❯' if i == escolha else ' '
            partes = textwrap.wrap(f'{i + 1}. {o}', cols - 6)
            baixo += [f'│ {marca} {partes[0]}'] + [f'│      {p}' for p in partes[1:]]
    else:
        linhas = (texto or 'Try "how do I log an error?"').split('\n')[-6:]
        baixo += ['│ > ' + linhas[0][-(cols - 6):]] + ['│   ' + l[-(cols - 6):] for l in linhas[1:]]
    baixo += ['╰' + '─' * (cols - 2) + '╯', '  ⏵⏵ accept edits on (shift+tab to cycle)']
    corpo = []
    for m in conversa:
        corpo += textwrap.wrap(m, cols - 1) + ['']
    altura = rows - len(baixo)
    fim = len(corpo) - rolagem
    vista = corpo[max(0, fim - altura):fim]
    vista += [''] * (altura - len(vista))
    os.write(1, ('\x1b[?2026h\x1b[2J\x1b[H' + '\r\n'.join(vista + baixo) + '\x1b[?2026l').encode())


def rolar(n):
    global rolagem
    rolagem = max(0, min(70, rolagem + n))


def escolher(i):
    global menu
    menu = False
    anota(escolheu=i + 1)
    conversa.append(f'⏺ Você escolheu a opção {i + 1}.')


antes = termios.tcgetattr(0)
tty.setraw(0)
os.write(1, b'\x1b[?1049h\x1b[?2004h\x1b[?1000h\x1b[?1002h\x1b[?1006h\x1b[?25l')
signal.signal(signal.SIGWINCH, desenhar)
desenhar()
resto = ''
try:
    while True:
        dados = resto + os.read(0, 65536).decode('utf-8', 'replace')
        resto = ''
        while dados:
            if dados.startswith('\x1b[200~'):
                fim = dados.find('\x1b[201~')
                if fim < 0:
                    resto, dados = dados, ''
                    continue
                colado = dados[6:fim].replace('\r', '\n')
                texto += colado
                anota(colou=colado)
                dados = dados[fim + 6:]
                continue
            m = re.match(r'\x1b\[<(\d+);(\d+);(\d+)([Mm])', dados)
            if m:
                b = int(m[1])
                if b == 64: rolar(3); anota(roda='cima')
                elif b == 65: rolar(-3); anota(roda='baixo')
                else: anota(clique=[int(m[2]), int(m[3])])
                dados = dados[m.end():]
                continue
            m = re.match(r'\x1b(\[[0-9;]*[A-Za-z~]|O[A-D])', dados)
            if m:
                s = m[1]
                anota(tecla=s)
                if s in ('[A', 'OA') and menu: escolha = (escolha - 1) % 3
                elif s in ('[B', 'OB') and menu: escolha = (escolha + 1) % 3
                elif s == '[5~': rolar(10)
                elif s == '[6~': rolar(-10)
                dados = dados[m.end():]
                continue
            c, dados = dados[0], dados[1:]
            if c == '\x04': raise SystemExit
            if c == '\x1b': anota(esc=True); menu = False
            elif menu and c in '123': escolher(int(c) - 1)
            elif menu and c == '\r': escolher(escolha)
            elif c == '\r':
                anota(enviou=texto)
                if texto:
                    conversa.append('> ' + texto.replace('\n', ' ⏎ '))
                    conversa.append('⏺ Recebi a sua mensagem.')
                texto = ''
                rolagem = 0
            elif c == '\n': texto += '\n'
            elif c == '\x7f': texto = texto[:-1]
            else: texto += c
        desenhar()
finally:
    os.write(1, b'\x1b[?25h\x1b[?1000l\x1b[?1002l\x1b[?1006l\x1b[?2004l\x1b[?1049l')
    termios.tcsetattr(0, termios.TCSADRAIN, antes)
