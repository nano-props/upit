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

The last step links `~/.local/bin/upit-cli` to this project's `dist/upit-cli`, replacing any existing file or symlink.

## Usage

Run `upit-cli` to choose updates. Minor and patch updates are selected by default.

`↑`/`↓` move · `Space` toggle · `a` toggle all · `Enter` update · `r` refresh · `e` next error · `q` quit

```sh
upit-cli list                     # List global packages
upit-cli check                    # Check for updates
upit-cli update --safe --dry-run  # Preview minor and patch updates
upit-cli update prettier -m bun   # Update Prettier with Bun
upit-cli update --all             # Include major updates
upit-cli --help                   # Show all options
```

Use `-y` to skip the confirmation prompt.
If a requested package is missing, upit-cli installs nothing. If an install fails, upit-cli finishes the batch and exits with a nonzero status.
