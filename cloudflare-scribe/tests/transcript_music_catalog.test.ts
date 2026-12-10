import test from "node:test";
import assert from "node:assert/strict";
import { applyPairedCatalogAbbreviations, matchingCatalogRelease, releaseReferences, reviewTrackHints, metadataReferences, type MusicReference } from "../src/transcript_music_catalog.ts";
test("catalog search results must identify the credited artist AND the release", () => {
  const item = (id: string, title: string, name: string) => ({id:"edition", title,"artist-credit":[{name,artist:{id,name}}]});
  const right = item("artist1","A Record","A Band");
  assert.equal(matchingCatalogRelease([item("different","A Record","Wrong Band"),right],"A Band","A Record"),right);
  assert.equal(matchingCatalogRelease([right,item("other","A Record","A Band")],"A Band","A Record"),undefined);
  assert.equal(matchingCatalogRelease([right],"A Band","Different Record"),undefined);
});
test("review hints remain distinct from canonical release tracks and roundup guest credits", () => {
  assert.deepEqual(reviewTrackHints("FAV TRACKS: ONE, TWO\nLEAST FAV TRACK: THREE\nanything else"),["ONE","TWO","THREE"]);
  const refs = metadataReferences("Video",undefined,undefined,[{artist:"Lead",track:"A Single ft. A Guest"}]);
  assert.ok(refs.some(e=>e.kind === "track" && e.name === "A Single" && e.artist === "Lead"));
  assert.ok(refs.some(e=>e.kind === "artist" && e.name === "A Guest"));
  const release = {title:"An Album",media:[{tracks:[{title:"A Song",recording:{"artist-credit":[{name:"A Guest"}]}}]}]};
  assert.deepEqual(releaseReferences(release,"The Lead").map(x=>[x.kind,x.name]),[["release","An Album"],["track","A Song"],["artist","A Guest"]]);
});
test("two explicitly named projects must independently match two abbreviations by the reviewed artist", () => {
  const artist = "Armand Hammer";
  const refs: MusicReference[] = ["BLK LBL","WHT LBL"].map(name=>({kind:"release",name,artist,origin:"musicbrainz_catalog"}));
  const raw = "I like their Black Label and White Label kind of bootleg projects.";
  assert.equal(applyPairedCatalogAbbreviations(raw,artist,refs).text,"I like their BLK LBL and WHT LBL kind of bootleg projects.");
  for (const [text,credit,entries] of [[raw,"Another Artist",refs],[raw,artist,refs.slice(1)],["I like their Black Label and White Label bottles.",artist,refs]] as const)
    assert.equal(applyPairedCatalogAbbreviations(text,credit,entries).text,text);
});
