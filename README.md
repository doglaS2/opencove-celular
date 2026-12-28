# OpenCove on the phone

[Português](README.pt-BR.md)

Opens the [OpenCove](https://github.com/DeadWaveWave/opencove) running on your PC from your phone, with the same infinite canvas and project sidebar. One finger pans, two fingers zoom. Tapping a terminal fits it to the screen, with readable text, terminal keys and a normal text field. When you leave, the terminal goes back to the size it had on the PC.

<p>
<img src="imagens/canvas.png" width="240" alt="Canvas with two terminals">
<img src="imagens/projetos.png" width="240" alt="Project sidebar">
<img src="imagens/terminal.png" width="240" alt="Terminal fitted to the phone, with keys and text field">
</p>

*The screenshots use made-up data.*

I built it because the official Web UI was unreadable, cut off and slow on my iPhone. This is not an official OpenCove project. I use it with OpenCove 0.7.0, a Linux PC and an iPhone 14 Pro Max; nothing else has been tested. The page itself is in Brazilian Portuguese.

## How it works

```
phone ── Tailscale (HTTPS) ── tailscale serve on the PC ─┬─ /          OpenCove Web UI   127.0.0.1:4788
                                                         └─ /celular   servidor.py       127.0.0.1:4789
```

- `web/`: the page, in plain HTML, CSS and JS with xterm.js. It uses OpenCove's own login.
- `servidor.py`: a small helper on the PC. It serves the page, summarises the projects, and sits in the middle of the terminal connection so the PC gets its terminal size back even if the phone drops.
- [Tailscale](https://tailscale.com) gives the PC a fixed HTTPS address that only devices in your own Tailscale network can reach. Nothing is opened to the internet and no router port is needed.

## Set up

You need Linux with systemd and nftables, OpenCove, Tailscale and `python3-websockets`.

### 1. Tailscale

1. Install Tailscale on the PC and run `sudo tailscale up`.
2. In the Tailscale admin console, under DNS, turn on **MagicDNS** and **HTTPS Certificates**.
3. Let your user publish without `sudo`: `sudo tailscale set --operator=$USER`
4. Install the Tailscale app on the phone and sign in with the same account.

### 2. OpenCove

In Settings, Connections, Browser Access: turn on the Web UI on port **4788**, turn on **LAN Access** (OpenCove only accepts a password with it on) and set a long, random password that you use nowhere else.

### 3. This project, on the PC

```sh
tailscale serve --bg http://127.0.0.1:4788   # OpenCove at /
./instala.sh                                 # this page at /celular
sudo ./fecha-porta.sh                        # port 4788 stops answering the local network
```

`instala.sh` prints your link: `https://<your-pc>.<your-tailnet>.ts.net/celular/`. It also makes OpenCove open when you log in to the PC.

### 4. On the phone

Turn Tailscale on, open the link and type the OpenCove password. In Safari, Share, **Add to Home Screen** makes it open like an app. The link never changes.

### Update and undo

Run `./instala.sh` again to update. `./instala.sh volta` and `sudo ./fecha-porta.sh volta` undo everything. `tailscale serve reset` removes every address published with `tailscale serve`, including any you set up for something else.

## Security

Whoever gets into this page controls the terminals on your PC. Keep it inside your Tailscale network: do not publish it with `tailscale funnel` (`instala.sh` refuses to install if it is on), and do not skip `fecha-porta.sh`.

## Known limits

- The password lasts 8 hours, which is OpenCove's limit. The PC must be on, logged in, with OpenCove open.
- While a terminal is open on the phone, it is narrow on the PC too.
- If the connection drops at the moment of sending, "Não foi enviado" (not sent) may appear even though it was sent. Sending again without changing the text is safe.
- Opening a terminal from the sidebar before the keyboard finishes closing may leave it shorter, until you rotate the phone or change the font size.
- In landscape with the keyboard open, some keys only show up by dragging the row.
- With two phones on the same terminal, closing one may require tapping "Ajustar ao celular" (fit to phone) on the other.
- It uses OpenCove's internal protocol, which can change. Run the tests after updating OpenCove.

## Tests

They use an isolated OpenCove, with its own data, port and password, and Playwright's Chromium. They need Node 24.

```sh
testes/mundo/cria.sh A 47901 && testes/servidor/testar.py
testes/mundo/cria.sh B2 47903 && node testes/terminal/rodar.mjs
node testes/canvas/teste.mjs
testes/instala/roda.sh
# end to end: start the test OpenCove first
"$(testes/mundo/cria.sh T 47904)"/start.sh &
node testes/completo/semear.mjs && node testes/completo/acc.mjs
```

The specification is in `SPEC.md` (Portuguese).

## Licence

[MIT](LICENSE). Third-party parts (fonts, xterm.js, OpenCove icons) keep their own licences, listed in `LICENCAS.txt`.
