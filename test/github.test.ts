import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGithubProvider } from "../src/data/github.ts";

const RAW = "https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/cn/assets/dyn/arts/characters";

// These tests pre-seed the cache directory, so they never touch the network.
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "github-provider-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const seed = (name: string, content: string | object) =>
  Bun.write(join(dir, name), typeof content === "string" ? content : JSON.stringify(content));

const table = {
  char_001_test: {
    name: "测试",
    appellation: "Тест",
    rarity: "TIER_5",
    profession: "SNIPER",
    isNotObtainable: false,
    itemObtainApproach: "招募寻访",
  },
};

test("getOperators parses the cached table and takes nameEn from the EN names", async () => {
  await seed("character_table.json", table);
  await seed("character_names_en.json", { char_001_test: "Test" });
  const operators = await createGithubProvider({ cacheDir: dir }).getOperators();
  expect(operators.char_001_test).toMatchObject({ name: "测试", nameEn: "Test", rarity: 5, profession: "SNIPER", inHeadhunting: true });
});

test("nameEn falls back to appellation when the EN names can't be loaded, and isn't retried straight away", async () => {
  await seed("character_table.json", table);
  await seed("character_names_en.json", "{ not json");
  const provider = createGithubProvider({ cacheDir: dir });
  expect((await provider.getOperators()).char_001_test!.nameEn).toBe("Тест");

  await seed("character_names_en.json", { char_001_test: "Test" });
  expect((await provider.getOperators()).char_001_test!.nameEn).toBe("Тест");
});

test("a failed load is not remembered: fixing the cache makes the next call work", async () => {
  await seed("character_table.json", "{ not json");
  const provider = createGithubProvider({ cacheDir: dir });
  await expect(provider.getOperators()).rejects.toThrow();

  await seed("character_table.json", table);
  await seed("character_names_en.json", {});
  expect(Object.keys(await provider.getOperators())).toEqual(["char_001_test"]);
});

test("getPortrait picks the elite 2 file from the cached listing", async () => {
  await seed("charportraits.json", { tree: [{ path: "char_001_test_1.png" }, { path: "char_001_test_2.png" }] });
  await seed("portraits/char_001_test_2.png", "elite2");
  const bytes = await createGithubProvider({ cacheDir: dir }).getPortrait("char_001_test");
  expect(new TextDecoder().decode(bytes)).toBe("elite2");
});

test("a truncated portrait listing is an error", async () => {
  await seed("charportraits.json", { tree: [], truncated: true });
  await expect(createGithubProvider({ cacheDir: dir }).getPortrait("char_001_test")).rejects.toThrow("truncated");
});

test("tiers without a panel image return undefined without a request", async () => {
  expect(await createGithubProvider({ cacheDir: dir }).getPanelImage(6)).toBeUndefined();
});

test("getFullArt picks the file from the cached listing and reports the elite and size it found", async () => {
  await seed("art/char_001_test/listing.json", { tree: [{ path: "char_001_test_1.png" }, { path: "char_001_test_2.png" }] });
  await seed("art/char_001_test/char_001_test_2.png", "art2");
  const art = await createGithubProvider({ cacheDir: dir }).getFullArt("char_001_test", { elite: 2, size: "half" });
  expect(new TextDecoder().decode(art.image)).toBe("art2");
  expect([art.elite, art.size]).toEqual([2, "full"]);
  expect(art.url).toBe(`${RAW}/char_001_test/char_001_test_2.png`);
});

test("getFullArtUrl returns the link for the same file without downloading the image", async () => {
  await seed("art/char_001_test/listing.json", { tree: [{ path: "char_001_test_1.png" }, { path: "char_001_test_2.png" }] });
  const art = await createGithubProvider({ cacheDir: dir }).getFullArtUrl("char_001_test", { elite: 1, size: "full" });
  expect(art.url).toBe(`${RAW}/char_001_test/char_001_test_1.png`);
  expect([art.elite, art.size]).toEqual([1, "full"]);
});

test("a truncated art listing is an error", async () => {
  await seed("art/char_001_test/listing.json", { tree: [], truncated: true });
  await expect(createGithubProvider({ cacheDir: dir }).getFullArt("char_001_test", { elite: 2, size: "full" })).rejects.toThrow("truncated");
});

const voiceRow = (wordKey: string, voiceId: string, title: string, text: string) => ({ wordKey, voiceId, place: "GACHA", title, text });
const seedVoice = async () => {
  await seed("voice_lines_cn.json", [voiceRow("char_001_test", "CN_011", "干员报到", "博士"), voiceRow("char_002_other", "CN_011", "干员报到", "别人")]);
  await seed("voice_lines_en.json", [voiceRow("char_001_test", "CN_011", "Onboard", "Doctor")]);
};
const AUDIO = "https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/voice/assets/dyn/audio/sound_beta_2";
const want = { lang: "jp", textLang: "en", place: ["GACHA"] } as const;

test("getVoiceLines returns the operator's line with English text and the Japanese mp3 link", async () => {
  await seedVoice();
  await seed("voice/jp/char_001_test/listing.json", { tree: [{ path: "cn_011.mp3" }] });
  const lines = await createGithubProvider({ cacheDir: dir }).getVoiceLines("char_001_test", want);
  expect(lines).toEqual([
    { id: "CN_011", place: "GACHA", title: "Onboard", text: "Doctor", lang: "jp", textLang: "en", url: `${AUDIO}/voice/char_001_test/cn_011.mp3` },
  ]);
});

test("getVoiceLines falls back to Chinese text and to another voice language, and reports both", async () => {
  await seedVoice();
  await seed("voice_lines_en.json", []);
  await seed("voice/jp/char_001_test/listing.json", { tree: [] });
  await seed("voice/cn/char_001_test/listing.json", { tree: [{ path: "cn_011.mp3" }] });
  const [line] = await createGithubProvider({ cacheDir: dir }).getVoiceLines("char_001_test", want);
  expect([line!.text, line!.textLang, line!.lang]).toEqual(["博士", "cn", "cn"]);
  expect(line!.url).toBe(`${AUDIO}/voice_cn/char_001_test/cn_011.mp3`);
});

test("getVoiceLines leaves out lines with no audio, and other places and operators", async () => {
  await seedVoice();
  for (const lang of ["jp", "cn", "en", "kr"]) await seed(`voice/${lang}/char_001_test/listing.json`, { tree: [] });
  const provider = createGithubProvider({ cacheDir: dir });
  expect(await provider.getVoiceLines("char_001_test", want)).toEqual([]);
  expect(await provider.getVoiceLines("char_001_test", { ...want, place: [] })).toEqual([]);
});

test("a voice folder that doesn't exist counts as no audio, and is remembered", async () => {
  await seedVoice();
  await seed("voice/cn/char_001_test/listing.json", { tree: [{ path: "cn_011.mp3" }] });
  const realFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => (requests++, new Response("{}", { status: 404, statusText: "Not Found" }))) as unknown as typeof fetch;
  try {
    const provider = createGithubProvider({ cacheDir: dir });
    expect((await provider.getVoiceLines("char_001_test", want))[0]!.lang).toBe("cn");
    expect((await provider.getVoiceLines("char_001_test", want))[0]!.lang).toBe("cn");
    expect(requests).toBe(1); // the jp listing, asked once
  } finally {
    globalThis.fetch = realFetch;
  }
});
