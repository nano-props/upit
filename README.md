# upit

Check and update global npm, pnpm and Bun packages in one terminal.

## Quick start (Bun 1.5+ for AOT)

```sh
git clone https://github.com/nano-props/upit.git
cd upit
bun install --frozen-lockfile
bun run build
./dist/upit
```

The TUI groups global packages by manager and shows updates first in each group. Minor and patch updates are selected by default. Use ↑/↓ to move, Space to toggle, Enter to install, `r` to refresh, or `q` to quit. The TUI refreshes after each batch and stays open until you quit.

## CLI

```sh
./dist/upit list                     # List global packages
./dist/upit check                    # Check for updates
./dist/upit update --safe --dry-run  # Preview minor and patch updates
./dist/upit update prettier -m bun   # Update Prettier with Bun
./dist/upit update --all             # Include major updates after confirmation
./dist/upit --help                   # Show all options
```
