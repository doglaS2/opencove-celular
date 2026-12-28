#!/usr/bin/python3
# Testes do auxiliar contra um OpenCove de teste isolado. Um comando roda tudo:
#   testes/servidor/testar.py [nome ...]
# CELULAR_MUNDO aponta a pasta do OpenCove de teste (com password e start.sh, porta 47901).
# Se ele não estiver no ar, é iniciado aqui e parado no fim.
import asyncio
import gzip
import http.client
import json
import os
import re
import signal
import socket
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.parse

import websockets

AQUI = os.path.dirname(os.path.realpath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))
sys.path[:0] = [RAIZ, os.path.dirname(AQUI)]
sys.dont_write_bytecode = True

import frente  # noqa: E402
import servidor  # noqa: E402

MUNDO = os.environ.get('CELULAR_MUNDO', os.path.expanduser('~/.cache/opencove-celular/mundo-A'))
OPENCOVE = ('127.0.0.1', 47901)
AUXILIAR = 47911
FRENTE = 47921
PC = (120, 40)
CELULAR = (40, 30)


# ---------- HTTP e processos ----------

def pedir(porta, metodo, caminho, cabecalhos=None, corpo=None):
    c = http.client.HTTPConnection('127.0.0.1', porta, timeout=15)
    try:
        c.request(metodo, caminho, body=corpo, headers=cabecalhos or {})
        r = c.getresponse()
        return r.status, {k.lower(): v for k, v in r.getheaders()}, r.read()
    finally:
        c.close()


def aberta(porta):
    with socket.socket() as s:
        return s.connect_ex(('127.0.0.1', porta)) == 0


def entrar():
    senha = open(os.path.join(MUNDO, 'password')).read()
    _, h, _ = pedir(OPENCOVE[1], 'POST', '/auth/login', {'Content-Type': 'application/x-www-form-urlencoded'},
                    urllib.parse.urlencode({'password': senha, 'redirectPath': '/celular/'}))
    return h['set-cookie'].split(';')[0]


class Auxiliar:
    def __init__(self, porta=0, opencove=OPENCOVE[1], estado=None, web=None):
        self.estado = estado or tempfile.mkdtemp(prefix='celular-teste-')
        args = ['/usr/bin/python3', os.path.join(RAIZ, 'servidor.py'), '--porta', str(porta),
                '--opencove', f'http://127.0.0.1:{opencove}', '--estado-dir', self.estado]
        if web:
            args += ['--web', web]
        self.saida = tempfile.TemporaryFile('w+')
        self.p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=self.saida, text=True)
        linha = self.p.stdout.readline()
        assert linha.startswith('porta '), f'auxiliar não subiu: {linha!r} {self.erros()}'
        self.porta = int(linha.split()[1])

    def erros(self):
        self.saida.seek(0)
        return self.saida.read()

    def registro(self):
        try:
            with open(os.path.join(self.estado, 'tamanhos.json')) as f:
                return json.load(f)
        except FileNotFoundError:
            return {}

    def parar(self, sinal=signal.SIGTERM):
        if self.p.poll() is None:
            self.p.send_signal(sinal)
            self.p.wait(10)


# ---------- OpenCove e clientes /pty ----------

def invocar_bruto(cookie, tipo, ident, dados):
    base = f'http://{OPENCOVE[0]}:{OPENCOVE[1]}'
    _, _, corpo = pedir(OPENCOVE[1], 'POST', '/invoke',
                        {'Content-Type': 'application/json', 'Cookie': cookie, 'Origin': base},
                        json.dumps({'kind': tipo, 'id': ident, 'payload': dados}))
    return json.loads(corpo)


async def invocar(cookie, tipo, ident, dados):
    r = await asyncio.to_thread(invocar_bruto, cookie, tipo, ident, dados)
    assert r.get('ok'), f'{ident}: {r.get("error", {}).get("code")}'
    return r['value']


async def terminal(cookie):
    r = await invocar(cookie, 'command', 'pty.spawn', {
        'cwd': os.path.join(MUNDO, 'project'), 'cols': PC[0], 'rows': PC[1],
        'shell': '/bin/bash', 'args': ['--noprofile', '--norc', '-i']})
    return r['sessionId']


async def tamanho(cookie, sid):
    r = await invocar(cookie, 'query', 'session.presentationSnapshot', {'sessionId': sid})
    return r['cols'], r['rows']


async def esperar_tamanho(cookie, sid, alvo, prazo=10):
    fim = time.monotonic() + prazo
    while (atual := await tamanho(cookie, sid)) != alvo:
        assert time.monotonic() < fim, f'tamanho {atual}, esperado {alvo}'
        await asyncio.sleep(0.1)


async def ate(condicao, prazo=8, oque='condição'):
    fim = time.monotonic() + prazo
    while not condicao():
        assert time.monotonic() < fim, f'não aconteceu: {oque}'
        await asyncio.sleep(0.05)


