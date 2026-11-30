// Default DataProvider.
//   tables : Kengxxiao/ArknightsGameData  zh_CN/gamedata/excel/character_table.json
//   English names : ArknightsAssets/ArknightsGamedata  en/gamedata/excel/character_table.json (optional)
//   images : ArknightsAssets2 (cn branch) assets/dyn/arts/charportraits/
//                                         assets/dyn/arts/characters/<id>/  (full-body art)
//                                         assets/dyn/arts/profession_large_hub/
//                                         assets/dyn/arts/rarity_hub/
//                                         assets/dyn/arts/[pack]cmgachapool/rgba/
//                                         assets/dyn/ui/recruit/gacha_result/
//   voice lines : tables  Kengxxiao/ArknightsGameData zh_CN/.../charword_table.json, ArknightsAssets/ArknightsGamedata en/...
//                 mp3s    ArknightsAssets2 (voice branch) assets/dyn/audio/sound_beta_2/<voice folder>/<id>/
// Downloads are cached on disk under `cacheDir`, so only the first run needs the network.
// The operator table and portrait listing refresh after 7 days; images are kept for good.
import type { Profession, Tier } from "../types.ts";
import { parseCharacterTable } from "./character-table.ts";
import { fetchCached } from "./fetch-cache.ts";
import { type ArtChoice, classIconFile, PANEL_FILES, pickArtFile, pickPortraitFile, starsFile } from "./images.ts";
import type { DataProvider } from "./provider.ts";
import { parseVoiceTable, type VoiceLang, type VoiceLine, type VoiceRow, type VoiceTextLang, type VoiceWant, voiceFile, voiceLangOrder, voiceTableFile } from "./voice.ts";

const CHARACTER_TABLE_URL =
  "https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/character_table.json";

const EN_CHARACTER_TABLE_URL =
  "https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/character_table.json";

const VOICE_TABLE_URLS: Record<VoiceTextLang, string> = {
  cn: "https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/charword_table.json",
  en: "https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/charword_table.json",
};

const ASSETS_REPO = "ArknightsAssets/ArknightsAssets2";
const ASSETS_BRANCH = "cn";
const PORTRAIT_DIR = "assets/dyn/arts/charportraits";
const ART_DIR = "assets/dyn/arts/characters";
const ICON_DIR = "assets/dyn/arts/profession_large_hub";
const STARS_DIR = "assets/dyn/arts/rarity_hub";
const RESULT_DIR = "assets/dyn/ui/recruit/gacha_result";
const EFFECTS_DIR = "assets/dyn/arts/[pack]cmgachapool/rgba";
const HALFTONE_FILE = "light_halftone_mask.png";
const VOICE_BRANCH = "voice";
const VOICE_DIR = "assets/dyn/audio/sound_beta_2";
/** Voice language -> its folder under `VOICE_DIR`. */
const VOICE_FOLDERS: Record<VoiceLang, string> = { jp: "voice", cn: "voice_cn", en: "voice_en", kr: "voice_kr" };

const rawUrl = (dir: string, file: string, branch = ASSETS_BRANCH) =>
  `https://raw.githubusercontent.com/${ASSETS_REPO}/${branch}/${encodeURI(dir)}/${encodeURIComponent(file)}`;

/** One request lists a whole folder (up to 100k entries, unlike the 1000-entry contents API). */
const portraitListingUrl = `https://api.github.com/repos/${ASSETS_REPO}/git/trees/${ASSETS_BRANCH}:${PORTRAIT_DIR}`;

/** One request lists an operator's art folder. */
const artListingUrl = (id: string) => `https://api.github.com/repos/${ASSETS_REPO}/git/trees/${ASSETS_BRANCH}:${ART_DIR}/${id}`;

/** One request lists an operator's voice folder in one language. */
const voiceListingUrl = (lang: VoiceLang, id: string) =>
  `https://api.github.com/repos/${ASSETS_REPO}/git/trees/${VOICE_BRANCH}:${VOICE_DIR}/${VOICE_FOLDERS[lang]}/${id}`;

/** The character table and listings are re-downloaded after this long. Images never change, so they never expire. */
const TABLE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** After an optional English download fails, don't try again for this long, so an offline run isn't slowed on every call. */
const ENGLISH_RETRY_MS = 60 * 1000;

