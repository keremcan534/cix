#import "SBMetal.h"
#include <vector>
#include "SBShaders.h"

namespace {
const float QUAD[] = {0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1};

struct Kind { float a[4], b[4]; };
Kind kind_of(CVPixelBufferRef p) {
  Kind k = {{0.299f, 0.114f, 0, 1}, {128 / 255.f, 1, 0, 0}};
  CFTypeRef m = CVBufferCopyAttachment(p, kCVImageBufferYCbCrMatrixKey, nullptr);
  if (m) {
    if (CFEqual(m, kCVImageBufferYCbCrMatrix_ITU_R_709_2)) { k.a[0] = 0.2126f; k.a[1] = 0.0722f; }
    CFRelease(m);
  }
  if (CVPixelBufferGetPixelFormatType(p) == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange) {
    k.a[2] = 16 / 255.f;
    k.a[3] = 219 / 255.f;
    k.b[1] = 224 / 255.f;
  }
  return k;
}
struct Cut { float x[4], y[4], s[4]; };
Cut cut_of(const float m[6], float a, float b) {
  return {{m[0], m[1], m[2], 0}, {m[3], m[4], m[5], 0}, {m[0] * a, m[3] * a, m[1] * b, m[4] * b}};
}
}  // namespace

@implementation SBMetal {
  id<MTLDevice> _device;
  id<MTLCommandQueue> _queue;
  id<MTLSamplerState> _sampler;
  id<MTLRenderPipelineState> _in, _y, _c, _crop, _copy, _soft, _paint, _blur, _back, _spread, _final;
  id<MTLTexture> _full, _out, _small[2], _mask[2], _behind[2], _cut[SB_MAX_FACES + 2], _lut, _seg;
  int _lutVersion, _segVersion;
  CVMetalTextureCacheRef _cache;
  CVPixelBufferPoolRef _pool;
  int _poolWidth, _poolHeight;
  OSType _poolFormat;
  std::vector<uint8_t> _px;
}

- (instancetype)init {
  if (!(self = [super init])) return nil;
  _device = MTLCreateSystemDefaultDevice();
  _queue = [_device newCommandQueue];
  if (!_queue) return nil;
  NSError *error = nil;
  id<MTLLibrary> lib = [_device newLibraryWithSource:@(sb_metal_source().c_str()) options:nil error:&error];
  if (!lib) {
    NSLog(@"SimilarBeauty: the shaders didn't compile: %@", error);
    return nil;
  }
  MTLSamplerDescriptor *s = [MTLSamplerDescriptor new];
  s.minFilter = s.magFilter = MTLSamplerMinMagFilterLinear;
  s.sAddressMode = s.tAddressMode = s.rAddressMode = MTLSamplerAddressModeClampToEdge;
  _sampler = [_device newSamplerStateWithDescriptor:s];
  const MTLPixelFormat RGBA = MTLPixelFormatRGBA8Unorm;
  _in = [self pipe:@"e_in" from:lib to:RGBA list:NO];
  _y = [self pipe:@"e_y" from:lib to:MTLPixelFormatR8Unorm list:NO];
  _c = [self pipe:@"e_c" from:lib to:MTLPixelFormatRG8Unorm list:NO];
  _crop = [self pipe:@"e_crop" from:lib to:RGBA list:NO];
  _copy = [self pipe:@"e_copy" from:lib to:RGBA list:NO];
  _soft = [self pipe:@"e_soft" from:lib to:RGBA list:NO];
  _paint = [self pipe:@"e_paint" from:lib to:RGBA list:YES];
  _blur = [self pipe:@"e_blur" from:lib to:RGBA list:NO];
  _back = [self pipe:@"e_back" from:lib to:RGBA list:NO];
  _spread = [self pipe:@"e_spread" from:lib to:RGBA list:NO];
  _final = [self pipe:@"e_final" from:lib to:RGBA list:NO];
  if (!(_in && _y && _c && _crop && _copy && _soft && _paint && _blur && _back && _spread && _final && _sampler)) return nil;
  if (CVMetalTextureCacheCreate(nullptr, nullptr, _device, nullptr, &_cache) != kCVReturnSuccess) return nil;
  // Something is always there to read, whatever a pass leaves out.
  MTLTextureDescriptor *d = [MTLTextureDescriptor new];
  d.textureType = MTLTextureType3D;
  d.pixelFormat = RGBA;
  d.width = d.height = d.depth = SB_LUT;
  _lut = [_device newTextureWithDescriptor:d];
  MTLTextureDescriptor *g = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatR8Unorm width:256 height:256 mipmapped:NO];
  _seg = [_device newTextureWithDescriptor:g];
  _lutVersion = _segVersion = -1;
  return _lut && _seg ? self : nil;
}