class Cliente:
    """Cliente do protocolo /pty; guarda tudo o que recebe."""

    def __init__(self, ws):
        self.ws, self.log, self.codigo = ws, [], None
        self.leitor = asyncio.create_task(self.ler())

    async def ler(self):
        try:
            async for texto in self.ws:
                self.log.append(json.loads(texto))
        except websockets.ConnectionClosed:
            pass
        self.codigo = self.ws.close_code

    async def enviar(self, tipo, **campos):
        await self.ws.send(json.dumps({'type': tipo, **campos}))

    async def esperar(self, tipo, depois=0, prazo=8, **campos):
        def achar():
            return next((m for m in self.log[depois:] if m['type'] == tipo
                         and all(m.get(k) == v for k, v in campos.items())), None)
        try:
            await ate(lambda: achar() or self.codigo, prazo, tipo)
        except AssertionError:
            pass
        assert achar(), f'sem {tipo} {campos}; recebido {[m["type"] for m in self.log]} fecho {self.codigo}'
        return achar()

    async def anexar(self, sid, **campos):
        n = len(self.log)
        await self.enviar('attach', sessionId=sid, **campos)
        await self.esperar('attached', n)

    async def dimensionar(self, sid, cols, rows, controlar=True):
        n = len(self.log)
        if controlar:
            await self.enviar('request_control', sessionId=sid)
        await self.enviar('resize', sessionId=sid, cols=cols, rows=rows, reason='frame_commit')
        return await self.esperar('resize_result', n)

    async def fechar(self):
        await self.ws.close()
        await self.leitor


async def conectar(porta, caminho, cookie, tipo, origem=None, ola=True):
    ws = await websockets.connect(
        f'ws://127.0.0.1:{porta}{caminho}', subprotocols=['opencove-pty.v1'],
        origin=origem or f'http://127.0.0.1:{porta}', additional_headers={'Cookie': cookie} if cookie else {},
        max_size=100 * 1024 * 1024, proxy=None, close_timeout=2)
    c = Cliente(ws)
    if ola:
        await c.enviar('hello', protocolVersion=1, client={'kind': tipo, 'version': 'teste'})
        await c.esperar('hello_ack')
    return c


async def celular(cookie, sid, porta=FRENTE, medida=None):
    c = await conectar(porta, '/celular/pty', cookie, 'web')
    await c.anexar(sid)
    if medida:
        r = await c.dimensionar(sid, *medida)
        assert r['status'] == 'accepted', r['status']
    return c


async def pc(cookie, sid):
    c = await conectar(OPENCOVE[1], '/pty', cookie, 'desktop')
    await c.anexar(sid)
    return c


class Rele:
    """Relé TCP que pode emudecer (celular bloqueado: nem FIN nem RST)."""

    async def abrir(self, destino):
        self.mudo = self.parado = False
        self.escritores, self.atendidos = [], []

        async def atender(leitor, escritor):
            self.atendidos.append(asyncio.current_task())
            volta, ida = await asyncio.open_connection('127.0.0.1', destino)
            self.escritores += [escritor, ida]

            async def passar(de, para):
                while dados := await de.read(65536):
                    while self.parado:  # nem lê: os buffers enchem, como num celular que sumiu
                        await asyncio.sleep(0.1)
                    if not self.mudo:
                        para.write(dados)
            await asyncio.gather(passar(leitor, ida), passar(volta, escritor), return_exceptions=True)

        self.s = await asyncio.start_server(atender, '127.0.0.1', 0)
        self.porta = self.s.sockets[0].getsockname()[1]
        return self

    def fechar(self):
        for t in self.atendidos:
            t.cancel()
        for e in self.escritores:
            e.close()
        self.s.close()


# ---------- /estado ----------

async def teste_resumir(ctx):
    def no(i, kind='terminal', **mais):
        return {'id': i, 'sessionId': 's-' + i, 'title': i, 'kind': kind, 'position': {'x': 1, 'y': 2},
                'width': 3, 'height': 4, 'labelColorOverride': None, 'sidebarSortOrder': None,
                'startedAt': None, 'task': None, 'agent': {'prompt': 'SEGREDO'}, **mais}

    def esp(i, nos, **mais):
        return {'id': i, 'name': i.upper(), 'nodeIds': nos, 'parentSpaceId': None, 'sortOrder': 0,
                'pinned': False, 'labelColor': None, 'rect': {'x': 0, 'y': 0, 'width': 10, 'height': 10},
                'directoryPath': '/SEGREDO', **mais}

    estado = {'workspaces': [{
        'id': 'p', 'name': 'P', 'iconId': 'bot', 'environmentVariables': {'X': 'SEGREDO'},
        'collapsedNodeIds': ['velho'], 'collapsedSpaceIds': ['b'],
        'nodes': [
            no('terminal-1', startedAt='2026-01-03T00:00:00Z'),
            no('velho', 'agent', startedAt='2026-01-01T00:00:00Z'),
            no('novo', 'agent', startedAt='2026-01-02T00:00:00Z'),
            no('ordenado', 'agent', sidebarSortOrder=0),
            no('claude', startedAt='2026-01-01T00:00:00Z', labelColorOverride='blue'),
            no('sub'), no('emb'), no('fix'), no('morto', 'agent'),
            no('nota', 'note', sessionId=None, task={'text': 'lembrete', 'prompt': 'SEGREDO'}),
        ],
        'spaces': [
            esp('a', ['sub'], sortOrder=0), esp('b', ['emb'], sortOrder=1),
            esp('fixo', ['fix'], sortOrder=9, pinned=True),
            esp('filho', ['terminal-1'], parentSpaceId='b', rect=None),
        ]}, {'id': 'q', 'name': 'Q', 'iconId': None, 'nodes': [], 'spaces': []}]}
    vivos = ['terminal-1', 'velho', 'novo', 'ordenado', 'claude', 'sub', 'emb', 'fix']
    sessoes = {'s-' + i: {'seq': 7} for i in vivos}
    agentes = {
        's-claude': {'state': 'waiting', 'blockedReason': 'plan', 'lastTransitionAt': 'T'},
        's-velho': {'state': 'unknown', 'blockedReason': None, 'lastTransitionAt': 'T', 'blockedSummary': 'SEGREDO'},
    }
    r = servidor.resumir(estado, sessoes, agentes, {'s-terminal-1': 'vim'})
    assert 'SEGREDO' not in json.dumps(r)
    p, q = r['projetos']
    assert (p['id'], p['nome'], p['icone']) == ('p', 'P', 'bot') and q['grupos'] == [] and q['icone'] is None
    assert [g['id'] for g in p['grupos']] == [None, 'fixo', 'a', 'b'], [g['id'] for g in p['grupos']]
    raiz = p['grupos'][0]['itens']
    assert [i['titulo'] for i in raiz] == ['ordenado', 'novo', 'velho', 'claude'], [i['titulo'] for i in raiz]
    assert [i['titulo'] for i in p['grupos'][3]['itens']] == ['terminal-1', 'emb'], p['grupos'][3]
    assert raiz[3] == {'sessao': 's-claude', 'titulo': 'claude', 'subtitulo': None, 'tipo': 'agente',
                       'estado': 'waiting', 'motivo': 'plan', 'desde': 'T', 'seq': 7}
    assert (raiz[2]['estado'], raiz[2]['desde']) == (None, None)
    t1 = p['grupos'][3]['itens'][0]
    assert (t1['tipo'], t1['subtitulo']) == ('terminal', 'vim')
    j = {x['id']: x for x in p['janelas']}
    assert len(j) == 10 and j['nota'] == {
        'id': 'nota', 'tipo': 'note', 'recolhida': False, 'titulo': 'nota', 'sessao': None, 'cor': None,
        'texto': 'lembrete', 'x': 1, 'y': 2, 'largura': 3, 'altura': 4}
    assert j['velho']['recolhida'] and j['morto']['sessao'] is None and j['morto']['tipo'] == 'agente'
    assert j['claude']['tipo'] == 'agente' and j['claude']['cor'] == 'blue' and j['claude']['texto'] is None
    assert [(e['id'], e['recolhido']) for e in p['espacos']] == [('a', False), ('b', True), ('fixo', False)]


