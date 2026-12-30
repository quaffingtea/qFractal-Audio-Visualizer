# Player guide

[Setup](../README.md) · [Presets](#presets) · [View and focus](#view-and-focus) · [Funnel](#funnel) · [Explore](#chill-and-explore) · [3D](#audio-fractal-3d) · [Video export](#export-video) · [Limits](#limits)

## Playing the original edition

- Drop one audio file anywhere, or click **Choose files**. If autoplay is blocked, click Play.
- Drop a track and an image together to override the embedded picture. Drop just an image during playback to change the artwork. Each new track starts with its own artwork or a generated mineral landscape.
- Use **H** or click the scene to hide and restore controls. **F** toggles fullscreen. Space toggles playback when the scene has focus.
- **No wobble** (**W**) removes rapid edge vibrations, ripples and grain-by-grain shifts while keeping the beat-driven zoom, rotation and longer morphs. Press **W** again to bring the wobble back.
- **No wobble**, **Chill** (**C**), **Explore** (**E**), **Glow** (**G**), **Bass lens** (**B**) and **Funnel** (**U**) work independently and start off. You can toggle them during playback, even with controls hidden. They leave the sound and WAV export unchanged.
- **Morph** controls how far the surface bends. Slide it to zero to see the source. **Audio mix** blends in spectral processing and recursive grains. Zero gives the original decoded stereo samples.
- **Preserve** starts at **58%**. Turn it up for more recognizable features or down for more of the selected method’s distortion. At zero you get the original mapping. This affects all 14 methods and leaves the audio unchanged. Try Helix with a portrait and watch how a single eye becomes a pair and then stretches into the next fold.
- **Recursion** sets the number of grain layers and controls the depth of visual folds. **Chaos** changes timing, reversals and geometry. **Mutate** picks a new seed.
- **Inner Fold** starts on the cover and folds into a centred, four-way zoom over 3.5 seconds or the first 12% of short samples, whichever is shorter. Morph at 55% or above keeps the geometry symmetric after the opening. Lower settings stretch the original image toward the fold.
- Try **Strange Anatomy** for branching details, **Undertow** for strong currents, or **Pocket Worlds** for nested fragments from distant parts of the picture. Start at a low playback volume.
- **↓ WAV** pauses playback and renders the whole track with the settings at the time of the click, in stereo 16-bit PCM at the audio context's sample rate. The listening volume slider does not affect the file. Live parameter changes are not recorded.

## Presets

Open **Presets** at the bottom left beside the fractal selector. Pick a name to apply it immediately, even before loading a track. The 2D player includes **Mandelbrot · Projection** and **Mandelbrot · Raymarch**.

Choose **Presets → Save & manage…**, press **P**, or open **View → Presets**. Enter a name and click **Save preset**. Your preset appears under **Saved** in the dropdown. Use **Update** to replace a saved preset with your current settings. Update and Delete both ask for confirmation. Save variations of included presets under a new name.

Presets include the fractal method, seed, effects, sliders, focus, Chill palette and video options. The original player also saves the Funnel geometry and cover mapping. The two editions have separate libraries. Presets omit media and the playhead.

- The FFmpeg launcher stores named presets in `presets-2d.json` and `presets-3d.json`. On Linux these files live in `~/.config/audio-fractal/` or `$XDG_CONFIG_HOME/audio-fractal/` if set. On macOS the folder is `~/Library/Application Support/audio-fractal`, and on Windows it is `%APPDATA%/audio-fractal`.
- Standalone pages store named presets in browser local storage where available. Moving the HTML file or changing browsers may change which presets are visible.
- **Presets → Export JSON** downloads the current settings as a single preset. To apply one, drop the `.json` file onto the player, choose **Presets → Import JSON…**, or paste the preset text. Save it under a name to add it to the dropdown.
- Both players remember settings across a refresh of the same tab when session storage is enabled.

## View and focus

Both players have a **View** panel. Try the original player with **Helix**, **Explore**, **Glow** and **Funnel → 3D raymarch**. Set **Flatten funnel** near 90% and **Zoom** near 2× to keep the fine folds in the centre visible as the walls move.

- **Adaptive blur** softens the artwork during quiet passages by limiting its finest available texture level. It starts at zero in the original player and 65% in the dedicated 3D player.
- **Flatten funnel** starts at zero. In the original player, enable **Funnel** first. With Projection, flattening rounds out the central stretch. With 3D raymarch, it lets more of the original 2D fractal show through the middle while the outer walls keep their depth. In the dedicated 3D player it brings a cross-section of the selected solid toward the viewer.
- **Zoom** ranges from 0.5× to 6× and starts at the centre. Use **Pick focus**, click a point in the scene, then adjust Zoom. The selected screen point stays fixed as you zoom, and the music keeps moving the geometry through it. Mirrored scenes repeat that point in each quadrant. **Reset** recentres at 1×. **Esc** cancels picking.

### Spatial selection in the original player

Load a cover and open **View**. The player analyses changes in colour and brightness at several scales. During quiet passages it redirects more of the fractal's lookups toward broad shapes and smooth areas of the artwork. As the music intensifies, the entire image becomes equally accessible again. The selected regions retain their original texture.

| Control | Default | Effect |
| --- | --- | --- |
| Spatial selection | 80% | Moves sampling positions toward less detailed regions. Zero restores the original mapping. |
| Frequency range | 85% | Higher values concentrate quiet passages on the smoothest regions. Reduce this if a large plain background dominates. |
| Recursive influence | 55% | Applies the same selection to the colour samples that steer successive folds. Set to zero to change only the final pigment. |
| Frequency map | Closed | Teal shows broad areas and orange shows fine texture. White dots show how the current mapping redistributes an evenly spaced set of samples. The inspector stays out of exports. |

The effect works across all 14 original methods, including Explore and both Funnel modes. The separate 3D player retains its surface mapping. At image load, Rust builds a Laplacian pyramid and ranks local detail within the cover. It precomputes 13 coordinate maps by reversing successive diffusion steps. The GPU interpolates between maps according to the track's energy, movement and transient envelope. Spatial selection leaves the cover pixels untouched. Adaptive blur works independently.

## Export video

Use either FFmpeg launcher with an FFmpeg build that includes `libsvtav1`. Load a track and click **↓ Video** beside **↓ WAV**. Choose a size (720p through 4K, square or portrait), 24, 30 or 60 fps, and **Balanced** (preset 6) or **Fast** (preset 8). The default is 1080p at 30 fps. Both presets encode 10-bit AV1 at CRF 26 from the player's 8-bit RGBA frames.

**Original** copies the audio stream into the MKV, using the recovered stream for repaired FLAC files. If the codec cannot be copied, FFmpeg tries a lossless FLAC conversion. **Processed** encodes the stereo WAV render as FLAC, including the selected grain effects, Audio mix and 3D Mix transitions. Playback volume has no effect on either option.

**Export MKV** pauses playback and renders the whole track from time zero using the current settings and seed. Each frame waits for the required fractal data and the encoder. Keep the tab and launcher open until the download completes. The launcher handles one export at a time and uses temporary disk space for the audio and encoded movie. Raw frames are streamed individually. Cancel to discard partial work. Playback returns to its previous position after rendering or cancellation.

## Funnel

Click **Funnel** to open its controls. The arrow reopens the panel and **U** toggles the effect with the current settings. **Projection** is the default. It curves the artwork before the fractal folds sample it. Sustained bass deepens the walls while changes in pressure travel inward over 300 ms.

| Slider | Default | Effect |
| --- | ---: | --- |
| Intensity | 75% | Scales the effect while keeping the other settings. |
| Depth | 65% | Bends the surface into a deeper throat as bass builds. |
| Suction | 55% | Sends waves inward and adds forward travel that coasts after a hit. |
| Irregularity | 35% | Twists the walls along broad contours of a cached fractal. With Explore on, the contours follow the current regions. Zero gives a round opening. |
| Relief | 20% | Lights the slopes and shades the throat. Set to zero for the original colours. |

Turning Funnel off or lowering Intensity to zero stops the extra motion and flattens the surface. The camera keeps the distance already travelled. Seeking recalculates the view with the current settings. Chill smoothing softens the waves and Travel speed scales the descent.

### 3D raymarch

Choose **Funnel → 3D raymarch** to fly between solid fractal walls. Bass narrows the passage and accelerates the camera. **Irregularity** at zero keeps the rounded Mandelbulb. Raise it to let the music twist the passage and morph the walls into the squared cavities of a Menger sponge. Try **Helix** with **Relief** around 60% for strong shadows.

**3D Preserve** starts at **65%** and works independently of Preserve and Explore Preserve. At zero, the selected method determines which part of the cover each wall point samples. Raising the slider moves those texture coordinates toward a perspective projection anchored in the tunnel. At 100% the artwork lines up across different depths as you pass the projection centre. Near ridges then slide past more quickly than distant ones. The geometry and its lighting stay the same at every setting. The opening has no surface to carry the image, so it remains visible. Try lowering Relief if shadows hide details.

The eleven methods with four-way symmetry offer two ways to place the artwork.

- **Mirrored** is the default. One quadrant of the tunnel receives the cover before the player reflects it across both axes. As the music carries you through successive sections, the focus moves, turns and changes size. A feature can meet its reflection at the centre or split out along the walls.
- **Single image** aligns one cover across all four quadrants.

Strange Anatomy, Undertow and Pocket Worlds use the full frame in 2D and 3D, so the mapping choice is hidden for those methods. With no artwork or 3D Preserve at zero, both settings give the same result.

On first use the GPU prepares two distance fields in one 256³ RG8 texture (32 MiB) over 16 frames. Projection continues until the cache is ready. Toggling the effect or changing songs reuses the cache. Rays take up to 64 steps, with the centred methods tracing one quadrant. Fine detail softens near the surface. Switch back to **Projection** for lighter GPU use.

## Bass lens

Click **Bass lens** to open the **FOV strength** slider. Deep kicks pull the centre into the distance and stretch the surrounding scene toward all four corners. A rumble holds the view open. The arrow reopens the slider and **B** toggles the effect at the current strength.

The camera projects the fractal as a spherical panorama before the folds are sampled. The field of view is measured across the shorter side of the viewport. The slider starts at **60%**. Turn it up to **100%** for a camera angle approaching **150°** on the strongest hits. Zero restores the original projection. **Chill** smoothing softens the response.

## Lines, colour and glow

- **Line clarity** simplifies the smaller recursive bends and strengthens contrast across continuous edges. Try raising it before reducing Recursion if you like the sound of the deeper layers.
- **Cohesion** draws nearby hues together. The sampling area follows each pixel and favours colours at similar brightness. Higher values also soften small flecks of light and shade. Both sliders start at zero and work outside Explore too.
- Click **Glow** to enable it and open its strength slider. Use the arrow to reopen the slider or **G** to toggle the effect without opening the panel. The slider starts at 65%. Sharp rises with more low-end energy produce stronger pulses, which fade even over sustained bass. Bright, saturated colours cast the strongest halos. Glow follows the original track analysis, so you can switch off wobble and keep the synchronized light.

## Chill and Explore

Open the **Chill** panel and select **Chill**, or adjust any of its settings to activate it. Choose **Full motion** to switch back. The player remembers the settings while the page is open.

- **Smoothing** starts at 90%. It averages visual motion on both sides of the playhead, softens the rapid ripples and gives stereo movement more inertia. Broad changes in the music still come through.
- **Travel speed** starts at 22%. It controls zoom, drift and winding. At zero the camera stops travelling, while the shapes still respond to the music. Changing speed keeps the camera at its current position. Seeking recalculates the position from the start using the current settings.
- **Moonlight** maps the artwork to indigo, sea green and mint. **Original** keeps the cover colours. **Greyscale** keeps continuous shading. **Black & white** makes an ink-like silhouette with softened edges. The player measures brightness once per cover to adapt to dark images. **Brightness** starts at 82%. The two-tone option can still produce sharp changes in contrast.

Turn on **Explore** to let the music pick new parts of the fractal fields as it plays. Try **Helix** to travel across all six families, or select a cached method to stay within that family. **Mutate** changes the route. Returning to the same part of a track with the same method and seed selects the same regions.

Click **Explore** to turn it on and open **Explore Preserve**. Raise this second slider to carry cover details along the broader curves of the same fractal while finer folds move around them. Try **65%** with the main **Preserve** at **58%**. The new slider starts at zero for the original Explore effect and remembers its value while the page is open. It leaves the main slider alone and has no effect outside Explore.

Use the arrow beside **Explore** to reopen the panel. Clicking the scene or pressing **Escape** closes it and keeps Explore running. **E** switches Explore on or off without opening the panel.

Explore compares 96 overlapping pitch bands before and after each moment over 0.38 and 1.24 seconds. Normalizing the spectrum lets a new melodic line change the route even at steady volume. The strongest changes near one another share a single transition. Its midpoint lines up with the strongest change. Drift, zoom and winding keep the trip going through steadier passages.

The music and seed choose a family, one of six scales and the shapes to look for. The player searches 288 candidate windows across the field at that scale, comparing the direction, alignment and density of their edges. A sparse branch can win just as a dense knot can. There are no preset destinations. Two regions bend the cover together while a third loads ahead. Ridges can fold the image over, wind it into a curl or split it into lobes. The new shape spreads along the contours of both regions. Wider or taller screens reveal more at the edges.

The player uses six embedded maps. If you have the [optional high-resolution caches](development.md#optional-field-caches), the source launcher can read 256 × 256 windows from those maps. If a window is missing or flat, it uses the embedded map.

## Fractal methods

Use the dropdown or press **1–8** for the original methods and **Shift + 1–6** for cached fields to switch in place, even with controls hidden. The audio crossfades over one processing block. The picture changes with the scheduled sound. Try **Mutate** for variations within a method.

| Key | Method | Image | Sound |
| --- | --- | --- | --- |
| 1 | Inner Fold | Centred nested cover zoom | Octave grains |
| 2 | Helix | Winding ribbons of smaller coils | Circling grains in fifths and octaves |
| 3 | Prism | Recursive triangular reflections | Three-way subdivision with reversed middle thirds |
| 4 | Gravity Well | Chains of circular inversions | Half- and quarter-speed grains with reversed layers |
| 5 | Silk Loom | Two strands following picture contours | Short detuned echoes spread across stereo |
| 6–8 | Strange Anatomy, Undertow, Pocket Worlds | Original free-moving geometries | Inner Fold audio |

## Cached fields

Open **Cached fields** in the method dropdown. These modes keep the four-way zoom, lens and fine edge response. Each follows a different numerical field in `assets/fields.r8`. The picture supplies the colour. The same field guides the camera and the grains, with field height controlling playback rate and delay, and local slopes controlling pan and reversals.

| Shortcut | Field | Source and visual behaviour |
| --- | --- | --- |
| Shift + 1 | Mandelbrot | Nested folds from the 10,000 × 10,000 escape count map |
| Shift + 2 | Burning Ship | Smooth escape times sweep the cover into rising crests |
| Shift + 3 | Lyapunov | The boundary between regular and chaotic motion stretches the image into seams |
| Shift + 4 | Nebulabrot | Combined orbit counts steer swirling paths |
| Shift + 5 | DLA Coral | Particle arrival order and distance from the branches form ridges |
| Shift + 6 | Fractal Flame | Hit density and mean colour coordinate bend the image into ribbons |

Each embedded field is a 512 × 512 single-channel map. The original, higher-resolution maps can supply finer detail during deep zooms.

## Audio Fractal 3D

Launch the dedicated 3D player with `cargo run --release --offline -- --3d` from the project root.

Select **Mix** in the dropdown or press **9** to travel through all eight shapes in shuffled order. The next fractal grows out of the distant walls as the current one recedes. Changes in pitch and texture speed up the transition, and a steady sound still moves through the sequence. **Mutate** reshuffles it. Seeking back with the same seed repeats the same changes. Mix works with Explore on or off.

Drop a track and optional image anywhere. Choose a single volume with the dropdown or **1–8**. Each volume has its own pairing with the Rust audio engine. Recursion, Chaos and Audio mix control the sound.

| Key | Volume | Sound |
| --- | --- | --- |
| 1 | Mandelbulb | Circling harmonies |
| 2 | Menger sponge | Pitch terraces |
| 3 | Sierpiński tetrahedron | Reversed triplets |
| 4 | Mandelbox | Low echoes |
| 5 | Quaternion Julia | Detuned stereo copies |
| 6 | Kaleidoscopic IFS | Mirrored grains |
| 7 | Sphereflake | Scattered grains |
| 8 | Ring lattice | Curling harmonics |
| 9 | Mix | Crossfades the paired effects during playback and WAV export |

**3D Preserve** straightens the print on each solid. **Cover size** changes the scale of that print. For recognizable faces, start at 90–100% Preserve on the Menger sponge. Lower Preserve to wrap fragments around the ridges. At every setting the shader samples art in the same local coordinates it uses to look up the solid. The surface direction chooses how the three sides of the print meet. Occlusion, perspective and four-way reflection remain active throughout.

**Flight** controls camera travel and **Relief** controls shading. **Explore** turns the solids as the track changes pitch and texture. **Funnel** starts on and controls bass compression, propulsion and twist. Turn it off to keep flying without the extra pull. **Bass lens** changes the angle of the rays, **Glow** blooms from the lit walls, and **No wobble** suppresses vibration and travelling pressure waves. Chill, playback and WAV export work as in the original player.

The renderer traces one quadrant and reflects it after lighting and bloom. It builds 224³ distance fields in batches on the GPU and holds up to three in memory, about 32 MiB for the volumes. A new selection keeps the previous scene visible until the field is complete. Mix prepares upcoming shapes in the background. First use and revisiting an evicted volume can take a moment. Closing the page clears the cache.

## How it works

FFmpeg decodes the first audio stream to stereo floating-point PCM at the playback sample rate. The browser tries Web Audio if FFmpeg decoding fails. The player estimates a pulse interval from energy changes. Rust performs a 2,048-point short-time Fourier transform with 50% overlap. Each frequency bin borrows energy from its lower octaves while retaining its own phase. A second layer splits time into successively shorter, overlapping grains. Each grain inherits timing offsets and reversal decisions along a binary or ternary path. The engine returns stereo samples and per-layer energy, pan and playback direction to the player.

Rust measures the spectrum in overlapping 2,048-sample stereo windows, advancing by 512 samples (about 12 milliseconds at 44.1 kHz). Each increase in spectral energy adds a short push to the zoom. It decays with a 52 ms time constant, so a sequence of sharp sounds produces distinct surges. A smoother response gives extra weight to low frequencies, with sustained fluctuations carrying the zoom forward between hits. Longer moving averages shape the camera drift and curvature. All frequencies contribute throughout, including in unpitched and nonmusical recordings. Speed is integrated over the track, so seeking to any position recovers the corresponding zoom distance. Similar spectral profiles steer the folds in similar directions. No timestamps, section labels or drop detection are used.

Two slower responses change the geometry in Inner Fold. When energy moves toward higher frequencies, the renderer samples farther out at the edges while magnifying the centre and accelerating the zoom. This simulates a widening field of view in 2D. Repeated changes in zoom force add twisting and stretching that persist between attacks. A dense rhythm can therefore bend the image even when the average tone stays constant.

A separate fast response compares each frequency region with its recent level. Quiet, fast changes briefly refract fine picture edges, with a 7 ms attack and 26 ms release. This works across all 14 modes without changing the camera speed.

The first five methods and all six cached modes compute a single quadrant. Each generation reads colour and luminance from a coarse version of the cover to determine the boundary, orientation and sampling position of the next. Finer passes follow local gradients, steered by the scheduled grains. A second GPU pass mirrors the quadrant on both axes. During the opening it interpolates sampling coordinates to stretch the original cover into place. Other modes bend the whole frame around six high-contrast landmarks.

### How Preserve moves

In the centred methods, two waves wind in opposite directions through logarithmic image coordinates. Their periods differ, so a detail can grow, split and rejoin at different distances from the centre. The waves and circular inversions keep local angles intact away from their folds. The shader blends these coordinates with each method’s own distortion using contrast measured on the artwork. Any feature can still disappear. The three full-frame methods use a continuous bend across the photograph to avoid a seam around the optical axis.

Stereo width changes the opening of the mirrors. Energy distributed across many pitch regions encourages more folds. Small changes across the spectrum accumulate into a second rotation that can run ahead of a slow zoom. The centred methods also sample 16 intervals of recent motion, each 40 milliseconds long. The centre reacts first, then the response travels outward on a curve. This history comes from the analysed track, so seeking restores the same sequence of impulses. Chaos controls the strength of the travelling motion.

## Limits

Format support depends on your FFmpeg build. The local decoder accepts files up to 512 MiB and returns up to 512 MiB of decoded stereo data. Media that references other files or network resources is unsupported. Older FFmpeg builds without the fd protocol read from a pipe and may struggle with containers that require seeking.

For FLAC, the player handles leading and trailing ID3 tags. When a large section has been overwritten with zeros, it can join intact frames in fixed-block streams and reports the skipped duration. No audio is synthesized to fill the gap. The source file stays unchanged.

Artwork extraction handles common JPEG and PNG covers in ID3v2.3/2.4 APIC, FLAC picture blocks, MP4 covr and Ogg Opus/Vorbis METADATA_BLOCK_PICTURE comments. A separate picture works with any supported track. Unusual tags can be missed.

Keep the player in the foreground. It queues about 350 ms of audio ahead and browser timer throttling can cause gaps. The tempo estimate can drift on changing tempos. Tracks decode into memory, so long recordings and WAV exports can exceed browser memory. The visualizer uses motion and bright patterns. Opening the standalone HTML directly supports WAV export. MKV export requires the FFmpeg launcher.
