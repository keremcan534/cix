// The covers a couple can pick for their İlişki Merkezi and relationship card (server/api/relationship-life.mjs
// REL_COVERS; docs/ILISKI_SISTEMI_PLAN.md, Faz 4), drawn as gradients: no pictures to download, and the words on them
// stay light in both schemes. No purple (the palette's rule).
export const COVER_COLORS: Record<string, readonly [string, string, string]> = {
  gul: ['#9E0A62', '#5E1146', '#3A0F2C'],
  gece: ['#1D2E5C', '#14213D', '#0B132B'],
  deniz: ['#0E7490', '#155E75', '#083344'],
  gunbatimi: ['#E0581C', '#B3245E', '#5C1631'],
  altin: ['#B7791F', '#7A4E10', '#3D2A06'],
  kar: ['#5D7A93', '#3F566B', '#22313F'],
};
/** A cover's colours (the default rose for none or one this app doesn't know). */
export const coverColors = (key: string | null | undefined) => COVER_COLORS[key ?? ''] ?? COVER_COLORS.gul;
