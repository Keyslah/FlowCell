// Generated from Key Studio renders (Shrubland Australian Ground Fine Gravel Dry 02: Quixel xilxcbw, Fab 4dea20d4-49cf-4288-b2fb-e2f72d7402a9; rail-matched button underside and cast shadows) by main-texture-sample; do not edit by hand.
// The Main key geometry and picture bounds with 12-frame travel (12 of the 20 rendered frames); numbered keys (k100-5 ...) are their base key
// with the texture cut from another place, so keys of one width can each draw their own picture.
import type { RenderedKeySet } from "./renderedKeys";
import { registerBundledKeySprite } from "./trustedKeySprites";

import { SHRUBLAND_GRAVEL_KEYS_PART_1 } from "./shrublandAustralianGravelKeysPart1";
import { SHRUBLAND_GRAVEL_KEYS_PART_2 } from "./shrublandAustralianGravelKeysPart2";
import { SHRUBLAND_GRAVEL_KEYS_PART_3 } from "./shrublandAustralianGravelKeysPart3";
import { SHRUBLAND_GRAVEL_KEYS_PART_4 } from "./shrublandAustralianGravelKeysPart4";

export const SHRUBLAND_AUSTRALIAN_GRAVEL_KEYS: RenderedKeySet = {
  ...SHRUBLAND_GRAVEL_KEYS_PART_1,
  ...SHRUBLAND_GRAVEL_KEYS_PART_2,
  ...SHRUBLAND_GRAVEL_KEYS_PART_3,
  ...SHRUBLAND_GRAVEL_KEYS_PART_4,
};

for (const key of Object.values(SHRUBLAND_AUSTRALIAN_GRAVEL_KEYS)) {
  if (key.spriteUrl) registerBundledKeySprite(key.spriteUrl);
}
