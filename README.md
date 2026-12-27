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

Updates appear first within each manager. Minor and patch updates are preselected.

↑/↓ move · Space toggle · `a` toggle all · Enter install · `r` refresh · `q` quit

## CLI

```sh
./dist/upit list                     # List global packages
./dist/upit check                    # Check for updates
./dist/upit update --safe --dry-run  # Preview minor and patch updates
./dist/upit update prettier -m bun   # Update Prettier with Bun
./dist/upit update --all             # Include major updates after confirmation
./dist/upit --help                   # Show all options
```
