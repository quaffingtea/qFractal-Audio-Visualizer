//! Single-owner WASM instrument. The host writes planar PCM into reserve(),
//! then pulls stereo blocks at arbitrary sample positions.
use std::f32::consts::TAU;
use std::cell::RefCell;
mod score;
mod method;
mod fields;
mod spatial;
use method::Method;
const N: usize = 2048;
const H: usize = N / 2;
const LEVELS: usize = 6;

#[derive(Clone,Copy,Default)]
struct C(f32, f32);
impl C {
    fn mul(self, b: C) -> C {
        C(self.0 * b.0 - self.1 * b.1, self.0 * b.1 + self.1 * b.0)
    }
    fn mag(self) -> f32 { (self.0 * self.0 + self.1 * self.1).sqrt() }
}
struct Engine {
    method: Method,
    score: Vec<f32>,
    input: Vec<f32>,
    out: Vec<f32>,
    roots: Vec<C>,
    window: Vec<f32>,
    bins: Vec<C>,
    mag: Vec<f32>,
}
impl Engine {
    fn new() -> Self {
        let roots =
            (0..N).map(|i|
                        {
                            let a = TAU * i as f32 / N as f32;
                            C(a.cos(), -a.sin())
                        }).collect();
        Self {
            method: Method::Original,
            score: Vec::new(),
            input: vec![],
            out: vec![0.;2*N+3*LEVELS],
            roots,
            window: (0..N).map(|i|
                        (TAU * 0.5 * i as f32 / N as f32).sin()).collect(),
            bins: vec![C::default();N],
            mag: vec![0.;H+1],
        }
    }
    fn fft(&mut self, inverse: bool) {
        let x = &mut self.bins;
        for i in 0..N {
            let j = i.reverse_bits() >> (usize::BITS - N.trailing_zeros());
            if i < j { x.swap(i, j) }
        }
        let mut len = 2;
        while len <= N {
            for chunk in x.chunks_exact_mut(len) {
                for j in 0..len / 2 {
                    let mut w = self.roots[j * N / len];
                    if inverse { w.1 *= -1.; }
                    let a = chunk[j];
                    let b = chunk[j + len / 2].mul(w);
                    chunk[j] = C(a.0 + b.0, a.1 + b.1);
                    chunk[j + len / 2] = C(a.0 - b.0, a.1 - b.1);
                }
            }
            len *= 2;
        }
    }
    // Square-root Hann analysis/synthesis. Each octave inherits a portion
    // of its parent's spectral envelope, keeping the local carrier phase.
    fn spectrum(&mut self, ch: usize, pos: i32, strength: f32, depth: usize) {
        let size = self.input.len() / 2;
        for frame in [-1, 0, 1] {
            let start = frame * H as i32;
            for i in 0..N {
                let p = pos + start + i as i32;
                self.bins[i] =
                    C(if (0..size as i32).contains(&p) {
                            self.input[ch * size + p as usize] * self.window[i]
                        } else { 0. }, 0.);
            }
            self.fft(false);
            for k in 0..=H { self.mag[k] = self.bins[k].mag() }
            for k in 4..H {
                let mut parent = k;
                let mut weight = 0.48;
                let mut target = 0.;
                for _ in 0..depth {
                    parent /= 2;
                    if parent < 2 { break }
                    target += self.mag[parent] * weight;
                    weight *= 0.58;
                }
                let gain =
                    1. +
                        strength * ((target / (self.mag[k] + 0.003)).min(4.) - 0.8);
                let b = self.bins[k];
                self.bins[k] = C(b.0 * gain, b.1 * gain);
                self.bins[N - k] = C(b.0 * gain, -b.1 * gain);
            }
            self.fft(true);
            for i in 0..N {
                let j = start + i as i32;
                if (0..N as i32).contains(&j) {
                    self.out[ch * N + j as usize] +=
                        self.bins[i].0 * self.window[i] / N as f32;
                }
            }
        }
    }
    fn render(&mut self, pos: i32, rate: f32, period: f32, depth: usize,
        chaos: f32, mix: f32, seed: u32) {
        let size = self.input.len() / 2;
        self.out.fill(0.);
        if size == 0 { return; }
        for ch in 0..2 {
            if mix > 0. { self.spectrum(ch, pos, 0.68 * mix, depth) }
            for i in 0..N {
                let j = pos as usize + i;
                let dry =
                    if j < size { self.input[ch * size + j] } else { 0. };
                let v = &mut self.out[ch * N + i];
                *v = dry * (1. - mix) + *v * mix * (1. - 0.65 * mix);
            }
        }
        // Recursive subdivision. A child inherits all ancestor folds, stereo
        // offsets and time displacements. Crossfade adjacent grains at every scale.
        let root = (rate * period).round() as i32;
        for level in 0..depth {
            let hop = self.method.hop(root, level);
            let first = pos / hop;
            for grain in first..=(pos + N as i32 - 1) / hop + 1 {
                let center = grain * hop;
                let mut g = self.method.grain(root, level, grain, seed, chaos);
                if let Method::Field(id) = self.method {
                    let clock = self.travel_at(center as usize, rate) * 0.235;
                    fields::steer(&mut g, id, level, clock, seed, chaos, root);
                }
                let (speed, reverse, pan) = (g.speed, g.reverse, g.pan);
                let gain = g.weight * mix * (0.36 + 0.22 * mix) * 0.77f32.powi(level as i32);
                let base = center - g.delay;
                let begin = (center - hop - pos).max(0);
                let end = (center + hop - pos).min(N as i32);
                for i in begin..end {
                    let delta = pos + i - center;
                    let phase = delta as f32 / hop as f32;
                    let w = 0.5 + 0.5 * (TAU * 0.5 * phase).cos();
                    // Blend orientation and stereo position with the same window as the audio.
                    self.out[2 * N + LEVELS + level] += w * pan / N as f32;
                    self.out[2 * N + 2 * LEVELS + level] +=
                        w * (if reverse { -1. } else { 1. }) / N as f32;
                    let t = delta as f32 * if reverse { -speed } else { speed };
                    let p =
                        (base + t.floor() as i32).rem_euclid(2 * size as i32) as
                            usize;
                    let idx = p.min(2 * size - 1 - p);
                    let frac = t - t.floor();
                    for ch in 0..2 {
                        let data = &self.input[ch * size..(ch + 1) * size];
                        let a = data[idx.saturating_sub(1)];
                        let b = data[idx];
                        let c = data[(idx + 1).min(size - 1)];
                        let sample = if speed >= 2. {
                            (a + 2. * b + c) * 0.25
                        } else if speed > 1.25 {
                            let d = data[(idx + 2).min(size - 1)];
                            ((1.-frac)*(a+2.*b+c)+frac*(b+2.*c+d))*0.25
                        } else { b + (c - b) * frac };
                        let value =
                            sample * w * gain * (1. + if ch == 0 { -pan } else { pan });
                        self.out[ch * N + i as usize] += value;
                        self.out[2 * N + level] += value * value;
                    }
                }
            }
        }
        for l in 0..LEVELS {
            let v = &mut self.out[2 * N + l];
            *v = (*v / (2 * N) as f32).sqrt();
        }
        if mix > 0. {
            for v in &mut self.out[..2 * N] {
                let x = v.abs();
                if x > 0.82 {
                    *v = v.signum() * (1. - 0.18 / (1. + (x - 0.82) / 0.18))
                }
            }
        }
    }
}
fn hash(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb352d);
    x ^= x >> 15;
    x.wrapping_mul(0x846ca68b) ^ (x >> 16)
}
thread_local! { static DSP:RefCell<Engine>=RefCell::new(Engine::new()); }
#[no_mangle]
pub extern "C" fn reserve(frames: usize) -> *mut f32 {
    DSP.with(|e|
            {
                let mut e = e.borrow_mut();
                e.input.resize(frames * 2, 0.);
                e.input.as_mut_ptr()
            })
}
#[no_mangle]
pub extern "C" fn process(pos: i32, rate: f32, period: f32, depth: usize,
    chaos: f32, mix: f32, seed: u32, method: u32) -> *const f32 {
    DSP.with(|e|
            {
                let mut e = e.borrow_mut();
                e.method = Method::from(method);
                e.render(pos, rate, period, depth.clamp(1, LEVELS), chaos,
                    mix, seed);
                e.out.as_ptr()
            })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Engine {
        let mut e = Engine::new();
        e.input = (0..N*12).map(|i| (i as f32 * 0.083).sin() * 0.75).collect();
        e
    }

    #[test]
    fn dry_is_exact_stereo_and_tail_is_padded() {
        let mut e = fixture();
        e.render(0, 48000., 0.5, 6, 0.8, 0., 3);
        assert_eq!(&e.out[..N], &e.input[..N]);
        assert_eq!(&e.out[N..2*N], &e.input[6*N..7*N]);
        e.render((6*N-1) as i32, 48000., 0.5, 6, 0.8, 0., 3);
        assert!(e.out[1..N].iter().all(|&x| x == 0.));
    }

    #[test]
    fn overlap_reconstructs_unmodified_spectrum() {
        let mut e = fixture();
        e.spectrum(0, 17, 0., 6);
        for i in 0..N {
            assert!((e.out[i] - e.input[i+17]).abs() < 0.00001);
        }
    }

    #[test]
    fn active_layers_are_bounded_and_reproducible() {
        let mut e = fixture();
        e.render(1024, 44100., 0.48, 6, 1., 1., 93);
        let reference = e.out.clone();
        assert!(reference.iter().all(|x| x.abs() <= 1.0001));
        assert!(reference[2*N..2*N+6].iter().all(|&x| x > 0.));
        e.render(1024, 44100., 0.48, 6, 1., 1., 77);
        assert_ne!(&reference[..N], &e.out[..N]);
        e.render(1024, 44100., 0.48, 6, 1., 1., 93);
        assert_eq!(reference, e.out);
    }

    #[test]
    fn short_silence_stays_silent() {
        let mut e = Engine::new();
        e.input = vec![0.; 2];
        e.render(0, 44100., 0.48, 6, 1., 1., 93);
        assert!(e.out[..2*N+6].iter().all(|&x| x == 0.));
    }

    #[test]
    fn methods_are_distinct_bounded_and_share_dry_bypass() {
        let mut engine = fixture();
        let mut renders = Vec::new();
        for id in 3..=13 {
            engine.method = Method::from(id);
            engine.render(0, 44100., 0.53, 6, 0.9, 0., 4);
            assert_eq!(engine.out[..N], engine.input[..N]);
            engine.render(0, 44100., 0.53, 6, 0.9, 1., 4);
            let audio = engine.out[..2*N].to_vec();
            assert!(audio.iter().all(|v| v.abs() <= 1.));
            assert!(!renders.contains(&audio));
            renders.push(audio);
            engine.render(0, 44100., 0.53, 6, 0.9, 1., 5);
            assert_ne!(renders.last().unwrap()[..], engine.out[..2*N]);
        }
    }
}
