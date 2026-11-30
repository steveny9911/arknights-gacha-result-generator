// Public API. This is the entry point other Bun projects import.
// Stable surface: generateTenPullImage, getOperatorArt, getOperatorArtUrl, getOperatorVoice and their types, seededRng, and the DataProvider interface.
// The rest (tenPull, buildBanner, createGithubProvider) is exported for building your own provider or banner.
//   import { generateTenPullImage } from "arknights-gacha-result-generator";
import sharp from "sharp";
import { tenPull } from "./gacha/gacha.ts";
import { buildBanner } from "./data/pool.ts";
import { createGithubProvider } from "./data/github.ts";
import type { ArtElite, ArtSize } from "./data/images.ts";
import type { DataProvider } from "./data/provider.ts";
import type { VoiceLang, VoiceLine, VoicePlace, VoiceTextLang } from "./data/voice.ts";
import { renderMontage } from "./render/montage.ts";
import type { Banner, Operator, Rng, Tier } from "./types.ts";

export interface GenerateOptions {
  /** Defaults to a standard banner built from the provider's operator table. */
  banner?: Banner;
  /** Pulls since the last 6-star, 0 to 98. Default 0. */
  startPity?: number;
  /** Force the last pull to 5-star or better if none of the ten was. Default false: the game does this for a banner's first ten pulls only. */
  guaranteeFiveStar?: boolean;
  /** One source of randomness for the pull and the visuals. Pass `seededRng(n)` to reproduce an image. */
  rng?: Rng;
  /** Output format. Default "png". */
  format?: "png" | "webp";
  /** Also return voice lines for each 6-star pull (Japanese audio, English text, GACHA). Default false. If looking them up fails, the whole call fails. */
  voiceLines?: boolean;
  /** Where the default provider caches downloads. Default `./cache`. Ignored when `provider` is set. */
  cacheDir?: string;
  /** Defaults to the GitHub-backed, disk-cached provider. */
  provider?: DataProvider;
}

export interface GenerateResult {
  /** PNG or WebP bytes, per `format`. */
  image: Uint8Array;
  /** The ten operators in pull order, with name, rarity and profession. */
  pulls: Operator[];
  /** Pity after the last pull, 0 to 98. Pass it as `startPity` to chain into the next ten-pull. */
  finalPity: number;
  /** Only when `voiceLines` is true: one entry per 6-star pull, in pull order, with `getOperatorVoice`'s defaults. */
  voiceLines?: OperatorVoice[];
}

/** One default provider per cache folder, so repeated calls (a long-running bot) reuse the parsed table and listing. */
const defaultProviders = new Map<string, DataProvider>();

function defaultProvider(cacheDir: string | undefined): DataProvider {
  const key = cacheDir ?? "";
  let provider = defaultProviders.get(key);
  if (!provider) defaultProviders.set(key, (provider = createGithubProvider({ cacheDir })));
  return provider;
}

export async function generateTenPullImage(opts: GenerateOptions = {}): Promise<GenerateResult> {
  const provider = opts.provider ?? defaultProvider(opts.cacheDir);
  const operators = await provider.getOperators();
  const banner = opts.banner ?? buildBanner(operators);

  const result = tenPull(banner, opts.startPity ?? 0, opts.rng, opts.guaranteeFiveStar);

  const pulls = result.operators.map((id) => {
    const operator = operators[id];
    if (!operator) throw new Error(`Unknown operator id: ${id}`);
    return operator;
  });

  const entries = await Promise.all(
    pulls.map(async (operator) => {
      const id = operator.id;
      const [portrait, classIcon, stars] = await Promise.all([
        provider.getPortrait(id),
        provider.getClassIcon(operator.profession),
        provider.getStars(operator.rarity),
      ]);
      return { operator, portrait, classIcon, stars };
    }),
  );

  const tiers: Tier[] = [3, 4, 5, 6];
  const [halftoneMask, ...panels] = await Promise.all([provider.getHalftoneMask(), ...tiers.map((tier) => provider.getPanelImage(tier))]);
  const panelImages = Object.fromEntries(tiers.flatMap((tier, i) => (panels[i] ? [[tier, panels[i]]] : [])));
  const image = await renderMontage(entries, { format: opts.format, halftoneMask, panelImages, rng: opts.rng });
  if (!opts.voiceLines) return { image, pulls, finalPity: result.finalPity };
  const sixStars = pulls.filter((operator) => operator.rarity === 6).map((operator) => operator.id);
  return { image, pulls, finalPity: result.finalPity, voiceLines: await getOperatorVoice(sixStars, { provider }) };
}

