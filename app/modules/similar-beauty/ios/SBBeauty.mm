#import "SBBeauty.h"
#import "SBMetal.h"

#import <LiveKitWebRTC/RTCCVPixelBuffer.h>
#import <LiveKitWebRTC/RTCCameraVideoCapturer.h>
#import <LiveKitWebRTC/RTCVideoCapturer.h>
#import <LiveKitWebRTC/RTCVideoFrame.h>
#import <AVFoundation/AVFoundation.h>
#import <Accelerate/Accelerate.h>
#import <CoreImage/CoreImage.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
#include <atomic>
#include <mutex>
#include <vector>
#include "../cpp/sb_nets.h"

namespace {
const double IDLE_S = 10;
const int MAX_FAILURES = 30;
/// Frames iOS refuses to draw behind the app before the effects rest until the return.
const int MAX_REFUSED = 5;
/// The long side of what "Karşılaştır" shows.
const int ORIGINAL_SIDE = 960;

void *read_model(void *, const char *name, size_t *size) {
  // With the app's pods as static libraries the models' bundle lies in the app itself.
  NSBundle *home = [NSBundle bundleForClass:SBBeauty.class];
  NSURL *at = [home URLForResource:@"SimilarBeautyModels" withExtension:@"bundle"]
      ?: [NSBundle.mainBundle URLForResource:@"SimilarBeautyModels" withExtension:@"bundle"];
  NSData *d = at ? [NSData dataWithContentsOfURL:[at URLByAppendingPathComponent:@(name)]] : nil;
  void *b = d.length ? malloc(d.length) : nullptr;
  if (!b) {
    NSLog(@"SimilarBeauty: %s isn't in the app", name);
    return nullptr;
  }
  memcpy(b, d.bytes, d.length);
  *size = d.length;
  return b;
}

bool nv12(CVPixelBufferRef p) {
  OSType f = CVPixelBufferGetPixelFormatType(p);
  return f == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange || f == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange;
}

/// The part at (x, y), w × h of `in` over the whole of `out`, without the graphics chip, which iOS may refuse behind the app.
bool stretch(CVPixelBufferRef in, CVPixelBufferRef out, size_t x, size_t y, size_t w, size_t h) {
  if (CVPixelBufferLockBaseAddress(in, kCVPixelBufferLock_ReadOnly) != kCVReturnSuccess) return false;
  bool ok = CVPixelBufferLockBaseAddress(out, 0) == kCVReturnSuccess;
  if (ok) {
    for (size_t i = 0; i < 2 && ok; i++) {  // brightness, then the colours at half the size
      size_t row = CVPixelBufferGetBytesPerRowOfPlane(in, i), half = i ? 2 : 1;  // a colour cell is two bytes
      uint8_t *from = static_cast<uint8_t *>(CVPixelBufferGetBaseAddressOfPlane(in, i)) + y / half * row + x / half * half;
      vImage_Buffer a = {from, h / half, w / half, row};
      vImage_Buffer b = {CVPixelBufferGetBaseAddressOfPlane(out, i), CVPixelBufferGetHeightOfPlane(out, i),
                         CVPixelBufferGetWidthOfPlane(out, i), CVPixelBufferGetBytesPerRowOfPlane(out, i)};
      ok = (i ? vImageScale_CbCr8(&a, &b, nullptr, kvImageNoFlags) : vImageScale_Planar8(&a, &b, nullptr, kvImageNoFlags)) == kvImageNoError;
    }
    CVPixelBufferUnlockBaseAddress(out, 0);
  }
  CVPixelBufferUnlockBaseAddress(in, kCVPixelBufferLock_ReadOnly);
  return ok;
}
}  // namespace

/// What the WebRTC library calls (its VideoFrameProcessorDelegate; found by name, so a library without it only leaves
/// the effect out).
@interface SBBeauty ()
- (LKRTCVideoFrame *)capturer:(LKRTCVideoCapturer *)capturer didCaptureVideoFrame:(LKRTCVideoFrame *)frame;
@end