async def teste_subtitulo_com_agente(ctx):
    # terminal-N com Claude dentro (consta em agent.list) também ganha subtítulo
    class Falso(servidor.Auxiliar):
        async def invocar(self, cookie, ident, dados=None, tipo='query'):
            nos = [{'id': 'n', 'sessionId': 's', 'title': 'terminal-2', 'kind': 'terminal',
                    'position': {'x': 0, 'y': 0}, 'width': 1, 'height': 1}]
            return {'sync.state': {'state': {'workspaces': [{'id': 'p', 'nodes': nos}]}},
                    'session.list': {'sessions': [{'sessionId': 's', 'status': 'running', 'seq': 1}]},
                    'agent.list': {'agents': [{'sessionId': 's', 'state': 'working'}]},
                    'session.presentationSnapshot': {'title': 'revisar login'}}[ident]

    r = await Falso('http://127.0.0.1:1', tempfile.mkdtemp(), RAIZ).estado('a=b')
    item = r['projetos'][0]['grupos'][0]['itens'][0]
    assert (item['tipo'], item['subtitulo']) == ('agente', 'revisar login'), item


async def teste_estado_real(ctx):
    cookie = ctx['cookie']
    lista = await invocar(cookie, 'query', 'project.list', None)
    if not lista['projects']:
        await invocar(cookie, 'command', 'project.add', {'path': os.path.join(MUNDO, 'project')})
        lista = await invocar(cookie, 'query', 'project.list', None)
    no = await invocar(cookie, 'command', 'node.create', {
        'kind': 'terminal', 'projectId': lista['projects'][0]['id'], 'title': 'terminal-99'})
    sincrono = await invocar(cookie, 'query', 'sync.state', None)
    sid = next(n['sessionId'] for w in sincrono['state']['workspaces'] for n in w['nodes']
               if n['id'] == no['node']['id'])
    segundo = await pc(cookie, sid)
    await segundo.enviar('write', sessionId=sid, data="printf '\\033]0;titulo-teste\\007'; sleep 20\r")
    await asyncio.sleep(1)
    pedido = lambda h: asyncio.to_thread(pedir, FRENTE, 'GET', '/celular/estado', h)
    bom = {'Cookie': cookie, 'Sec-Fetch-Site': 'same-origin'}
    st, h, corpo = await pedido(bom)
    assert st == 200, (st, corpo[:200])
    assert h['cache-control'] == 'no-store' and h['content-type'].startswith('application/json')
    r = json.loads(corpo)
    assert set(r) == {'projetos'}
    achou = None
    for p in r['projetos']:
        assert set(p) == {'id', 'nome', 'icone', 'grupos', 'janelas', 'espacos'}
        for g in p['grupos']:
            assert set(g) == {'id', 'nome', 'cor', 'itens'}
            for i in g['itens']:
                assert set(i) == {'sessao', 'titulo', 'subtitulo', 'tipo', 'estado', 'motivo', 'desde', 'seq'}
                achou = i if i['sessao'] == sid else achou
        for j in p['janelas']:
            assert set(j) == {'id', 'tipo', 'recolhida', 'titulo', 'sessao', 'cor', 'texto',
                              'x', 'y', 'largura', 'altura'}
        for e in p['espacos']:
            assert set(e) == {'id', 'nome', 'cor', 'recolhido', 'x', 'y', 'largura', 'altura'}
    assert achou and achou['tipo'] == 'terminal' and achou['estado'] is None, achou
    assert achou['subtitulo'] == 'titulo-teste', achou
    await segundo.fechar()
    assert 'environmentVariables' not in corpo.decode() and MUNDO not in corpo.decode()
    for h_ruim in ({'Cookie': cookie}, {**bom, 'Sec-Fetch-Site': 'cross-site'}, {**bom, 'Sec-Fetch-Site': 'same-site'}):
        assert (await pedido(h_ruim))[0] == 403
    for h_ruim in ({'Sec-Fetch-Site': 'same-origin'}, {**bom, 'Cookie': 'opencove_session_x=vencido'}):
        st, _, corpo = await pedido(h_ruim)
        assert (st, json.loads(corpo)) == (401, {'erro': 'login'}), (st, corpo)


