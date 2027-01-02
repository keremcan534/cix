#import "SPPhoneMix.h"
#import "PhoneMix.h"

#import <LiveKitWebRTC/LiveKitWebRTC.h>
#if __has_include(<livekit_react_native/LKAudioProcessingManager.h>)
#import <livekit_react_native/LKAudioProcessingManager.h>
#elif __has_include(<livekit-react-native/LKAudioProcessingManager.h>)
#import <livekit-react-native/LKAudioProcessingManager.h>
#else
#import "LKAudioProcessingManager.h"
#endif

@interface SPPhoneMix () <LKExternalAudioProcessingDelegate>
@end

@implementation SPPhoneMix {
  similar::PhoneMix _mix;
  BOOL _attached;
  BOOL _running;
  BOOL _voice;
}

+ (SPPhoneMix *)shared {
  static SPPhoneMix *one;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    one = [SPPhoneMix new];
  });
  return one;
}

- (instancetype)init {
  if (self = [super init]) _voice = YES;
  return self;
}

- (void)begin {
  _mix.begin();
}

- (void)attach {
  _running = YES;
  if (_attached) return;
  _attached = YES;
  [LKAudioProcessingManager.sharedInstance addCapturePostProcessor:self];
}

- (void)letGo {
  _running = NO;
  [self detachIfDone];
}

/// Not while "Sesim de gitsin" is off: the voice stays silent until the app has turned the mic off and says so, or the
/// room would suddenly hear someone who thinks they are silent.
- (void)detachIfDone {
  if (!_running && _voice) {
    if (!_attached) return;
    _attached = NO;
    [LKAudioProcessingManager.sharedInstance removeCapturePostProcessor:self];
  }
}

- (void)setVolume:(float)volume voice:(BOOL)voice {
  _voice = voice;
  _mix.wish(volume, voice);
  [self detachIfDone];
}

- (float)takePeak {
  return _mix.takePeak();
}

- (void)writeLeft:(const float *)left right:(const float *)right count:(NSInteger)count {
  _mix.write(left, right, count);
}

#pragma mark - WebRTC's audio thread

- (void)audioProcessingInitializeWithSampleRate:(size_t)sampleRateHz channels:(size_t)channels {
}

- (void)audioProcessingProcess:(LKRTCAudioBuffer *)audioBuffer {
  float *sides[2];
  const int count = (int)MIN(audioBuffer.channels, (size_t)2);
  for (int i = 0; i < count; i++) sides[i] = [audioBuffer rawBufferForChannel:i];
  _mix.frame(sides, count, (int)audioBuffer.frames);
}

- (void)audioProcessingRelease {
}

@end
