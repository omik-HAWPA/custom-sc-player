import test from "node:test";
import assert from "node:assert/strict";
import { catalogOrder, catalogFallback, catalogItem, catalogEmbed, catalogQuery, linkItem, selectedCatalogs, spotifyTrackId } from "./catalog.ts";
import { appleTracks, youtubeTracks } from "./catalogTracks.ts";

test("only query the selected catalogs initially", () => {
  for (const id of ["apple", "soundcloud", "spotify", "youtube"] as const) {
    assert.deepEqual(selectedCatalogs(id), [id]);
  }
  assert.deepEqual(selectedCatalogs("all"), ["soundcloud", "youtube", "spotify", "apple"]);
});

test("show one labelled fallback list only after failure, never for a link or an empty result", () => {
  for (const id of ["apple","spotify","youtube"] as const) {
    for (const state of ["limited","unavailable"] as const)
      assert.equal(catalogFallback(id,"track",{state,items:[]}),true);
    assert.equal(catalogFallback(id,"track",undefined,true),true);
    assert.equal(catalogFallback(id,"track"),false);
    assert.equal(catalogFallback(id,"track",{state:"ok",items:[]}),false);
    assert.equal(catalogFallback(id,"spotify:track:abc",undefined,true),false);
  }
  assert.equal(catalogFallback("all","track",undefined,true),false);
  assert.equal(catalogFallback("soundcloud","track",undefined,true),false);
});

test("sharing URLs and private links are not forwarded to other catalogs", () => {
  for (const q of [
    "https://soundcloud.com/test/track/s-private",
    "on.soundcloud.com/x",
    "spotify:track:abc",
    "file:///C:/test",
    "x",
    "q".repeat(257),
  ])
    assert.equal(catalogQuery(q), "");
  assert.equal(catalogQuery("  Трек №2 "), "Трек №2");
});

test("Spotify track selection accepts only track pages and drops share parameters", () => {
  const id = "a".repeat(22);
  for (const path of ["https://open.spotify.com/intl-de/track/" + id + "?si=1", "spotify:track:" + id])
    assert.equal(linkItem(path)?.ref, "spotify:" + id);
  for (const url of ["https://example.com/track/", "https://open.spotify.com/album/", "https://open.spotify.com.invalid/track/"])
    assert.equal(spotifyTrackId(url + id), null);
  assert.equal(linkItem("https://music.youtube.com/watch?v=0123456789A&list=x")?.ref, "youtube:0123456789A");
  assert.equal(linkItem("https://youtube.com.invalid/watch?v=0123456789A"), null);
});

test("Apple Music metadata ignores samples, unexpected hosts and duplicate entries", () => {
  const row = {
    trackName: "Example",
    artistName: "A",
    trackTimeMillis: 120000,
    trackViewUrl: "https://music.apple.com/us/album/demo/123?i=567",
    previewUrl: "unused",
  };
  assert.deepEqual(appleTracks({ results: [row, row, { ...row, trackViewUrl: "https://music.apple.com.invalid/example" }, null] }), [
    { title: "Example", artist: "A", durationMs: 120000, url: row.trackViewUrl },
  ]);
});

test("YouTube Music rows distinguish playable titles from album links and extract artists", () => {
  const column = (runs: unknown[]) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs } } });
  const row = (navigationEndpoint: unknown) => ({
    musicResponsiveListItemRenderer: {
      flexColumns: [
        column([{ text: "Example", navigationEndpoint }]),
        column([{ text: "Песня" }, { text: "Artist", navigationEndpoint: { browseEndpoint: { browseId: "UCabc" } } }, { text: "3:07" }]),
      ],
    },
  });
  const song = row({ watchEndpoint: { videoId: "0123456789A" } });
  assert.deepEqual(youtubeTracks({ contents: [row({ browseEndpoint: {} }), song, song, null] }), [
    { title: "Example", artist: "Artist", durationMs: 187000, url: "https://music.youtube.com/watch?v=0123456789A" },
  ]);
});

test("embeds are pinned to an approved host, track and protocol", () => {
  assert.equal(
    catalogEmbed("https://music.youtube.com/watch?v=fixture0001&list=bad")?.url,
    "https://www.youtube.com/embed/fixture0001?autoplay=1&playsinline=1",
  );
  assert.equal(
    catalogEmbed("https://music.apple.com/us/album/demo/123?i=1234&tracking=discard")?.url,
    "https://embed.music.apple.com/us/album/demo/123?i=1234",
  );
  assert.equal(catalogEmbed("spotify:track:" + "a".repeat(22))?.url, "https://open.spotify.com/embed/track/" + "a".repeat(22));
  for (const link of [
    "https://music.apple.com/us/album/demo/123",
    "http://music.apple.com/us/song/test/123",
    "https://music.apple.com.attacker.invalid/us/song/demo/123",
    "https://open.spotify.com.evil.invalid/track/" + "a".repeat(22),
    "javascript:alert(1)",
  ])
    assert.equal(catalogEmbed(link), null);
});

test("catalog playback uses search metadata before resolving a pasted link",()=>{
  const base={title:"",artist:"",durationMs:null};
  const track={title:"Glass",artist:"Studio",durationMs:92000};
  const url="https://music.apple.com/gb/album/example/123?i=456";
  assert.deepEqual(catalogItem({...track,url}),track);
  assert.deepEqual(catalogItem({...base,url}),{...base,ref:"apple:gb456"});
  assert.deepEqual(catalogItem({...base,url:"https://music.apple.com/us/song/123/"}),{...base,ref:"apple:us123"});
  assert.deepEqual(catalogItem({...base,url:"https://music.youtube.com/watch?v=0123456789A"}),{...base,ref:"youtube:0123456789A"});
  assert.equal(catalogItem({...base,url:"https://music.apple.com.invalid/gb/album/test/123?i=456"}),null);
});
test("YouTube type labels are not treated as an artist during matching",()=>{
  const column = (runs: unknown[]) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs } } });
  const result=youtubeTracks({musicResponsiveListItemRenderer:{
    flexColumns:[column([{text:"Moon"}]),column([{text:"Композиция"},{text:" • "},{text:"Demo Artist"},{text:"2:30"}])],
    playlistItemData:{videoId:"0123456789A"}
  }});
  assert.equal(result[0]?.artist,"Demo Artist");
  assert.equal(result[0]?.durationMs,150000);
});

test("catalog order promotes only playable recording matches and preserves every other row", () => {
  const song = {title:"Pulse", artist:"Orbit", durationMs:124000, playability:"ok"};
  const remix = {...song,title:"Pulse (Remix)"};
  const cover = {...song,artist:"Another"};
  const long = {...song,durationMs:150000};
  const blocked = {...song,playability:"blocked"};
  const upload = {...song,title:"Orbit - Dawn",artist:"Label"};
  const tracks = [remix,cover,long,blocked,song,upload];
  const hit = {title:"PULSE",artist:"orbit",url:"",durationMs:125000};
  assert.deepEqual(catalogOrder(tracks,[{...hit,title:"Dawn"},hit,hit]), [upload,song,remix,cover,long,blocked]);
  assert.equal(catalogOrder(tracks,undefined),tracks);
  assert.equal(catalogOrder(tracks,[{...hit,artist:""}]),tracks);
  assert.equal(tracks[0],remix);
});
