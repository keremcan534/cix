# The allocator's free pages back to the phone (similar_memory_jni.c): libsimilarmemory.so.
cmake_minimum_required(VERSION 3.13)
project(similarmemory C)

add_library(similarmemory SHARED similar_memory_jni.c)
target_compile_options(similarmemory PRIVATE -O2 -fvisibility=hidden)
target_link_libraries(similarmemory dl)
# Google Play needs 16 KB page alignment for apps targeting Android 15+ (older NDKs link at 4 KB).
target_link_options(similarmemory PRIVATE "-Wl,-z,max-page-size=16384")
