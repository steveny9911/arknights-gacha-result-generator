import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { generateTenPullImage, getOperatorArt, seededRng, type DataProvider, type Operator, type Tier } from "../src/index.ts";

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

/** A provider that never touches the network. */
const fakeProvider: DataProvider = {
  getOperators: async () => operators,
  getPortrait: () => png(180, 360),
  getFullArt: async (_id, want) => ({ image: await png(64, 64), ...want }),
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
  test("returns the provider's PNG bytes untouched, with the operator", async () => {
    const original = await png(64, 48);
    const provider = { ...fakeProvider, getFullArt: async (_id: string, want: { elite: 1 | 2; size: "full" | "half" }) => ({ image: original, ...want }) };
    const art = await getOperatorArt("char_6", { provider });
    expect(art.image).toBe(original);
    expect(art.operator).toEqual(operators.char_6!);
    expect([art.elite, art.size]).toEqual([2, "full"]);
  });

  test("passes elite and size on, and reports the art it was given instead", async () => {
    const asked: unknown[] = [];
    const provider = {
      ...fakeProvider,
      getFullArt: async (_id: string, want: unknown) => (asked.push(want), { image: await png(8, 8), elite: 1 as const, size: "full" as const }),
    };
    const art = await getOperatorArt("char_3", { provider, elite: 2, size: "half" });
    expect(asked).toEqual([{ elite: 2, size: "half" }]);
    expect([art.elite, art.size]).toEqual([1, "full"]);
  });

  test('format "webp" re-encodes to WebP and keeps the size', async () => {
    const art = await getOperatorArt("char_5", { provider: fakeProvider, format: "webp" });
    const meta = await sharp(art.image).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 64, 64]);
  });

  test("an unknown id is an error", async () => {
    await expect(getOperatorArt("ghost", { provider: fakeProvider })).rejects.toThrow("Unknown operator id: ghost");
  });

  test("a provider failure rejects the call", async () => {
    const broken = { ...fakeProvider, getFullArt: () => Promise.reject(new Error("no art")) };
    await expect(getOperatorArt("char_6", { provider: broken })).rejects.toThrow("no art");
  });
});
