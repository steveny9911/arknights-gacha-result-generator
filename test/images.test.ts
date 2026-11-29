import { expect, test } from "bun:test";
import { pickArtFile, pickPortraitFile, starsFile } from "../src/data/images.ts";

test("pickPortraitFile prefers _2, falls back to _1 and never picks a skin", () => {
  const files = new Set([
    "char_002_amiya_1.png",
    "char_002_amiya_2.png",
    "char_002_amiya_epoque#4.png",
    "char_999_low_1.png",
    "char_998_skinonly_sale#1.png",
  ]);
  expect(pickPortraitFile("char_002_amiya", files)).toBe("char_002_amiya_2.png");
  expect(pickPortraitFile("char_999_low", files)).toBe("char_999_low_1.png");
  expect(() => pickPortraitFile("char_998_skinonly", files)).toThrow();
});

test("starsFile is indexed from zero", () => {
  expect(starsFile(3)).toBe("rarity_2.png");
  expect(starsFile(6)).toBe("rarity_5.png");
});

test("pickArtFile picks the requested elite and size, ignoring skins", () => {
  const files = new Set(["char_a_1.png", "char_a_1b.png", "char_a_2.png", "char_a_2b.png", "char_a_epoque#4.png", "char_a_epoque#4b.png"]);
  expect(pickArtFile("char_a", files, { elite: 2, size: "full" })).toEqual({ file: "char_a_2.png", elite: 2, size: "full" });
  expect(pickArtFile("char_a", files, { elite: 2, size: "half" })).toEqual({ file: "char_a_2b.png", elite: 2, size: "half" });
  expect(pickArtFile("char_a", files, { elite: 1, size: "half" })).toEqual({ file: "char_a_1b.png", elite: 1, size: "half" });
});

test("pickArtFile falls back to full size, then to elite 1, and reports what it found", () => {
  const noHalf = new Set(["char_b_1.png", "char_b_2.png"]);
  expect(pickArtFile("char_b", noHalf, { elite: 2, size: "half" })).toEqual({ file: "char_b_2.png", elite: 2, size: "full" });
  const eliteOneOnly = new Set(["char_c_1.png", "char_c_1b.png"]);
  expect(pickArtFile("char_c", eliteOneOnly, { elite: 2, size: "half" })).toEqual({ file: "char_c_1b.png", elite: 1, size: "half" });
  // The requested elite wins over the requested size.
  const mixed = new Set(["char_d_1b.png", "char_d_2.png"]);
  expect(pickArtFile("char_d", mixed, { elite: 2, size: "half" })).toEqual({ file: "char_d_2.png", elite: 2, size: "full" });
});

test("pickArtFile throws when the operator has no art", () => {
  expect(() => pickArtFile("char_e", new Set(["char_e_epoque#4.png"]), { elite: 2, size: "full" })).toThrow("No art found for char_e");
});
