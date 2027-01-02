#pragma once

// The phone's sound on its way into the mic's frames, as Android's PhoneMix.kt. The capture's queue writes 48 kHz
// samples, WebRTC's audio thread takes them 10 ms at a time and adds them to the voice, after everything that cleans it:
// the music is never treated as noise, and the voice's own settings stay as they are. One writer and one reader, no
// locks: the audio thread never waits. No library here, so tests/native/phone-mix.cpp runs it on any computer.
namespace similar {

class PhoneMix {
 public:
  /// How loud the phone's sound goes to the room (0 to 1), and whether my voice goes along with it.
  void wish(float volume, bool voice) {
    volume = volume > 0 ? (volume < 1 ? volume : 1) : 0;
    __atomic_store(&volume_, &volume, __ATOMIC_RELAXED);
    __atomic_store_n(&voice_, voice ? 1 : 0, __ATOMIC_RELAXED);
  }

  /// Before a new capture: nothing left from the one before is heard.
  void begin() {
    put_peak(0);
    __atomic_store_n(&fresh_, 1, __ATOMIC_RELEASE);
  }

  /// The loudest sample since the last call, 0 to 1: tells whether an app really gives its sound.
  float takePeak() {
    const float p = peak();
    put_peak(0);
    return p < 1 ? p : 1;
  }

  /// Capture queue: `count` samples of each side, -1 to 1, sent as their mean (the mic's track is mono).
  void write(const float *left, const float *right, long count) {
    const long long from = written_;
    float top = peak();
    for (long i = 0; i < count; i++) {
      const float v = (left[i] + right[i]) * 0.5f;
      ring_[(from + i) & MASK] = v * FULL;
      const float loud = v < 0 ? -v : v;
      if (loud > top) top = loud;
    }
    put_peak(top);
    __atomic_store_n(&written_, from + count, __ATOMIC_RELEASE);
  }

  /// Audio thread: a 10 ms mic frame, 16-bit sized floats (480 at 48 kHz; fewer when the engine runs slower).
  void frame(float *const *sides, int count, int frames) {
    if (frames <= 0 || frames > FRAME) return;
    const bool music = ready();
    float gain_to = 0;
    if (music) __atomic_load(&volume_, &gain_to, __ATOMIC_RELAXED);
    // A gap in the sound starts again from silence, so it doesn't click in.
    if (!music) gain_ = 0;
    const float voice_to = __atomic_load_n(&voice_, __ATOMIC_RELAXED) ? 1.0f : 0.0f;
    // Nothing to add and nothing to hold back: the voice stays exactly as it came.
    if (music || voice_gain_ != 1 || voice_to != 1) {
      const float step = static_cast<float>(FRAME) / frames;
      for (int i = 0; i < frames; i++) {
        const float part = (i + 1.0f) / frames;
        const float held = voice_gain_ + (voice_to - voice_gain_) * part;
        const float add = music ? ring_[(taken_ + static_cast<int>(i * step)) & MASK] * (gain_ + (gain_to - gain_) * part) : 0;
        for (int s = 0; s < count; s++) {
          const float v = sides[s][i] * held + add;
          sides[s][i] = v > FULL ? FULL : v < -FULL ? -FULL : v;
        }
      }
    }
    gain_ = gain_to;
    voice_gain_ = voice_to;
    if (music) taken_ += FRAME;
  }

 private:
  static constexpr int FRAME = 480;
  /// About 1.4 s at 48 kHz; a power of two.
  static constexpr long SIZE = 1 << 16;
  static constexpr long long MASK = SIZE - 1;
  /// 60 ms behind the capture, so its bursts leave no gaps; never more than 250 ms.
  static constexpr long long BEHIND = 48 * 60;
  static constexpr long long MOST = 48 * 250;
  static constexpr float FULL = 32767;

  float peak() {
    float p;
    __atomic_load(&peak_, &p, __ATOMIC_RELAXED);
    return p;
  }
  void put_peak(float p) { __atomic_store(&peak_, &p, __ATOMIC_RELAXED); }

  /// Whether 10 ms of the phone's sound waits.
  bool ready() {
    const int fresh = __atomic_exchange_n(&fresh_, 0, __ATOMIC_ACQ_REL);
    const long long end = __atomic_load_n(&written_, __ATOMIC_ACQUIRE);
    if (fresh) {
      flowing_ = false;
      taken_ = end;
    }
    const long long waiting = end - taken_;
    if (!flowing_) {
      if (waiting < BEHIND) return false;
      flowing_ = true;
      taken_ = end - BEHIND;
      return true;
    }
    // The mic was off for a while, or the two clocks ran apart: on from the newest sound.
    if (waiting > MOST) {
      taken_ = end - BEHIND;
    } else if (waiting < FRAME) {
      flowing_ = false;
      return false;
    }
    return true;
  }

  float ring_[SIZE] = {};
  long long written_ = 0;
  float volume_ = 1;
  float peak_ = 0;
  int voice_ = 1;
  int fresh_ = 1;
  // The audio thread's own.
  long long taken_ = 0;
  bool flowing_ = false;
  float gain_ = 0;
  float voice_gain_ = 1;
};

}  // namespace similar
