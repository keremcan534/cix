// Sahne (data/catalog pack 'sahne'): the big animations only someone on a mic sends (owners, 2 Dec 2026). Each plays
// once, to its end, over the sender's photo (components/room/parts SeatReaction), instead of a reaction's usual time.

/** How long each animation is (its JSON's frames / frame rate), ms. */
export const STAGE_MS: Readonly<Record<string, number>> = {
  'sahne-dj-panda': 8000,
  'sahne-zip-zip-tavsan': 8000,
  'sahne-disco-kedi': 8000,
  'sahne-civciv-shuffle': 8000,
  'sahne-minik-ejderha': 8000,
  'sahne-dansci-ayicik': 8000,
  'sahne-yakutun-nabzi': 5400,
  'sahne-ates-dalgasi': 5800,
  'sahne-patron-aura': 6200,
};
/** The pop-in before it and the fade after it. */
const AROUND_MS = 600;
/** A person's next Sahne waits this long, so nobody floods the mics. */
export const STAGE_GAP_MS = 3_000;

export const isStage = (id: string | null | undefined): id is string => !!id && Object.hasOwn(STAGE_MS, id);
/** How long it stays on the mic; undefined for any other sticker. */
export const stageStay = (id: string | null | undefined) => (isStage(id) ? STAGE_MS[id] + AROUND_MS : undefined);