async def teste_frente(ctx):
    st, h, corpo = await asyncio.to_thread(pedir, FRENTE, 'GET', '/auth/login?redirectPath=/celular/')
    assert st == 200 and b'password' in corpo.lower(), st  # `/` e o resto vão para o OpenCove
    c = await conectar(FRENTE, '/pty', ctx['cookie'], 'web')
    await c.fechar()


async def teste_fora_do_ar(ctx):
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        morta = s.getsockname()[1]
    aux = Auxiliar(opencove=morta)
    try:
        st, _, corpo = await asyncio.to_thread(
            pedir, aux.porta, 'GET', '/celular/estado', {'Cookie': 'a=b', 'Sec-Fetch-Site': 'same-origin'})
        assert (st, json.loads(corpo)) == (503, {'erro': 'opencove'}), (st, corpo)
        c = await conectar(aux.porta, '/celular/pty', 'a=b', 'web', ola=False)
        await asyncio.wait_for(c.leitor, 8)
        assert c.codigo == 4503, c.codigo
    finally:
        aux.parar()


# ---------- arquivos ----------

async def teste_arquivos(ctx):
    web = tempfile.mkdtemp(prefix='celular-web-')
    for nome, texto in {'index.html': '<p>oi' * 100, 'a.js': 'x=1;' * 500, 'f.woff2': 'W',
                        'manifest.webmanifest': '{}', '.oculto': 'segredo'}.items():
        open(os.path.join(web, nome), 'w').write(texto)
    os.mkdir(os.path.join(web, 'sub'))
    os.symlink('/etc/hostname', os.path.join(web, 'fora'))
    aux = Auxiliar(web=web)
    try:
        g = lambda c, h=None: asyncio.to_thread(pedir, aux.porta, 'GET', c, h)
        st, h, _ = await g('/celular')
        assert st in (301, 308) and h['location'] == '/celular/', (st, h)
        st, h, corpo = await g('/celular/')
        assert st == 200 and corpo == b'<p>oi' * 100 and h['content-type'].startswith('text/html')
        assert h['cache-control'] == 'no-cache' and h['x-content-type-options'] == 'nosniff'
        assert h['referrer-policy'] == 'no-referrer' and h['content-security-policy'] == (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; "
            "form-action 'self'; frame-ancestors 'none'")
        st, _, corpo = await g('/celular/', {'If-None-Match': h['etag']})
        assert (st, corpo) == (304, b'')
        st, h, corpo = await g('/celular/a.js?v=1', {'Accept-Encoding': 'gzip, br'})
        assert h['content-encoding'] == 'gzip' and gzip.decompress(corpo) == b'x=1;' * 500
        assert h['content-type'].startswith('text/javascript') and len(corpo) < 200
        assert (await g('/celular/f.woff2'))[1]['content-type'] == 'font/woff2'
        assert (await g('/celular/manifest.webmanifest'))[1]['content-type'].startswith('application/manifest+json')
        for ruim in ('/celular/../servidor.py', '/celular/%2e%2e/%2e%2e/etc/passwd', '/celular/..%2f..%2fetc/passwd',
                     '/celular//etc/passwd', '/celular/fora', '/celular/sub', '/celular/sub/', '/celular/.oculto',
                     '/celular/nada', '/celular/%00', '/outra', '/', '/celularx'):
            st, h, corpo = await g(ruim)
            assert st == 404 and b'root:' not in corpo, (ruim, st)
            assert h['x-content-type-options'] == 'nosniff'
        with socket.create_connection(('127.0.0.1', aux.porta), 5) as s:
            s.sendall(b'POST /celular/ HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n')
            assert b' 200 ' not in s.recv(200)
    finally:
        aux.parar()


# ---------- /celular/pty ----------

async def teste_origem_e_login(ctx):
    for origem in ('http://mal.example', 'http://127.0.0.1:1', 'null'):
        try:
            await conectar(FRENTE, '/celular/pty', ctx['cookie'], 'web', origem=origem, ola=False)
        except websockets.InvalidStatus as e:
            assert e.response.status_code == 403
        else:
            raise AssertionError('aceitou origem ' + origem)
    st, _, _ = await asyncio.to_thread(pedir, FRENTE, 'GET', '/celular/pty', {
        'Connection': 'Upgrade', 'Upgrade': 'websocket', 'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ=='})
    assert st == 403, st  # sem Origin
    for cookie in (None, 'opencove_session_x=vencido'):
        c = await conectar(FRENTE, '/celular/pty', cookie, 'web', ola=False)
        await asyncio.wait_for(c.leitor, 8)
        assert c.codigo == 4401, c.codigo


async def teste_uma_sessao_e_pulso(ctx):
    cookie = ctx['cookie']
    a, b = await terminal(cookie), await terminal(cookie)
    for tipo, mais in (('attach', {}), ('write', {'data': 'x'}), ('resize', {'cols': 9, 'rows': 9})):
        c = await celular(cookie, a)
        await c.enviar(tipo, sessionId=b, **mais)
        await asyncio.wait_for(c.leitor, 8)
        assert c.codigo == 4400, (tipo, c.codigo)
    # quadro binário não escapa da mesma regra
    c = await celular(cookie, a)
    await c.ws.send(json.dumps({'type': 'write', 'sessionId': b, 'data': 'x'}).encode())
    await asyncio.wait_for(c.leitor, 8)
    assert c.codigo == 4400
    assert await tamanho(cookie, b) == PC
    c = await celular(cookie, a)
    await c.esperar('pulso', prazo=13)
    await c.fechar()


