import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { linkedRankedSongCredits, rankedSnapshot, rankedSnapshotKey, rankedSourceLinks } from "../src/transcript_ranked_sources.ts";

const [input, flag, ...extra] = process.argv.slice(2);
if (!input || extra.length || (flag && flag !== "--write")) {
  throw new Error("Usage: node --experimental-strip-types scripts/import-ranked-source.mjs <publisher-article-url> [--write]");
}
const description = "Ranked song list: " + input;
const [url] = rankedSourceLinks(description);
if (!url || new URL(input).pathname !== new URL(url).pathname) throw new Error("Expected one supported publisher article URL.");

const [source] = await linkedRankedSongCredits(description);
if (source.status !== "verified" || !source.capturedAt) throw new Error("Publisher verification returned " + source.status);
const key = await rankedSnapshotKey(url);
const snapshot = rankedSnapshot(url, source.refs, source.capturedAt);
if (flag === "--write") {
  const temp = await mkdtemp(join(tmpdir(), "scribe-ranked-source-"));
  const file = join(temp, "credits.json");
  try {
    await writeFile(file, JSON.stringify(snapshot), {mode: 0o600});
    const wrangler = fileURLToPath(new URL("../node_modules/.bin/wrangler", import.meta.url));
    execFileSync(wrangler, ["r2", "object", "put", "scribe-assets/" + key, "--remote", "--file", file, "--content-type", "application/json"], {
      cwd: fileURLToPath(new URL("../", import.meta.url)), stdio: "inherit",
    });
  } finally {
    await unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
    await rmdir(temp);
  }
}
console.log(JSON.stringify({url, entries: source.refs.length, key, capturedAt: source.capturedAt, written: flag === "--write"}));
