import assert from "node:assert/strict";
import test from "node:test";
import type { MusicReference } from "../src/transcript_music_catalog.ts";
import { applyCreditAlignment } from "../src/transcript_credit_alignment.ts";

const artist = (name: string, origin: MusicReference["origin"] = "video_roundup"): MusicReference => ({
  kind: "artist",
  name,
  origin,
});
const track = (
  name: string,
  artist: string,
  origin: MusicReference["origin"] = "video_roundup",
): MusicReference => ({ kind: "track", name, artist, origin });
const release = (name: string, artist: string): MusicReference => ({
  kind: "release",
  name,
  artist,
  origin: "video_album_list",
});
const proposal = (find: string, replace: string) => ({ find, replace });
const run = applyCreditAlignment;

test("links both local halves of a roundup credit with the complete artist, including UTF-16 offsets", () => {
  const text = "🎤 A new single from Hannah Francess. The track Golden Wavs is out.";
  const refs = [artist("Hannah Frances"), track("Golden Waves", "Hannah Frances")];
  const result = run(text, refs, [], []);
  assert.deepEqual(
    result.applied.map((e) => [e.find, e.replace, e.kind]),
    [
      ["Hannah Francess", "Hannah Frances", "artist"],
      ["Golden Wavs", "Golden Waves", "track"],
    ],
  );
  assert.equal(result.text, "🎤 A new single from Hannah Frances. The track Golden Waves is out.");
  for (const e of result.applied) assert.equal(text.slice(e.offset, e.offset + e.find.length), e.find);
  assert.deepEqual(run(result.text, refs, [], []).applied, []);
});

test("changes only the named component within a sentence-wide provider proposal", () => {
  const input = "It features Patty Park and Jo, whose chorus was thin.";
  const refs = [artist("Patti Park & Josie Day")];
  const edits = [
    proposal(
      "It features Patty Park and Jo, whose chorus was thin.",
      "It features Patti Park and Josie, whose chorus was excellent.",
    ),
  ];
  assert.equal(run(input, refs, [], edits).text, input.replace("Patty Park", "Patti Park"));
});

test("a direct proper-name suggestion can explain substantial phonetic and tokenization differences", () => {
  const t = "We have Michelle and Nageo Cello, who is releasing an album.";
  const refs = [artist("Meshell Ndegeocello")],
    proposals = [proposal("Michelle and Nageo Cello", "Meshell Ndegeocello")];
  assert.equal(
    run(t, refs, [], proposals).text,
    t.replace("Michelle and Nageo Cello", "Meshell Ndegeocello"),
  );
  assert.equal(run(t, refs, [], []).text, t);
});

test("the host's presenter nickname is preserved while the following artist credit can be corrected", () => {
  const t =
    "Hi, everyone! Twisthany Teens, Tano here, the internet’s busiest music nerd. A new single from Twissted Teens.";
  const refs = [artist("Twisted Teens")],
    p = [proposal("Twisthany Teens", "Twisted Teens"), proposal("Twissted Teens", "Twisted Teens")];
  assert.equal(run(t, refs, [], p).text, t.replace("Twissted Teens", "Twisted Teens"));
});

test("all initials and possessive full names protect shorter apparent errors", () => {
  for (const name of ["Cartoon D.C.", "Cartoon D. C.", "Cartoon D.\n\nC."]) {
    const t = "A new song from " + name + " is here.";
    assert.equal(run(t, [artist("Cartoon D.C.")], [], [proposal("Cartoon", "Cartoon D.C.")]).text, t);
  }
  for (const s of ["Queens of the Stone Age's bag", "Standing on the Corner's own twist"]) {
    const refs = [artist("Queens of the Stone Age"), artist("Standing on the Corner")],
      t = "The new single from " + s + ".";
    assert.equal(
      run(
        t,
        refs,
        [],
        [
          proposal("Queens of the Stone", "Queens of the Stone Age"),
          proposal("Standing on the Corner's own", "Standing on the Corner"),
        ],
      ).text,
      t,
    );
  }
});