async def teste_sessao_inexistente(ctx):
    c = await conectar(FRENTE, '/celular/pty', ctx['cookie'], 'web')
    await c.enviar('attach', sessionId='00000000-0000-0000-0000-000000000000')
    e = await c.esperar('error')
    assert e['code'] == 'session.not_found' and c.codigo is None, (e['code'], c.codigo)
    await c.fechar()


async def teste_saida_continua(ctx):
    cookie = ctx['cookie']
    sid = await terminal(cookie)
    p = await pc(cookie, sid)
    await p.enviar('write', sessionId=sid, data='for i in $(seq 1 1500); do echo L$i; sleep 0.002; done; echo F""IM\r')
    linhas, ultimo = '', None
    for volta in range(12):
        c = await conectar(FRENTE, '/celular/pty', cookie, 'web')
        if ultimo is None:
            foto = await invocar(cookie, 'query', 'session.presentationSnapshot', {'sessionId': sid})
            ultimo = foto['appliedSeq']
            inicio = ultimo
        await c.anexar(sid, afterSeq=ultimo)
        if volta % 2 == 0:
            await c.dimensionar(sid, 60 + volta, 30)
        await asyncio.sleep(0.2)
        await c.fechar()
        for m in c.log:
            if m['type'] == 'data':
                assert m['seq'] == ultimo + 1, f'seq {m["seq"]} depois de {ultimo}'
                ultimo, linhas = m['seq'], linhas + m['data']
        assert not any(m['type'] == 'overflow' for m in c.log)
    assert ultimo > inicio
    numeros = [int(n) for n in re.findall(r'L(\d+)\r\n', linhas)]
    assert len(numeros) > 100 and numeros == list(range(numeros[0], numeros[0] + len(numeros))), 'linha perdida'
    await esperar_tamanho(cookie, sid, PC)
    await p.fechar()


# ---------- tamanho ----------

async def preparar(ctx):
    sid = await terminal(ctx['cookie'])
    return ctx['cookie'], sid


async def teste_dois_resizes_e_volta(ctx):
    cookie, sid = await preparar(ctx)
    c = await celular(cookie, sid, medida=CELULAR)
    assert (await c.dimensionar(sid, 36, 26))['status'] == 'accepted'
    assert await tamanho(cookie, sid) == (36, 26)
    reg = ctx['aux'].registro()[sid]
    assert reg == {'original': list(PC), 'celular': [36, 26]}, reg
    assert cookie.split('=', 1)[1] not in json.dumps(ctx['aux'].registro())
    p = await pc(cookie, sid)  # o PC anexado herda o controle entre uma saída e outra
    for _ in range(4):  # esconde e mostra em menos de 1 s
        await c.fechar()
        c = await celular(cookie, sid, medida=CELULAR)
        assert await tamanho(cookie, sid) == CELULAR
    await p.fechar()
    # sem esperar resposta: resize e sai
    await c.enviar('resize', sessionId=sid, cols=33, rows=22, reason='frame_commit')
    await c.enviar('resize', sessionId=sid, cols=34, rows=23, reason='frame_commit')
    await c.fechar()
    await esperar_tamanho(cookie, sid, PC)
    await ate(lambda: sid not in ctx['aux'].registro(), oque='registro apagado')
    await asyncio.sleep(0.5)
    assert await tamanho(cookie, sid) == PC


async def teste_detach(ctx):
    cookie, sid = await preparar(ctx)
    c = await celular(cookie, sid, medida=CELULAR)
    await c.enviar('detach', sessionId=sid)
    await asyncio.wait_for(c.leitor, 8)
    await esperar_tamanho(cookie, sid, PC)


async def teste_dois_celulares(ctx):
    cookie, sid = await preparar(ctx)
    a = await celular(cookie, sid, medida=CELULAR)
    b = await celular(cookie, sid, medida=(50, 20))
    assert ctx['aux'].registro()[sid]['original'] == list(PC)
    await a.fechar()
    await asyncio.sleep(1)
    assert await tamanho(cookie, sid) == (50, 20)
    a = await celular(cookie, sid, medida=CELULAR)
    await b.fechar()
    await asyncio.sleep(1)
    assert await tamanho(cookie, sid) == CELULAR
    await a.fechar()
    await esperar_tamanho(cookie, sid, PC)


async def teste_pc_muda_no_meio(ctx):
    cookie, sid = await preparar(ctx)
    p = await pc(cookie, sid)
    c = await celular(cookie, sid, medida=CELULAR)
    assert (await p.dimensionar(sid, 100, 35))['status'] == 'accepted'
    await ate(lambda: ctx['aux'].registro()[sid]['original'] == [100, 35], oque='escolha do PC vira original')
    assert (await c.dimensionar(sid, 42, 31))['status'] == 'accepted'
    await c.fechar()
    await esperar_tamanho(cookie, sid, (100, 35))
    # PC escolhe e o celular sai sem redimensionar: não mexe
    c = await celular(cookie, sid, medida=CELULAR)
    assert (await p.dimensionar(sid, 90, 33))['status'] == 'accepted'
    await c.fechar()
    await asyncio.sleep(1)
    assert await tamanho(cookie, sid) == (90, 33)
    await ate(lambda: sid not in ctx['aux'].registro(), oque='registro apagado')
    await p.fechar()


