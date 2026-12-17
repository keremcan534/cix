package expo.modules.similarmemory;

/** libsimilarmemory.so: the allocator's free pages back to the phone (similar_memory_jni.c). */
final class FreePages {
  private static final boolean LOADED = load();

  private static boolean load() {
    try {
      System.loadLibrary("similarmemory");
      return true;
    } catch (Throwable t) {
      return false;
    }
  }

  private FreePages() {}

  /** "all" (M_PURGE_ALL), "purge" (M_PURGE) or "none" (an older phone, or the library missing). */
  static String run() {
    if (!LOADED) return "none";
    try {
      switch (purge()) {
        case 2:
          return "all";
        case 1:
          return "purge";
        default:
          return "none";
      }
    } catch (Throwable t) {
      return "none";
    }
  }

  private static native int purge();
}
