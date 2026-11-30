import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { generateTenPullImage, getOperatorArt, getOperatorArtUrl, getOperatorVoice, seededRng, type ArtChoice, type DataProvider, type Operator, type Tier, type VoiceLine } from "../src/index.ts";

const png = async (w: number, h: number) =>
  new Uint8Array(
    await sharp({ create: { width: w, height: h, channels: 3, background: "#888" } }).png().toBuffer(),
  );

const tiers: Tier[] = [3, 4, 5, 6];
const operators: Record<string, Operator> = Object.fromEntries(
  tiers.map((rarity) => [
    `char_${rarity}`,
    { id: `char_${rarity}`, name: `op${rarity}`, nameEn: `op${rarity}`, rarity, profession: "CASTER", inHeadhunting: true },
  ]),
);

const voiceLine = (id: string, lang: VoiceLine["lang"]): VoiceLine => ({
  id: "CN_011", place: "GACHA", title: "Onboard", text: `hello from ${id}`, lang, textLang: "en", url: `https://example.test/${id}.mp3`,
});

/** A provider that never touches the network. */
const fakeProvider: DataProvider = {
  getOperators: async () => operators,
  getPortrait: () => png(180, 360),
  getFullArt: async (_id, want) => ({ image: await png(64, 64), url: "https://example.test/art.png", ...want }),
  getFullArtUrl: async (_id, want) => ({ url: "https://example.test/link.png", ...want }),
  getVoiceLines: async (id, want) => [voiceLine(id, want.lang)],
  getClassIcon: () => png(108, 109),
  getStars: () => png(100, 30),
  getPanelImage: async () => undefined,
  getHalftoneMask: () => png(64, 64),
};

describe("generateTenPullImage", () => {
  test("returns a 1920x1080 PNG, ten operators with their details", async () => {
    const { image, pulls } = await generateTenPullImage({ provider: fakeProvider, rng: seededRng(1) });
    const meta = await sharp(image).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", 1920, 1080]);
    expect(pulls).toHaveLength(10);
    for (const op of pulls) expect(op).toEqual(operators[op.id]!);
  });

  test("the same seed gives the same pull and the same image", async () => {
    const a = await generateTenPullImage({ provider: fakeProvider, rng: seededRng(5) });
    const b = await generateTenPullImage({ provider: fakeProvider, rng: seededRng(5) });
    expect(a.pulls).toEqual(b.pulls);
    expect(a.finalPity).toBe(b.finalPity);
    expect(Buffer.from(a.image).equals(Buffer.from(b.image))).toBe(true);
  });

  test("voiceLines is left out unless asked for", async () => {
    const result = await generateTenPullImage({ provider: fakeProvider, rng: seededRng(1) });
    expect("voiceLines" in result).toBe(false);
  });

  test("voiceLines returns the voice lines of the 6-star pulls, in pull order", async () => {
    const { pulls, voiceLines } = await generateTenPullImage({ provider: fakeProvider, rng: seededRng(1), startPity: 98, voiceLines: true });
    const sixStars = pulls.filter((op) => op.rarity === 6);
    expect(sixStars.length).toBeGreaterThan(0);
    expect(voiceLines!.map((v) => v.operator.id)).toEqual(sixStars.map((op) => op.id));
    expect(voiceLines![0]!.lines).toHaveLength(1);
    expect([voiceLines![0]!.lines[0]!.lang, voiceLines![0]!.lines[0]!.textLang]).toEqual(["jp", "en"]); // the defaults
  });

  test("voiceLines covers only the 6-stars, in pull order, a repeated 6-star once per pull", async () => {
    const provider = { ...fakeProvider, getOperators: async () => ({ ...operators, char_6b: { ...operators.char_6!, id: "char_6b" } }) };
    const banner = { pool: { 3: ["char_3"], 4: ["char_4"], 5: ["char_5"], 6: ["char_6", "char_6b"] } };
    const { pulls, voiceLines } = await generateTenPullImage({ provider, banner, rng: seededRng(52), startPity: 90, voiceLines: true });
    // This seed pulls char_6, char_6b and char_6b again, and also a 5-star.
    expect(pulls.map((op) => op.id).filter((id) => id.startsWith("char_6"))).toEqual(["char_6", "char_6b", "char_6b"]);
    expect(pulls.some((op) => op.rarity === 5)).toBe(true);
    expect(voiceLines!.map((v) => v.operator.id)).toEqual(["char_6", "char_6b", "char_6b"]);
  });

  test("voiceLines is an empty list when there is no 6-star", async () => {
    const banner = { pool: { 3: ["char_3"], 4: ["char_4"], 5: ["char_5"], 6: ["char_6"] } };
    // Pity 0 and this seed gives no 6-star in ten pulls; if the seed ever changes, the check below says so.
    const { pulls, voiceLines } = await generateTenPullImage({ provider: fakeProvider, banner, rng: seededRng(2), voiceLines: true });
    expect(pulls.some((op) => op.rarity === 6)).toBe(false);
    expect(voiceLines).toEqual([]);
  });

  test("startPity is honoured", async () => {
    const { pulls, finalPity } = await generateTenPullImage({ provider: fakeProvider, startPity: 98, rng: seededRng(1) });
    expect(pulls[0]!.id).toBe("char_6");
    // finalPity counts the pulls since the last 6-star.
    expect(finalPity).toBe(pulls.length - 1 - pulls.map((op) => op.rarity).lastIndexOf(6));
  });

  test("a custom banner limits who can be pulled", async () => {
    const banner = { pool: { 3: ["char_3"], 4: ["char_3"], 5: ["char_5"], 6: ["char_5"] } };
    const { pulls } = await generateTenPullImage({ provider: fakeProvider, banner, rng: seededRng(3) });
    for (const { id } of pulls) expect(["char_3", "char_5"]).toContain(id);
  });

  test("a bad startPity is rejected", async () => {
    for (const startPity of [NaN, 1.5, -1, 99]) {
      await expect(generateTenPullImage({ provider: fakeProvider, startPity })).rejects.toThrow(RangeError);
    }
  });

  test("an operator id missing from the table is an error", async () => {
    const banner = { pool: { 3: ["ghost"], 4: ["ghost"], 5: ["ghost"], 6: ["ghost"] } };
    await expect(generateTenPullImage({ provider: fakeProvider, banner })).rejects.toThrow("Unknown operator id: ghost");
  });

  test("a provider failure rejects the call", async () => {
    const broken = { ...fakeProvider, getPortrait: () => Promise.reject(new Error("no portrait")) };
    await expect(generateTenPullImage({ provider: broken, rng: seededRng(1) })).rejects.toThrow("no portrait");
  });
});