async def teste_resize_rejeitado(ctx):
    cookie, sid = await preparar(ctx)
    p = await pc(cookie, sid)
    await p.dimensionar(sid, *PC)
    c = await celular(cookie, sid)
    assert (await c.dimensionar(sid, *CELULAR, controlar=False))['status'] != 'accepted'
    assert ctx['aux'].registro()[sid] == {'original': list(PC), 'celular': None}
    await p.dimensionar(sid, 110, 38)
    await c.fechar()
    await ate(lambda: sid not in ctx['aux'].registro(), oque='registro apagado')
    assert await tamanho(cookie, sid) == (110, 38)
    await p.fechar()


async def teste_queda_silenciosa(ctx):
    cookie, sid = await preparar(ctx)
    rele = await Rele().abrir(AUXILIAR)
    c = await celular(cookie, sid, porta=rele.porta, medida=CELULAR)
    rele.mudo, inicio = True, time.monotonic()
    await esperar_tamanho(cookie, sid, PC, prazo=30)
    print(f'  queda silenciosa: tamanho de volta em {time.monotonic() - inicio:.1f} s')
    rele.fechar()
    c.leitor.cancel()


async def teste_queda_com_saida_continua(ctx):
    cookie, sid = await preparar(ctx)
    p = await pc(cookie, sid)
    rele = await Rele().abrir(AUXILIAR)
    c = await celular(cookie, sid, porta=rele.porta, medida=CELULAR)
    await p.enviar('write', sessionId=sid, data='for i in $(seq 1 2500); do head -c 20000 /dev/zero | tr "\\\\0" x; sleep 0.01; done\r')
    await asyncio.sleep(0.5)
    rele.parado, inicio = True, time.monotonic()
    c.leitor.cancel()
    await esperar_tamanho(cookie, sid, PC, prazo=30)
    print(f'  queda com saída contínua: tamanho de volta em {time.monotonic() - inicio:.1f} s')
    await p.enviar('write', sessionId=sid, data='\x03')
    rele.fechar()
    await p.fechar()


async def teste_sigterm(ctx):
    cookie = ctx['cookie']
    aux = Auxiliar()
    try:
        a, b = await terminal(cookie), await terminal(cookie)
        ca = await celular(cookie, a, porta=aux.porta, medida=CELULAR)
        cb = await celular(cookie, b, porta=aux.porta, medida=CELULAR)
        inicio = time.monotonic()
        aux.p.send_signal(signal.SIGTERM)
        await asyncio.to_thread(aux.p.wait, 8)
        assert time.monotonic() - inicio < 5
        assert await tamanho(cookie, a) == PC and await tamanho(cookie, b) == PC
        assert aux.registro() == {}, aux.registro()
        await asyncio.wait_for(asyncio.gather(ca.leitor, cb.leitor), 5)
    finally:
        aux.parar(signal.SIGKILL)


async def teste_registro_que_sobrou(ctx):
    cookie = ctx['cookie']
    aux = Auxiliar()
    novo = None
    try:
        sid = await terminal(cookie)
        c = await celular(cookie, sid, porta=aux.porta, medida=CELULAR)
        aux.parar(signal.SIGKILL)
        await asyncio.wait_for(c.leitor, 8)
        assert await tamanho(cookie, sid) == CELULAR
        reg = aux.registro()
        reg['00000000-0000-0000-0000-000000000000'] = {'original': [80, 24], 'celular': [40, 20]}
        json.dump(reg, open(os.path.join(aux.estado, 'tamanhos.json'), 'w'))
        novo = Auxiliar(estado=aux.estado)
        await asyncio.to_thread(pedir, novo.porta, 'GET', '/celular/estado', {'Sec-Fetch-Site': 'same-origin'})
        await asyncio.sleep(0.5)
        assert await tamanho(cookie, sid) == CELULAR, 'sem login não pode mexer'
        outra = await terminal(cookie)
        o = await celular(cookie, outra, porta=novo.porta)
        await esperar_tamanho(cookie, sid, PC)
        await ate(lambda: novo.registro() == {}, oque='registros apagados')
        await o.fechar()
    finally:
        aux.parar(signal.SIGKILL)
        if novo:
            novo.parar()


async def adulterar(modo, pedidos):
    """/pty entre o auxiliar e o OpenCove que rejeita, ou cala, os resize da devolução."""
    async def atender(ws):
        cab = ws.request.headers
        async with websockets.connect(
                f'ws://{OPENCOVE[0]}:{OPENCOVE[1]}/pty', subprotocols=['opencove-pty.v1'], origin=cab['Origin'].replace(
                    cab['Host'], f'{OPENCOVE[0]}:{OPENCOVE[1]}'),
                additional_headers={'Cookie': cab['Cookie']}, max_size=None, proxy=None) as cima:
            async def descer():
                async for m in cima:
                    d = json.loads(m)
                    if modo == 'engolir' and d['type'] == 'resize_result' \
                            and str(d.get('operationId', '')).startswith('celular-'):
                        pedidos.append(d)
                        continue
                    await ws.send(m)

            tarefa = asyncio.create_task(descer())
            try:
                async for m in ws:
                    d = json.loads(m)
                    if d['type'] == 'resize' and str(d.get('operationId', '')).startswith('devolver-'):
                        pedidos.append(d)
                        if modo == 'rejeitar':
                            await ws.send(json.dumps({'type': 'resize_result', 'sessionId': d['sessionId'],
                                                      'operationId': d['operationId'], 'status': 'runtime_failed'}))
                        continue
                    await cima.send(m)
            except websockets.ConnectionClosed:
                pass  # o auxiliar foi morto pelo teste
            tarefa.cancel()

    return await websockets.serve(atender, '127.0.0.1', 0, subprotocols=['opencove-pty.v1'])