@implementation SBBeauty {
  std::mutex _lock;  // everything below but the atomics
  std::vector<float> _values, _look;
  float _strength;
  bool _fresh;  // settings the engine hasn't seen
  SBMetal *_metal;
  SbEngine *_engine;
  SbNets *_nets;
  __weak LKRTCVideoCapturer *_owner;
  int _width, _height, _rotation, _failures;
  double _last;
  bool _watching;
  std::atomic<bool> _on, _broken, _away, _opening;
  std::atomic<bool> _armed, _shown, _blocked;  // CameraAway; blocked: iOS refuses the drawing behind the app
  std::atomic<int> _refused;
  LKRTCVideoFrame *_sent;  // the camera's thread only: the last frame with its effects, while armed
  std::atomic<float> _zoom;
  CIContext *_lens;  // the camera's thread only, these three
  CVPixelBufferPoolRef _pool;
  size_t _poolWidth, _poolHeight;
  OSType _poolFormat;
  dispatch_queue_t _work;
  BOOL _registered;
}

+ (SBBeauty *)shared {
  static SBBeauty *one;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ one = [SBBeauty new]; });
  return one;
}

- (instancetype)init {
  if ((self = [super init])) {
    _zoom = 1;
    _work = dispatch_queue_create("online.similarclub.beauty", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INITIATED, 0));
    // An app in the background may not draw: its frames pass as they are, and that is no failure. Behind the window of
    // CameraAway it is tried (Apple names MTKView for such windows since iOS 18) and given up when iOS refuses.
    NSNotificationCenter *n = NSNotificationCenter.defaultCenter;
    [n addObserver:self selector:@selector(away) name:UIApplicationDidEnterBackgroundNotification object:nil];
    [n addObserver:self selector:@selector(back) name:UIApplicationWillEnterForegroundNotification object:nil];
  }
  return self;
}

- (void)setZoom:(float)times { _zoom = MAX(1.f, MIN(3.f, times)); }

- (void)away { _away = true; }
- (void)back {
  _away = false;
  _blocked = false;
  _refused = 0;
}

- (void)setArmed:(BOOL)on { _armed = on; }
- (void)setShown:(BOOL)on {
  if (on) {
    _blocked = false;
    _refused = 0;
  }
  _shown = on;
}

- (BOOL)registerEffect {
  @synchronized(self) {
    if (_registered) return YES;
    Class provider = NSClassFromString(@"ProcessorProvider");
    SEL add = NSSelectorFromString(@"addProcessor:forName:");
    if (![provider respondsToSelector:add] || !MTLCreateSystemDefaultDevice()) return NO;
    using Add = void (*)(Class, SEL, id, NSString *);
    reinterpret_cast<Add>([provider methodForSelector:add])(provider, add, self, @"similar-beauty");
    return _registered = YES;
  }
}

- (void)configureValues:(NSArray<NSNumber *> *)values look:(NSArray<NSNumber *> *)look strength:(float)strength {
  // A list longer or shorter than this build knows (an update of the app's other half) gives what both know.
  std::vector<float> v(SB_PARAMS, 0.f), g;
  bool on = false;
  for (NSUInteger i = 0; i < values.count && i < SB_PARAMS; i++) {
    v[i] = values[i].floatValue;
    on = on || v[i] != 0;
  }
  if (look.count) {
    g.assign(SB_GRADES, 0.f);
    for (NSUInteger i = 0; i < look.count && i < SB_GRADES; i++) g[i] = look[i].floatValue;
    on = on || strength > 0;
  }
  {
    std::lock_guard<std::mutex> l(_lock);
    _values = v;
    _look = g;
    _strength = strength;
    _fresh = true;
  }
  _on = on;
}

