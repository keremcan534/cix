// The drawing on Metal: the passes of ../cpp/sb_gl.cpp, from the camera's NV12 picture to another one.
#import <CoreVideo/CoreVideo.h>
#import <Metal/Metal.h>
#include "../cpp/sb_core.h"

@interface SBMetal : NSObject

/// Compiles the shaders (a few hundred ms the first time): not on the camera's thread. Nil when the phone can't.
- (nullable instancetype)init;
/// Whether this kind of picture can be drawn (NV12 of either range).
+ (BOOL)takes:(nonnull CVPixelBufferRef)picture;
/// A new picture (the caller releases it); null with `failed` NO when there was nothing to draw.
- (nullable CVPixelBufferRef)draw:(nonnull CVPixelBufferRef)picture
                           engine:(nonnull SbEngine *)engine
                         rotation:(int)rotation
                               ms:(double)ms
                           failed:(nonnull BOOL *)failed CF_RETURNS_RETAINED;
/// The last frame as it came, upright by its rotation, RGBA from its first row.
- (nullable NSData *)originalWidth:(int)width height:(int)height rotation:(int)rotation;

@end
