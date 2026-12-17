package expo.modules.similarmemory

import android.os.SystemClock
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS: purge() → the memory allocator's free pages back to the phone (FreePages), after a room or a call ended and
 * Hermes collected, and on going to the background (lib/native-gc). Resolves with how it went ("all", "purge" or
 * "none") and how long it took.
 */
class SimilarMemoryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SimilarMemory")

    // An AsyncFunction runs on the modules' own thread, not the JS thread: a full purge walks the whole heap.
    AsyncFunction("purge") {
      val started = SystemClock.elapsedRealtime()
      val how = FreePages.run()
      val ms = SystemClock.elapsedRealtime() - started
      Log.i("SimilarMemory", "purge $how ${ms}ms")
      mapOf("how" to how, "ms" to ms.toDouble())
    }
  }
}
