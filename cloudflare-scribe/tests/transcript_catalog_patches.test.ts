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

test("rejoins a verified one-word track split after a hyphen without crossing intervening speech", () => {
  const refs = [{kind:"track" as const, name:"Nightswim", artist:"Armand Hammer", origin:"musicbrainz_release" as const}];
  const patches = [{find:"Night-Swim",replace:"Nightswim",occurrences:"first" as const}];
  const heard = "Then with Night-\n\nSwim, I see these two.";
  const fixed = applyCatalogPatchProposals(heard,patches,refs);
  assert.equal(fixed.text,"Then with Nightswim, I see these two.");
  assert.equal(fixed.applied[0].find, "Night-\n\nSwim");
  for (const gap of ["- end.\n\n", "-\n\n\n", ".\n\n", "-\nHost: "]) {
    const text = "Then with Night" + gap + "Swim.";
    assert.equal(applyCatalogPatchProposals(text,patches,refs).text,text);
  }
  assert.equal(applyCatalogPatchProposals(heard,patches,[{...refs[0],origin:"video_roundup"}]).text,heard);
});

test("repeated first-mention requests for the reviewed artist need a local music cue at each additional occurrence", () => {
  const refs = [{kind:"artist" as const,name:"Armand Hammer",origin:"video_review" as const}];
  const patch = {find:"Arm & Hammer",replace:"Armand Hammer",occurrences:"first" as const};
  const text = "From Arm & Hammer. Arm & Hammer baking soda. Arm & Hammer's most playful album. The Arm & Hammer catalog.";
  assert.equal(applyCatalogPatchProposals(text,[patch,patch,patch],refs).text,
    "From Armand Hammer. Arm & Hammer baking soda. Armand Hammer's most playful album. The Armand Hammer catalog.");
  assert.equal(applyCatalogPatchProposals(text,[patch],refs).text,
    "From Armand Hammer. Arm & Hammer baking soda. Arm & Hammer's most playful album. The Arm & Hammer catalog.");
});
