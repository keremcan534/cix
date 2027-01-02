// What the iPhone's Telefon sesi does to the mic's frames (modules/similar-phone-sound/ios/PhoneMix.h), run on the
// computer by tests/phone-sound-iphone.test.ts. It answers with the number of the first rule that doesn't hold; no
// library is used, so any C++ compiler can build it.
#include "../../modules/similar-phone-sound/ios/PhoneMix.h"

#ifdef _MSC_VER
extern "C" int _fltused = 0;
#endif

namespace {
const int TEN_MS = 480;
float voice[TEN_MS], other[TEN_MS], left[48000], right[48000];
similar::PhoneMix mix;

bool near(float a, float b) { return a - b < 1 && b - a < 1; }
void speak(float v) {
  for (int i = 0; i < TEN_MS; i++) voice[i] = other[i] = v;
}
void play(float l, float r, int count) {
  for (int i = 0; i < count; i++) left[i] = l, right[i] = r;
  mix.write(left, right, count);
}
void frame(int count = TEN_MS) {
  float *one[] = {voice};
  mix.frame(one, 1, count);
}
bool all(float v, int count = TEN_MS) {
  for (int i = 0; i < count; i++)
    if (!near(voice[i], v)) return false;
  return true;
}

int run() {
  // 1: nothing plays: the voice passes exactly as it came.
  for (int i = 0; i < TEN_MS; i++) voice[i] = i * 3.25f - 700;
  frame();
  for (int i = 0; i < TEN_MS; i++)
    if (voice[i] != i * 3.25f - 700) return 1;

  // 2: too little to play without gaps yet: it waits.
  mix.begin();
  mix.wish(0.5f, true);
  frame();
  play(0.2f, 0.4f, TEN_MS);
  speak(1000);
  frame();
  if (!all(1000)) return 2;

  // 3: the phone's sound comes in from silence, then is added to the voice at the slider's height, both sides' mean.
  play(0.2f, 0.4f, TEN_MS * 9);
  speak(1000);
  frame();
  if (!(voice[0] < 1100) || !near(voice[TEN_MS - 1], 1000 + 0.3f * 0.5f * 32767)) return 3;
  speak(1000);
  frame();
  if (!all(1000 + 0.3f * 0.5f * 32767)) return 4;

  // 5: "Sesim de gitsin" off: my voice fades within 10 ms, then only the phone's sound goes.
  mix.wish(0.5f, false);
  speak(1000);
  frame();
  speak(1000);
  frame();
  if (!all(0.3f * 0.5f * 32767)) return 5;

  // 6: and it stays held back when the sound ends, until told otherwise.
  for (int i = 0; i < 20; i++) speak(1000), frame();
  if (!all(0)) return 6;
  mix.wish(0.5f, true);
  frame();
  speak(1000);
  frame();
  if (!all(1000)) return 7;

  // 8: too loud together: it stops at the top, never turns over.
  mix.wish(1, true);
  play(1, 1, TEN_MS * 10);
  speak(30000);
  frame();
  speak(30000);
  frame();
  if (!all(32767)) return 8;

  // 9: the mic was off for a second: on from the newest sound, not a second behind.
  mix.begin();
  frame();
  play(0.1f, 0.1f, 48000 - TEN_MS * 8);
  play(0.5f, 0.5f, TEN_MS * 8);
  frame();
  speak(0);
  frame();
  if (!all(0.5f * 32767)) return 9;

  // 15: the same while it was already playing (nobody takes frames while the mic is off).
  play(0.5f, 0.5f, TEN_MS * 10);
  speak(0);
  frame();
  play(0.1f, 0.1f, TEN_MS * 30);
  play(0.25f, 0.25f, TEN_MS * 8);
  speak(0);
  frame();
  speak(0);
  frame();
  if (!all(0.25f * 32767)) return 15;

  // 10: a new start never plays what was left of the one before.
  play(0.5f, 0.5f, TEN_MS * 10);
  mix.begin();
  speak(1000);
  frame();
  if (!all(1000)) return 10;

  // 11: a slower mic (a Bluetooth headset's, 160 in 10 ms) takes the same 10 ms of the phone's sound.
  play(0.25f, 0.25f, TEN_MS * 8);
  int frames = 0;
  while (frames < 100) {
    speak(0);
    frame(160);
    if (frames && all(0, 160)) break;
    frames++;
  }
  if (frames < 5 || frames > 8) return 11;

  // 12: a mic of two sides gets it on both.
  play(0.25f, 0.25f, TEN_MS * 10);
  speak(0);
  float *two[] = {voice, other};
  mix.frame(two, 2, TEN_MS);
  mix.frame(two, 2, TEN_MS);
  for (int i = 0; i < TEN_MS; i++)
    if (voice[i] != other[i]) return 12;

  // 13: the loudest since the last look, 0 to 1; then it starts over.
  mix.takePeak();
  play(-0.6f, -0.6f, TEN_MS);
  if (!(mix.takePeak() > 0.59f) || mix.takePeak() != 0) return 13;

  // 14: a size it doesn't know is left alone.
  speak(5);
  frame(481);
  frame(0);
  if (!all(5)) return 14;
  return 0;
}
}  // namespace

int main() { return run(); }
