// The memory allocator's free pages back to the phone. After a busy room the app's live native memory falls (the copies
// React Native drew are freed once Hermes collects), but the allocator (scudo since Android 11, jemalloc before) keeps
// the freed pages for later, and Android still counts them as the app's memory, as does Google Play's "total memory".
// mallopt(M_PURGE_ALL) returns all of them (Android 14+); M_PURGE most of them (Android 9+). Called from
// expo.modules.similarmemory.FreePages (Java), off the JS thread.
#include <dlfcn.h>
#include <jni.h>

// <malloc.h>'s values, fixed in bionic's ABI.
#define PURGE (-101)     // M_PURGE, Android 9+
#define PURGE_ALL (-104) // M_PURGE_ALL, Android 14+

typedef int (*mallopt_fn)(int, int);

// 2: M_PURGE_ALL ran, 1: M_PURGE ran, 0: this phone has neither (an option it doesn't know is refused with 0, and
// nothing happens). mallopt is looked up when called: Android 7's libc has none.
JNIEXPORT jint JNICALL Java_expo_modules_similarmemory_FreePages_purge(JNIEnv *env, jclass cls) {
  (void)env;
  (void)cls;
  mallopt_fn opt = (mallopt_fn)dlsym(RTLD_DEFAULT, "mallopt");
  if (!opt) return 0;
  if (opt(PURGE_ALL, 0) == 1) return 2;
  if (opt(PURGE, 0) == 1) return 1;
  return 0;
}
