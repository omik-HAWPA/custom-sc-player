import test from "node:test";
import assert from "node:assert/strict";
import { catalogEmbed, catalogQuery, linkItem, searchUrl, selectedCatalogs, spotifyTrackId } from "./catalog.ts";
import { appleTracks, youtubeTracks } from "./catalogTracks.ts";

test("the selected catalog never falls back to another source", () => {
  for (const id of ["apple", "soundcloud", "spotify", "youtube"] as const) {
    assert.deepEqual(selectedCatalogs(id), [id]);
  }
  assert.deepEqual(selectedCatalogs("all"), ["soundcloud", "youtube", "spotify", "apple"]);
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
  const url = new URL(searchUrl("spotify", "песня a/b + 1?"));
  assert.equal(url.origin, "https://open.spotify.com");
  assert.equal(decodeURIComponent(url.pathname.split("/")[2]!), "песня a/b + 1?");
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
