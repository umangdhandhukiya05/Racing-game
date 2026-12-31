

export const BUILDING_COLLIDER_PATTERN = /^(BLDG|TOWER)_/i
export const ROAD_TRIMESH_COLLIDER_PATTERN = /^(CITY_GROUND|ROAD_|TRACK_ROAD|RAMP_0\d|TRACK_BARRIERS)/i
export const SIDEWALK_CURB_MATERIALS = new Set([
  'MAT_Sidewalk',
  'MAT_Curb',
  'MAT_Curb_Red',
  'MAT_Curb_White',
])
export const CURB_RAMP_MATERIALS = new Set(['MAT_Curb', 'MAT_Curb_Red', 'MAT_Curb_White'])

export type StaticSurfaceKind = 'road' | 'sidewalk' | 'ramp' | 'barrier'

export function getColliderSurface(
  col: { parent: () => { userData?: unknown } | null } | null | undefined,
): StaticSurfaceKind | undefined {
  const data = col?.parent()?.userData as { surface?: StaticSurfaceKind } | undefined
  return data?.surface
}
