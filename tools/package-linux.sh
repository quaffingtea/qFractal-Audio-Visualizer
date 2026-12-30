#!/bin/sh
# Build the two portable players on Linux x86-64.
set -eu
cd "$(dirname "$0")/.."
test "$(uname -sm)" = "Linux x86_64"
cargo run --release --offline -- --build
cargo run --release --offline -- --3d --build
# Start with empty folders so old presets and local media never enter the archive.
stage=$(mktemp -d target/portable.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
for edition in 2D 3D; do
    folder="Audio-Fractal-$edition"
    dest="$stage/$folder"
    mkdir "$dest"
    cp target/release/audio-fractal "$dest/"
    if [ "$edition" = 2D ]; then
        sed 's/data-decoder="browser"/data-decoder="browser" data-embedded-fields="1" data-startup-preset="1"/' \
            'Audio Fractal.html' > "$dest/Audio Fractal.html"
        cp presets/Mandelbrot.json presets/Mandelbrot-Raymarch.json "$dest/"
        sed 's|^exec cargo .*|exec ./audio-fractal|' 'Audio Fractal.command' > "$dest/Audio Fractal.command"
    else
        cp 'Audio Fractal 3D.html' "$dest/"
        sed 's|^exec cargo .*|exec ./audio-fractal --3d|' 'Audio Fractal 3D.command' > "$dest/Audio Fractal 3D.command"
    fi
    chmod +x "$dest"/*.command
    tar --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 \
        -czf "$folder-Linux-x86_64.tar.gz" -C "$stage" "$folder"
done
