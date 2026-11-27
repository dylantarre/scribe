import test from "node:test";
import assert from "node:assert/strict";
import { applyCatalogPatchProposals } from "../src/transcript_catalog_patches.ts";

const release = (name: string, artist = "Steve Lacy") => ({kind:"release" as const, name, artist, origin:"musicbrainz_catalog" as const});
const artist = (name: string) => ({kind:"artist" as const, name, origin:"video_roundup" as const});
const run = (text: string, find: string, replace: string, refs: ReturnType<typeof release | typeof artist>[]) =>
  applyCatalogPatchProposals(text, [{find, replace, occurrences:"first"}], refs).text;

test("a model spelling needs an independent catalog entry and an identifiable occurrence", () => {
  const raw = "His last record, Gemini Writes. The editor writes down the name.";
  assert.equal(run(raw, "Gemini Writes", "Gemini Rights", [release("Gemini Rights")]), raw.replace("Gemini Writes", "Gemini Rights"));
  assert.equal(run(raw, "Gemini Writes", "Gemini Rights", []), raw);
  assert.equal(run("They mentioned Gemini Writes by Someone Else.", "Gemini Writes", "Gemini Rights", [release("Gemini Rights")]), "They mentioned Gemini Writes by Someone Else.");
  assert.equal(run(raw, "Gemini Writes", "Gemini Rights", [release("Gemini Rights"), release("Gemini Rights","Another Artist")]), raw);
});

test("a first-occurrence proposal respects scope, existing suffixes and spoken word boundaries", () => {
  assert.equal(run("From Bass Victim. What Bass Victim are doing.", "Bass Victim", "Bassvictim", [artist("Bassvictim")]), "From Bassvictim. What Bass Victim are doing.");
  assert.equal(run("The album Oh Yeah. Here we go.", "Oh Yeah", "Oh yeah?", [release("Oh yeah?")]), "The album Oh yeah? Here we go.");
  assert.equal(run("The album Oh Yeah? Here we go.", "Oh Yeah", "Oh yeah?", [release("Oh yeah?")]), "The album Oh yeah? Here we go.");
  assert.equal(run("The album Master Slave.", "Master Slave", "Master and Slave", [release("Master and Slave")]), "The album Master Slave.");
  assert.equal(run("The album where the Goth Girl's at?", "where the Goth Girl's at","Where the Goth Girls At?",[release("Where the Goth Girls At?")]), "The album where the Goth Girl's at?");
});