describe("getOperatorArt", () => {
  test("returns the provider's PNG bytes untouched, with the operator, and passes the options on", async () => {
    const original = await png(64, 48);
    const asked: unknown[] = [];
    // Pretend the art only exists as elite 1, full size.
    const provider = { ...fakeProvider, getFullArt: async (_id: string, want: ArtChoice) => (asked.push(want), { image: original, url: "https://example.test/art.png", elite: 1 as const, size: "full" as const }) };
    const art = await getOperatorArt("char_6", { provider, elite: 2, size: "half" });
    expect(asked).toEqual([{ elite: 2, size: "half" }]);
    expect(art.image).toBe(original);
    expect(art.url).toBe("https://example.test/art.png"); // from getFullArt, not getFullArtUrl
    expect(art.operator).toEqual(operators.char_6!);
    expect([art.elite, art.size]).toEqual([1, "full"]);
  });

  test('format "webp" re-encodes to WebP and keeps the size', async () => {
    const art = await getOperatorArt("char_5", { provider: fakeProvider, format: "webp" });
    const meta = await sharp(art.image).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 64, 64]);
    expect(art.url).toEndWith(".png");
  });

  test("an unknown id is an error", async () => {
    await expect(getOperatorArt("ghost", { provider: fakeProvider })).rejects.toThrow("Unknown operator id: ghost");
  });
});

describe("getOperatorArtUrl", () => {
  test("returns the link and the operator, passes the options on and reports the art found", async () => {
    const asked: unknown[] = [];
    const provider = { ...fakeProvider, getFullArtUrl: async (_id: string, want: ArtChoice) => (asked.push(want), { url: "https://example.test/a_1.png", elite: 1 as const, size: "full" as const }) };
    const art = await getOperatorArtUrl("char_6", { provider, elite: 2, size: "half" });
    expect(asked).toEqual([{ elite: 2, size: "half" }]);
    expect(art).toEqual({ url: "https://example.test/a_1.png", operator: operators.char_6!, elite: 1, size: "full" });
  });

  test("an unknown id is an error", async () => {
    await expect(getOperatorArtUrl("ghost", { provider: fakeProvider })).rejects.toThrow("Unknown operator id: ghost");
  });
});

describe("getOperatorVoice", () => {
  test("returns one result per id, in order, with duplicates kept", async () => {
    const results = await getOperatorVoice(["char_6", "char_3", "char_6"], { provider: fakeProvider });
    expect(results.map((r) => r.operator.id)).toEqual(["char_6", "char_3", "char_6"]);
    expect(results.map((r) => r.lines[0]!.url)).toEqual(["https://example.test/char_6.mp3", "https://example.test/char_3.mp3", "https://example.test/char_6.mp3"]);
  });

  test("defaults to Japanese, English text and the GACHA place, and passes the options on", async () => {
    const asked: unknown[] = [];
    const provider = { ...fakeProvider, getVoiceLines: async (_id: string, want: unknown) => (asked.push(want), [] as VoiceLine[]) };
    await getOperatorVoice(["char_6"], { provider });
    await getOperatorVoice(["char_6"], { provider, lang: "en", textLang: "cn", place: ["GACHA"] });
    expect(asked).toEqual([
      { lang: "jp", textLang: "en", place: ["GACHA"] },
      { lang: "en", textLang: "cn", place: ["GACHA"] },
    ]);
  });

  test("an operator with no line gets an empty list and keeps its place in the results", async () => {
    const provider = { ...fakeProvider, getVoiceLines: async (id: string) => (id === "char_5" ? [] : [voiceLine(id, "jp")]) };
    const results = await getOperatorVoice(["char_6", "char_5", "char_3"], { provider });
    expect(results.map((r) => r.lines.length)).toEqual([1, 0, 1]);
  });

  test("no ids gives an empty list", async () => {
    expect(await getOperatorVoice([], { provider: fakeProvider })).toEqual([]);
  });

  test("an unknown id is an error", async () => {
    await expect(getOperatorVoice(["char_6", "ghost"], { provider: fakeProvider })).rejects.toThrow("Unknown operator id: ghost");
  });
});
