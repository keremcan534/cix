#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// The phone's sound into the mic's frames (PhoneMix.h), at LiveKit's place after all of the voice's processing. One for
/// the app's life: the volume and "Sesim de gitsin" set before it starts hold. Main thread, but for the two marked ones.
@interface SPPhoneMix : NSObject

@property(class, readonly) SPPhoneMix *shared;

/// Before a new capture: nothing left from the one before is heard.
- (void)begin;
/// On the mic's way from now on.
- (void)attach;
/// Out of the mic's way again; while "Sesim de gitsin" is off only once the app has said so (setVolume:voice:).
- (void)letGo;
- (void)setVolume:(float)volume voice:(BOOL)voice;
/// Any thread: the loudest since the last call, 0 to 1.
- (float)takePeak;
/// The capture's queue: 48 kHz, each side apart.
- (void)writeLeft:(const float *)left right:(const float *)right count:(NSInteger)count;

@end

NS_ASSUME_NONNULL_END
