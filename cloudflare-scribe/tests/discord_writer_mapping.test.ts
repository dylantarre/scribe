import assert from "node:assert/strict";
import test from "node:test";

import { configuredDiscordGhostWriterEmails, resolveDiscordGhostAuthor } from "../src/discord_writer_mapping.ts";

test("verified immutable IDs take precedence without replacing existing maps", () => {
  const env = {
    DISCORD_GHOST_AUTHOR_VERIFIED_MAP: JSON.stringify({ "verified-id": "verified@example.com" }),
    DISCORD_GHOST_AUTHOR_MAP_OVERRIDES: JSON.stringify({ "verified-id": "stale@example.com", "override-id": "override@example.com" }),
    DISCORD_GHOST_AUTHOR_MAP: JSON.stringify({ "base-id": "base@example.com" }),
    DISCORD_GHOST_AUTHOR_USERNAME_MAP: JSON.stringify({ writer: "username@example.com" }),
  };
  assert.equal(resolveDiscordGhostAuthor(env, "verified-id", "writer"), "verified@example.com");
  assert.equal(resolveDiscordGhostAuthor(env, "override-id"), "override@example.com");
  assert.equal(resolveDiscordGhostAuthor(env, "base-id"), "base@example.com");
  assert.equal(resolveDiscordGhostAuthor(env, "unknown", "WRITER"), "username@example.com");
});

test("a verified roster writer resolves by immutable ID without a username fallback", () => {
  const env = {
    DISCORD_GHOST_AUTHOR_VERIFIED_MAP: JSON.stringify({ "verified-writer-id": "writer@example.com" }),
  };

  assert.equal(resolveDiscordGhostAuthor(env, "verified-writer-id", "current-display-name"), "writer@example.com");
  assert.equal(resolveDiscordGhostAuthor(env, "different-id", "current-display-name"), undefined);
  assert.deepEqual([...configuredDiscordGhostWriterEmails(env)], ["writer@example.com"]);
});

test("suspended emails fail closed across verified, base, override, and username paths", () => {
  const env = {
    DISCORD_GHOST_AUTHOR_VERIFIED_MAP: JSON.stringify({ "verified-id": "suspended@example.com" }),
    DISCORD_GHOST_AUTHOR_MAP_OVERRIDES: JSON.stringify({ "override-id": "suspended@example.com" }),
    DISCORD_GHOST_AUTHOR_MAP: JSON.stringify({ "base-id": "suspended@example.com" }),
    DISCORD_GHOST_AUTHOR_USERNAME_MAP_OVERRIDES: JSON.stringify({ suspended_override: "suspended@example.com" }),
    DISCORD_GHOST_AUTHOR_USERNAME_MAP: JSON.stringify({ suspended: "suspended@example.com" }),
    DISCORD_GHOST_AUTHOR_DISABLED_EMAILS: JSON.stringify(["SUSPENDED@example.com"]),
  };
  assert.equal(resolveDiscordGhostAuthor(env, "verified-id"), undefined);
  assert.equal(resolveDiscordGhostAuthor(env, "override-id"), undefined);
  assert.equal(resolveDiscordGhostAuthor(env, "base-id"), undefined);
  assert.equal(resolveDiscordGhostAuthor(env, "unknown", ["suspended_override", "suspended"]), undefined);
  assert.deepEqual([...configuredDiscordGhostWriterEmails(env)], []);
});

test("configured writer inventory is additive, deduplicated, and excludes disabled writers", () => {
  const env = {
    DISCORD_GHOST_AUTHOR_VERIFIED_MAP: JSON.stringify({ "1": "New@example.com" }),
    DISCORD_GHOST_AUTHOR_MAP: JSON.stringify({ "2": "existing@example.com", "3": "disabled@example.com" }),
    DISCORD_GHOST_AUTHOR_USERNAME_MAP: JSON.stringify({ existing: "EXISTING@example.com" }),
    DISCORD_GHOST_AUTHOR_DISABLED_EMAILS: JSON.stringify(["disabled@example.com"]),
  };
  assert.deepEqual([...configuredDiscordGhostWriterEmails(env)].sort(), ["existing@example.com", "new@example.com"]);
});

test("malformed denylist or map configuration fails closed", () => {
  assert.equal(resolveDiscordGhostAuthor({
    DISCORD_GHOST_AUTHOR_VERIFIED_MAP: JSON.stringify({ "1": "writer@example.com" }),
    DISCORD_GHOST_AUTHOR_DISABLED_EMAILS: "not-json",
  }, "1"), undefined);
  assert.deepEqual([...configuredDiscordGhostWriterEmails({
    DISCORD_GHOST_AUTHOR_MAP: "not-json",
  })], []);
});
