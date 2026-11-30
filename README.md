# arknights-gacha-result-generator

Generates an image of an Arknights 10-pull headhunting result: 10 operator portraits with class icons. Also returns an operator's full-body art and voice lines.

![Sample 10-pull result (seed 6)](docs/sample.webp)

```
bun install
bun run cli -- --out out/pull.png   # add --seed N for a reproducible pull and image
bun run web                         # demo page at http://localhost:3000
bun test
```

Library use (from another Bun project, e.g. `bun add file:../arknights-gacha-result-generator`; that installs a *copy*, so re-run
`bun install` there after changing this repo, or use `bun link` for a live link):

```ts
import { generateTenPullImage, seededRng } from "arknights-gacha-result-generator";
const { image, pulls, finalPity } = await generateTenPullImage({ rng: seededRng(42) });
await Bun.write("pull.png", image);
const next = await generateTenPullImage({ startPity: finalPity }); // chain the next ten-pull
```

Options, all optional: `startPity` (whole number, 0 to 98), `guaranteeFiveStar` (default `false`; `true` forces the last pull to 5★ or better if none of the ten was,
as the game does for a banner's first ten pulls), `rng` (one source for the pull and the visuals; `seededRng(n)` with an integer `n`
reproduces an image), `format` (`"png"` or `"webp"`), `voiceLines` (default `false`, see below), `cacheDir`, `banner`, `provider` (your own `DataProvider`).
`"png"` is exact and about 1.5 MB; `"webp"` is lossy (quality 95) and about 0.4 MB.
Bad `startPity` or seeds throw a `RangeError`.
Returns `{ image, pulls, finalPity }`: the image bytes, the ten operators in pull order (`name`, `nameEn`, `rarity`, `profession`, `id`; `name` is Chinese,
`nameEn` is English: the English client's name, else the zh_CN `appellation`, else `name`), and the pity after the last pull (pass it as the next `startPity`).
With `voiceLines: true` the result also has `voiceLines`: one entry per 6★ pull, in pull order, as `getOperatorVoice` returns (below). It is left out otherwise.
If looking the lines up fails (GitHub down or rate limited), the whole call fails.

Full-body art of one operator (transparent background, 2072x2232 at elite 2):

```ts
import { getOperatorArt } from "arknights-gacha-result-generator";
const { image, url, operator, elite, size } = await getOperatorArt("char_002_amiya", { elite: 2, size: "half", format: "webp" });
await Bun.write("amiya.webp", image);
```

Options, all optional: `elite` (`2` is the default; `1` is the normal art), `size` (`"full"` default, or `"half"`, a smaller copy), `format` (`"png"` is the original
file, 0.6 to 5 MB; `"webp"` is lossy at quality 95 and about 4x smaller), `cacheDir`, `provider`. Operators without elite 2 art get elite 1, and art without a half-size copy
comes back full size (the elite is kept before the size); `elite` and `size` in the result say which you got. An unknown id throws.
The cache keeps the original PNG, so caching every operator takes about 1 GB. `url` is the GitHub link to that PNG.

To get only the link, without downloading the art, use `getOperatorArtUrl` (same options, except `format`; the link is always the original PNG):

```ts
const { url, operator, elite, size } = await getOperatorArtUrl("char_002_amiya", { elite: 2 });
```

Voice lines, as links to the mp3s (nothing is downloaded), for one or more operators:

```ts
import { getOperatorVoice } from "arknights-gacha-result-generator";
const results = await getOperatorVoice(["char_002_amiya", "char_003_kalts"], { lang: "jp", textLang: "en", place: "GACHA" });
// [{ operator, lines: [{ id: "CN_011", place: "GACHA", title: "Onboard", text: "I'm so glad you're back, Doctor…", lang: "jp", textLang: "en", url }] }, …]
```

Options, all optional: `lang` (voice: `"jp"` default, `"cn"` Mandarin, `"en"`, `"kr"`), `textLang` (`"en"` default, or `"cn"`), `place` (when the game plays the line, one or a list;
`"GACHA"` is the default and the only one so far: the line said when the operator is pulled), `cacheDir`, `provider`.
You get one result per id, in the order given (an id given twice comes back twice); an operator with no line gets `lines: []`. An unknown id throws.
Only lines available from the start are returned, not ones that need trust or a promotion. `lang` and `textLang` on each line say what you got: a line
with no audio in your language gets another one (the wanted language first, then jp, cn, en, kr), and a line with no English text comes back in Chinese.
The first call downloads two tables (about 24 MB) and caches the small part we use; after that only each operator's folder listing is fetched.

Things to know when calling it from another project:
- A custom `DataProvider` must return `nameEn` on every operator, and must implement `getFullArt` (which returns `url` too), `getFullArtUrl` and `getVoiceLines`.
- **Set `cacheDir` to an absolute path.** The default `./cache` is relative to wherever your process runs, so a different working directory
  means a new cache and a full re-download. The first pull downloads what it needs from GitHub; after that it is served from disk.
  The operator table and portrait listing refresh after 7 days (the old copy is used if GitHub can't be reached). Images are kept forever.
- The default provider is reused across calls with the same `cacheDir`, so calling in a loop is cheap. A render takes about 1.7 seconds.
- The package exports TypeScript source. Bun runs it as is; if you typecheck with `tsc`, set `allowImportingTsExtensions` (with `noEmit`)
  in your tsconfig.

See [docs/SLICES.md](docs/SLICES.md) for status, decisions and known issues.

## Layout

| Path | Role |
| --- | --- |
| `src/gacha/` | Pure algorithm |
| `src/data/` | `DataProvider` interface, GitHub provider with disk cache, banner pool |
| `src/render/` | sharp montage: layout, tier glows and panels, sparkles, background |
| `src/index.ts` | Public API |
| `src/cli.ts`, `web/` | Frontends over the public API |
| `scripts/` | Manual check against live data |
| `docs/SLICES.md` | Status, decisions, asset findings, known issues |