/// The engine and its shaders, made off the camera's thread; until they are there the camera goes on as it is.
- (void)open {
  if (_opening.exchange(true)) return;
  dispatch_async(_work, ^{
    SBMetal *m = [SBMetal new];
    if (!m) {
      self->_broken = true;
    } else {
      std::lock_guard<std::mutex> l(self->_lock);
      self->_metal = m;
      self->_nets = sb_nets_create(read_model, nullptr);
      self->_engine = sb_create(sb_nets_run, self->_nets, 0);
      self->_fresh = true;
      self->_last = CACurrentMediaTime();
      [self watch];
    }
    self->_opening = false;
  });
}

/// Ten seconds after the last frame the engine, its networks and its pictures go. Under the lock.
- (void)watch {
  if (_watching) return;
  _watching = true;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, int64_t(IDLE_S * NSEC_PER_SEC)), _work, ^{
    std::lock_guard<std::mutex> l(self->_lock);
    self->_watching = false;
    if (!self->_engine) return;
    if (CACurrentMediaTime() - self->_last < IDLE_S) return [self watch];
    sb_destroy(self->_engine);  // its threads end before the networks they use
    sb_nets_destroy(self->_nets);
    self->_engine = nullptr;
    self->_nets = nullptr;
    self->_metal = nil;
    self->_width = self->_height = 0;
  });
}

- (LKRTCVideoFrame *)capturer:(LKRTCVideoCapturer *)capturer didCaptureVideoFrame:(LKRTCVideoFrame *)frame {
  LKRTCVideoFrame *made = nil;
  // The blink between leaving the app and the window: nothing can be drawn yet, and a bare face isn't shown instead.
  if (!(_away && _armed && _on && !_shown)) made = [self beautified:frame from:capturer];
  if (!made && _sent) return [[LKRTCVideoFrame alloc] initWithBuffer:_sent.buffer rotation:_sent.rotation timeStampNs:frame.timeStampNs];
  made = [self zoomed:made ?: frame];
  _sent = _armed ? made : nil;
  void (^show)(CVPixelBufferRef, int, BOOL) = self.onPicture;
  if (show && [(id)made.buffer isKindOfClass:LKRTCCVPixelBuffer.class]) {
    BOOL front = NO;
    if ([capturer isKindOfClass:LKRTCCameraVideoCapturer.class]) {
      AVCaptureInput *input = ((LKRTCCameraVideoCapturer *)capturer).captureSession.inputs.firstObject;
      front = [input isKindOfClass:AVCaptureDeviceInput.class] && ((AVCaptureDeviceInput *)input).device.position == AVCaptureDevicePositionFront;
    }
    show(((LKRTCCVPixelBuffer *)made.buffer).pixelBuffer, int(made.rotation), front);
  }
  return made;
}

