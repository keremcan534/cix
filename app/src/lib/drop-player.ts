// Ends a sound player for good (expo-audio). Its own remove() only takes it off a list on Android: the sound plays on,
// out of every volume control's reach, until the JS engine happens to collect it. Leaving a room and coming back so left
// the room's music playing under the new one (owners, 3 Dec 2026: "sonuna kadar kıssak da müzik duyuluyor").
type Player = { volume: number; pause(): void; remove(): void; release?: () => void };

export function dropPlayer(p: Player | null | undefined) {
  if (!p) return;
  // Each step on its own: one that fails (already gone) must not leave the sound on.
  for (const step of [() => p.pause(), () => void (p.volume = 0), () => p.remove(), () => p.release?.()]) {
    try {
      step();
    } catch {
      // already gone
    }
  }
}
