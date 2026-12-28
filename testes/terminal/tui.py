#!/usr/bin/python3
"""Programa de teste parecido com o Claude Code: tela alternada, mouse, colagem entre marcas, caixas.

Anota em --log tudo o que chega pelo terminal. Sai com 'Q'.
"""
import json
import os
import shutil
import signal
import sys
import termios
import tty

log = open(sys.argv[sys.argv.index('--log') + 1], 'a', buffering=1)
mouse = '--mouse' in sys.argv


def fora(texto):
    os.write(1, texto.encode())


def desenhar(*_):
    cols, rows = shutil.get_terminal_size()
    largura = cols - 2
    linhas = [
        '╭' + '─' * largura + '╮',
        '│' + ' ✻ Bem-vindo ao programa de teste'.ljust(largura) + '│',
        '╰' + '─' * largura + '╯',
        '',
        '⏺ Símbolos: ✻ ✽ ✶ ✳ ✢ ⏺ ⎿ ⏵ ⏸ ✔ ✘ ✗ ☐ ☒ ⚠ ★ ↯ ⌘ ⇧ ↵ ※ |',
        '  ⎿  Read(web/terminal.js) · 520 linhas',
        f'  tamanho {cols}x{rows}',
        '\x1b[32m  + linha nova do diff\x1b[0m',
        '\x1b[31m  - linha antiga do diff\x1b[0m',
    ]
    linhas += [f'  item {n}' for n in range(1, max(0, rows - len(linhas) - 4) + 1)]
    caixa = ['╭' + '─' * largura + '╮', '│ > '.ljust(largura + 1) + '│', '╰' + '─' * largura + '╯', '  ⏵⏵ aceitar edições (⇧Tab troca)']
    fora('\x1b[2J\x1b[H' + '\r\n'.join(linhas[:rows - 4] + caixa) + f'\x1b[{rows - 2};5H')


antes = termios.tcgetattr(0)
tty.setraw(0)
fora('\x1b[?1049h\x1b[?2004h' + ('\x1b[?1000h\x1b[?1002h\x1b[?1006h' if mouse else ''))
signal.signal(signal.SIGWINCH, desenhar)
desenhar()
try:
    while True:
        dados = os.read(0, 4096)
        log.write(json.dumps(dados.decode('utf-8', 'replace')) + '\n')
        if dados == b'Q':
            break
finally:
    fora('\x1b[?1000l\x1b[?1002l\x1b[?1006l\x1b[?2004l\x1b[?1049l')
    termios.tcsetattr(0, termios.TCSADRAIN, antes)