/// The picture's middle, drawn into a buffer of the frame's own size: the encoder never starts anew, and the library's
/// own fitting reads a whole picture (it counts a crop in the frame's size, not in the cropped part's).
- (LKRTCVideoFrame *)zoomed:(LKRTCVideoFrame *)frame {
  const float z = _zoom;
  const bool away = _away;
  if (z <= 1 || (away && !_armed) || ![(id)frame.buffer isKindOfClass:LKRTCCVPixelBuffer.class]) return frame;
  @autoreleasepool {
    LKRTCCVPixelBuffer *in = (LKRTCCVPixelBuffer *)frame.buffer;
    const size_t w = size_t(in.width), h = size_t(in.height);
    const OSType format = CVPixelBufferGetPixelFormatType(in.pixelBuffer);
    if (away && !nv12(in.pixelBuffer)) return frame;
    if (!_pool || _poolWidth != w || _poolHeight != h || _poolFormat != format) {
      CVPixelBufferPoolRelease(_pool);
      _pool = nullptr;
      NSDictionary *like = @{
        (id)kCVPixelBufferWidthKey : @(w),
        (id)kCVPixelBufferHeightKey : @(h),
        (id)kCVPixelBufferPixelFormatTypeKey : @(format),
        (id)kCVPixelBufferIOSurfacePropertiesKey : @{},
        (id)kCVPixelBufferMetalCompatibilityKey : @YES,
      };
      if (CVPixelBufferPoolCreate(nullptr, nullptr, (__bridge CFDictionaryRef)like, &_pool) != kCVReturnSuccess) return frame;
      _poolWidth = w;
      _poolHeight = h;
      _poolFormat = format;
    }
    CVPixelBufferRef out = nullptr;
    if (CVPixelBufferPoolCreatePixelBuffer(nullptr, _pool, &out) != kCVReturnSuccess) return frame;
    if (away) {
      // Whole colour cells only: even sides.
      const size_t pw = size_t(in.cropWidth / z) & ~size_t(1), ph = size_t(in.cropHeight / z) & ~size_t(1);
      const size_t px = (size_t(in.cropX) + (size_t(in.cropWidth) - pw) / 2) & ~size_t(1);
      const size_t py = (size_t(in.cropY) + (size_t(in.cropHeight) - ph) / 2) & ~size_t(1);
      if (!stretch(in.pixelBuffer, out, px, py, pw, ph)) {
        CVPixelBufferRelease(out);
        return frame;
      }
      return [self frame:frame with:out from:in.pixelBuffer];
    }
    // No colour matching: the numbers go through as they are.
    if (!_lens) _lens = [CIContext contextWithOptions:@{kCIContextWorkingColorSpace : NSNull.null, kCIContextCacheIntermediates : @NO}];
    CIImage *all = [CIImage imageWithCVPixelBuffer:in.pixelBuffer options:@{kCIImageColorSpace : NSNull.null}];
    const CGFloat cw = in.cropWidth / z, ch = in.cropHeight / z;
    // Core Image counts from the bottom.
    const CGFloat x = in.cropX + (in.cropWidth - cw) / 2;
    const CGFloat y = CVPixelBufferGetHeight(in.pixelBuffer) - in.cropY - (in.cropHeight + ch) / 2;
    CIImage *near = [all imageByApplyingTransform:CGAffineTransformConcat(CGAffineTransformMakeTranslation(-x, -y), CGAffineTransformMakeScale(w / cw, h / ch))];
    [_lens render:near toCVPixelBuffer:out bounds:CGRectMake(0, 0, w, h) colorSpace:nil];
    return [self frame:frame with:out from:in.pixelBuffer];
  }
}

/// `frame` with the picture `out` (released here), which was made of `from`.
- (LKRTCVideoFrame *)frame:(LKRTCVideoFrame *)frame with:(CVPixelBufferRef)out from:(CVPixelBufferRef)from {
  CVBufferPropagateAttachments(from, out);
  LKRTCCVPixelBuffer *buffer = [[LKRTCCVPixelBuffer alloc] initWithPixelBuffer:out];
  CVPixelBufferRelease(out);
  return [[LKRTCVideoFrame alloc] initWithBuffer:buffer rotation:frame.rotation timeStampNs:frame.timeStampNs];
}