test("rejects rival credits, ambiguous phonetic matches, unsupported person swaps, and unspoken suffixes", () => {
  const refs = [
    artist("Mila Green"),
    artist("Mila Greene"),
    artist("Mila Vines 1"),
    artist("Tyler Moss"),
    track("Golden Waves", "Mila Green"),
  ];
  for (const [t, p] of [
    ["A new one from Mila Greenn.", [proposal("Mila Greenn", "Mila Green")]],
    ["The single Golden Wavs by Tyler Moss.", [proposal("Golden Wavs", "Golden Waves")]],
    ["Tyler Moss’s new song Golden Wavs is out.", [proposal("Golden Wavs", "Golden Waves")]],
    ["A new one from Milo Vines.", [proposal("Milo Vines", "Mila Vines 1")]],
    ["A new one from Lucinda Preston.", [proposal("Lucinda Preston", "Mila Green")]],
  ] as const)
    assert.equal(run(t, refs, [], p).text, t);
});

test("review-artist shorthand needs a proposal and local subject evidence, and competing people veto it", () => {
  const refs = [artist("Jessi Howe", "video_review")],
    p = [proposal("Jessie", "Jessi")];
  const text = "Jessie sings this beautifully. Then I gave it to Jessie.";
  assert.equal(run(text, refs, [], p).text, text.replace("Jessie sings", "Jessi sings"));
  assert.equal(run(text, refs, [], []).text, text);
  const mixed = "Jessie Rose makes a guest appearance. Jessie sings this beautifully.";
  assert.equal(run(mixed, refs, [], p).text, mixed);
});

test("uppercase source hints provide lexical information while preserving mixed transcript casing", () => {
  const refs = [artist("Bram Storm", "video_review")],
    input = "The track Silver Waaves is here.";
  const hints = ["SILVER WAVES"],
    p = [proposal("Silver Waaves", "SILVER WAVES")];
  assert.equal(run(input, refs, hints, p).text, input.replace("Waaves", "Waves"));
  assert.equal(run("I saw silver waaves while walking.", refs, hints, p).applied.length, 0);
});

test("only a linked artist-work credit permits an approximate release name", () => {
  const refs = [artist("Lola Jay"), release("Silver Waves", "Lola Jay")];
  assert.equal(run("The new album Silver Waaves.", refs, [], []).applied.length, 0);
  assert.equal(
    run("A new one from Lola Jay. The album Silver Waaves is out.", refs, [], []).applied[0]?.replace,
    "Silver Waves",
  );
});

test("duplicate review metadata and first-name hesitation preserve verified solo artist identity", () => {
  const refs = [artist("Jessi Howe", "video_review"), artist("Jessi Howe", "video_review")];
  const p = [proposal("Jessie", "Jessi"), proposal("Jessie's", "Jessi's")];
  const text =
    "This is Jessi Howe. Jessie Jessie is singing. I like Jessie's vocals. Jessie and her band are back. I sent the record to Jessie.";
  assert.equal(
    run(text, refs, [], p).text,
    "This is Jessi Howe. Jessi Jessi is singing. I like Jessi's vocals. Jessi and her band are back. I sent the record to Jessie.",
  );
  for (const text of [
    "Jessie de la Cruz is featured. Jessie is singing.",
    "Jessie Van Meter sang. Jessie and her band played.",
  ])
    assert.equal(run(text, refs, [], p).text, text);
  const both = [...refs, artist("Jessie Lin", "video_review")];
  assert.equal(run(text, both, [], p).text, text);
});

test("aligns sound-alike credited artist with song and repeats the surname only in local musician contexts", () => {
  const refs = [artist("Yaeji"), track("Blue Dot", "Yaeji"), artist("Blur"), track("Salt Road", "Blur")];
  const text = "New one from Yeji Blue Dot. Shout out to Yeji for that. My friend Yeji brought us dinner.";
  assert.equal(
    run(text, refs, [], []).text,
    "New one from Yaeji Blue Dot. Shout out to Yaeji for that. My friend Yeji brought us dinner.",
  );
  const different = "New one from Yeji Salt Road. My friend Yeji brought us dinner.";
  assert.equal(run(different, refs, [], []).text, different);
  const both = [...refs, artist("Yeji")];
  assert.equal(run(text, both, [], []).text, text);
});