export interface GetOperatorArtOptions {
  /** 2 is the elite 2 art, 1 the normal art. Default 2; operators without elite 2 art get 1. */
  elite?: ArtElite;
  /** "half" is a smaller copy of the art. Default "full"; art without a half-size copy comes back full. */
  size?: ArtSize;
  /** "png" is the original file. "webp" is lossy (quality 95) and about 4x smaller. Default "png". */
  format?: "png" | "webp";
  /** Where the default provider caches downloads. Default `./cache`. Ignored when `provider` is set. */
  cacheDir?: string;
  /** Defaults to the GitHub-backed, disk-cached provider. */
  provider?: DataProvider;
}

export interface OperatorArtUrl {
  /** Link to the original PNG. `getOperatorArtUrl` downloads nothing to get it. */
  url: string;
  operator: Operator;
  /** The art that was found, which can differ from the one asked for. */
  elite: ArtElite;
  size: ArtSize;
}

export interface OperatorArt extends OperatorArtUrl {
  /** Full-body art with a transparent background, PNG or WebP bytes per `format`. `url` is the PNG even for WebP. */
  image: Uint8Array;
}

export type GetOperatorArtUrlOptions = Omit<GetOperatorArtOptions, "format">;

/** Looks up the operator and fills in the defaults shared by the art functions. */
async function artRequest(id: string, opts: GetOperatorArtUrlOptions) {
  const provider = opts.provider ?? defaultProvider(opts.cacheDir);
  const operator = (await provider.getOperators())[id];
  if (!operator) throw new Error(`Unknown operator id: ${id}`);
  return { provider, operator, want: { elite: opts.elite ?? 2, size: opts.size ?? "full" } };
}

/** Full-body art of one operator, e.g. `getOperatorArt("char_002_amiya", { elite: 2, format: "webp" })`. */
export async function getOperatorArt(id: string, opts: GetOperatorArtOptions = {}): Promise<OperatorArt> {
  const { provider, operator, want } = await artRequest(id, opts);
  const art = await provider.getFullArt(id, want);
  const image = opts.format === "webp" ? await sharp(art.image).webp({ quality: 95 }).toBuffer() : art.image;
  return { image, url: art.url, operator, elite: art.elite, size: art.size };
}

/** Link to the full-body art of one operator, without downloading it, e.g. `getOperatorArtUrl("char_002_amiya")`. */
export async function getOperatorArtUrl(id: string, opts: GetOperatorArtUrlOptions = {}): Promise<OperatorArtUrl> {
  const { provider, operator, want } = await artRequest(id, opts);
  const art = await provider.getFullArtUrl(id, want);
  return { url: art.url, operator, elite: art.elite, size: art.size };
}

export interface GetOperatorVoiceOptions {
  /** Voice language: "jp", "cn" (Mandarin), "en" or "kr". Default "jp". A line with no audio in it falls back to another language; each line says which. */
  lang?: VoiceLang;
  /** Language of `title` and `text`: "en" or "cn". Default "en"; lines with no English text come back in Chinese. */
  textLang?: VoiceTextLang;
  /** When the game plays the line, one or several. Default "GACHA", the line said when the operator is pulled. */
  place?: VoicePlace | VoicePlace[];
  /** Where the default provider caches downloads. Default `./cache`. Ignored when `provider` is set. */
  cacheDir?: string;
  /** Defaults to the GitHub-backed, disk-cached provider. */
  provider?: DataProvider;
}

export interface OperatorVoice {
  operator: Operator;
  /** Lines with links to their mp3s. Empty if the operator has no line for the place. */
  lines: VoiceLine[];
}

/**
 * Voice lines of operators, with links to the mp3s: nothing is downloaded. One result per id, in the order given
 * (an id given twice is returned twice). Only lines available from the start are returned, not ones that need trust or a promotion.
 * @throws {Error} On an unknown operator id.
 */
export async function getOperatorVoice(ids: string[], opts: GetOperatorVoiceOptions = {}): Promise<OperatorVoice[]> {
  const provider = opts.provider ?? defaultProvider(opts.cacheDir);
  const operators = await provider.getOperators();
  const want = { lang: opts.lang ?? "jp", textLang: opts.textLang ?? "en", place: [opts.place ?? "GACHA"].flat() };
  return Promise.all(
    ids.map(async (id) => {
      const operator = operators[id];
      if (!operator) throw new Error(`Unknown operator id: ${id}`);
      return { operator, lines: await provider.getVoiceLines(id, want) };
    }),
  );
}

export { tenPull } from "./gacha/gacha.ts";
export { seededRng } from "./gacha/seeded-rng.ts";
export { buildBanner } from "./data/pool.ts";
export { createGithubProvider, type GithubProviderOptions } from "./data/github.ts";
export type { DataProvider } from "./data/provider.ts";
export type { ArtChoice, ArtElite, ArtSize } from "./data/images.ts";
export type { VoiceLang, VoiceLine, VoicePlace, VoiceTextLang, VoiceWant } from "./data/voice.ts";
export type { Banner, Operator, Profession, Rng, TenPullResult, Tier } from "./types.ts";
