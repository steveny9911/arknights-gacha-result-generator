import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGithubProvider } from "../src/data/github.ts";
import { voiceTableFile } from "../src/data/voice.ts";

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

const voiceRow = (wordKey: string, voiceId: string, title: string, text: string, unlock = "DIRECT", place = "GACHA") => ({ wordKey, voiceId, place, title, text, unlock });
const seedVoice = async () => {
  await seed(voiceTableFile("cn"), [voiceRow("char_001_test", "CN_011", "干员报到", "博士"), voiceRow("char_002_other", "CN_011", "干员报到", "别人")]);
  await seed(voiceTableFile("en"), [voiceRow("char_001_test", "CN_011", "Onboard", "Doctor")]);
};
const AUDIO = "https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/voice/assets/dyn/audio/sound_beta_2";
const want = { lang: "jp", textLang: "en", place: ["GACHA"] } as const;
const seedListing = (lang: string, id: string, files: string[]) => seed(`voice/${lang}/${id}/listing.json`, { tree: files.map((path) => ({ path })) });

/** Runs `body` with every request answered with `status`; returns how many requests were made. */
async function withFetchStatus(status: number, body: () => Promise<void>) {
  const realFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => (requests++, new Response("{}", { status, statusText: "Test" }))) as unknown as typeof fetch;
  try {
    await body();
  } finally {
    globalThis.fetch = realFetch;
  }
  return requests;
}

test("getVoiceLines returns the operator's line with English text and the Japanese mp3 link", async () => {
  await seedVoice();
  await seedListing("jp", "char_001_test", ["cn_011.mp3"]);
  const lines = await createGithubProvider({ cacheDir: dir }).getVoiceLines("char_001_test", want);
  expect(lines).toEqual([
    { id: "CN_011", place: "GACHA", title: "Onboard", text: "Doctor", lang: "jp", textLang: "en", url: `${AUDIO}/voice/char_001_test/cn_011.mp3` },
  ]);
});

test("getVoiceLines gives Chinese text when asked for it, even if English text exists", async () => {
  await seedVoice();
  await seedListing("jp", "char_001_test", ["cn_011.mp3"]);
  const [line] = await createGithubProvider({ cacheDir: dir }).getVoiceLines("char_001_test", { ...want, textLang: "cn" });
  expect([line!.title, line!.text, line!.textLang]).toEqual(["干员报到", "博士", "cn"]);
});

test("getVoiceLines falls back to Chinese text when the English table has no such line, or can't be read", async () => {
  await seedListing("jp", "char_001_test", ["cn_011.mp3"]);
  for (const english of [[], "{ not json"]) {
    await seedVoice();
    await seed(voiceTableFile("en"), english);
    const [line] = await createGithubProvider({ cacheDir: dir }).getVoiceLines("char_001_test", want);
    expect([line!.text, line!.textLang]).toEqual(["博士", "cn"]);
  }
});

test("getVoiceLines falls back to another voice language and reports it", async () => {
  await seedVoice();
  await seedListing("jp", "char_001_test", []);
  await seedListing("cn", "char_001_test", ["cn_011.mp3"]);
  const [line] = await createGithubProvider({ cacheDir: dir }).getVoiceLines("char_001_test", want);
  expect(line!.lang).toBe("cn");
  expect(line!.url).toBe(`${AUDIO}/voice_cn/char_001_test/cn_011.mp3`);
});

test("getVoiceLines leaves out lines with no audio in any language", async () => {
  await seedVoice();
  for (const lang of ["jp", "cn", "en", "kr"]) await seedListing(lang, "char_001_test", []);
  expect(await createGithubProvider({ cacheDir: dir }).getVoiceLines("char_001_test", want)).toEqual([]);
});

test("getVoiceLines returns only the asked operator's lines, for the asked places, unlocked from the start", async () => {
  await seed(voiceTableFile("cn"), [
    voiceRow("char_001_test", "CN_011", "a", "wanted"),
    voiceRow("char_001_test", "CN_012", "b", "locked", "FAVOR"),
    voiceRow("char_001_test", "CN_032", "c", "other place", "DIRECT", "LOSE"),
    voiceRow("char_002_other", "CN_011", "d", "other operator"),
  ]);
  await seed(voiceTableFile("en"), []);
  for (const id of ["char_001_test", "char_002_other"]) await seedListing("jp", id, ["cn_011.mp3", "cn_012.mp3", "cn_032.mp3"]);
  const provider = createGithubProvider({ cacheDir: dir });
  expect((await provider.getVoiceLines("char_001_test", want)).map((l) => l.text)).toEqual(["wanted"]);
  expect(await provider.getVoiceLines("char_001_test", { ...want, place: [] })).toEqual([]);
});

test("a voice folder that doesn't exist counts as no audio, and is remembered", async () => {
  await seedVoice();
  await seedListing("cn", "char_001_test", ["cn_011.mp3"]);
  const requests = await withFetchStatus(404, async () => {
    const provider = createGithubProvider({ cacheDir: dir });
    expect((await provider.getVoiceLines("char_001_test", want))[0]!.lang).toBe("cn");
    expect((await provider.getVoiceLines("char_001_test", want))[0]!.lang).toBe("cn");
  });
  expect(requests).toBe(1); // the jp listing, asked once
});

test("any other listing error is an error, not 'no audio', and nothing is remembered", async () => {
  await seedVoice();
  await withFetchStatus(500, async () => {
    await expect(createGithubProvider({ cacheDir: dir }).getVoiceLines("char_001_test", want)).rejects.toThrow("500");
  });
  expect(await Bun.file(join(dir, "voice/jp/char_001_test/listing.json")).exists()).toBe(false);
});
