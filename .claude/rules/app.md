---
paths:
  - "app/**"
---
# App

- Expo changes with every SDK: read `https://docs.expo.dev/versions/v<major>.0.0/` for the `expo` version in
  `app/package.json` before using one of its APIs. Add packages with `npx expo install`.
- Builds go through the GitHub workflows, not EAS. `ios/` and `android/` are generated: native settings go in `app.json` and
  `app/plugins/`.
- Words are plain Turkish in the source; then `npm run i18n` lists what `i18n/en.json` and `i18n/az.json` lack. A word the
  program stores or compares goes in `raw(...)` and is drawn with `shown(...)` (`docs/DIL.md`).
- Tests are plain `node --test` over the pure modules. One that touches AsyncStorage at load needs
  `register('./api-stub-hooks.mjs')` and a dynamic import.

## Smoothness (measured on a phone; `docs/DENETIM.md` › Akıcılık)
- Expo Router ignores `freezeOnBlur`: a screen left behind another uses `HoldApp`, or it redraws on every gift.
- Decorative loops use the shared clock (`src/lib/beat.ts`), never their own `Animated.loop`.
- Use `src/components/fx/step-path.native.ts` instead of Skia's `usePathValue`, which redraws every frame.
- Format numbers with `src/lib/fast-tr.ts`: `toLocaleString('tr-TR')` costs about 1 ms each on Hermes.
