#!/usr/bin/python3
# Auxiliar da página do celular (SPEC.md §4 e §5): serve web/ em /celular/, resume o estado do
# OpenCove e fica no meio do /pty para devolver o tamanho do terminal quando o celular some.
# Nunca registra cabeçalho, cookie, texto digitado nem saída de terminal.
import argparse
import asyncio
import gzip
import hashlib
import http.client
import json
import logging
import math
import os
import re
import signal
import sys
import time
import uuid
from datetime import datetime
from urllib.parse import unquote, urlsplit

import websockets
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.datastructures import Headers
from websockets.http11 import Response
from websockets.protocol import State

SUBPROTOCOLO = 'opencove-pty.v1'
MAX_CONEXOES = 32
PAUSA_DO_ENTER = 0.3  # junto com o texto, o Enter seria lido como parte da colagem
MAX_ENVIOS = 50
MAX_FILA = 8 * 1024 * 1024  # saída ainda não entregue a um celular lento
MAX_DO_CELULAR = 4 * 1024 * 1024
PRAZO_RESIZE = 3
CSP = ("default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; "
       "base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
TIPOS = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
    '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon',
}
COMPRIMIVEIS = ('text/', 'application/json', 'application/manifest+json', 'image/svg+xml')


def aviso(texto, erro=None):
    # só o tipo do erro: a mensagem dele pode conter cabeçalho ou conteúdo
    print(texto if erro is None else f'{texto}: {type(erro).__name__}', file=sys.stderr, flush=True)


class Falha(Exception):
    def __init__(self, codigo):
        super().__init__(codigo)
        self.codigo = codigo


# ---------- resumo do estado (§4.1) ----------

def nome_generico(titulo):
    return re.fullmatch(r'terminal-\d+', titulo or '') is not None


def instante(texto):
    try:
        return datetime.fromisoformat(texto).timestamp()
    except (TypeError, ValueError):
        return 0


def cor_de(no):
    cor = no.get('labelColorOverride')
    return cor if cor and cor != 'none' else None


def grupos_de(projeto, sessoes, agentes, subtitulos):
    espacos = projeto.get('spaces') or []
    por_id = {e['id']: e for e in espacos}
    dono = {}
    for e in espacos:
        for no in e.get('nodeIds') or []:
            dono.setdefault(no, e)

    def raiz(espaco):
        vistos = {espaco['id']}
        while (pai := por_id.get(espaco.get('parentSpaceId'))) and pai['id'] not in vistos:
            espaco = pai
            vistos.add(pai['id'])
        return espaco['id']

    linhas = {}
    for no in projeto.get('nodes') or []:
        sid = no.get('sessionId')
        if sid not in sessoes:
            continue
        agente = agentes.get(sid)
        e_agente = no['kind'] == 'agent' or agente is not None
        if not e_agente and no['kind'] != 'terminal':
            continue
        estado = (agente or {}).get('state')
        estado = estado if estado in ('working', 'waiting', 'idle') else None
        motivo = (agente or {}).get('blockedReason')
        ordem = no.get('sidebarSortOrder')
        chave = (not e_agente, ordem is None, ordem or 0, -instante(no.get('startedAt')))
        grupo = raiz(dono[no['id']]) if no['id'] in dono else None
        linhas.setdefault(grupo, []).append((chave, {
            'sessao': sid,
            'titulo': no.get('title') or '',
            'subtitulo': subtitulos.get(sid) if nome_generico(no.get('title')) else None,
            'tipo': 'agente' if e_agente else 'terminal',
            'estado': estado,
            'motivo': motivo if motivo in ('permission', 'question', 'plan') else None,
            'desde': agente.get('lastTransitionAt') if estado else None,
            'seq': sessoes[sid].get('seq'),
        }))

    # mesma ordem de orderRootSpaces do OpenCove: fixados, sortOrder, posição no arquivo
    raizes = sorted(
        ((not e.get('pinned'), e.get('sortOrder', i), i, e) for i, e in enumerate(espacos)
         if e.get('parentSpaceId') not in por_id),
        key=lambda t: t[:3])
    cabecas = [(None, None, None)] + [(e['id'], e.get('name'), e.get('labelColor')) for *_, e in raizes]
    return [{'id': i, 'nome': nome, 'cor': cor,
             'itens': [item for _, item in sorted(linhas[i], key=lambda t: t[0])]}
            for i, nome, cor in cabecas if i in linhas]