- (void)dealloc {
  if (_pool) CVPixelBufferPoolRelease(_pool);
  if (_cache) CFRelease(_cache);
}

+ (BOOL)takes:(CVPixelBufferRef)p {
  OSType f = CVPixelBufferGetPixelFormatType(p);
  return f == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange || f == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange;
}

- (id<MTLRenderPipelineState>)pipe:(NSString *)name from:(id<MTLLibrary>)lib to:(MTLPixelFormat)format list:(BOOL)list {
  MTLRenderPipelineDescriptor *d = [MTLRenderPipelineDescriptor new];
  d.vertexFunction = [lib newFunctionWithName:list ? @"v_paint" : @"v_quad"];
  d.fragmentFunction = [lib newFunctionWithName:name];
  d.colorAttachments[0].pixelFormat = format;
  NSError *error = nil;
  id<MTLRenderPipelineState> p = [_device newRenderPipelineStateWithDescriptor:d error:&error];
  if (!p) NSLog(@"SimilarBeauty: %@: %@", name, error);
  return p;
}

/// `*t` as a picture of this size to draw into and read; `read`: its bytes are taken back by the processor.
- (BOOL)size:(id<MTLTexture> __strong *)t width:(int)w height:(int)h read:(BOOL)read {
  if (*t && int((*t).width) == w && int((*t).height) == h) return YES;
  MTLTextureDescriptor *d = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm
                                                                              width:NSUInteger(MAX(w, 1))
                                                                             height:NSUInteger(MAX(h, 1))
                                                                          mipmapped:NO];
  d.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
  d.storageMode = read ? MTLStorageModeShared : MTLStorageModePrivate;
  *t = [_device newTextureWithDescriptor:d];
  return *t != nil;
}

- (id<MTLRenderCommandEncoder>)into:(id<MTLTexture>)t with:(id<MTLRenderPipelineState>)pipe on:(id<MTLCommandBuffer>)c clear:(BOOL)clear {
  MTLRenderPassDescriptor *d = [MTLRenderPassDescriptor renderPassDescriptor];
  d.colorAttachments[0].texture = t;
  d.colorAttachments[0].loadAction = clear ? MTLLoadActionClear : MTLLoadActionDontCare;
  d.colorAttachments[0].storeAction = MTLStoreActionStore;
  d.colorAttachments[0].clearColor = MTLClearColorMake(0, 0, 0, 0);
  id<MTLRenderCommandEncoder> e = [c renderCommandEncoderWithDescriptor:d];
  [e setRenderPipelineState:pipe];
  [e setFragmentSamplerState:_sampler atIndex:0];
  return e;
}

- (void)quad:(id<MTLRenderCommandEncoder>)e {
  [e setVertexBytes:QUAD length:sizeof QUAD atIndex:0];
  [e drawPrimitives:MTLPrimitiveTypeTriangleStrip vertexStart:0 vertexCount:4];
}

- (void)list:(const float *)v count:(int)n floats:(int)per on:(id<MTLRenderCommandEncoder>)e {
  if (n < 3) return;
  id<MTLBuffer> b = [_device newBufferWithBytes:v length:NSUInteger(n) * per * sizeof(float) options:MTLResourceStorageModeShared];
  [e setVertexBuffer:b offset:0 atIndex:0];
  [e drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:NSUInteger(n)];
}

- (void)numbers:(const float *)p x:(float)x y:(float)y on:(id<MTLRenderCommandEncoder>)e {
  static const float none[SB_VECS * 4] = {};
  const float q[4] = {x, y, 0, 0};
  [e setFragmentBytes:p ?: none length:sizeof none atIndex:0];
  [e setFragmentBytes:q length:sizeof q atIndex:1];
}

