# Audio Fractal design notes

All three ideas are implemented in both players. See [View and focus](guide.md#view-and-focus) and [Export video](guide.md#export-video) for the controls.

## 1. Let the music reveal cover detail

During quiet, slow passages, sample the cover’s broad shapes and colours. As the music intensifies, bring back fine texture and sharp edges until the full image detail comes through.

Try a smooth bias toward coarser cover mip levels driven by musical energy and motion relative to the track. Reveal detail quickly on a surge and soften it gradually as things settle. Keep the artwork anchored to the geometry throughout.

## 2. Open up the centre of the funnel

The intricate region at the centre is tiny and quickly gets distorted as it wraps onto the Mandelbulb. Give it more screen space and let the viewer linger on it.

- **Funnel shape** flattens the walls from the current deep tunnel toward a shallow relief.
- **Focus and zoom** lets the viewer pick a point, defaulting to the centre, and zoom in or out around it. Keep the chosen point steady while zooming and mirror the focus across all four quadrants.

Try adjusting the camera rays before raymarching so zoom reveals actual surface detail. Keep framing independent of flight speed and bass response.

## 3. Export video to MKV

Add an **Export video** button beside the WAV export in the FFmpeg-backed player. Freeze the current settings and seed, render each frame at its exact track time, and wait for any required fractal volumes to finish baking. Stream frames to FFmpeg with a bounded queue so slow encodes never skip frames. Show progress and allow cancellation.

- Start with SVT-AV1 in MKV using `-c:v libsvtav1 -preset 6 -crf 26 -pix_fmt yuv420p10le`. Offer preset 8 for faster drafts.
- Keep the original audio file available. Map just its audio stream and use `-c:a copy` by default. This preserves the source and bypasses the player's audio effects. Offer a processed FLAC track for users who want to hear the effects, or as a fallback for incompatible source codecs.
- Check fine detail and glow gradients on a full-resolution render before settling on the default.