def resumir(estado, sessoes, agentes, subtitulos):
    """Monta a resposta de /celular/estado. Lista os campos um a um: nada mais pode sair."""
    projetos = []
    for p in (estado or {}).get('workspaces') or []:
        recolhidos = set(p.get('collapsedNodeIds') or [])
        espacos_recolhidos = set(p.get('collapsedSpaceIds') or [])
        janelas = []
        for no in p.get('nodes') or []:
            sid = no.get('sessionId')
            tipo = no['kind']
            if tipo == 'agent' or sid in agentes:
                tipo = 'agente'
            janelas.append({
                'id': no['id'],
                'tipo': tipo,
                'recolhida': no['id'] in recolhidos,
                'titulo': no.get('title') or '',
                'sessao': sid if sid in sessoes else None,
                'cor': cor_de(no),
                'texto': (no.get('task') or {}).get('text') if tipo == 'note' else None,
                'x': no['position']['x'], 'y': no['position']['y'],
                'largura': no['width'], 'altura': no['height'],
            })
        projetos.append({
            'id': p['id'], 'nome': p.get('name') or '', 'icone': p.get('iconId'),
            'grupos': grupos_de(p, sessoes, agentes, subtitulos),
            'janelas': janelas,
            'espacos': [{
                'id': e['id'], 'nome': e.get('name') or '', 'cor': e.get('labelColor'),
                'recolhido': e['id'] in espacos_recolhidos,
                'x': e['rect']['x'], 'y': e['rect']['y'],
                'largura': e['rect']['width'], 'altura': e['rect']['height'],
            } for e in p.get('spaces') or [] if e.get('rect')],
        })
    return {'projetos': projetos}


# ---------- tamanho do terminal (§4.3) ----------

class Sessao:
    def __init__(self):
        self.conexoes = set()
        self.trava = asyncio.Lock()
        self.escrita = asyncio.Lock()  # um envio (texto e Enter) não se mistura com outra escrita
        self.envios = {}          # id -> Future(chegou inteiro ao OpenCove)
        self.pendentes = {}       # operationId -> (tamanho pedido, conexão interna que pediu)
        self.confirmados = set()
        self.revisao = 0          # a mesma mudança chega por várias conexões
        self.anterior = None      # (original anterior, tamanho que o substituiu)


def medida(geometria):
    try:
        return int(geometria['cols']), int(geometria['rows'])
    except (KeyError, TypeError, ValueError):
        return None


def inteiro(valor):
    ok = isinstance(valor, (int, float)) and not isinstance(valor, bool) and math.isfinite(valor)
    return int(valor) if ok and int(valor) > 0 else None