/// Every texture a pass may name, those it doesn't read included.
- (void)textures:(id<MTLTexture>)a on:(id<MTLRenderCommandEncoder>)e {
  id<MTLTexture> t[6] = {a, _small[0] ?: a, _mask[0] ?: a, _seg, _behind[0] ?: a, _lut};
  [e setFragmentTextures:t withRange:NSMakeRange(0, 6)];
}

- (void)pass:(id<MTLRenderPipelineState>)pipe from:(id<MTLTexture>)a into:(id<MTLTexture>)b p:(const float *)p x:(float)x y:(float)y on:(id<MTLCommandBuffer>)c {
  id<MTLRenderCommandEncoder> e = [self into:b with:pipe on:c clear:NO];
  [self numbers:p x:x y:y on:e];
  // Only its own source: the others may be the very picture being drawn.
  id<MTLTexture> t[6] = {a, a, a, _seg, a, _lut};
  [e setFragmentTextures:t withRange:NSMakeRange(0, 6)];
  [self quad:e];
  [e endEncoding];
}

/// `t[0]` through a two-way pass and back, `rounds` times; each round `grow` times as wide as the last.
- (void)both:(id<MTLRenderPipelineState>)pipe pair:(id<MTLTexture> __strong *)t p:(const float *)p step:(float)step rounds:(int)rounds grow:(float)grow on:(id<MTLCommandBuffer>)c {
  for (int i = 1; i < rounds; i++) step /= grow;
  for (int i = 0; i < rounds * 2; i++) {
    id<MTLTexture> a = t[i % 2], b = t[1 - i % 2];
    [self pass:pipe from:a into:b p:p x:i % 2 ? 0 : step / a.width y:i % 2 ? step / a.height : 0 on:c];
    if (i % 2) step *= grow;
  }
}

- (id<MTLTexture>)plane:(int)i of:(CVPixelBufferRef)p format:(MTLPixelFormat)f keep:(CVMetalTextureRef *)keep {
  *keep = nullptr;
  CVMetalTextureCacheCreateTextureFromImage(nullptr, _cache, p, nullptr, f, CVPixelBufferGetWidthOfPlane(p, i),
                                            CVPixelBufferGetHeightOfPlane(p, i), i, keep);
  return *keep ? CVMetalTextureGetTexture(*keep) : nil;
}

- (CVPixelBufferRef)newPictureLike:(CVPixelBufferRef)p CF_RETURNS_RETAINED {
  int w = int(CVPixelBufferGetWidth(p)), h = int(CVPixelBufferGetHeight(p));
  OSType f = CVPixelBufferGetPixelFormatType(p);
  if (!_pool || w != _poolWidth || h != _poolHeight || f != _poolFormat) {
    if (_pool) CVPixelBufferPoolRelease(_pool);
    _pool = nullptr;
    NSDictionary *want = @{
      (id)kCVPixelBufferPixelFormatTypeKey : @(f),
      (id)kCVPixelBufferWidthKey : @(w),
      (id)kCVPixelBufferHeightKey : @(h),
      (id)kCVPixelBufferIOSurfacePropertiesKey : @{},
      (id)kCVPixelBufferMetalCompatibilityKey : @YES,
    };
    if (CVPixelBufferPoolCreate(nullptr, nullptr, (__bridge CFDictionaryRef)want, &_pool) != kCVReturnSuccess) return nullptr;
    _poolWidth = w;
    _poolHeight = h;
    _poolFormat = f;
  }
  CVPixelBufferRef out = nullptr;
  // The encoder and the previews hold two or three; more than eight means somebody is stuck.
  NSDictionary *limit = @{(id)kCVPixelBufferPoolAllocationThresholdKey : @8};
  CVPixelBufferPoolCreatePixelBufferWithAuxAttributes(nullptr, _pool, (__bridge CFDictionaryRef)limit, &out);
  if (out) CVBufferPropagateAttachments(p, out);
  return out;
}

