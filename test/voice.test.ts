import { expect, test } from "bun:test";
import { parseVoiceTable, voiceFile, voiceLangOrder, voiceTableFile } from "../src/data/voice.ts";

const word = (placeType: string, unlockType: string, voiceId = "CN_011") => ({
  wordKey: "char_001_test",
  voiceId,
  voiceTitle: "title",
  voiceText: "text",
  placeType,
  unlockType,
});

test("parseVoiceTable keeps the supported places, with their unlock type", () => {
  const rows = parseVoiceTable({ charWords: { a: word("GACHA", "DIRECT"), b: word("GACHA", "FAVOR", "CN_012"), c: word("LOSE", "DIRECT", "CN_032") } });
  expect(rows).toEqual([
    { wordKey: "char_001_test", voiceId: "CN_011", place: "GACHA", title: "title", text: "text", unlock: "DIRECT" },
    { wordKey: "char_001_test", voiceId: "CN_012", place: "GACHA", title: "title", text: "text", unlock: "FAVOR" },
  ]);
});

test("parseVoiceTable skips entries that are not objects or lack a field, instead of making up text", () => {
  const { voiceText: _, ...noText } = word("GACHA", "DIRECT", "CN_012");
  const rows = parseVoiceTable({ charWords: { a: null, b: "x", c: noText, d: word("GACHA", "DIRECT") } });
  expect(rows.map((row) => row.voiceId)).toEqual(["CN_011"]);
});

test("parseVoiceTable rejects a table without charWords", () => {
  expect(() => parseVoiceTable({})).toThrow("charWords");
  expect(() => parseVoiceTable(null)).toThrow("charWords");
});

test("the cache file name changes with the places, so a new place is never served from an old file", () => {
  expect(voiceTableFile("en")).toBe("voice_lines_GACHA_en.json");
});

test("voiceFile is the lowercase mp3 name", () => expect(voiceFile("CN_011")).toBe("cn_011.mp3"));

test("voiceLangOrder tries the wanted language first, then the others once", () => {
  expect(voiceLangOrder("jp")).toEqual(["jp", "cn", "en", "kr"]);
  expect(voiceLangOrder("en")).toEqual(["en", "jp", "cn", "kr"]);
});
