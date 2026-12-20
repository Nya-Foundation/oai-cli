```
 ██████╗  █████╗ ██╗
██╔═══██╗██╔══██╗██║
██║   ██║███████║██║
██║   ██║██╔══██║██║
╚██████╔╝██║  ██║██║
 ╚═════╝ ╚═╝  ╚═╝╚═╝  web search and image generation
```

# oai-cli

OpenAI web search and image generation from the terminal, on a ChatGPT
subscription login instead of an API key. One file under 30 kB with no
dependencies.

## Install

Requires Node 22 or newer.

```sh
npm install -g @k3scat/oai-cli
oai login
```

`oai --help` lists every option. The query or prompt can also be piped on stdin.

## Web search

```sh
oai web 'What changed in the latest stable Bun release?'
oai web --domain bun.sh --effort low 'How do I mock a module in bun test?'
```

Prints the answer, then up to eight source URLs: the ones the answer cites
first, then other pages the search consulted.

| Option | Effect |
| --- | --- |
| `--domain D` | Search only this site. Give a bare host such as `bun.sh`; repeat for several. |
| `--effort E` | How long the model searches and reasons: `low`, `medium`, `high`, `xhigh` or `max`. `low` is fastest; higher levels search further. |
| `--model M` | Search model. Default `gpt-6.3-astra`. |
| `--json` | Print `{answer, sources}` as JSON. |
| `--timeout S` | Request limit in seconds. Default 300. |

## Image generation

```sh
oai image 'A coastal town at dusk, wide landscape, no text.' --out coast.png
oai image 'Image 1: edit target. Image 2: style reference. Recolor Image 1 like Image 2.' \
  --from draft.png --from style.jpg --out revised.png
oai image 'A small orange cat flicking its tail, flat vector, loop.' --out cat.gif --frames 6 --frame-ms 120
```

Writes one PNG, or a looping animated GIF when `--out` ends in `.gif`, and
reports its real dimensions. The output path is checked
before a generation is spent, and an existing file is never overwritten.

The endpoint picks size and quality itself, so ask for the aspect ratio in the
prompt. `oai image --help` includes a prompting guide.

| Option | Effect |
| --- | --- |
| `--out PATH` | New `.png` or `.gif` path. Default `oai-<timestamp>.png`, or `.gif` when a frame option is given. |
| `--from PATH` | Reference image (png, jpg, webp or a still gif), up to five. The prompt refers to them as Image 1, Image 2, ... in flag order. |
| `--frames N` | GIF frame count, 2 to 16. Default 9. |
| `--frame-ms MS` | GIF frame duration in milliseconds, 20 to 2000. Default 200. |
| `--session NAME` | Continue a named conversation; see below. |
| `--transparent` | Ask for a transparent background. |
| `--timeout S` | Request limit in seconds. Default 300. |

### Sessions

A session keeps characters and style consistent: each call sees every earlier
image of that session.

```sh
oai image --session fox 'A small fox mascot with a blue scarf, full body, white background.' --out fox.png
oai image --session fox 'The same fox holding a red umbrella in the rain.' --out rain.png
```

- A chat model (`--model`, default `gpt-6.3-astra`) rewrites the prompt before
  drawing, so state what must stay the same. Use a call without `--session` for
  exact prompt control.
- One call can return several images, saved as `out-1.png`, `out-2.png`, ...
- Sessions make PNGs only; the backend refuses GIF output there. To animate a
  session's character, pass its saved PNG to a call without `--session`.
- The transcript is `~/.config/oai-cli/sessions/NAME.json`. Delete it to end
  the session.
- Images are uploaded to the account's file store and cited by id in later
  calls. Nothing deletes those uploads.

## Login

`oai login` signs in through the browser with the Codex CLI's OAuth client, the
only credential the image endpoints accept. It is a separate session: signing
in here does not affect a Codex CLI login. `oai logout` deletes it.

- The token is stored in `~/.config/oai-cli/auth.json` (mode 600) and refreshed
  when it nears expiry.
- The sign-in redirects to `localhost:1455`. On a remote or headless machine,
  paste the final redirect URL from the browser into the prompt instead.
- Codex CLI uses the same port, so finish one login at a time.
- `OAI_ACCESS_TOKEN` supplies an access token directly and skips the store.

## Limitations

- Both commands call private Codex backend endpoints
  (`chatgpt.com/backend-api/codex`), which can change without notice.
- Requests count against the subscription's usage.
- Requests are not retried. Errors go to stderr with exit code 1.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and the release
process.

## License

[MIT](LICENSE)
