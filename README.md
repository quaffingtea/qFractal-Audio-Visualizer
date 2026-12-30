# Audio Fractal

## ⚠️ AI-Assisted Development

This project was developed extensively with the assistance of AI,
including the fractal algorithms, shaders, audio processing,
application code and documentation.

Drop a song and a picture into Audio Fractal. The player folds the artwork into a moving fractal, then uses the same geometry to reshape the sound. Changes in the music steer the zoom, the route through the fractal and the way the picture comes apart.

The **2D player** has 14 methods, including Helix, Mandelbrot and Fractal Flame. Try **Explore** to let the music pick new regions or **Funnel** to pull the image into a tunnel. The **3D player** maps the cover onto eight raymarched solids. Pick **Mix** to move between them.

Both players run locally with Rust, WebAssembly and WebGL 2. Bring your own audio and artwork.

## 🎬 Demonstration

[![Watch the demonstration](https://i.ytimg.com/vi/mBUUuBgMhK8/maxresdefault.jpg)](https://www.youtube.com/watch?v=mBUUuBgMhK8)

**[▶ Watch on YouTube](https://www.youtube.com/watch?v=mBUUuBgMhK8)**

> [!WARNING]
> This visualization contains flashing imagery and rapid motion.

### Credits

- **Music** — Ark Patrol – Let Go (feat. Veronika Redd)
- **Artist** — [Ark Patrol](https://www.instagram.com/arkpatrol/)
- **Label** — [Heroic Music Group](https://www.instagram.com/heroicmgmt/)
- **Listen** — [Spotify](https://open.spotify.com/track/07mdQUH1Cy5j4mTpyG6IOe)
- **Visuals** — Generated using qFractal Audio Visualizer
- **Source artwork** — Let Go cover artwork

The music and original cover artwork belong to their respective
rights holders and are excluded from this project's software license.

## Run from source

Install stable Rust with Cargo and rustup, FFmpeg, and a browser with WebGL 2 and WebAssembly. For MKV video export, use FFmpeg with the SVT-AV1 encoder.

Open a terminal in the folder containing `Cargo.toml`. Install the WebAssembly target once, then start the 2D player.

```sh
rustup target add wasm32-unknown-unknown
cargo run --release --offline
```

For the dedicated 3D player, run

```sh
cargo run --release --offline -- --3d
```

On first launch, the program builds the selected HTML page and opens it in your browser. Keep the terminal open. If the browser stays closed, open the local address printed in the terminal. Press **Ctrl+C** in the terminal to stop the launcher.

You can also use the matching `.bat` file on Windows or run `sh "Audio Fractal.command"` or `sh "Audio Fractal 3D.command"` on Linux and macOS. These scripts look for FFmpeg beside the player first. You can also set `FFMPEG` to its executable path or put it on your PATH.

## Try it

1. Drop a track into the window. Drop a picture alongside it to override the embedded cover. You can swap pictures during playback.
2. In 2D, try **Presets → Mandelbrot · Projection** or pick **Helix** and turn on **Explore**. Raise **Preserve** to bring more of the picture back.
3. Start at low volume. **Audio mix** blends in the processed audio. **Chill** and **No wobble** soften the motion. Some settings produce fast movement and bright flashes.
4. Press **P** to save your settings. **Presets → Export JSON** makes a shareable preset. Drop a JSON file onto the player to load it.
5. Export processed audio with **↓ WAV** or render an AV1 video with **↓ Video**. For video, choose original audio or processed FLAC.

## Local playback

The launcher listens only on the computer running it. FFmpeg decodes audio locally using a temporary file. Preset libraries live in the operating system’s settings folder. Presets contain settings only.

For browser-only playback, build a standalone page with `cargo run --release --offline -- --build` or add `--3d` for the other edition. Open `Audio Fractal.html` or `Audio Fractal 3D.html` directly. This uses browser codecs and supports WAV export. MKV export requires the launcher.

## Documentation

- [Player guide](docs/guide.md) covers controls, keyboard shortcuts, presets, exports and limits.
- [Development](docs/development.md) explains the build, tests, portable Linux packages and source layout.
- [Design notes](docs/design.md) describe cover detail, framing and offline rendering.