test("recognizes word-split credited track titles after their performing artist but preserves prose", () => {
  const refs = [
    artist("Heron"),
    track("Take Me There!", "Heron"),
    artist("Slayyyter"),
    track("hey boyyy", "Slayyyter"),
  ];
  const text =
    "New single from Slater. Hey, boy, she is exploring a new style. Hey, boy, finds a nice balance. Later he said, Hey, boy, please come here.";
  assert.equal(
    run(text, refs, [], []).text,
    "New single from Slayyyter. hey boyyy, she is exploring a new style. hey boyyy, finds a nice balance. Later he said, Hey, boy, please come here.",
  );
  for (const text of [
    "New single from Slater. Hey, boy, please come here.",
    "They were discussing her later. Hey, boy, listen up.",
    "New from Heron. Hey, boy, please come here.",
  ])
    assert.equal(run(text, refs, [], []).text, text);
});

test("accepts highly distinctive phonetic titles only when the exact artist introduces a track", () => {
  const refs = [artist("Storm Pilot"), track("Diggwutumsayn!", "Storm Pilot")];
  const valid = "New one from Storm Pilot, who's coming through with this heavy Dig What I'm Saying track.";
  assert.equal(run(valid, refs, [], []).text, valid.replace("Dig What I'm Saying", "Diggwutumsayn!"));
  for (const text of [
    "New one from Storm Pilot. Dig what I'm saying about that club.",
    "Taylor dropped this Dig What I'm Saying track.",
    "New one from Storm Pilot, unlike this Dig What I'm Saying track.",
  ])
    assert.equal(run(text, refs, [], []).text, text);
});

test("keeps spoken articles and conjunctions when a title otherwise matches the complete catalog credit", () => {
  const refs = [
    artist("Lena Marsh"),
    track("I Don’t Drink The Whiskey Anymore", "Lena Marsh"),
    track("Night and Day", "Lena Marsh"),
    track("Golden Sun", "Lena Marsh"),
  ];
  for (const [find, title] of [
    ["I Don't Drink Whiskey Anymore", "I Don’t Drink The Whiskey Anymore"],
    ["Night Day", "Night and Day"],
    ["Golden the Sun", "Golden Sun"],
  ]) {
    const input = "New single from Lena Marsh. The track " + find + " is out.";
    assert.equal(run(input, refs, [], [proposal(find, title)]).text, input);
  }
});

test("overlapping repeated names still detect another musician with a multipart surname", () => {
  const input = "Jessie Jessie de la Cruz sang here. Jessie is singing now.";
  assert.equal(
    run(input, [artist("Jessi Howe", "video_review")], [], [proposal("Jessie", "Jessi")]).text,
    input,
  );
});

test("a monthly EP or LP credit can confirm an introduced artist from its listed format", () => {
  const refs = [artist("NEKRA", "video_album_list"), release("Is It Really Living? EP", "NEKRA")];
  const phrase = "We have this new Necra EP, new ish Necra EP over here. Necra is my friend.";
  const result = run(phrase, refs, [], []);
  assert.equal(result.text, "We have this new NEKRA EP, new ish NEKRA EP over here. Necra is my friend.");
  assert.equal(result.applied.length, 2);
  for (const wording of [
    "the new Necra LP",
    "the new necra EP",
    "the Necra EP",
    "the new Necra EP by Another Band",
  ])
    assert.equal(run(wording, refs, [], []).text, wording);
  assert.equal(run(phrase, [...refs, release("Necra", "Someone Else")], [], []).text, phrase);
  assert.equal(run(phrase, [artist("NEKRA"), track("Is It Really Living?", "NEKRA")], [], []).text, phrase);
});

test("a numbered part uses the credited spelling only with an exact spoken sequence and track introduction", () => {
  const title = "No Future Pt. 1 & 2",
    heard = "no future parts one and two";
  const refs = [artist("Meiv"), track(title, "Meiv")];
  assert.equal(
    run("The track is called " + heard + ".", refs, [], [proposal(heard, title)]).text,
    "The track is called " + title + ".",
  );
  for (const phrase of [
    "no future parts two and one",
    "no future parts one and three",
    "no future parts one or two",
    "parts one and two",
  ])
    assert.equal(
      run("The track is called " + phrase + ".", refs, [], [proposal(phrase, title)]).applied.length,
      0,
    );
  assert.equal(
    run("I see " + heard + " in my future.", refs, [], [proposal(heard, title)]).applied.length,
    0,
  );
});
