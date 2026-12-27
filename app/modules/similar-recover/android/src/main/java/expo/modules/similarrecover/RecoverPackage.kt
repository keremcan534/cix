package expo.modules.similarrecover

import android.content.Context
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactNativeHostHandler

/**
 * Hears the errors that end React Native. Expo's host gives them only to handlers like this one, and expo-updates' own
 * does nothing with them. Found by Expo's autolinking through the Package import above.
 */
class RecoverPackage : Package {
  override fun createReactNativeHostHandlers(context: Context): List<ReactNativeHostHandler> =
    listOf(
      object : ReactNativeHostHandler {
        override fun onReactInstanceException(useDeveloperSupport: Boolean, exception: Exception) {
          if (!useDeveloperSupport) Recover.onError(context.applicationContext, exception)
        }
      },
    )
}
