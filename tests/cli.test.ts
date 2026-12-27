import { test, expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("dry-run filters major updates, skips linked packages and never installs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "upit-"));
  try {
    await Bun.write(
      join(dir, "npm"),
      `#!/bin/sh
case "$1" in
 list) echo '{"dependencies":{"abc":{"version":"1.0.0"},"xyz":{"version":"0.9.0"},"linked":{"version":"1.0.0","link":true}}}' ;;
 view) echo '"1.2.0"' ;;
 *) echo touched > "$MARKER"; exit 2 ;;
esac`,
    );
    const { chmodSync } = await import("node:fs");
    chmodSync(join(dir, "npm"), 0o755);
    const marker = join(dir, "marker");
    const run = (...args: string[]) =>
      Bun.spawnSync(
        [process.execPath, "src/index.tsx", "update", "-m", "npm", ...args],
        { env: { ...process.env, PATH: dir, MARKER: marker } },
      );
    const safe = run("--safe", "--dry-run");
    expect(safe.exitCode).toBe(0);
    expect(safe.stdout.toString()).toContain("npm install -g abc@1.2.0");
    expect(safe.stdout.toString()).not.toContain("xyz");
    const all = run("--all", "--dry-run");
    expect(all.stdout.toString()).toContain("xyz@1.2.0");
    expect(all.stdout.toString()).not.toContain("linked");
    expect(run("--all").exitCode).toBe(1);
    expect(await Bun.file(marker).exists()).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