- (CVPixelBufferRef)draw:(CVPixelBufferRef)picture engine:(SbEngine *)engine rotation:(int)rotation ms:(double)ms failed:(BOOL *)failed {
  *failed = NO;
  int w = int(CVPixelBufferGetWidth(picture)), h = int(CVPixelBufferGetHeight(picture));
  int crops = sb_begin(engine, w, h, rotation, ms);
  if (crops < 0) return nullptr;
  *failed = YES;
  const Kind kind = kind_of(picture);
  CVPixelBufferRef out = nullptr;
  CVMetalTextureRef held[4] = {};
  BOOL ok = NO;
  do {
    if (![self size:&_full width:w height:h read:NO] || ![self size:&_out width:w height:h read:NO]) break;
    id<MTLTexture> y = [self plane:0 of:picture format:MTLPixelFormatR8Unorm keep:&held[0]];
    id<MTLTexture> c = [self plane:1 of:picture format:MTLPixelFormatRG8Unorm keep:&held[1]];
    if (!y || !c) break;

    id<MTLCommandBuffer> first = [_queue commandBuffer];
    id<MTLRenderCommandEncoder> e = [self into:_full with:_in on:first clear:NO];
    [e setFragmentBytes:&kind length:sizeof kind atIndex:0];
    [e setFragmentTexture:y atIndex:0];
    [e setFragmentTexture:c atIndex:1];
    [self quad:e];
    [e endEncoding];

    // The networks' cut-outs, small ones, all drawn first and then read, so the phone waits once.
    int cut[SB_MAX_FACES + 2] = {}, faces = 0;
    BOOL cuts = YES;
    for (int i = 0; i < crops && cuts; i++) {
      SbCrop k;
      sb_crop(engine, i, &k);
      int at = cut[i] = k.model == SB_MESH ? faces++ : k.model == SB_DETECTOR ? SB_MAX_FACES : SB_MAX_FACES + 1;
      cuts = [self size:&_cut[at] width:k.width height:k.height read:YES];
      if (cuts) [self crop:cut_of(k.m, 0.34f / k.width, 0.34f / k.width) into:_cut[at] on:first];
    }
    [first commit];
    if (!cuts) break;
    if (crops) {
      [first waitUntilCompleted];
      if (first.status != MTLCommandBufferStatusCompleted) break;
      for (int i = 0; i < crops; i++) {
        id<MTLTexture> t = _cut[cut[i]];
        NSUInteger row = t.width * 4;
        _px.resize(row * t.height);
        [t getBytes:_px.data() bytesPerRow:row fromRegion:MTLRegionMake2D(0, 0, t.width, t.height) mipmapLevel:0];
        sb_crop_done(engine, i, _px.data(), int(row));
      }
    }

    SbDraw d;
    sb_finish(engine, &d);
    id<MTLCommandBuffer> last = [_queue commandBuffer];
    BOOL sizes = YES;
    if (d.blur) {
      for (int i = 0; i < 2; i++) sizes = sizes && [self size:&_small[i] width:d.small_w height:d.small_h read:NO];
      if (!sizes) break;
      [self pass:_copy from:_full into:_small[0] p:nullptr x:0 y:0 on:last];
      [self both:_soft pair:_small p:d.p step:d.blur_step rounds:d.blur_rounds grow:1 on:last];
    }
    if (d.mask) {
      for (int i = 0; i < 2; i++) sizes = sizes && [self size:&_mask[i] width:d.mask_w height:d.mask_h read:NO];
      if (!sizes) break;
      id<MTLRenderCommandEncoder> m = [self into:_mask[0] with:_paint on:last clear:YES];
      [self numbers:nullptr x:0 y:0 on:m];
      id<MTLTexture> t[6] = {_full, _full, _full, _seg, _full, _lut};
      [m setFragmentTextures:t withRange:NSMakeRange(0, 6)];
      [self list:d.mask_v count:d.mask_n floats:6 on:m];
      [m endEncoding];
      [self both:_blur pair:_mask p:nullptr step:d.mask_step rounds:1 grow:1 on:last];
    }
    if (d.segment) {
      // The frame before is done with them: every frame ends with a wait.
      if (_segVersion != d.seg_version) {
        [_seg replaceRegion:MTLRegionMake2D(0, 0, 256, 256) mipmapLevel:0 withBytes:d.seg bytesPerRow:256];
        _segVersion = d.seg_version;
      }
      for (int i = 0; i < 2; i++) sizes = sizes && [self size:&_behind[i] width:d.small_w / 2 height:d.small_h / 2 read:NO];
      if (!sizes) break;
      [self pass:_back from:_full into:_behind[0] p:d.p x:0 y:0 on:last];
      [self both:_spread pair:_behind p:nullptr step:d.bg_step rounds:4 grow:2 on:last];
    }
    if (d.lut && _lutVersion != d.lut_version) {
      [_lut replaceRegion:MTLRegionMake3D(0, 0, 0, SB_LUT, SB_LUT, SB_LUT)
              mipmapLevel:0
                    slice:0
                withBytes:d.lut_rgba
              bytesPerRow:SB_LUT * 4
            bytesPerImage:SB_LUT * SB_LUT * 4];
      _lutVersion = d.lut_version;
    }
    id<MTLRenderCommandEncoder> f = [self into:_out with:_final on:last clear:NO];
    [self numbers:d.p x:0 y:0 on:f];
    [self textures:_full on:f];
    [self quad:f];
    if (d.warp_n) [self list:d.warp_v count:d.warp_n floats:4 on:f];
    [f endEncoding];

    out = [self newPictureLike:picture];
    if (!out) break;
    id<MTLTexture> oy = [self plane:0 of:out format:MTLPixelFormatR8Unorm keep:&held[2]];
    id<MTLTexture> oc = [self plane:1 of:out format:MTLPixelFormatRG8Unorm keep:&held[3]];
    if (!oy || !oc) break;
    for (int i = 0; i < 2; i++) {
      id<MTLRenderCommandEncoder> p = [self into:i ? oc : oy with:i ? _c : _y on:last clear:NO];
      [p setFragmentBytes:&kind length:sizeof kind atIndex:0];
      [p setFragmentTexture:_out atIndex:0];
      [self quad:p];
      [p endEncoding];
    }
    [last commit];
    [last waitUntilCompleted];
    ok = last.status == MTLCommandBufferStatusCompleted;
    if (!ok) NSLog(@"SimilarBeauty: a frame failed: %@", last.error);
  } while (NO);
  for (CVMetalTextureRef t : held)
    if (t) CFRelease(t);
  CVMetalTextureCacheFlush(_cache, 0);
  if (!ok && out) {
    CVPixelBufferRelease(out);
    out = nullptr;
  }
  *failed = !ok;
  return out;
}

