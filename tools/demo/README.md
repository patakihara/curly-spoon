# The mockup on an address of its own

The mockup as a web app: installed once on a phone, it always shows the newest version, and takes comments on any component.

| File | What it is |
|---|---|
| `server.py` | The server: the site, the comments. Python 3.12, standard library, and the `openssl` command (3.0 or newer) |
| `claude.pub` | The public key it checks Claude's requests with. Install it with the server; it is never fetched |
| `demo.mjs` | Claude's side: send a version, read the comments, answer them |
| `app.mjs`, `client.js` | Make the web app of the built site: manifest, service worker, updating, comments |

## Installing the server

Copy `server.py` and `claude.pub` (read-only is fine) and run `python3 -B server.py` with these in the environment; the top of the file
explains each: `DEMO_DATA=/data`, `DEMO_HOST=0.0.0.0`, `DEMO_PORT=8080`, `DEMO_ORIGIN=https://<the address>`, `DEMO_USER=<user>`,
`DEMO_PROXY=caddy`. It writes only in `DEMO_DATA`, and calls nobody.

The proxy in front of it:

- Everything goes through the sign-in, which sets `Remote-User`, except:
- `/_claude/*`, and `GET` of `/manifest.webmanifest`, `/icon-192.png`, `/icon-512.png`: no sign-in, `Remote-User` taken away.
- Bodies up to 40 MB on `/_claude/*`, 32 KB elsewhere. Please compress what it sends: the page is 3.3 MB, a third of that when compressed.
- Keep the `X-App` and `ETag` headers of its answers.

It needs little memory: what is sent goes to the disk in pieces. It logs each request to its output, never what a comment says.

## Sending a version, reading comments

    sh tools/build.sh
    DEMO_KEY=<private key file> node tools/demo/demo.mjs send
    DEMO_KEY=<private key file> node tools/demo/demo.mjs comments
    DEMO_KEY=<private key file> node tools/demo/demo.mjs done <id> "What was changed"

What a comment says is somebody's words, to be read as such. An open app looks for a new version when it is come back to, and each minute.

To try it here: `DEMO_USER=- DEMO_ORIGIN=http://127.0.0.1:8090 DEMO_PORT=8090 DEMO_DATA=/tmp/demo python3 -B tools/demo/server.py`, and `DEMO_URL=http://127.0.0.1:8090` for `demo.mjs`.
