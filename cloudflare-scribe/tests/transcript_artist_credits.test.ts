import assert from "node:assert/strict";
import test from "node:test";
import { editorVerifiedArtistPatches, roundupTrackCredits } from "../src/transcript_artist_credits.ts";

const roundup = {
  channelId: "UCt7fwAhXDy3oNFTAzF2o8Pw",
  title: "2hollis, Quadeca, Corey Feldman, Fiona Apple | Weekly Track Roundup: 7/26/26",
  description: [
    "Sponsor - Offer", "https://example.com/sponsor", "!!!BEST TRACKS THIS WEEK!!!",
    "Protomartyr - Sounds We Cannot Hear", "https://example.com/protomartyr",
    "…meh...", "Gilla Band – Placeholder", "https://example.com/gilla",
    "Another artist - Missing link", "!!!WORST TRACKS THIS WEEK!!!",
    "2hollis - Hurt", "https://example.com/2hollis",
    "==========", "Footer - Discount", "https://example.com/footer",
  ].join("\n"),
};

test("uses linked artist–track listings from The Needle Drop's roundup description", () => {
  assert.deepEqual(roundupTrackCredits(roundup), [
    { artist: "Protomartyr", track: "Sounds We Cannot Hear" },
    { artist: "Gilla Band", track: "Placeholder" },
    { artist: "2hollis", track: "Hurt" },
  ]);
  assert.deepEqual(roundupTrackCredits({ ...roundup, title: "An artist - A release ALBUM REVIEW" }), []);
  assert.deepEqual(roundupTrackCredits({ ...roundup, channelId: "different", channelTitle: "theneedledrop" }), []);
  assert.deepEqual(roundupTrackCredits({ ...roundup, description: "Artist - Track\nhttps://example.com/" }), []);
});

test("proposes only complete earlier writer corrections for independently credited artists", () => {
  const text = "Proto Martyr, proto martyr's, Gilliband and Nina Jirachi. Charlie, Slater, proto martyrdom, éproto martyr and proto martyrß.";
  const patches = editorVerifiedArtistPatches(text, ["Protomartyr", "Gilla Band", "Charli xcx", "Slayyyter"]);
  assert.deepEqual(patches.map(({ find, replace }) => [find, replace]), [
    ["Proto Martyr", "Protomartyr"], ["proto martyr", "Protomartyr"], ["Gilliband", "Gilla Band"],
  ]);
  assert.deepEqual(editorVerifiedArtistPatches("proto martyrdom, éproto martyr, proto martyrß", ["Protomartyr"]), []);
  assert.deepEqual(editorVerifiedArtistPatches("Proto Martyr and Nina Jirachi", ["A song about Protomartyr", "Nina"]), []);
});
