import { expect, test } from "bun:test";
import { parseVoiceTable, voiceFile, voiceLangOrder } from "../src/data/voice.ts";

const word = (placeType: string, unlockType: string, voiceId = "CN_011") => ({
  wordKey: "char_001_test",
  voiceId,
  voiceTitle: "title",
  voiceText: "text",
  placeType,
  unlockType,
});

test("parseVoiceTable keeps supported places that are unlocked from the start", () => {
  const rows = parseVoiceTable({ charWords: { a: word("GACHA", "DIRECT"), b: word("GACHA", "FAVOR", "CN_012"), c: word("LOSE", "DIRECT", "CN_032") } });
  expect(rows).toEqual([{ wordKey: "char_001_test", voiceId: "CN_011", place: "GACHA", title: "title", text: "text" }]);
});

test("parseVoiceTable rejects a table without charWords", () => {
  expect(() => parseVoiceTable({})).toThrow("charWords");
  expect(() => parseVoiceTable(null)).toThrow("charWords");
});

test("voiceFile is the lowercase mp3 name", () => expect(voiceFile("CN_011")).toBe("cn_011.mp3"));

test("voiceLangOrder tries the wanted language first, then the others once", () => {
  expect(voiceLangOrder("jp")).toEqual(["jp", "cn", "en", "kr"]);
  expect(voiceLangOrder("en")).toEqual(["en", "jp", "cn", "kr"]);
});
