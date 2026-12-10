import { strict as assert } from "node:assert";
import test from "node:test";
import { rankedSourceLinks, parseRankedSongList, linkedRankedSongCredits } from "../src/transcript_ranked_sources.ts";

const url = "https://www.pastemagazine.com/music/best-songs/best-songs-of-the-year";
const desc = "Discussing this year's best songs.\nThe list: " + url;
const page = '<article><h1>The best songs of the year</h1>' +
  '<h2>3. A &amp; B: &#8220;Song Three&#8221; (2023)</h2>' +
  '<h2>2. Other Artist: “Song <i>Two</i>” (2022)</h2>' +
  '<h2>1. "One", by Solo Artist</h2></article>';

test("description links and ranked headings preserve credited pairs, source and rank", () => {
  assert.deepEqual(rankedSourceLinks(desc + "?utm_source=site\n====\nhttps://example.net"), [url]);
  const rows = parseRankedSongList(page, url);
  assert.deepEqual(rows.map(r => [r.rank,r.artist,r.name,r.sourceUrl]),
    [[3,"A & B","Song Three",url],[2,"Other Artist","Song Two",url],[1,"Solo Artist","One",url]]);
});
test("unrelated pages, ambiguous ranks, boilerplate and untrusted links do not supply music credits", () => {
  for (const description of [
    desc.replace("www.pastemagazine.com","www.pastemagazine.com.bad.invalid"),
    desc.replace("https://","https://user:pass@"), desc.replace("https://","http://"),
    "A video.\n====\n" + desc, "Subscribe: https://www.pastemagazine.com/subscribe",
  ]) assert.deepEqual(rankedSourceLinks(description),[]);
  for (const html of [page.replace("best songs","best albums"), page.replace("2. Other","3. Other"),
    page.replace("2. Other","9. Other"), '<h1>Best songs of the year</h1><script>' + page + '</script>'])
    assert.deepEqual(parseRankedSongList(html,url),[]);
});
test("a publisher fetch accepts a bounded HTML response and records a redirect as unavailable", async t => {
  const fetcher=t.mock.method(globalThis,"fetch",async (_url: string, opts: RequestInit) => {
    assert.equal(opts.redirect,"manual");
    return new Response(page,{headers:{"Content-Type":"text/html"}});
  });
  assert.equal((await linkedRankedSongCredits(desc))[0].refs.length,3);
  fetcher.mock.mockImplementation(async()=>new Response(null,{status:302,headers:{Location:"https://other.example/"}}));
  const [res]=await linkedRankedSongCredits(desc); assert.equal(res.status,"http_302");assert.equal(res.refs.length,0);
  assert.equal(fetcher.mock.callCount(),2);
});

test("fresh snapshots avoid a network lookup and only transient failures use an older verified list", async t => {
  const entries = [{rank:3,artist:"A",title:"Three"}, {rank:2,artist:"B",title:"Two"}, {rank:1,artist:"C",title:"One"}];
  const snapshot = {version:1,sourceUrl:url,capturedAt:new Date().toISOString(),entries};
  const store = {get: async () => ({size:500,json: async () => snapshot})} as unknown as R2Bucket;
  let status = 403;
  const upstream = t.mock.method(globalThis,"fetch",async () => new Response(null,{status}));
  const [fresh] = await linkedRankedSongCredits(desc,store);
  assert.equal(fresh.status,"verified_snapshot");
  assert.equal(upstream.mock.callCount(),0);
  snapshot.capturedAt = new Date(Date.now() - 25*3600_000).toISOString();
  assert.equal((await linkedRankedSongCredits(desc,store))[0].status,"verified_snapshot_after_http_403");
  status = 404;
  assert.equal((await linkedRankedSongCredits(desc,store))[0].refs.length,0);
  status = 403;
  snapshot.sourceUrl += "/wrong";
  assert.equal((await linkedRankedSongCredits(desc,store))[0].refs.length,0);
  snapshot.sourceUrl = url;
  snapshot.capturedAt = new Date(Date.now() - 31*86400_000).toISOString();
  assert.equal((await linkedRankedSongCredits(desc,store))[0].refs.length,0);
  snapshot.capturedAt = new Date().toISOString();
  snapshot.entries[1].rank = 3;
  assert.equal((await linkedRankedSongCredits(desc,store))[0].refs.length,0);
});
