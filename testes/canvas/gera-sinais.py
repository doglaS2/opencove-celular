"""Recorta os sinais do Claude que faltam na Caskaydia, na largura de uma célula (rodar uma vez).

Saída: web/sinais-dejavu.woff2, web/sinais-noto.woff2 e o bloco @font-face no lugar de /*SINAIS*/
em web/comum.css. Precisa de fontTools e brotli.
"""
import re
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.ttLib import TTFont

WEB = Path(__file__).resolve().parents[2] / 'web'
QUERO = '✻✽✶✳✢⏺⎿⏵⏸✔✘✗☐☒⚠★↯⌘⇧↵※✱✲✴✵✷✸✹✺✼✾✿❀⏴⏶⏷⛁⛀⛶⧉⏲⏱⎇↻↺⇥⇤⌃❯◯◉⬢⬡'
UPM, AVANCO, SOBE, DESCE = 2048, 1200, 1900, 480
FONTES = {
    'dejavu': ['/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'],
    'noto': [
        '/usr/share/fonts/truetype/noto/NotoSansSymbols2-Regular.ttf',
        '/usr/share/fonts/truetype/noto/NotoSansSymbols-Regular.ttf',
        '/usr/share/fonts/truetype/noto/NotoSansMath-Regular.ttf',
        '/usr/share/fonts/truetype/noto/NotoSansMono-Regular.ttf',
    ],
}

base = TTFont(WEB / 'caskaydia-Regular.woff2').getBestCmap()
falta = [c for c in QUERO if ord(c) not in base]


def monta(nome, arquivos, chars):
    glifos, medidas, cmap, feitos = {'.notdef': TTGlyphPen(None).glyph()}, {'.notdef': (AVANCO, 0)}, {}, []
    for arquivo in arquivos:
        fonte = TTFont(arquivo)
        mapa, conjunto = fonte.getBestCmap(), fonte.getGlyphSet()
        for c in chars:
            if ord(c) not in mapa or c in feitos:
                continue
            origem = mapa[ord(c)]
            gravado = DecomposingRecordingPen(conjunto)
            conjunto[origem].draw(gravado)
            limites = BoundsPen(None)
            gravado.replay(limites)
            x0, y0, x1, y1 = limites.bounds
            # Cabe na célula (com 4% de folga de cada lado) sem passar do tamanho natural.
            escala = min(UPM / fonte['head'].unitsPerEm, AVANCO * 0.92 / (x1 - x0))
            dx = (AVANCO - (x1 - x0) * escala) / 2 - x0 * escala
            caneta = TTGlyphPen(None)
            saida = Cu2QuPen(caneta, 1.0, reverse_direction=False) if 'CFF ' in fonte else caneta
            gravado.replay(TransformPen(saida, (escala, 0, 0, escala, dx, 0)))
            g = f'u{ord(c):04X}'
            glifos[g], cmap[ord(c)] = caneta.glyph(), g
            medidas[g] = (AVANCO, round(dx + x0 * escala))
            feitos.append(c)
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(list(glifos))
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glifos)
    fb.setupHorizontalMetrics(medidas)
    fb.setupHorizontalHeader(ascent=SOBE, descent=-DESCE)
    fb.setupNameTable({'familyName': f'Sinais {nome}', 'styleName': 'Regular'})
    fb.setupOS2(sTypoAscender=SOBE, sTypoDescender=-DESCE, usWinAscent=SOBE, usWinDescent=DESCE)
    fb.setupPost()
    fb.font.flavor = 'woff2'
    fb.save(WEB / f'sinais-{nome}.woff2')
    return feitos


regras, resta = [], falta
for nome, arquivos in FONTES.items():
    feitos = monta(nome, arquivos, resta)
    resta = [c for c in resta if c not in feitos]
    faixa = ', '.join(f'U+{ord(c):04X}' for c in sorted(feitos))
    for peso in (400, 700):
        regras.append(f'@font-face {{ font-family: Caskaydia; src: url(sinais-{nome}.woff2) format("woff2"); '
                      f'font-weight: {peso}; font-display: block; unicode-range: {faixa}; }}')
    print(nome, len(feitos), ''.join(feitos))
print('sem fonte:', ''.join(resta))

css = (WEB / 'comum.css').read_text()
bloco = '/* Sinais que faltam na Caskaydia (gera-sinais.py; licenças em sinais-licencas.txt). */\n' + '\n'.join(regras)
(WEB / 'comum.css').write_text(css.replace('/*SINAIS*/', bloco))