/** Run `make` once and share the result for `ttlMs`. A failure isn't remembered, so the next call retries. */
function memoFor<T>(ttlMs: number, make: () => Promise<T>): () => Promise<T> {
  let value: Promise<T> | undefined;
  let expiresAt = 0;
  return () => {
    if (!value || Date.now() >= expiresAt) {
      const current = (value = make());
      expiresAt = Date.now() + ttlMs;
      current.catch(() => {
        if (value === current) value = undefined;
      });
    }
    return value;
  };
}

/** Wraps an optional load: if it fails, give `none` and don't try again until the retry delay has passed. */
function optionalFor<T>(load: () => Promise<T>, none: T): () => Promise<T> {
  let retryAt = 0;
  return async () => {
    if (Date.now() < retryAt) return none;
    try {
      return await load();
    } catch {
      retryAt = Date.now() + ENGLISH_RETRY_MS;
      return none;
    }
  };
}

/** File names from a GitHub tree listing. */
function fileNames(listing: Uint8Array, what: string): Set<string> {
  const { tree, truncated } = JSON.parse(new TextDecoder().decode(listing)) as { tree: Array<{ path: string }>; truncated?: boolean };
  if (truncated) throw new Error(`GitHub returned a truncated ${what}`);
  return new Set(tree.map((entry) => entry.path));
}

export interface GithubProviderOptions {
  /** Where downloads are cached. Default `./cache`. */
  cacheDir?: string;
}

