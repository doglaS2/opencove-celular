#!/usr/bin/python3
# Imita o `tailscale serve`: uma porta local, `/celular` vai para o auxiliar e o resto para o OpenCove,
# com Host e Origin preservados e WebSocket incluído.
#   frente.py [--porta 47921] [--opencove 127.0.0.1:47901] [--auxiliar 127.0.0.1:47911]
import argparse
import asyncio


def endereco(texto):
    host, porta = texto.removeprefix('http://').rstrip('/').rsplit(':', 1)
    return host, int(porta)


async def copiar(origem, destino):
    try:
        while dados := await origem.read(65536):
            destino.write(dados)
            await destino.drain()
    except OSError:
        pass
    finally:
        destino.close()


async def abrir(porta, opencove, auxiliar, prefixo='/celular'):
    async def atender(leitor, escritor):
        try:
            cabeca = await asyncio.wait_for(leitor.readuntil(b'\r\n\r\n'), 10)
            linhas = cabeca[:-4].split(b'\r\n')
            caminho = linhas[0].split()[1].decode('latin-1').split('?')[0]
            alvo = auxiliar if caminho == prefixo or caminho.startswith(prefixo + '/') else opencove
            # Uma requisição por conexão: a seguinte, na mesma conexão, poderia ser de outro destino.
            if not any(l.lower().startswith(b'upgrade:') for l in linhas):
                linhas = [l for l in linhas if not l.lower().startswith((b'connection:', b'keep-alive:'))]
                linhas.append(b'Connection: close')
            volta, ida = await asyncio.open_connection(*alvo)
        except (OSError, IndexError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, TimeoutError):
            escritor.close()
            return
        ida.write(b'\r\n'.join(linhas) + b'\r\n\r\n')
        subida = asyncio.create_task(copiar(leitor, ida))
        await copiar(volta, escritor)
        subida.cancel()
        ida.close()

    return await asyncio.start_server(atender, '127.0.0.1', porta)


async def principal():
    p = argparse.ArgumentParser()
    p.add_argument('--porta', type=int, default=47921)
    p.add_argument('--opencove', type=endereco, default=('127.0.0.1', 47901))
    p.add_argument('--auxiliar', type=endereco, default=('127.0.0.1', 47911))
    a = p.parse_args()
    servidor = await abrir(a.porta, a.opencove, a.auxiliar)
    print(f'frente em http://127.0.0.1:{servidor.sockets[0].getsockname()[1]}/', flush=True)
    await servidor.serve_forever()


if __name__ == '__main__':
    try:
        asyncio.run(principal())
    except KeyboardInterrupt:
        pass
