# Development

Start with the [setup instructions](../README.md#run-from-source). The project uses the Rust standard library, browser APIs and GLSL. The launcher compiles the audio engine to WebAssembly and embeds it with the interface and shaders in a single HTML file per edition.

## Build and test

After editing shared code or the DSP, rebuild both pages explicitly. Normal startup reuses an existing page. Run these commands from the project root with Rust, the WebAssembly target, Node.js 22 or later, FFmpeg and ffprobe installed.

```sh
rustup target add wasm32-unknown-unknown
cargo run --release -- --build
cargo run --release -- --build --3d
cargo test
node tests/player.cjs
node tests/volume.cjs
node tests/export.cjs
node tests/presets.cjs
node tests/decoder.cjs
cargo test --bin audio-fractal -- --ignored
```

- The Node tests run the packaged pages with simulated browser APIs. No npm install is required.
- The decoder test generates noise, a damaged FLAC with artwork and several other formats. Use `node tests/decoder.cjs --stdio` to run the request handler without opening a network socket.
- The ignored Rust export test uses a test tone and checks AV1 frames, audio passthrough, processed FLAC and cancellation. It requires FFmpeg with libsvtav1, libmp3lame and ffprobe.

## Portable Linux builds

Run `sh tools/package-linux.sh` on x86-64 Linux with GNU tar. It creates separate 2D and 3D archives in the project root. Each archive contains a compiled launcher and a standalone page. End users need FFmpeg for the launcher. Extract the archive and run `sh "Audio Fractal.command"` or `sh "Audio Fractal 3D.command"` inside the extracted folder.

The portable 2D launcher starts a new session with **Mandelbrot · Projection** at 3840 × 2160, 60 fps, preset 6 and original audio. Both editions use embedded fields in the portable builds.

## Optional field caches

The six compact maps in `assets/fields.r8` are sufficient for normal builds, tests and playback. The file contains six consecutive 512 × 512 planes of unsigned bytes with no header or metadata.

The 2D launcher also supports an optional local collection of higher-resolution fields. It looks for `inspiration/fractal/escape_res10000_iter2500.mfield` and `inspiration/playground/fractal-cache/<field>/<side>/field.npy`. With a complete collection, `python3 tools/pack_fields.py` regenerates the embedded maps. Rebuild the HTML pages afterwards. The original cache files stay outside version control.

## Source map

- `src/lib.rs` contains the DSP and WebAssembly entry points
- `src/fields.rs` shares the numerical fields between the grain engine and GPU
- `src/method.rs` defines the grain transformations
- `src/spatial.rs` analyses cover frequencies and builds displacement maps
- `web/spatial.js` uploads the maps, drives region selection and draws the inspector
- `src/score.rs` computes continuous spectral motion and camera travel
- `src/main.rs` starts the launcher or builds and embeds the module
- `src/server.rs` handles local decoding through FFmpeg
- `src/presets.rs` stores the edition-specific libraries and `web/presets.js` validates and applies settings
- `src/video.rs` handles local SVT-AV1 encoding, muxing and download
- `src/regions.rs` reads windows from the optional local cache files
- `web/explore.js` chooses regions using the track's motion and spectral shape
- `web/world.frag` computes the fourteen GPU geometries
- `web/raymarch.js` manages the 3D cache, camera and wall rendering
- `web/volume.frag` bakes the Mandelbulb and Menger sponge distance fields
- `web/tunnel.frag` traces the tunnel and records wall distance, refraction and lighting
- `web/projector.glsl` projects connected cover details onto the walls
- `web/resolve.frag` mirrors the quadrant and animates the opening
- `web/colour.glsl` applies the Chill palettes after sampling the image
- `web/bright.frag` extracts vivid highlights for Glow
- `web/glow.frag` follows contours, groups nearby colours and adds the light from those highlights
- `web/player.js` handles local files, timing, controls and export for both players
- `web/view.js` and `web/lens.glsl` handle cover detail and framing
- `web/video.js` schedules offline frames and audio export
- `web/shared.js` shares camera motion, pitch routing and WebGL utilities
- `web/app.js` and `web/classic/` provide the original renderer and controls
- `web/3d/` contains the separate raymarching renderer, volume cache, shaders and controls
- `web/index.html` defines the interface