- (void)crop:(Cut)cut into:(id<MTLTexture>)t on:(id<MTLCommandBuffer>)c {
  id<MTLRenderCommandEncoder> e = [self into:t with:_crop on:c clear:NO];
  [e setFragmentBytes:&cut length:sizeof cut atIndex:0];
  [e setFragmentTexture:_full atIndex:0];
  [self quad:e];
  [e endEncoding];
}

- (NSData *)originalWidth:(int)w height:(int)h rotation:(int)rotation {
  id<MTLTexture> t = nil;
  if (!_full || ![self size:&t width:w height:h read:YES]) return nil;
  const float up[4][6] = {{1, 0, 0, 0, 1, 0}, {0, 1, 0, -1, 0, 1}, {-1, 0, 1, 0, -1, 1}, {0, -1, 1, 1, 0, 0}};
  id<MTLCommandBuffer> c = [_queue commandBuffer];
  [self crop:cut_of(up[((rotation / 90) % 4 + 4) % 4], 0.34f / w, 0.34f / h) into:t on:c];
  [c commit];
  [c waitUntilCompleted];
  if (c.status != MTLCommandBufferStatusCompleted) return nil;
  NSMutableData *out = [NSMutableData dataWithLength:NSUInteger(w) * h * 4];
  [t getBytes:out.mutableBytes bytesPerRow:NSUInteger(w) * 4 fromRegion:MTLRegionMake2D(0, 0, w, h) mipmapLevel:0];
  return out;
}

@end