async def teste_devolucao_rejeitada(ctx):
    cookie = ctx['cookie']

    async def caso(modo):
        pedidos = []
        falso = await adulterar(modo, pedidos)
        entre = await frente.abrir(0, OPENCOVE, ('127.0.0.1', falso.sockets[0].getsockname()[1]), '/pty')
        aux = Auxiliar(opencove=entre.sockets[0].getsockname()[1])
        try:
            sid = await terminal(cookie)
            c = await celular(cookie, sid, porta=aux.porta, medida=CELULAR)
            await c.fechar()
            prazo = 25 if modo == 'calar' else 8
            await ate(lambda: len(pedidos) == 4, prazo, f'4 tentativas ({modo}), houve {len(pedidos)}')
            await asyncio.sleep(3.5 if modo == 'calar' else 0.5)
            assert len(pedidos) == 4
            assert aux.registro()[sid] == {'original': list(PC), 'celular': list(CELULAR)}
        finally:
            await asyncio.to_thread(aux.parar)
            entre.close()
            falso.close()

    await asyncio.gather(caso('rejeitar'), caso('calar'))


# ---------- envio (§4.2) ----------

def linhas_de(caminho):
    try:
        with open(caminho) as f:
            return f.read().split('\n')[:-1]
    except FileNotFoundError:
        return []


def destino():
    return os.path.join(tempfile.mkdtemp(), 'saida')


async def teste_envio_com_corte(ctx):
    """Corte a 0, 100 e 250 ms do toque e reenvio do mesmo id: executa uma vez, no tamanho do celular."""
    cookie = ctx['cookie']

    async def caso(corte):
        sid, f = await terminal(cookie), destino()
        c = await celular(cookie, sid, medida=CELULAR)
        pedido = {'id': f'corte-{corte}', 'texto': f'echo X >> {f}'}
        await c.enviar('enviar', **pedido)
        await asyncio.sleep(corte / 1000)
        c.ws.transport.abort()
        if corte < 200:  # o Enter só sai aos 300 ms: até lá o tamanho não pode ter voltado
            await asyncio.sleep(0.2 - corte / 1000)
            atual = await tamanho(cookie, sid)  # lido antes do arquivo: máquina lenta não conta como erro
            assert atual == CELULAR or linhas_de(f), (corte, 'devolveu antes do Enter')
        await esperar_tamanho(cookie, sid, PC)
        await ate(lambda: linhas_de(f), oque='comando executado')
        assert linhas_de(f) == ['X'], (corte, linhas_de(f))
        c = await celular(cookie, sid, medida=CELULAR)
        await c.enviar('enviar', **pedido)
        await c.esperar('enviado', id=pedido['id'])
        await asyncio.sleep(0.8)
        assert linhas_de(f) == ['X'], (corte, linhas_de(f))
        await c.fechar()
        await esperar_tamanho(cookie, sid, PC)

    await asyncio.gather(*(caso(ms) for ms in (0, 100, 250)))


async def teste_envio_repetido_em_curso(ctx):
    cookie, sid = await preparar(ctx)
    f = destino()
    a = await celular(cookie, sid, medida=CELULAR)
    b = await celular(cookie, sid)
    pedido = {'id': 'mesmo', 'texto': f'echo UM >> {f}'}
    inicio = time.monotonic()
    await a.enviar('enviar', **pedido)
    await asyncio.sleep(0.05)
    await b.enviar('enviar', **pedido)
    await b.esperar('enviado', id='mesmo')
    assert time.monotonic() - inicio >= 0.3, 'respondeu antes de o primeiro terminar'
    await a.esperar('enviado', id='mesmo')
    await asyncio.sleep(0.8)
    assert linhas_de(f) == ['UM'], linhas_de(f)
    await a.fechar()
    await b.fechar()


async def teste_envios_nao_se_intercalam(ctx):
    cookie, sid = await preparar(ctx)
    f = destino()
    a = await celular(cookie, sid, medida=CELULAR)
    b = await celular(cookie, sid)
    await a.enviar('enviar', id='a', texto=f'echo AAAA >> {f}')
    await a.enviar('write', sessionId=sid, data=f'echo TECLA >> {f}\r')  # logo atrás, na mesma conexão
    await b.enviar('enviar', id='b', texto=f'echo BBBB >> {f}')
    await a.esperar('enviado', id='a')
    await b.esperar('enviado', id='b')
    await ate(lambda: len(linhas_de(f)) >= 3, oque='três linhas')
    assert sorted(linhas_de(f)) == ['AAAA', 'BBBB', 'TECLA'] and linhas_de(f)[0] == 'AAAA', linhas_de(f)
    await a.fechar()
    await b.fechar()


async def teste_envio_colado(ctx):
    cookie, sid = await preparar(ctx)
    f = destino()
    c = await celular(cookie, sid, medida=CELULAR)
    await c.enviar('write', sessionId=sid, data="bind 'set enable-bracketed-paste on'\r")
    await asyncio.sleep(0.5)
    await c.enviar('enviar', id='bloco', texto=f'\x1b[200~echo L1 >> {f}\recho L2 >> {f}\x1b[201~')
    await c.esperar('enviado', id='bloco')
    await ate(lambda: len(linhas_de(f)) == 2, oque='bloco executado')
    assert linhas_de(f) == ['L1', 'L2']
    await c.fechar()