/// Nil: refused behind the app just now, the last good frame is sent again.
- (nullable LKRTCVideoFrame *)beautified:(LKRTCVideoFrame *)frame from:(LKRTCVideoCapturer *)capturer {
  if (!_on || _broken || (_away && (!_shown || _blocked)) || ![(id)frame.buffer isKindOfClass:LKRTCCVPixelBuffer.class]) return frame;
  LKRTCCVPixelBuffer *in = (LKRTCCVPixelBuffer *)frame.buffer;
  if (![SBMetal takes:in.pixelBuffer]) return frame;
  std::lock_guard<std::mutex> l(_lock);
  if (!_engine) {
    [self open];
    return frame;
  }
  @autoreleasepool {
    if (_fresh) {
      sb_set(_engine, _values.data(), _look.empty() ? nullptr : _look.data(), _strength);
      _fresh = false;
    }
    if (_owner != capturer) {
      sb_reset(_engine);
      _owner = capturer;
    }
    double t0 = CACurrentMediaTime();
    BOOL failed = NO;
    CVPixelBufferRef out = [_metal draw:in.pixelBuffer engine:_engine rotation:int(frame.rotation) ms:t0 * 1000 failed:&failed];
    _last = CACurrentMediaTime();
    if (!out) {
      if (failed && !_away && ++_failures > MAX_FAILURES) {
        _broken = true;
        NSLog(@"SimilarBeauty: the beauty engine is off for this run");
      }
      if (failed && _away && _armed) {
        if (++_refused < MAX_REFUSED) return nil;
        _blocked = true;
        NSLog(@"SimilarBeauty: iOS doesn't draw behind the app, the effects rest until the return");
      }
      return frame;
    }
    _failures = 0;
    _refused = 0;
    sb_done(_engine, float((_last - t0) * 1000), [self heat]);
    _width = int(CVPixelBufferGetWidth(out));
    _height = int(CVPixelBufferGetHeight(out));
    _rotation = int(frame.rotation);
    LKRTCCVPixelBuffer *buffer = [[LKRTCCVPixelBuffer alloc] initWithPixelBuffer:out
                                                                    adaptedWidth:in.width
                                                                   adaptedHeight:in.height
                                                                       cropWidth:in.cropWidth
                                                                      cropHeight:in.cropHeight
                                                                           cropX:in.cropX
                                                                           cropY:in.cropY];
    CVPixelBufferRelease(out);
    return [[LKRTCVideoFrame alloc] initWithBuffer:buffer rotation:frame.rotation timeStampNs:frame.timeStampNs];
  }
}

/// How hot the phone says it is: 0 cool, 1 light, 2 warm, 3 hot.
- (int)heat {
  switch (NSProcessInfo.processInfo.thermalState) {
    case NSProcessInfoThermalStateNominal: return 0;
    case NSProcessInfoThermalStateFair: return 1;
    case NSProcessInfoThermalStateSerious: return 2;
    default: return 3;
  }
}

- (NSString *)original {
  NSData *px = nil;
  int w = 0, h = 0;
  {
    std::lock_guard<std::mutex> l(_lock);
    if (!_metal || !_width || _away || CACurrentMediaTime() - _last > 1) return nil;
    bool turned = _rotation % 180 != 0;
    w = turned ? _height : _width;
    h = turned ? _width : _height;
    float k = MIN(1.f, float(ORIGINAL_SIDE) / MAX(w, h));
    w = MAX(2, int(w * k));
    h = MAX(2, int(h * k));
    px = [_metal originalWidth:w height:h rotation:_rotation];
  }
  if (!px) return nil;
  CGDataProviderRef from = CGDataProviderCreateWithCFData((__bridge CFDataRef)px);
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  CGImageRef image = CGImageCreate(w, h, 8, 32, size_t(w) * 4, space, CGBitmapInfo(kCGImageAlphaNoneSkipLast), from, nullptr, false, kCGRenderingIntentDefault);
  const float z = _zoom;
  if (image && z > 1) {
    CGImageRef near = CGImageCreateWithImageInRect(image, CGRectMake(w * (1 - 1 / z) / 2, h * (1 - 1 / z) / 2, w / z, h / z));
    if (near) {
      CGImageRelease(image);
      image = near;
    }
  }
  NSData *jpeg = image ? UIImageJPEGRepresentation([UIImage imageWithCGImage:image], 0.82) : nil;
  CGImageRelease(image);
  CGColorSpaceRelease(space);
  CGDataProviderRelease(from);
  return jpeg ? [@"data:image/jpeg;base64," stringByAppendingString:[jpeg base64EncodedStringWithOptions:0]] : nil;
}

- (NSArray<NSNumber *> *)stats {
  std::lock_guard<std::mutex> l(_lock);
  if (!_engine) return nil;
  float s[8] = {};
  sb_stats(_engine, s);
  NSMutableArray *a = [NSMutableArray array];
  for (float x : s) [a addObject:@(x)];
  return a;
}

@end
