package expo.modules.similarimagecache

import com.facebook.cache.disk.DiskCacheConfig
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.modules.fresco.FrescoModule

private const val MB = 1024L * 1024L

/**
 * React Native's own image module, with more room on the phone's storage. Its default keeps 40 MB of pictures: the shop's
 * moving frames alone were 187 MB on 26 Dec 2026, so a walk through Çarşı or a full room threw the gift icons out and the
 * gift box fetched them again each time. Everything else is React Native's own setting (getDefaultConfigBuilder). The
 * folder is the app's cache: Android empties it when the phone runs out of room, and so do we before that.
 *
 * It stands at the head of the app's packages (plugins/with-image-cache.js): React Native takes a module from the first
 * package that has its name unless a later one says it overrides, and its own says it doesn't.
 */
class ImageCachePackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? {
    if (name != FrescoModule.NAME) return null
    val disk =
      DiskCacheConfig.newBuilder(reactContext.applicationContext)
        .setMaxCacheSize(300 * MB)
        .setMaxCacheSizeOnLowDiskSpace(60 * MB)
        .setMaxCacheSizeOnVeryLowDiskSpace(10 * MB)
        .build()
    return FrescoModule(reactContext, true, FrescoModule.getDefaultConfigBuilder(reactContext).setMainDiskCacheConfig(disk).build())
  }

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(
      FrescoModule.NAME to
        ReactModuleInfo(
          FrescoModule.NAME,
          FrescoModule::class.java.name,
          true, // canOverrideExistingModule
          true, // needsEagerInit: before the first picture, as React Native's own
          false, // isCxxModule
          true, // isTurboModule
        ),
    )
  }
}
