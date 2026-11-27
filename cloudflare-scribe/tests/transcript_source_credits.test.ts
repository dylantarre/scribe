import assert from "node:assert/strict";
import test from "node:test";
import {
  monthlyAlbumCredits,
  pastReviewReferences,
  linkedListReviewReferences,
  unseparatedReviewIds,
  artistAlbumLink,
  creditedAlbumTracks,
  fetchCreditedAlbumTracks,
  previousArtistReviews,
} from "../src/transcript_source_credits.ts";
const ch = "UCt7fwAhXDy3oNFTAzF2o8Pw",
  url = "https://band.bandcamp.com/album/an-album",
  title = "GREAT ALBUMS: October";
test("distinguishes the monthly album list, track reviews and commentary", () => {
  const description =
    "Artist - New Album\nListen: https://example.com/track\n\nArtist Demo\nReview: https://www.youtube.com/watch?v=123456789ab\n====\nExtra - Banner\nListen: https://example.com";
  assert.deepEqual(
    monthlyAlbumCredits(ch, title, description).map((r) => r.name),
    ["Artist", "New Album"],
  );
  assert.deepEqual(monthlyAlbumCredits("different", title, description), []);
  assert.deepEqual(unseparatedReviewIds(ch, title, description), ["123456789ab"]);
  const previous = [
    { title: "Artist - New Album", description: "FAV TRACKS: A, B" },
    { title: "Artist - Single TRACK REVIEW", description: "FAV TRACKS: A" },
    { title: "Artist - Old Album EP REVIEW" },
    { title: "Artist 2 - Another ALBUM REVIEW" },
  ];
  assert.deepEqual(
    pastReviewReferences(previous, "Artist").map((r) => r.name),
    ["New Album", "Old Album"],
  );
  assert.deepEqual(
    linkedListReviewReferences(previous.slice(0, 1)).map((r) => r.origin),
    ["video_album_list", "video_album_list"],
  );
});
test("only reads a metadata link to an identified release by the reviewed artist", async () => {
  assert.equal(artistAlbumLink("Listen: " + url + "?from=embed"), url);
  for (const u of [
    url.replace("bandcamp.com", "bandcamp.com.example.com"),
    "https://untrusted.example/album/x",
    url.replace("https://", "https://user@"),
    url + "/comments",
  ])
    assert.equal(artistAlbumLink("Listen: " + u), undefined);
  const record = (r: unknown) => '<script type="application/ld+json">' + JSON.stringify(r) + "</script>";
  const album = {
    "@type": "MusicAlbum",
    "@id": url,
    name: "An Album",
    byArtist: { name: "Band" },
    track: {
      itemListElement: [
        {
          item: {
            "@type": "MusicRecording",
            "@id": "https://band.bandcamp.com/track/x",
            name: "First Track",
          },
        },
        {
          item: { "@type": "MusicRecording", "@id": "https://other.bandcamp.com/track/y", name: "Unrelated" },
        },
      ],
    },
  };
  assert.deepEqual(
    creditedAlbumTracks(record(album), url, "Band", "An Album").map((r) => r.name),
    ["First Track"],
  );
  assert.deepEqual(creditedAlbumTracks(record(album), url, "Different", "An Album"), []);
  assert.deepEqual(
    creditedAlbumTracks(record({ ...album, name: "Other Album" }), url, "Band", "An Album"),
    [],
  );
  assert.deepEqual(await fetchCreditedAlbumTracks("No album link", "Band", "An Album"), []);
});
test("the historical catalog query respects upload and discovery dates and treats wildcard characters literally", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.exec(
    "create table videos(title text,description text,channel_id text,published_at text,discovered_at text)",
  );
  const insert = db.prepare("insert into videos values (?,?,?,?,?)");
  for (const [t, p, d] of [
    ["One", "2026-01-01", "2026-01-10"],
    ["Newer", "2027-01-01", "2027-01-01"],
    ["Late discovery", "2026-01-01", "2027-01-01"],
  ])
    insert.run("A% B - " + t + " ALBUM REVIEW", "", ch, p, d);
  const wrapper = {
    prepare: (q: string) => ({
      bind: (...v: string[]) => ({ all: () => ({ results: db.prepare(q).all(...v) }) }),
    }),
  };
  assert.deepEqual(
    (await previousArtistReviews(wrapper as unknown as D1Database, ch, "A% B", "2026-07-01")).map(
      (r) => r.name,
    ),
    ["One"],
  );
  db.close();
});

test("keeps the independent artist-page attribution when MusicBrainz lists the same track", async () => {
  const { uniqueMusicReferences } = await import("../src/transcript_music_catalog.ts");
  const base = { kind: "track" as const, name: "A Song", artist: "A Band" };
  const mb = { ...base, origin: "musicbrainz_release" as const };
  const page = { ...base, origin: "artist_release_page" as const };
  assert.deepEqual(uniqueMusicReferences([mb, page, page]), [mb, page]);
});
