// Dans Pisti's looks, a level each (docs/DANS_PISTI.md): the scenery's name and its three light colours, and what the
// lights drawn on the GPU are given (dance-lights.native.tsx).
import type { SharedValue } from 'react-native-reanimated';

export type DanceLook = { name: string; ground: [string, string]; lights: [string, string, string] };
export const DANCE_LOOKS: DanceLook[] = [
  { name: 'Disko', ground: ['#3A0F3C', '#1A0A2E'], lights: ['#FF4FA3', '#FFC94A', '#4FD8FF'] },
  { name: 'Neon', ground: ['#071E3F', '#1B0640'], lights: ['#00F0FF', '#FF2BD6', '#8B6BFF'] },
  { name: 'Şeker diyarı', ground: ['#5A2148', '#2C1238'], lights: ['#FF8AC6', '#FFD36B', '#9BE8FF'] },
  { name: 'Su altı', ground: ['#04384A', '#05163A'], lights: ['#1FE0C4', '#3BA7FF', '#C6FFF4'] },
  { name: 'Uzay', ground: ['#150A3F', '#060618'], lights: ['#9A6BFF', '#4FC3FF', '#FFD34F'] },
];
export const danceLook = (level: number) => DANCE_LOOKS[Math.min(Math.max(level, 1), DANCE_LOOKS.length) - 1];

export type DanceLightsProps = {
  w: number;
  h: number;
  level: number;
  /** The song's beat now, moving on the UI thread. */
  beat: SharedValue<number>;
  /** The floor's rise to burst for (0: none; lib/dance-core riseToShow): the lights burst when it comes. */
  burst: number;
  /** The lights burst for this rise (the floor then gives 0, so lights put up again don't burst again). */
  onBurst: (n: number) => void;
  /** The phone can't keep up with the lights: the floor draws without them. */
  onSlow: () => void;
};
