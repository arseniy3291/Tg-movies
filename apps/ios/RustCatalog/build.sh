#!/bin/bash
set -euo pipefail

source_dir="$(cd "$(dirname "$0")" && pwd)"
output="$source_dir/../Core/RustCatalog.xcframework"
work="$(mktemp -d "${TMPDIR:-/tmp}/cinegram-catalog.XXXXXX")"
trap 'rm -r "$work"' EXIT

if [[ "$(uname -m)" == arm64 ]]; then
    host=aarch64-apple-darwin
    simulator=aarch64-apple-ios-sim
else
    host=x86_64-apple-darwin
    simulator=x86_64-apple-ios
fi

if command -v rustup >/dev/null && rustup run stable rustc --version >/dev/null 2>&1; then
    rust=(rustup run stable cargo)
    export RUSTC="$(rustup which --toolchain stable rustc)"
elif command -v rustup >/dev/null && rustup which rustc >/dev/null 2>&1; then
    rust=("$(rustup which cargo)")
    export RUSTC="$(rustup which rustc)"
else
    rust=(cargo)
fi

export IPHONEOS_DEPLOYMENT_TARGET=16.0
export MACOSX_DEPLOYMENT_TARGET=13.0
target_dir="$source_dir/target"
targets=(aarch64-apple-ios "$simulator" "$host")
arguments=()
for target in "${targets[@]}"; do
    "${rust[@]}" build --release --locked --manifest-path "$source_dir/Cargo.toml" \
        --target-dir "$target_dir" --target "$target"
    arguments+=(-library "$target_dir/$target/release/libcinegram_catalog.a" -headers "$source_dir/include")
done

xcodebuild -create-xcframework "${arguments[@]}" -output "$work/RustCatalog.xcframework"
if [[ -d "$output" ]]; then
    mv "$output" "$work/previous"
fi
if ! mv "$work/RustCatalog.xcframework" "$output"; then
    if [[ -d "$work/previous" ]]; then mv "$work/previous" "$output"; fi
    exit 1
fi
