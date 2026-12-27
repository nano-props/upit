# upit-cli

Check and update global npm, pnpm, and Bun packages.

## Install

Requires Bun 1.5+ and `~/.local/bin` on your `PATH`.

```sh
git clone https://github.com/nano-props/upit-cli.git
cd upit-cli
bun install --frozen-lockfile
bun run build
bun run link:local
```

The last step links `~/.local/bin/upit` to this project's `dist/upit`, replacing any existing file or symlink.

## Usage

Run `upit` to choose updates. Minor and patch updates are selected by default.

`↑`/`↓` move · `Space` toggle · `a` toggle all · `Enter` update · `r` refresh · `e` next error · `q` quit

```sh
upit list                     # List global packages
upit check                    # Check for updates
upit update --safe --dry-run  # Preview minor and patch updates
upit update prettier -m bun   # Update Prettier with Bun
upit update --all             # Include major updates
upit --help                   # Show all options
```

Use `-y` to skip the confirmation prompt.
If a requested package is missing, upit installs nothing. If an install fails, upit finishes the batch and exits with a nonzero status.
