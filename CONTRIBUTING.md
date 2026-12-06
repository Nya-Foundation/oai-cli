# Contributing

## Development

Uses [Bun](https://bun.sh) for installing, testing and building. The published
file runs on Node.

```sh
bun install
bun run dev web 'query'   # run from source
bun run check             # typecheck, tests, build, smoke check
```

| File | Role |
| --- | --- |
| `src/cli.ts` | Argument parsing and help |
| `src/auth.ts` | Login, token store and refresh |
| `src/codex.ts` | Requests to the Codex backend and event-stream parsing |
| `src/web.ts` | Web search |
| `src/image.ts` | Image generation and editing |
| `src/session.ts` | Image sessions |

## Pull requests

Open pull requests against `main`. CI runs `bun run check` on Node 22 and 24.

Use Conventional Commits. For a squash-merged pull request, the title is the
commit that counts.

## Releases

Merging never publishes anything. Changes collect on `main` until a maintainer
runs the [Release](.github/workflows/release.yml) workflow, from the Actions
tab or with:

```sh
gh workflow run release.yml --ref main -f dry-run=true   # report the version and notes only
gh workflow run release.yml --ref main                   # release
```

One run releases everything since the previous tag. It runs the checks, then
semantic-release picks the version from the commits, tags it, publishes to npm
and writes the GitHub release.

- When no commit calls for a version, the run says so and ends.
- A run from a branch other than `main` is skipped.
- Nothing is committed back: tags and npm are the release record.
- npm can take a few minutes to serve a new version after the run succeeds.

| Commit | Release |
| --- | --- |
| `fix: ...`, `perf: ...` | Patch |
| `feat: ...` | Minor |
| `BREAKING CHANGE: ...` footer | Major |
| `docs`, `chore`, `refactor`, `test`, `ci` | None on their own |

### Repository configuration

Publishing uses npm trusted publishing, so the repository holds no npm token.

- The trusted publisher on npmjs.com names the workflow file `release.yml` and
  the environment `npm`.
- The GitHub environment `npm` allows deployments from `main` only.
