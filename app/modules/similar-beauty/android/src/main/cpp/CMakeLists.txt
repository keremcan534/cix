# The beauty engine (../../../../cpp, shared with the iPhone) and its JNI bridge: libsimilarbeauty.so.
cmake_minimum_required(VERSION 3.13)
project(similarbeauty CXX)

set(CORE ${CMAKE_CURRENT_SOURCE_DIR}/../../../../cpp)
add_library(similarbeauty SHARED
  beauty_jni.cpp
  ${CORE}/sb_look.cpp ${CORE}/sb_face.cpp ${CORE}/sb_warp.cpp ${CORE}/sb_engine.cpp ${CORE}/sb_gl.cpp ${CORE}/sb_nets.cpp)
target_include_directories(similarbeauty PRIVATE ${CORE})
target_compile_features(similarbeauty PRIVATE cxx_std_17)
target_compile_options(similarbeauty PRIVATE -O3 -fvisibility=hidden -fno-rtti -fno-exceptions -ffunction-sections -fdata-sections)
target_link_libraries(similarbeauty android log dl GLESv3)
# Google Play needs 16 KB page alignment for apps targeting Android 15+ (older NDKs link at 4 KB).
target_link_options(similarbeauty PRIVATE "-Wl,-z,max-page-size=16384" "-Wl,--gc-sections")