export function createGithubProvider(opts: GithubProviderOptions = {}): DataProvider {
  const cacheDir = opts.cacheDir ?? "cache";
  const tableOptions = { maxAgeMs: TABLE_MAX_AGE_MS };

  const loadOperators = memoFor(TABLE_MAX_AGE_MS, async () => {
    const bytes = await fetchCached(CHARACTER_TABLE_URL, `${cacheDir}/character_table.json`, tableOptions);
    return parseCharacterTable(JSON.parse(new TextDecoder().decode(bytes)));
  });

  /** id -> EN client name. The 20 MB table is cached as just this small map. */
  const loadEnglishNames = memoFor(TABLE_MAX_AGE_MS, async () => {
    const bytes = await fetchCached(EN_CHARACTER_TABLE_URL, `${cacheDir}/character_names_en.json`, {
      ...tableOptions,
      transform: (body) => {
        const table = JSON.parse(new TextDecoder().decode(body)) as Record<string, { name?: string } | null>;
        const names = Object.entries(table).flatMap(([id, c]) => (id.startsWith("char_") && c?.name ? [[id, c.name]] : []));
        return new TextEncoder().encode(JSON.stringify(Object.fromEntries(names)));
      },
    });
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, string>;
  });

  /** English names are optional: if they can't be loaded, `nameEn` stays the zh_CN `appellation` until the retry delay passes. */
  const loadEnglishNamesOrNone = optionalFor(loadEnglishNames, {} as Record<string, string>);

  const loadPortraitFiles = memoFor(TABLE_MAX_AGE_MS, async () =>
    fileNames(await fetchCached(portraitListingUrl, `${cacheDir}/charportraits.json`, tableOptions), "portrait listing"),
  );

  /** File names in one operator's art folder. The listing is cached on disk, so no memo is needed. */
  const loadArtFiles = async (id: string) =>
    fileNames(await fetchCached(artListingUrl(id), `${cacheDir}/art/${id}/listing.json`, tableOptions), `art listing for ${id}`);

  /** Voice table rows for one text language. The 11 to 13 MB table is cached as just the rows we keep. */
  const loadVoiceRows = (textLang: VoiceTextLang) =>
    memoFor(TABLE_MAX_AGE_MS, async () => {
      const bytes = await fetchCached(VOICE_TABLE_URLS[textLang], `${cacheDir}/${voiceTableFile(textLang)}`, {
        ...tableOptions,
        transform: (body) => new TextEncoder().encode(JSON.stringify(parseVoiceTable(JSON.parse(new TextDecoder().decode(body))))),
      });
      return JSON.parse(new TextDecoder().decode(bytes)) as VoiceRow[];
    });
  const loadChineseVoiceRows = loadVoiceRows("cn");
  /** English text is optional, like the English names: without it the lines come back in Chinese. */
  const loadEnglishVoiceRowsOrNone = optionalFor(loadVoiceRows("en"), [] as VoiceRow[]);

  /** File names in one operator's voice folder. A missing folder (the operator has no audio in that language) is an empty set. */
  const loadVoiceFiles = async (lang: VoiceLang, id: string) => {
    const url = voiceListingUrl(lang, id);
    const path = `${cacheDir}/voice/${lang}/${id}/listing.json`;
    try {
      return fileNames(await fetchCached(url, path, tableOptions), `voice listing for ${id}`);
    } catch (error) {
      if (!/failed: 404/.test(String(error))) throw error;
      await Bun.write(path, JSON.stringify({ tree: [] })); // remember it, so we don't ask GitHub again
      return new Set<string>();
    }
  };

  /** The first language, from `lang` on, that has this line's audio. */
  const findVoice = async (lang: VoiceLang, id: string, file: string) => {
    for (const candidate of voiceLangOrder(lang)) {
      if ((await loadVoiceFiles(candidate, id)).has(file)) return { lang: candidate, url: rawUrl(`${VOICE_DIR}/${VOICE_FOLDERS[candidate]}/${id}`, file, VOICE_BRANCH) };
    }
    return undefined;
  };

  /** Chooses the art file for `want` and its download link. */
  const pickArt = async (id: string, want: ArtChoice) => {
    const art = pickArtFile(id, await loadArtFiles(id), want);
    return { ...art, url: rawUrl(`${ART_DIR}/${id}`, art.file) };
  };

  return {
    async getOperators() {
      const [operators, names] = await Promise.all([loadOperators(), loadEnglishNamesOrNone()]);
      return Object.fromEntries(Object.entries(operators).map(([id, op]) => [id, { ...op, nameEn: names[id] ?? op.nameEn }]));
    },
    async getPortrait(id) {
      const file = pickPortraitFile(id, await loadPortraitFiles());
      return fetchCached(rawUrl(PORTRAIT_DIR, file), `${cacheDir}/portraits/${file}`);
    },
    async getFullArt(id, want: ArtChoice) {
      const { file, url, elite, size } = await pickArt(id, want);
      const image = await fetchCached(url, `${cacheDir}/art/${id}/${file}`);
      return { image, url, elite, size };
    },
    async getFullArtUrl(id, want: ArtChoice) {
      const { url, elite, size } = await pickArt(id, want);
      return { url, elite, size };
    },
    async getVoiceLines(id, want: VoiceWant) {
      const [chinese, englishRows] = await Promise.all([loadChineseVoiceRows(), want.textLang === "en" ? loadEnglishVoiceRowsOrNone() : []]);
      // The Chinese table has every line; English text is used where it has the same line.
      const english = new Map(englishRows.map((row) => [`${row.wordKey}/${row.voiceId}`, row]));
      const lines: VoiceLine[] = [];
      for (const row of chinese) {
        if (row.wordKey !== id || !want.place.includes(row.place) || row.unlock !== "DIRECT") continue;
        const voice = await findVoice(want.lang, id, voiceFile(row.voiceId));
        if (!voice) continue;
        const text = english.get(`${row.wordKey}/${row.voiceId}`);
        const { title, text: words } = text ?? row;
        lines.push({ id: row.voiceId, place: row.place, title, text: words, textLang: text ? "en" : "cn", ...voice });
      }
      return lines;
    },
    getClassIcon(profession: Profession) {
      const file = classIconFile(profession);
      return fetchCached(rawUrl(ICON_DIR, file), `${cacheDir}/icons/${file}`);
    },
    getStars(tier: Tier) {
      const file = starsFile(tier);
      return fetchCached(rawUrl(STARS_DIR, file), `${cacheDir}/stars/${file}`);
    },
    async getPanelImage(tier: Tier) {
      const file = PANEL_FILES[tier];
      if (!file) return undefined;
      return fetchCached(rawUrl(RESULT_DIR, file), `${cacheDir}/panels/${file}`);
    },
    getHalftoneMask() {
      return fetchCached(rawUrl(EFFECTS_DIR, HALFTONE_FILE), `${cacheDir}/effects/${HALFTONE_FILE}`);
    },
  };
}
