# upit

Review and update global npm, pnpm and Bun packages from one terminal.

## Build

Use Bun to build a standalone executable for your current platform. Keep the package managers you want to scan on your PATH.

```sh
git clone https://github.com/nano-props/upit.git
cd upit
bun install --frozen-lockfile
bun run build
./dist/upit
```

## Interactive use

Run `./dist/upit` in a terminal. Move with ↑/↓ or j/k, press Space to toggle a package, and press `a` to select or clear all. Enter installs the selected versions immediately. Press q or Esc to cancel.

Patch and minor updates start selected. Major updates require explicit selection. Review the changes before applying them, especially for 0.x packages.

## CLI

```sh
./dist/upit list                       # Include skipped packages
./dist/upit check                      # Show available updates
./dist/upit check -m npm,pnpm --json   # Full scan report and errors
./dist/upit update --safe --dry-run    # Preview minor and patch updates
./dist/upit update prettier -m bun     # Update a specific package
./dist/upit update --all               # Confirm before updating
./dist/upit update --all -y            # Include major updates without prompting
```

When piped, the default command is check. Non-interactive updates require -y. A name matches all selected managers unless restricted with -m.

upit queries each manager for its latest tag, then installs the reviewed versions one at a time. Global installs can run lifecycle scripts according to your manager settings. A failed lookup or install sets a nonzero exit status. Other packages can still succeed. There is no automatic rollback.

## Current scope

- Stable registry releases only. Skips npm, pnpm, Bun, Corepack, prereleases and detected links. Some custom sources may be indistinguishable from registry packages in the manager's listing.
- Bun discovery reads the global manifest and installed metadata using the directory reported by bun pm ls -g.
- Tested on Linux with Bun 1.5, npm 11 and pnpm 12.

## Development

```sh
bun run dev
bun run typecheck
bun test
bun run build
```
