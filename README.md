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
subscription login. One file under 30 kB with no dependencies; needs Node 22 or newer.

```sh
npm install -g @k3scat/oai-cli
oai login           # browser sign-in, once

oai web 'What changed in the latest stable Bun release?'
oai web --domain bun.sh --effort low 'How do I mock a module in bun test?'
oai image 'A coastal town at dusk, wide landscape, no text.' --out coast.png
oai image 'Image 1: edit target. Image 2: style reference. Recolor Image 1 like Image 2.' \
  --from draft.png --from style.jpg --out revised.png

# A session keeps characters consistent: each call sees the earlier images.
oai image --session fox 'A small fox mascot with a blue scarf, full body, white background.' --out fox.png
oai image --session fox 'The same fox holding a red umbrella in the rain.' --out rain.png
```

`oai --help` lists every option; `oai image --help` adds the prompting guide.
The query or prompt can also come from stdin.

## Login

`oai login` uses the Codex CLI's OAuth client, the only credential the image
endpoints accept. It is its own session: signing in here does not touch a Codex
CLI login. The token is stored in `~/.config/oai-cli/auth.json` (mode 600) and
refreshed when it nears expiry.

The sign-in redirects to `localhost:1455`. On a remote or headless machine,
paste the final redirect URL from the browser into the prompt instead. Codex CLI
uses the same port, so finish one login at a time.

`OAI_ACCESS_TOKEN` supplies an access token directly and skips the store.

## Behavior

- **web** asks `gpt-6.2-sol` with the hosted `web_search` tool and prints the
  answer, then up to eight source URLs: cited ones first, then pages consulted.
  `--json` prints `{answer, sources}`. `--domain` limits the search to a site
  and repeats for several; give a bare host such as `bun.sh`. `--effort` sets
  how long the model searches and reasons: `low` is the fastest and cheapest,
  `high` searches further.
- **image** writes one PNG and reports its real dimensions. It never
  overwrites, and checks the path before spending a generation. The endpoint
  ignores `size`, `quality` and other model names, so ask for the aspect ratio
  in the prompt. `--from` switches to the edit endpoint and takes up to five
  images; refer to them as Image 1, Image 2, ... in flag order. `--transparent`
  asks for a transparent background.
- **image --session NAME** runs the request as one turn of a conversation with
  `gpt-6.2-sol`, which draws through the hosted image tool and sees every earlier
  image of that session. One call can return several images (`out-1.png`,
  `out-2.png`, ...). The model rewrites the prompt before drawing, so say what
  must stay the same. The transcript is a small file in
  `~/.config/oai-cli/sessions/`; images are uploaded to the account's file store
  and cited by id, not sent again. Delete the file to end a session.
- Errors go to stderr with exit code 1. Requests are not retried.

Both commands call private Codex backend endpoints (`chatgpt.com/backend-api/codex`)
and count against the subscription's usage. Those endpoints can change without notice.

## Development

```sh
bun install
bun run dev web 'query'   # run from source
bun run check             # typecheck, tests, build, smoke check
```

## Releases

Merging never publishes anything. Changes collect on `main` until a maintainer
runs the [Release](.github/workflows/release.yml) workflow, from the Actions
tab or with:

```sh
gh workflow run release.yml --ref main                   # release
gh workflow run release.yml --ref main -f dry-run=true   # only report the version and notes
```

One run releases everything since the previous tag. It runs the checks, then
semantic-release picks the version from the commits, tags it, publishes to npm
and writes the GitHub release. When no commit calls for a version, the run says
so and ends; a run from another branch is skipped. Nothing is committed back:
tags and npm are the release record.

| Commit | Release |
| --- | --- |
| `fix: ...`, `perf: ...` | Patch |
| `feat: ...` | Minor |
| `BREAKING CHANGE: ...` footer | Major |
| `docs`, `chore`, `refactor`, `test`, `ci` | None on their own |

Use Conventional Commits. For a squash-merged pull request the title is the
commit that counts.

Publishing uses npm trusted publishing through the GitHub environment `npm`, so
the repository holds no npm token. The trusted publisher on npmjs.com must name
the workflow file `release.yml`.

## License

[MIT](LICENSE)