async def teste_nao_enviado(ctx):
    cookie, sid = await preparar(ctx)
    c = await celular(cookie, sid)
    await c.enviar('enviar', id='sai', texto='exit')
    await c.esperar('enviado', id='sai')
    await asyncio.sleep(0.8)
    for _ in range(2):  # falhou: o id não fica guardado como enviado
        n = len(c.log)
        await c.enviar('enviar', id='tarde', texto='echo nada')
        await c.esperar('nao_enviado', n, id='tarde')
    await c.fechar()
    c = await conectar(FRENTE, '/celular/pty', cookie, 'web')
    await c.enviar('enviar', id='antes', texto='x')  # sem attach não há sessão
    await c.esperar('nao_enviado', id='antes')
    await c.fechar()


async def teste_sem_medida_mantem_registro(ctx):
    class Falso(servidor.Auxiliar):
        async def foto(self, cookie, sid):
            return {}

    aux = Falso('http://127.0.0.1:1', tempfile.mkdtemp(), RAIZ)
    registro = {'original': PC, 'celular': CELULAR}
    aux.registros['s'] = dict(registro)
    await aux.devolver('s', None, 'a=b')
    assert aux.registros.get('s') == registro, aux.registros


async def teste_morte_antes_do_resize_result(ctx):
    cookie, pedidos = ctx['cookie'], []
    falso = await adulterar('engolir', pedidos)
    entre = await frente.abrir(0, OPENCOVE, ('127.0.0.1', falso.sockets[0].getsockname()[1]), '/pty')
    aux = Auxiliar(opencove=entre.sockets[0].getsockname()[1])
    novo = None
    try:
        sid = await terminal(cookie)
        c = await celular(cookie, sid, porta=aux.porta)
        await c.enviar('request_control', sessionId=sid)
        await c.enviar('resize', sessionId=sid, cols=40, rows=30, reason='frame_commit')
        await ate(lambda: pedidos, oque='resize_result engolido')
        await asyncio.to_thread(aux.parar, signal.SIGKILL)
        assert await tamanho(cookie, sid) == CELULAR
        novo = Auxiliar(estado=aux.estado)
        o = await celular(cookie, await terminal(cookie), porta=novo.porta)
        await esperar_tamanho(cookie, sid, PC)
        await ate(lambda: novo.registro() == {}, oque='registro apagado')
        await o.fechar()
    finally:
        await asyncio.to_thread(aux.parar, signal.SIGKILL)
        if novo:
            await asyncio.to_thread(novo.parar)
        entre.close()
        falso.close()


async def teste_sobra_de_sessao_encerrada(ctx):
    cookie, sid = await preparar(ctx)
    p = await pc(cookie, sid)
    await p.enviar('write', sessionId=sid, data='exit\r')
    await p.esperar('exit')
    await p.fechar()
    pasta = tempfile.mkdtemp()
    with open(os.path.join(pasta, 'tamanhos.json'), 'w') as f:
        json.dump({sid: {'original': [80, 24], 'celular': list(PC)}}, f)
    aux = Auxiliar(estado=pasta)
    try:
        await asyncio.to_thread(pedir, aux.porta, 'GET', '/celular/estado',
                                {'Cookie': cookie, 'Sec-Fetch-Site': 'same-origin'})
        await ate(lambda: aux.registro() == {}, 4, 'registro de sessão encerrada apagado')
    finally:
        await asyncio.to_thread(aux.parar)


# ---------- execução ----------

async def principal(nomes):
    proprio = None
    temporarios = tempfile.TemporaryDirectory(prefix='celular-teste-')
    tempfile.tempdir = temporarios.name
    if not aberta(OPENCOVE[1]):
        with open(os.path.join(MUNDO, 'worker.out'), 'w') as o, open(os.path.join(MUNDO, 'worker.err'), 'w') as e:
            proprio = subprocess.Popen([os.path.join(MUNDO, 'start.sh')], stdout=o, stderr=e, start_new_session=True)
        for _ in range(100):
            if aberta(OPENCOVE[1]):
                break
            await asyncio.sleep(0.1)
        await asyncio.sleep(1)
    aux = falha = None
    inicio = time.monotonic()
    try:
        aux = Auxiliar(porta=AUXILIAR)
        entrada = await frente.abrir(FRENTE, OPENCOVE, ('127.0.0.1', AUXILIAR))
        ctx = {'cookie': await asyncio.to_thread(entrar), 'aux': aux}
        testes = [(n[6:], f) for n, f in globals().items()
                  if n.startswith('teste_') and (not nomes or n[6:] in nomes)]

        async def rodar(nome, f):
            t = time.monotonic()
            try:
                await asyncio.wait_for(f(ctx), 50)
                print(f'ok    {nome} ({time.monotonic() - t:.1f} s)', flush=True)
                return True
            except Exception as e:
                onde = traceback.extract_tb(e.__traceback__)
                linha = next((q.lineno for q in reversed(onde) if q.filename == __file__), '?')
                print(f'FALHA {nome} linha {linha}: {type(e).__name__}: {str(e)[:300]}', flush=True)
                return False

        resultados = await asyncio.gather(*(rodar(*t) for t in testes))
        erros = aux.erros()
        falha = not all(resultados) or bool(erros)
        if erros:
            print('stderr do auxiliar:', erros[:2000])
        print(f'{sum(resultados)}/{len(resultados)} em {time.monotonic() - inicio:.0f} s')
        entrada.close()
    finally:
        if aux:
            await asyncio.to_thread(aux.parar)
        if proprio:
            os.killpg(proprio.pid, signal.SIGTERM)
            proprio.wait(15)
        temporarios.cleanup()
    return 1 if falha else 0


if __name__ == '__main__':
    sys.exit(asyncio.run(principal(sys.argv[1:])))
