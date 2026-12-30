#!/bin/sh
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -x ./ffmpeg ]; then export FFMPEG="$PWD/ffmpeg"; fi
exec cargo run --release --offline -- --3d
