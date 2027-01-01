#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Güzellik ve filtre on my camera (docs/GUZELLIK.md): a WebRTC video effect named "similar-beauty" around the shared
/// engine (../cpp) and its Metal drawing (SBMetal). With nothing chosen, or when it can't, the frame passes as it came.
@interface SBBeauty : NSObject

@property(class, readonly) SBBeauty *shared;

/// Makes the effect known to the WebRTC library (once). NO where Metal or the library's effects aren't there.
- (BOOL)registerEffect;
/// The panel's settings, from the camera's next frame: the engine's order, -1..1; a look's numbers or none; its strength.
- (void)configureValues:(NSArray<NSNumber *> *)values look:(NSArray<NSNumber *> *)look strength:(float)strength;
/// The picture this many times nearer (1: whole .. 3), with or without the other effects.
- (void)setZoom:(float)times NS_SWIFT_NAME(setZoom(_:));
/// The camera's picture before the effects, upright, as a JPEG data address; nil when no camera is running.
- (nullable NSString *)original;
/// step, mean ms, faces, the networks' ms, frames; nil when the engine isn't at work.
- (nullable NSArray<NSNumber *> *)stats;

@end

NS_ASSUME_NONNULL_END
