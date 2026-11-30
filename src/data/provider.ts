import type { Operator, Profession, Tier } from "../types.ts";
import type { ArtChoice } from "./images.ts";
import type { VoiceLine, VoiceWant } from "./voice.ts";

/**
 * Where operator data and images come from. The renderer and public API only
 * depend on this interface, so a consuming project can supply its own
 * (local files, a bundled snapshot, a different mirror).
 */
export interface DataProvider {
  /** All operators keyed by id. */
  getOperators(): Promise<Record<string, Operator>>;
  /** Portrait image bytes (PNG) for an operator id. */
  getPortrait(operatorId: string): Promise<Uint8Array>;
  /** Full-body art (PNG) for an operator. Falls back to the elite and size it has; the result says which. */
  getFullArt(operatorId: string, want: ArtChoice): Promise<ArtChoice & { image: Uint8Array; url: string }>;
  /** Link to the same art as `getFullArt`, without downloading it. */
  getFullArtUrl(operatorId: string, want: ArtChoice): Promise<ArtChoice & { url: string }>;
  /** Voice lines of one operator for the wanted places, with links to the mp3s. Lines with no audio in any language are left out. */
  getVoiceLines(operatorId: string, want: VoiceWant): Promise<VoiceLine[]>;
  /** Class icon image bytes (PNG) for a profession: black glyph on a white tile. */
  getClassIcon(profession: Profession): Promise<Uint8Array>;
  /** Row of white stars (PNG, transparent) for a tier. */
  getStars(tier: Tier): Promise<Uint8Array>;
  /** The game's portrait-panel image for a tier (PNG), or undefined if there is none (6-star). */
  getPanelImage(tier: Tier): Promise<Uint8Array | undefined>;
  /** White-dots-on-black halftone mask (PNG) used for the 6-star column background. */
  getHalftoneMask(): Promise<Uint8Array>;
}
