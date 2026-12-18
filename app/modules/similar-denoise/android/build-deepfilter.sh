#!/usr/bin/env bash
# Builds ../rust (DeepFilterNet) into <out>/<abi>/libsimilardeepfilter.so with the app's own NDK.
#   build-deepfilter.sh <ndk dir> <out dir> <target dir> <abi>...
# Called by build.gradle. Needs rustup (on GitHub's runners); the Rust version is in ../rust/rust-toolchain.toml.
set -euo pipefail
NDK=$1 OUT=$2 export_target=$3
shift 3
export CARGO_TARGET_DIR="$export_target"
cd "$(dirname "$0")/../rust"
BIN=$(ls -d "$NDK"/toolchains/llvm/prebuilt/*/bin | head -1)
EXT=""
[ -f "$BIN/aarch64-linux-android24-clang.cmd" ] && EXT=".cmd"
for abi in "$@"; do
  case $abi in
    arm64-v8a) triple=aarch64-linux-android clang=aarch64-linux-android24-clang ;;
    armeabi-v7a) triple=armv7-linux-androideabi clang=armv7a-linux-androideabi24-clang ;;
    x86_64) triple=x86_64-linux-android clang=x86_64-linux-android24-clang ;;
    *) echo "DeepFilterNet: no build for $abi, RNNoise cleans there."; continue ;;
  esac
  rustup target add "$triple"
  under=${triple//-/_}
  upper=$(echo "$under" | tr '[:lower:]' '[:upper:]')
  # 16 KB pages: Google Play asks for them (as CMakeLists.txt).
  env "CC_$under=$BIN/$clang$EXT" "AR_$under=$BIN/llvm-ar" "CARGO_TARGET_${upper}_LINKER=$BIN/$clang$EXT" \
    "CARGO_TARGET_${upper}_RUSTFLAGS=-C link-arg=-Wl,-z,max-page-size=16384" \
    cargo build --release --locked --target "$triple" ${CARGO_EXTRA:-}
  mkdir -p "$OUT/$abi"
  cp "$CARGO_TARGET_DIR/$triple/release/libsimilardeepfilter.so" "$OUT/$abi/"
done