class Auxiliar:
    def __init__(self, opencove, estado_dir, web):
        u = urlsplit(opencove)
        self.host, self.porta = u.hostname, u.port
        self.origem = f'http://{u.netloc}'
        self.url_pty = f'ws://{u.netloc}/pty'
        self.web = os.path.realpath(web)
        os.makedirs(estado_dir, mode=0o700, exist_ok=True)
        self.arquivo = os.path.join(estado_dir, 'tamanhos.json')
        self.registros = self.carregar()
        self.sessoes = {}
        self.conexoes = 0
        self.esperas = {}         # operationId da devolução -> Future
        self.devolucoes = set()
        self.resolvendo = None
        self.encerrando = False
        self.subtitulos = {}

    def carregar(self):
        try:
            with open(self.arquivo) as f:
                dados = json.load(f)
            return {sid: {'original': tuple(r['original']),
                          'celular': tuple(r['celular']) if r['celular'] else None,
                          **({'pedidos': [tuple(t) for t in r['pedidos']]} if r.get('pedidos') else {})}
                    for sid, r in dados.items()}
        except FileNotFoundError:
            return {}
        except (OSError, ValueError, TypeError, KeyError, AttributeError) as e:
            aviso('registro de tamanhos ilegível, ignorado', e)
            return {}

    def gravar(self):
        provisorio = self.arquivo + '.tmp'
        with os.fdopen(os.open(provisorio, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
            json.dump(self.registros, f)
            f.flush()
            os.fsync(f.fileno())
        os.replace(provisorio, self.arquivo)

    def apagar(self, sid):
        if self.registros.pop(sid, None) is not None:
            if s := self.sessoes.get(sid):
                s.pendentes.clear()
                s.anterior = None
            self.gravar()

    def sessao(self, sid):
        return self.sessoes.setdefault(sid, Sessao())

    def do_celular(self, sid, tamanho):
        s, r = self.sessao(sid), self.registros.get(sid)
        # 'pedidos' cobre o auxiliar ter morrido entre o resize e o resize_result
        return bool(r and (tamanho == r['celular'] or tamanho in r.get('pedidos', ()))) \
            or any(t == tamanho for t, _ in s.pendentes.values())

    def anotar_pedidos(self, sid, pedidos):
        r = self.registros.get(sid)
        if r and sorted(pedidos) != r.get('pedidos', []):
            r['pedidos'] = sorted(pedidos)
            if not pedidos:
                del r['pedidos']
            self.gravar()

    def observar(self, sid, m):
        """Toda mensagem que o OpenCove manda sobre a sessão a uma conexão nossa."""
        s, r = self.sessao(sid), self.registros.get(sid)
        if m.get('type') == 'geometry':
            revisao, tamanho = m.get('revision'), medida(m)
            if isinstance(revisao, int):
                if revisao <= s.revisao:
                    return
                s.revisao = revisao
            if r and tamanho and not self.do_celular(sid, tamanho) and tamanho != r['original']:
                s.anterior = (r['original'], tamanho)
                r['original'] = tamanho
                self.gravar()
        elif m.get('type') == 'resize_result':
            op = m.get('operationId')
            if espera := self.esperas.pop(op, None):
                if not espera.done():
                    espera.set_result(m.get('status'))
                return
            pedido = s.pendentes.pop(op, None)
            if pedido and r:
                em_curso = {t for t, _ in s.pendentes.values()}
                antigos = set() if m.get('status') == 'accepted' else set(r.get('pedidos', ())) - {pedido[0]}
                self.anotar_pedidos(sid, antigos | em_curso)
            tamanho = medida(m.get('geometry'))
            if m.get('status') == 'accepted':
                tamanho = tamanho or (pedido and pedido[0])
                if pedido and tamanho:
                    s.confirmados.add(tamanho)
                    if r:
                        r['celular'] = tamanho
                        self.gravar()
            elif r and s.anterior and s.anterior[1] == tamanho and tamanho in s.confirmados:
                # o servidor só repetiu um tamanho nosso: não foi escolha do PC
                r['original'], s.anterior = s.anterior[0], None
                self.gravar()

    # ---------- conversa com o OpenCove (§4.5) ----------

    def invocar_bloqueando(self, cookie, tipo, ident, dados):
        c = http.client.HTTPConnection(self.host, self.porta, timeout=6)
        try:
            c.request('POST', '/invoke', json.dumps({'kind': tipo, 'id': ident, 'payload': dados}),
                      {'Content-Type': 'application/json', 'Cookie': cookie, 'Origin': self.origem})
            r = c.getresponse()
            if r.status == 401:
                raise Falha('login')
            corpo = json.loads(r.read())
            if r.status != 200 or not corpo.get('ok'):
                raise Falha((corpo.get('error') or {}).get('code') or 'opencove')
            return corpo.get('value')
        except (OSError, http.client.HTTPException, ValueError, AttributeError):
            raise Falha('opencove') from None
        finally:
            c.close()

    async def invocar(self, cookie, ident, dados=None, tipo='query'):
        return await asyncio.to_thread(self.invocar_bloqueando, cookie, tipo, ident, dados)

    async def foto(self, cookie, sid):
        return await self.invocar(cookie, 'session.presentationSnapshot', {'sessionId': sid})

    def conectar(self, cookie):
        return connect(self.url_pty, subprotocols=[SUBPROTOCOLO], origin=self.origem,
                       additional_headers={'Cookie': cookie}, max_size=100 * 1024 * 1024, proxy=None,
                       compression=None, open_timeout=6, close_timeout=1)

    async def ler_interna(self, ws, sid):
        try:
            async for texto in ws:
                m = json.loads(texto)
                if m.get('sessionId') == sid:
                    self.observar(sid, m)
        except (websockets.ConnectionClosed, ValueError):
            pass

    async def devolver(self, sid, cima, cookie):
        s = self.sessao(sid)
        async with s.trava:
            # um celular voltou antes de a devolução começar: cancelada
            if (s.conexoes and not self.encerrando) or sid not in self.registros:
                return
            async with s.escrita:  # um envio em curso termina antes de o tamanho voltar
                pass
            fim = time.monotonic() + PRAZO_RESIZE
            while any(ws.state == State.OPEN for _, ws in s.pendentes.values()) \
                    and time.monotonic() < fim:
                await asyncio.sleep(0.05)
            interna = leitor = None
            try:
                for tentativa in range(5):  # a primeira, três repetições e a última releitura
                    try:
                        atual = medida(await self.foto(cookie, sid))
                    except Falha as e:
                        if e.codigo == 'session.not_found':
                            self.apagar(sid)
                        return
                    if atual is None:
                        return  # sem medida não dá para saber de quem é o tamanho
                    if not self.do_celular(sid, atual):
                        self.apagar(sid)  # o PC já escolheu outro tamanho
                        return
                    if tentativa == 4:
                        return
                    if cima is None or cima.state != State.OPEN:
                        cima = interna = await self.conectar(cookie)
                        leitor = asyncio.create_task(self.ler_interna(interna, sid))
                        await self.mandar(cima, type='hello', protocolVersion=1,
                                          client={'kind': 'web', 'version': 'celular'})
                        await self.mandar(cima, type='attach', sessionId=sid, role='viewer')
                    cols, rows = self.registros[sid]['original']
                    op = f'devolver-{uuid.uuid4()}'
                    espera = self.esperas[op] = asyncio.get_running_loop().create_future()
                    try:
                        await self.mandar(cima, type='request_control', sessionId=sid)
                        await self.mandar(cima, type='resize', sessionId=sid, cols=cols, rows=rows,
                                          reason='frame_commit', operationId=op)
                        if await asyncio.wait_for(espera, PRAZO_RESIZE) == 'accepted':
                            self.apagar(sid)
                            await self.mandar(cima, type='detach', sessionId=sid)
                            return
                    except TimeoutError:
                        pass
                    finally:
                        self.esperas.pop(op, None)
            except (OSError, websockets.WebSocketException, TimeoutError) as e:
                aviso('devolução de tamanho falhou', e)
            finally:
                if interna:
                    await interna.close()
                    leitor.cancel()

    @staticmethod
    async def mandar(ws, **mensagem):
        await ws.send(json.dumps(mensagem))

    def em_segundo_plano(self, corrotina):
        tarefa = asyncio.create_task(corrotina)
        self.devolucoes.add(tarefa)

        def fim(t):
            self.devolucoes.discard(t)
            if not t.cancelled() and t.exception():
                aviso('erro em tarefa', t.exception())

        tarefa.add_done_callback(fim)
        return tarefa

    def resolver_sobras(self, cookie):
        async def resolver():
            sids = list(self.registros)  # antes da lista: registro novo fica para a próxima
            try:
                lista = await self.invocar(cookie, 'session.list')
                vivas = {x['sessionId'] for x in lista['sessions'] if x['status'] == 'running'}
            except (Falha, KeyError, TypeError):
                return
            for sid in sids:
                s = self.sessao(sid)
                if s.conexoes or s.trava.locked():
                    continue
                if sid not in vivas:
                    self.apagar(sid)  # encerrada ou inexistente: não há o que devolver
                else:
                    await self.devolver(sid, None, cookie)

        if self.registros and not self.encerrando and (self.resolvendo is None or self.resolvendo.done()):
            self.resolvendo = self.em_segundo_plano(resolver())

    # ---------- /celular/estado ----------

    async def subtitulo(self, cookie, sid):
        quando, valor = self.subtitulos.get(sid, (-math.inf, None))
        if time.monotonic() - quando < 30:
            return sid, valor
        try:
            valor = (await self.foto(cookie, sid)).get('title') or None
        except Falha as e:
            if e.codigo == 'login':
                raise
            valor = None
        self.subtitulos[sid] = (time.monotonic(), valor)
        return sid, valor

    async def estado(self, cookie):
        sinc, lista = await asyncio.gather(
            self.invocar(cookie, 'sync.state'), self.invocar(cookie, 'session.list'))
        estado = sinc['state']
        sessoes = {s['sessionId']: s for s in lista['sessions'] if s['status'] == 'running'}
        projetos = (estado or {}).get('workspaces') or []
        agentes = {}
        for r in await asyncio.gather(*(self.invocar(cookie, 'agent.list', {'projectId': p['id']})
                                        for p in projetos)):
            agentes.update((a['sessionId'], a) for a in r['agents'])
        genericos = {n['sessionId'] for p in projetos for n in p.get('nodes') or []
                     if n.get('sessionId') in sessoes and nome_generico(n.get('title'))}
        subtitulos = dict(await asyncio.gather(*(self.subtitulo(cookie, sid) for sid in genericos)))
        return resumir(estado, sessoes, agentes, subtitulos)

    # ---------- HTTP (§4.1, §4.4) ----------

    def responder(self, status, corpo=b'', tipo='text/plain; charset=utf-8', pedido=None, **extras):
        cabecas = Headers()
        cabecas['Content-Type'] = tipo
        cabecas['Cache-Control'] = 'no-cache'
        cabecas['Content-Security-Policy'] = CSP
        cabecas['X-Content-Type-Options'] = 'nosniff'
        cabecas['Referrer-Policy'] = 'no-referrer'
        for nome, valor in extras.items():
            nome = nome.replace('_', '-')
            if nome in cabecas:
                del cabecas[nome]
            cabecas[nome] = valor
        if tipo.startswith(COMPRIMIVEIS) and len(corpo) > 200:
            cabecas['Vary'] = 'Accept-Encoding'
            if pedido and 'gzip' in ', '.join(pedido.headers.get_all('Accept-Encoding')):
                corpo = gzip.compress(corpo, 6)
                cabecas['Content-Encoding'] = 'gzip'
        cabecas['Content-Length'] = str(len(corpo))
        cabecas['Connection'] = 'close'
        return Response(status, http.client.responses[status], cabecas, corpo)

    def json(self, status, valor, pedido=None):
        return self.responder(status, json.dumps(valor, ensure_ascii=False).encode(),
                              'application/json', pedido, Cache_Control='no-store')

    def arquivo_de_web(self, caminho, pedido):
        relativo = unquote(caminho.removeprefix('/celular/')) or 'index.html'
        partes = relativo.split('/')
        if '\0' in relativo or any(not p or p.startswith('.') for p in partes):
            return self.responder(404)
        completo = os.path.realpath(os.path.join(self.web, *partes))
        if not completo.startswith(self.web + os.sep) or not os.path.isfile(completo):
            return self.responder(404)
        with open(completo, 'rb') as f:
            corpo = f.read()
        tipo = TIPOS.get(os.path.splitext(completo)[1], 'application/octet-stream')
        etag = f'W/"{hashlib.sha256(corpo).hexdigest()[:24]}"'
        if etag in pedido.headers.get('If-None-Match', ''):
            return self.responder(304, tipo=tipo, ETag=etag)
        return self.responder(200, corpo, tipo, pedido, ETag=etag)

    async def pedido(self, conexao, pedido):
        try:
            caminho = urlsplit(pedido.path).path
            if caminho == '/celular/pty':
                origem = urlsplit(pedido.headers.get('Origin', '')).netloc
                if not origem or origem != pedido.headers.get('Host'):
                    return self.responder(403)
                return None
            if caminho == '/celular/estado':
                if pedido.headers.get('Sec-Fetch-Site') != 'same-origin':
                    return self.responder(403)
                cookie = '; '.join(pedido.headers.get_all('Cookie'))
                try:
                    valor = await asyncio.wait_for(self.estado(cookie), 8)
                except Falha as e:
                    if e.codigo == 'login':
                        return self.json(401, {'erro': 'login'})
                    return self.json(503, {'erro': 'opencove'})
                except (KeyError, TypeError, AttributeError, ValueError, TimeoutError) as e:
                    aviso('estado inesperado do OpenCove', e)
                    return self.json(503, {'erro': 'opencove'})
                self.resolver_sobras(cookie)
                return self.json(200, valor, pedido)
            if caminho == '/celular':
                return self.responder(301, Location='/celular/')
            if caminho.startswith('/celular/'):
                return self.arquivo_de_web(caminho, pedido)
            return self.responder(404)
        except Exception as e:
            aviso('erro no pedido', e)
            return self.responder(500)

    # ---------- /celular/pty (§4.2) ----------

    async def atender(self, ws):
        if self.conexoes >= MAX_CONEXOES or self.encerrando:
            await ws.close(1013)
            return
        self.conexoes += 1
        try:
            cookie = '; '.join(ws.request.headers.get_all('Cookie'))
            try:
                cima = await self.conectar(cookie)
            except websockets.InvalidStatus as e:
                await ws.close(4401 if e.response.status_code == 401 else 4503)
                return
            except (OSError, websockets.WebSocketException, TimeoutError):
                await ws.close(4503)
                return
            self.resolver_sobras(cookie)
            await Ponte(self, ws, cima, cookie).rodar()
        finally:
            self.conexoes -= 1

    async def encerrar(self):
        self.encerrando = True
        for sid, s in self.sessoes.items():
            if s.conexoes and sid in self.registros:
                p = next(iter(s.conexoes))
                self.em_segundo_plano(self.devolver(sid, p.cima, p.cookie))
        if self.devolucoes:
            await asyncio.wait(self.devolucoes, timeout=4.5)


class Ponte:
    """Uma conexão do celular e a conexão interna dela."""

    def __init__(self, aux, ws, cima, cookie):
        self.aux, self.ws, self.cima, self.cookie = aux, ws, cima, cookie
        self.sid = None
        self.redimensionou = False
        self.encerrada = False
        self.envios = set()
        self.fila = asyncio.Queue()
        self.na_fila = 0
        self.saindo = False
        self.fecho = asyncio.get_running_loop().create_future()

    def fechar(self, codigo):
        if not self.fecho.done():
            self.fecho.set_result(codigo)

    def entregar(self, texto):
        if not self.saindo:
            self.na_fila += len(texto)
            self.fila.put_nowait(texto)
            if self.na_fila > MAX_FILA:
                self.fechar(1013)

    async def descer(self):
        # nunca bloqueia no celular: os tamanhos têm de ser observados mesmo com ele parado
        try:
            async for texto in self.cima:
                m = json.loads(texto)
                if self.sid and m.get('sessionId') == self.sid:
                    self.aux.observar(self.sid, m)
                    self.encerrada = self.encerrada or m.get('type') == 'exit'
                self.entregar(texto)
        except (websockets.ConnectionClosed, ValueError):
            pass
        self.fechar(1013 if self.cima.close_code == 1013 else 4503)

    async def enviar(self):
        while True:
            texto = await self.fila.get()
            try:
                if texto is None:
                    return
                await asyncio.wait_for(self.ws.send(texto), 10)
                self.na_fila -= len(texto)
            except websockets.ConnectionClosed:
                return self.fechar(1000)
            except TimeoutError:
                self.ws.transport.abort()
                return self.fechar(1000)

    async def pulsar(self):
        while True:
            await asyncio.sleep(10)
            self.entregar('{"type":"pulso"}')

    async def subir(self):
        try:
            async for texto in self.ws:
                if self.aux.encerrando:
                    continue
                codigo = await self.repassar(texto)
                if codigo:
                    return self.fechar(codigo)
        except websockets.ConnectionClosed:
            pass
        self.fechar(1000)

    async def repassar(self, texto):
        """Repassa uma mensagem do celular; devolve o código de fechamento quando ela não pode passar."""
        try:
            m = json.loads(texto)
            tipo = m['type']
        except (ValueError, TypeError, KeyError, RecursionError):
            return 4400
        if tipo == 'enviar':
            return await self.receber_envio(m)
        if tipo != 'hello':
            sid = m.get('sessionId')
            sid = sid.strip() if isinstance(sid, str) else None
            if not sid or (self.sid is None and tipo != 'attach') or (self.sid and sid != self.sid):
                return 4400
            if tipo == 'detach':
                return 1000
            s = self.aux.sessao(sid)
            if self.sid is None:
                self.sid = sid
                s.conexoes.add(self)
            if tipo in ('request_control', 'write', 'resize') and s.trava.locked():
                async with s.trava:  # não disputa o controle com uma devolução em curso
                    pass
            if tipo == 'resize':
                codigo = await self.anotar_resize(s, m)
                if codigo:
                    return codigo
        try:
            # reserializado: o OpenCove lê exatamente o que foi conferido aqui
            if tipo == 'write':
                async with s.escrita:
                    await self.cima.send(json.dumps(m))
            else:
                await self.cima.send(json.dumps(m))
        except websockets.ConnectionClosed:
            return 4503

    async def receber_envio(self, m):
        ident, texto = m.get('id'), m.get('texto')
        if not isinstance(ident, str) or not ident or not isinstance(texto, str) \
                or m.get('sessionId', self.sid) != self.sid:
            return 4400
        if self.sid is None:
            return self.responder_envio(ident, False)
        s = self.aux.sessao(self.sid)
        if s.trava.locked():
            async with s.trava:
                pass
        # tarefa à parte: termina mesmo que o celular caia
        tarefa = self.aux.em_segundo_plano(self.enviar_texto(s, ident, texto))
        self.envios.add(tarefa)
        tarefa.add_done_callback(self.envios.discard)
        await asyncio.sleep(0)  # ela entra na fila da escrita antes da próxima mensagem

    def responder_envio(self, ident, chegou):
        self.entregar(json.dumps({'type': 'enviado' if chegou else 'nao_enviado', 'id': ident}))

    async def enviar_texto(self, s, ident, texto):
        futuro = s.envios.get(ident)
        if futuro is None:
            futuro = s.envios[ident] = asyncio.get_running_loop().create_future()
            chegou = False
            try:
                async with s.escrita:
                    chegou = await self.escrever(texto)
            finally:
                futuro.set_result(chegou)
                if not chegou:
                    del s.envios[ident]
                for velho in [i for i, f in s.envios.items() if f.done()][:-MAX_ENVIOS]:
                    del s.envios[velho]
        self.responder_envio(ident, await asyncio.shield(futuro))

    async def escrever(self, texto):
        try:
            # o OpenCove descarta em silêncio a escrita numa sessão que não está rodando
            lista = await self.aux.invocar(self.cookie, 'session.list')
            if not any(x['sessionId'] == self.sid and x['status'] == 'running' for x in lista['sessions']):
                return False
            await self.aux.mandar(self.cima, type='write', sessionId=self.sid, data=texto)
            await asyncio.sleep(PAUSA_DO_ENTER)
            if self.encerrada:
                return False
            await self.aux.mandar(self.cima, type='write', sessionId=self.sid, data='\r')
            return True
        except (Falha, websockets.ConnectionClosed, KeyError, TypeError):
            return False

    async def anotar_resize(self, s, m):
        cols, rows = inteiro(m.get('cols')), inteiro(m.get('rows'))
        if not cols or not rows:
            return  # o OpenCove recusa
        aux, sid = self.aux, self.sid
        if not isinstance(m.get('operationId'), str) or not m['operationId'].strip() \
                or m['operationId'].startswith('devolver-'):
            m['operationId'] = f'celular-{uuid.uuid4()}'
        op = m['operationId'] = m['operationId'].strip()
        async with s.trava:
            if not self.redimensionou or sid not in aux.registros:
                try:
                    foto = await aux.foto(self.cookie, sid)
                    atual = medida(foto)
                except Falha as e:
                    if e.codigo != 'session.not_found':
                        return 4401 if e.codigo == 'login' else 4503
                else:
                    if not atual:
                        return 4503  # sem saber o original, não estreita o terminal
                    if isinstance(foto.get('geometryRevision'), int):
                        s.revisao = max(s.revisao, foto['geometryRevision'])
                    antes = aux.registros.get(sid)
                    if not antes or not aux.do_celular(sid, atual):
                        aux.registros[sid] = {'original': atual, 'celular': antes and antes['celular']}
                        aux.gravar()
                    self.redimensionou = True
            s.pendentes[op] = ((cols, rows), self.cima)
            if r := aux.registros.get(sid):
                aux.anotar_pedidos(sid, set(r.get('pedidos', ())) | {(cols, rows)})

    async def rodar(self):
        descida = asyncio.create_task(self.descer())
        envio = asyncio.create_task(self.enviar())
        outras = [asyncio.create_task(self.pulsar()), asyncio.create_task(self.subir())]
        try:
            codigo = await self.fecho
        finally:
            outras[0].cancel()
            outras[1].cancel()
            devolucao = None
            if self.sid:
                s = self.aux.sessao(self.sid)
                s.conexoes.discard(self)
                if not s.conexoes and self.sid in self.aux.registros:
                    devolucao = self.aux.em_segundo_plano(
                        self.aux.devolver(self.sid, self.cima, self.cookie))
            # primeiro entrega o que faltava (ex.: o erro que precede o fecho), depois fecha
            self.fila.put_nowait(None)
            self.saindo = True
            await asyncio.wait([envio], timeout=1)
            envio.cancel()
            fechando = asyncio.create_task(self.ws.close(self.fecho.result() if self.fecho.done() else 1001))
            if devolucao:
                await asyncio.wait([devolucao])
            if self.envios:
                await asyncio.wait(self.envios)
            await self.cima.close()
            descida.cancel()
            await asyncio.wait([fechando])


async def principal():
    aqui = os.path.dirname(os.path.realpath(__file__))
    p = argparse.ArgumentParser()
    p.add_argument('--porta', type=int, default=4789)
    p.add_argument('--opencove', default='http://127.0.0.1:4788')
    p.add_argument('--estado-dir', default=os.path.expanduser('~/.local/state/celular'))
    p.add_argument('--web', default=os.path.join(aqui, 'web'))
    a = p.parse_args()

    # os registros da biblioteca podem trazer cabeçalhos e mensagens
    for nome in ('websockets.server', 'websockets.client'):
        logging.getLogger(nome).disabled = True
    laco = asyncio.get_running_loop()
    laco.set_exception_handler(lambda _, c: aviso('erro', c.get('exception')))
    parar = asyncio.Event()
    for sinal in (signal.SIGTERM, signal.SIGINT):
        laco.add_signal_handler(sinal, parar.set)

    aux = Auxiliar(a.opencove, a.estado_dir, a.web)
    async with serve(aux.atender, '127.0.0.1', a.porta, process_request=aux.pedido,
                     subprotocols=[SUBPROTOCOLO], server_header=None, max_size=MAX_DO_CELULAR,
                     ping_interval=10, ping_timeout=10, close_timeout=3, open_timeout=10) as servidor:
        print(f'porta {servidor.sockets[0].getsockname()[1]}', flush=True)
        await parar.wait()
        await aux.encerrar()


if __name__ == '__main__':
    asyncio.run(principal())
