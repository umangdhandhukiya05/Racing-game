/**
 * Phones and tablets, which load lighter models and skip the costliest effects so they stay cool.
 * Read once at start-up, because the models begin to load before anything is on screen.
 */
export const IS_PHONE = window.matchMedia('(pointer: coarse)').matches

/** Swaps a file in /assets for its lighter copy on phones (made by scripts/build-phone-assets.mjs) */
export function deviceAsset(url: string): string {
  return IS_PHONE ? url.replace('/assets/', '/assets/phone/') : url
}

/** How often the speed, nitro and combo displays refresh */
export const HUD_FPS = IS_PHONE ? 30 : 60
