// Pure helpers for operator voice lines: types, the voice table parser and the language order.

/** Voice language = the audio folder: `voice` (jp), `voice_cn`, `voice_en`, `voice_kr`. */
export const VOICE_LANGS = ["jp", "cn", "en", "kr"] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number];

/** Language of `title` and `text`. */
export type VoiceTextLang = "en" | "cn";

/** When the game plays the line. Only places listed here are kept from the table; add more to support them. */
export const VOICE_PLACES = ["GACHA"] as const;
export type VoicePlace = (typeof VOICE_PLACES)[number];

/** What was asked for. */
export interface VoiceWant {
  lang: VoiceLang;
  textLang: VoiceTextLang;
  place: readonly VoicePlace[];
}

export interface VoiceLine {
  /** The game's line id, e.g. `CN_011`. */
  id: string;
  place: VoicePlace;
  title: string;
  text: string;
  /** The voice language you got: `want.lang`, unless the operator has no audio in it. */
  lang: VoiceLang;
  /** The language of `title` and `text`: `want.textLang`, unless it has no text for this line. */
  textLang: VoiceTextLang;
  /** Link to the mp3. */
  url: string;
}

/** One line of the voice table, as cached. */
export interface VoiceRow {
  wordKey: string;
  voiceId: string;
  place: VoicePlace;
  title: string;
  text: string;
}

const isVoicePlace = (place: unknown): place is VoicePlace => (VOICE_PLACES as readonly unknown[]).includes(place);

/**
 * Keeps the rows of `charword_table.json` that are in `VOICE_PLACES` and unlocked from the start
 * (`unlockType` DIRECT, so nothing that needs trust or an elite promotion).
 * @throws {Error} If the table has no `charWords`.
 */
export function parseVoiceTable(table: unknown): VoiceRow[] {
  const words = (table as { charWords?: Record<string, Record<string, unknown>> } | null)?.charWords;
  if (!words || typeof words !== "object") throw new Error("Voice table has no charWords");
  return Object.values(words).flatMap((w) =>
    isVoicePlace(w.placeType) && w.unlockType === "DIRECT"
      ? [{ wordKey: String(w.wordKey), voiceId: String(w.voiceId), place: w.placeType, title: String(w.voiceTitle), text: String(w.voiceText) }]
      : [],
  );
}

/** The audio file for a line: `CN_011` -> `cn_011.mp3`. */
export const voiceFile = (voiceId: string) => `${voiceId.toLowerCase()}.mp3`;

/** Languages to try, in order: the wanted one first, then the rest. */
export const voiceLangOrder = (lang: VoiceLang): VoiceLang[] => [lang, ...VOICE_LANGS.filter((l) => l !== lang)];
