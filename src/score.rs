//! Continuous motion through the spectrum, sampled with overlapping windows.
//! Every frame follows the same equations. Integration makes seeking repeatable.
use super::{Engine, C, N};

pub const STRIDE: usize = 24;
const BANDS: usize = 12;
const HOP: usize = N / 4;
const NOTES: usize = 96;

// Compare the spectral shapes either side of each instant. The short
// comparison catches a moving line, the long one looks through repeated
// attacks. Sliding sums keep the cost independent of the window length.
fn explore_score(notes: &[[f32; NOTES]], dt: f32, score: &mut [f32]) {
    let basis: [[f32; 3]; NOTES] = std::array::from_fn(|i| {
        let phase = std::f32::consts::TAU * i as f32 / 12.;
        [phase.cos(), phase.sin(), (phase * 0.37).cos()]
    });
    for (duration, weight) in [(0.38, 0.56), (1.24, 0.44)] {
        let width = ((duration / dt).round() as usize).max(1).min(notes.len());
        let mut left = [0.; NOTES];
        let mut right = [0.; NOTES];
        for frame in &notes[..width] {
            for k in 0..NOTES { right[k] += frame[k]; }
        }
        for (i, row) in score.chunks_exact_mut(STRIDE).enumerate() {
            let before = i.min(width) as f32;
            let after = (notes.len()-i).min(width) as f32;
            let mut change = 0.;
            let mut colour = [0.; 3];
            let mut mass = 0.;
            for k in 0..NOTES {
                let a = left[k] / before.max(1.);
                let b = right[k] / after;
                change += (a-b)*(a-b);
                let power = a*a + b*b;
                mass += power;
                for j in 0..3 { colour[j] += power * basis[k][j]; }
                left[k] += notes[i][k];
                if i >= width { left[k] -= notes[i-width][k]; }
                right[k] -= notes[i][k];
                if i+width < notes.len() { right[k] += notes[i+width][k]; }
            }
            // Taper incomplete comparisons at the two ends of the file.
            row[17] += weight * change.sqrt() * before.min(after) / width as f32;
            for j in 0..3 { row[18+j] += weight * colour[j] / (mass + 0.001); }
        }
    }
}

#[no_mangle]
pub extern "C" fn score_hop() -> usize { HOP }

#[no_mangle]
pub extern "C" fn score_stride() -> usize { STRIDE }

// Compare the balance of neighbouring pitches over two time scales.
// A uniform volume change preserves every pair's ratio. A sliding sound
// transfers energy from one neighbour to the next, even at steady volume.
const PITCHES: usize = 20;
#[derive(Default)]
struct Drift {
    near: [f32; PITCHES],
    far: [f32; PITCHES],
    lens: f32,
}

impl Drift {
    fn update(&mut self, power: [f32; PITCHES], dt: f32) -> f32 {
        let short = 1. - (-dt/1.1).exp();
        let long = 1. - (-dt/6.5).exp();
        let (mut motion, mut mass) = (0., 0.);
        for (i,p) in power.iter().enumerate() {
            self.near[i] += short*(p-self.near[i]);
            self.far[i] += long*(p-self.far[i]);
            mass += self.near[i];
            if i>0 {
                let current = self.near[i]+self.near[i-1];
                let history = self.far[i]+self.far[i-1];
                let shift = self.near[i]*self.far[i-1]-self.far[i]*self.near[i-1];
                motion += shift.max(0.) / (history + 0.12*current + 0.001);
            }
        }
        let trend = (motion / (mass + 0.06)).max(0.);
        let target = (trend*13.5).powi(2).tanh();
        self.lens += (1. - (-dt/1.2).exp())*(target-self.lens);
        self.lens
    }
}

impl Engine {
    pub fn travel_at(&self, frame: usize, rate: f32) -> f32 {
        if self.score.is_empty() { return frame as f32 / rate; }
        let last = self.score.len() / STRIDE - 1;
        let i = (frame/HOP).min(last);
        let a = self.score[i*STRIDE];
        let b = self.score[(i+1).min(last)*STRIDE];
        a + (b-a) * (frame%HOP) as f32 / HOP as f32
    }

    pub fn analyse(&mut self, rate: usize) {
        let count = self.input.len() / 2;
        let seconds = HOP as f32 / rate.max(1) as f32;
        let mut spectra = Vec::with_capacity(count.div_ceil(HOP));
        let mut notes = Vec::with_capacity(spectra.capacity());
        let note_bins: Vec<_> = (1..N/2).map(|k| {
            let hz = k as f32 * rate as f32 / N as f32;
            let bin = (12. * (hz/45.).log2()).clamp(0., (NOTES-1) as f32);
            (bin as usize, bin.fract())
        }).collect();
        let mut power = 0.;
        let mut raw_power = 0.;
        let indices: Vec<_> = (1..N/2).map(|k| {
            ((k as f32 * rate as f32 / (N * 45) as f32)
                .log2() * 1.35).clamp(0., (BANDS-1) as f32) as usize
        }).collect();
        // Preserve the first FFT bins separately. The grain analysis
        // groups them together and would miss motion within that band.
        let pitch: Vec<_> = (1..N/2).map(|k| {
            if k==1 { 0 } else { (2.*(k as f32).log2()).round() as usize - 1 }
        }).collect();
        // Centre each analysis window on its playback time. A Hann taper
        // and 75% overlap keep attacks from falling between frames.
        for center in (0..count).step_by(HOP) {
            // Pack stereo into one complex transform. Summing opposite
            // frequency bins cancels cross terms, including out-of-phase audio.
            for i in 0..N {
                let j = (center + i).wrapping_sub(N/2);
                self.bins[i] = if j < count {
                    let w = self.window[i] * self.window[i];
                    C(self.input[j] * w, self.input[count+j] * w)
                } else { C::default() };
            }
            self.fft(false);
            let mut bands = [0.0_f32; BANDS];
            let mut contour = [0.; PITCHES];
            let mut line = [0.; NOTES];
            for (k, &index) in (1..N/2).zip(&indices) {
                let C(a,b) = self.bins[k];
                let C(c,d) = self.bins[N-k];
                let power = a*a + b*b + c*c + d*d;
                bands[index] += power;
                contour[pitch[k-1]] += power;
                let (i, fraction) = note_bins[k-1];
                line[i] += power * (1.-fraction);
                line[(i+1).min(NOTES-1)] += power * fraction;
            }
            // Compress strong partials, then remove overall level. Small
            // melodic movements can survive a much louder sustained sound.
            notes.push(line.map(f32::sqrt));
            raw_power += bands.iter().sum::<f32>();
            let amplitudes = bands.map(f32::sqrt);
            let bands = amplitudes.map(|a| (1. + a * 0.1).ln());
            power += bands.iter().sum::<f32>().powi(2);
            spectra.push((bands, amplitudes, contour));
        }
        let reference = (power / spectra.len().max(1) as f32).sqrt().max(0.001);
        let rms = (raw_power / spectra.len().max(1) as f32).sqrt().max(0.001);
        for line in &mut notes {
            let sum = line.iter().sum::<f32>() + rms * 0.008;
            for v in line { *v = (*v / sum).sqrt(); }
        }
        self.score.clear();
        let follow = |tau: f32| 1. - (-seconds/tau).exp();
        let mut fast = [0.; BANDS];
        let mut slow = fast;
        let mut shape = fast;
        let (mut travel, mut zoom, mut drive, mut bend) = (0.,0.,0.,0.);
        // One broad weighting across all frequencies. Slow oscillations
        // carry more inertia, while even the highest bins contribute.
        let weights: [f32; BANDS] = std::array::from_fn(|i| {
            let ratio = 45. * 2_f32.powf((i as f32 + 0.5)/1.35) / 135.;
            0.12 + 0.88 / (1. + ratio*ratio)
        });
        let mut previous = [0.; BANDS];
        let mut floor = [0.; BANDS];
        let mut detail = [0.0_f32; 3];
        let (mut impulse, mut pressure, mut texture) = (0., 0., 0.);
        let mut glow = 0.0_f32;
        let (mut bass_floor, mut bass_lens) = (0., 0.);
        let (mut well, mut velocity, mut descent) = (0., 0., 0.);
        let mut drift_state = Drift::default();
        let mut average_push = 0.;
        let mut agitation = 0.;
        let (mut width, mut spread, mut winding) = (0., 0., 0.);
        let basis: [[f32; 3]; BANDS] = std::array::from_fn(|i| {
            let angle = std::f32::consts::PI*(i as f32+0.5)/BANDS as f32;
            std::array::from_fn(|j| (angle*(j+1) as f32).cos())
        });
        self.score.reserve(spectra.len()*STRIDE);
        for (frame, (bands, amplitudes, contour)) in spectra.into_iter().enumerate() {
            let lens = drift_state.update(contour.map(|p| p/(rms*rms)), seconds);
            let (mut distance, mut movement, mut mass, mut recent) = (0.,0.,0.,0.);
            let mut profile = [0.; 3];
            let mut flux = [0.; 3];
            let (mut rise, mut weight, mut variation, mut attack) = (0., 0., 0., 0.);
            let mut bass_power = 0.;
            for i in 0..BANDS {
                let current = amplitudes[i]/rms;
                let delta = current - previous[i];
                // Relative changes reveal quiet activity under loud tones.
                // The track-relative floor prevents boosting near silence.
                let local = delta.max(0.) / (floor[i] + 0.016 + current*0.35);
                floor[i] += follow(0.35)*(current-floor[i]);
                let f = i as f32 / (BANDS-1) as f32;
                let motion = local*local;
                flux[0] += motion*(1.-f)*(1.-f);
                flux[1] += motion*2.*f*(1.-f);
                flux[2] += motion*f*f;
                previous[i] = current;
                rise += (0.32 + weights[i]) * delta.max(0.).powi(2);
                attack += (weights[i]*delta.max(0.)).powi(2);
                weight += weights[i] * current * current;
                // Steepen the existing continuous rolloff so a bright
                // transient can light up without tugging on the camera.
                bass_power += (weights[i].powi(2) * current).powi(2);
                variation += weights[i] * delta * delta;
                let level = bands[i]/reference;
                fast[i] += follow(0.12)*(level-fast[i]);
                slow[i] += follow(3.2)*(level-slow[i]);
                shape[i] += follow(1.65)*(level-shape[i]);
                distance += (fast[i]-slow[i]).abs();
                movement += (level-fast[i]).abs();
                mass += shape[i];
                recent += fast[i];
                // Broad spectral shape, independent of overall gain.
                for (v, coeff) in profile.iter_mut().zip(basis[i]) {
                    *v += shape[i]*coeff;
                }
            }
            for v in &mut profile { *v /= mass + 0.025; }
            let brightness = 0.5-0.5*profile[0];
            let volume = (recent*0.76).tanh();
            // The same continuous motion drives lens curvature and speed.
            // A stable loud texture cruises; an evolving one can accelerate
            // for as long as it keeps changing.
            let flow = volume*(distance+0.92*movement+0.16*recent);
            drive += follow(0.19)*(flow-drive);
            bend += follow(0.59)*(drive-bend);
            let curvature = (bend*2.34).powi(3).tanh();
            travel += seconds*(0.035+volume*(0.57+brightness));
            // Positive motion gives a short, damped push. Continuous
            // low, uneven energy carries the camera between pushes.
            impulse *= 1. - follow(0.052);
            // Bound each contribution so one unusually loud transient in
            // an otherwise quiet recording cannot pin the speed for long.
            impulse += 1.5 * (rise * (0.008 / seconds)).tanh();
            // A sharp rise with body behind it lights up more than a click
            // or a sustained note. Measure contrast before updating pressure.
            // Keep the envelope in song time for repeatable seeks and pauses.
            let body = weight.sqrt();
            let punch = attack.sqrt() * (0.012 / seconds)
                * (0.24 + body / (0.55 + pressure + 0.35*body));
            let peak = punch*punch / (0.24 + punch*punch);
            glow = peak.max(glow*(1. - follow(0.105)));
            // A fast rise above the recent low end opens the lens quickly.
            // Let the slower pressure sustain it between peaks of a growl.
            let bass = bass_power.sqrt();
            let accent = (bass-bass_floor).max(0.);
            bass_floor += follow(0.095)*(bass-bass_floor);
            let stretch = 0.62*bass_floor + 1.15*accent;
            let target = stretch*stretch / (0.36 + stretch*stretch);
            let tau = if target > bass_lens { 0.018 } else { 0.105 };
            bass_lens += follow(tau)*(target-bass_lens);
            // The wall sags under sustained pressure. A rising front also
            // pushes the camera, which coasts as the wall flattens out.
            // Integrate in song time so a seek needs no animation warmup.
            let load = bass_lens * (2. - bass_lens);
            well += follow(if load > well { 0.095 } else { 0.31 }) * (load - well);
            let thrust = 2.8 * load * load + 3.6 * (load - well).max(0.);
            velocity += follow(if thrust > velocity { 0.045 } else { 0.16 }) * (thrust - velocity);
            descent += seconds * velocity;
            pressure += follow(0.13)*(body-pressure);
            texture += follow(0.18)*(variation.sqrt()/seconds-texture);
            let push = 4.6 * (impulse.powi(2) * 2.4).tanh();
            let rumble = pressure.powi(2) * (0.1 + 1.15*(texture/16.).tanh());
            let drift = (17.*drive.powi(5)).tanh()*2.2;
            zoom += seconds * 7. * ((drift + rumble + push + 0.62*lens*lens)/7.).tanh();
            self.score.extend_from_slice(&[travel,brightness,volume,curvature]);
            self.score.extend_from_slice(&profile);
            self.score.push(zoom);
            self.score.push(lens);
            // Fast fluctuations persist as deformation, even when the
            // long-term spectral balance hardly changes.
            average_push += follow(0.26)*(push-average_push);
            agitation += follow(0.78)*((push-average_push).abs()-agitation);
            self.score.push((agitation*1.35).powi(2).tanh());
            for (value, input) in detail.iter_mut().zip(flux) {
                let target = (input * (0.012/seconds).powi(2)*1.6).tanh();
                let tau = if target > *value { 0.007 } else { 0.026 };
                *value += follow(tau)*(target-*value);
            }
            self.score.extend_from_slice(&detail);

            // Stereo difference energy opens the mirrors. Measure one hop
            // once, using a track-relative noise floor and a soft release.
            let (mut side, mut total) = (0., 0.);
            for i in frame*HOP..((frame+1)*HOP).min(count) {
                let (l,r) = (self.input[i], self.input[count+i]);
                side += (l-r).powi(2);
                total += l*l+r*r;
            }
            let floor_power = 0.001*rms*rms*HOP as f32/(N*N) as f32;
            let stereo = (0.5*side/(total+floor_power)).sqrt();
            width += follow(0.42)*(stereo-width);

            // Concentration is high when just one pitch region dominates.
            // Fine activity advances a second clock independently of zoom.
            let sum = contour.iter().sum::<f32>() + 0.001*rms*rms;
            let concentration = contour.iter().map(|p| (p/sum).powi(2)).sum::<f32>();
            spread += follow(0.32)*(volume*(1.-concentration.sqrt()).max(0.)-spread);
            winding += seconds*(0.24*detail[0]+0.9*detail[1]+1.6*detail[2]);
            self.score.extend_from_slice(&[width, spread, winding, glow]);
            self.score.extend_from_slice(&[0.; 4]);
            self.score.extend_from_slice(&[bass_lens, well, descent]);
        }
        explore_score(&notes, seconds, &mut self.score);
    }
}

#[no_mangle]
pub extern "C" fn analyse(rate: usize) -> *const f32 {
    super::DSP.with(|cell| {
        let mut e = cell.borrow_mut();
        e.analyse(rate);
        debug_assert_eq!(e.score.len() % STRIDE, 0);
        e.score.as_ptr()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_is_quiet_and_finite() {
        let mut engine = Engine::new();
        engine.input = vec![0.; 44100 * 2];
        engine.analyse(44100);
        assert!(engine.score.iter().all(|v| v.is_finite()));
        assert!(engine.score.chunks_exact(STRIDE).all(|s| s[2] == 0. && s[3] == 0. && s[16..] == [0.; 8]));
    }

    #[test]
    fn explore_follows_pitch_inside_one_band_at_constant_volume() {
        let rate = 44100;
        let analyse = |hz: f32, gain: f32| {
            let mut engine = Engine::new();
            let channel: Vec<_> = (0..rate*4).map(|i| {
                let t = i as f32 / rate as f32 - 2.;
                let (pitch, amplitude) = if t < 0. { (440., 0.2) } else { (hz, gain) };
                amplitude * (t * pitch * std::f32::consts::TAU).sin()
            }).collect();
            engine.input = channel.repeat(2);
            engine.analyse(rate);
            engine.score
        };
        let melody = analyse(494., 0.2);
        let (peak, change) = melody.chunks_exact(STRIDE).enumerate()
            .max_by(|(_,a),(_,b)| a[17].total_cmp(&b[17])).unwrap();
        assert!((peak as f32 * HOP as f32 / rate as f32 - 2.).abs() < 0.04);
        assert!(change[17] > 0.6);
        let first = &melody[STRIDE*(rate/HOP)..];
        let second = &melody[STRIDE*(3*rate/HOP)..];
        assert!((first[18]-second[18]).hypot(first[19]-second[19]) > 0.5);
        let gain = analyse(440., 0.7);
        let max = gain.chunks_exact(STRIDE).enumerate().map(|(i,s)| (i,s[17])).max_by(|a,b| a.1.total_cmp(&b.1)).unwrap();
        assert!(max.1 < 0.1, "{max:?}");
    }

    #[test]
    fn glow_follows_attack_strength_and_releases_during_sustained_bass() {
        let rate = 44100;
        let mut engine = Engine::new();
        let mut pcm = vec![0.; rate * 4];
        for (start, gain, hz) in [(0.5, 0.22, 75.), (1.5, 0.8, 75.), (2.5, 0.8, 3600.)] {
            let first = (start * rate as f32) as usize;
            for i in 0..rate*3/4 {
                pcm[first+i] = gain*(std::f32::consts::TAU*hz*i as f32/rate as f32).sin();
            }
        }
        engine.input = pcm.repeat(2);
        engine.analyse(rate);
        let peak = |t: f32| engine.score.chunks_exact(STRIDE)
            .skip(((t-0.03)*rate as f32/HOP as f32) as usize)
            .take(10).map(|s| s[16]).fold(0., f32::max);
        assert!(peak(0.5)>0. && peak(1.5)>peak(0.5)*2.);
        assert!(peak(1.5)>peak(2.5)*2.);
        assert!(peak(2.1)<peak(1.5)*0.05);
    }

    #[test]
    fn bass_lens_punches_then_holds_low_end_and_recovers() {
        let rate = 48000;
        let mut engine = Engine::new();
        let mut pcm = vec![0.; rate * 4];
        for (start, gain, hz) in [(0.25, 0.18, 68.), (1., 0.75, 68.), (2.5, 0.75, 2500.)] {
            let first = (start * rate as f32) as usize;
            for i in 0..rate/2 {
                pcm[first+i] = gain*(std::f32::consts::TAU*hz*i as f32/rate as f32).sin();
            }
        }
        engine.input = pcm.repeat(2);
        engine.analyse(rate);
        let lens = |t: f32| engine.score[((t*rate as f32/HOP as f32).round() as usize)*STRIDE+21];
        assert!(lens(1.05) > 2.*lens(0.30));
        assert!(lens(1.05) > lens(1.45) && lens(1.45) > 0.25);
        assert!(lens(2.2) < 0.01 && lens(2.55) < 0.01);
        assert!(engine.score.chunks_exact(STRIDE).all(|s| (0.0..=1.0).contains(&s[21])));
    }

    #[test]
    fn funnel_deepens_coasts_and_keeps_the_distance_travelled() {
        let rate = 44100;
        let mut engine = Engine::new();
        let mut pcm = vec![0.; rate * 4];
        for i in rate/2..rate {
            pcm[i] = 0.7*(std::f32::consts::TAU*60.*i as f32/rate as f32).sin();
        }
        engine.input = pcm.repeat(2);
        engine.analyse(rate);
        let at = |t: f32, lane: usize| {
            engine.score[(t*rate as f32/HOP as f32).round() as usize*STRIDE+lane]
        };
        assert!(at(0.55,22) < at(0.55,21) && at(0.95,22) > 0.5);
        assert!(at(1.25,22) > at(1.25,21) && at(3.5,22) < 0.01);
        assert!(at(0.98,23) > 0.5 && at(1.4,23) > at(1.2,23));
        assert!(at(3.9,23)-at(3.0,23) < 0.001);
        assert!(engine.score.windows(STRIDE*2).step_by(STRIDE)
            .all(|pair| pair[23] <= pair[STRIDE+23]));
    }

    #[test]
    fn stereo_width_and_spectral_spread_are_independent() {
        let rate = 16384;
        let size = rate * 3;
        let measure = |polarity: f32, chord: bool| {
            let mut engine = Engine::new();
            for channel in [1., polarity] {
                engine.input.extend((0..size).map(|i| {
                    let t = i as f32 * std::f32::consts::TAU / rate as f32;
                    let extra = if chord { (512.*t).sin() + (128.*t).sin() } else { 0. };
                    channel * 0.25 * ((2048.*t).sin() + extra)
                }));
            }
            engine.analyse(rate);
            assert!(engine.score.chunks_exact(STRIDE).all(|s| s[15].is_finite()));
            let end = engine.score.chunks_exact(STRIDE).last().unwrap();
            (end[13], end[14])
        };
        let narrow = measure(1., false);
        let wide = measure(-1., false);
        assert!(narrow.0 == 0. && wide.0 > 0.95);
        assert!((narrow.1-wide.1).abs() < 0.001);
        assert!(measure(1., true).1 > narrow.1 + 0.15);
    }

    #[test]
    fn stereo_motion_accelerates_and_settles() {
        let mut engine = Engine::new();
        let rate = 16384;
        let size = rate * 15;
        engine.input = vec![0.; size * 2];
        for i in rate*5..rate*6 {
            let value = (0.25 * i as f32).sin();
            engine.input[i] = value;
            engine.input[size+i] = -value;
        }
        engine.analyse(rate);
        let pulse = |sec: usize| engine.score[sec*(rate/HOP)*STRIDE+3];
        assert_eq!(pulse(0), 0.);
        assert_eq!(pulse(4), 0.);
        assert!(pulse(6) > pulse(5));
        assert!(pulse(14) < 0.001);
        let zoom = |sec: usize| engine.score[sec*(rate/HOP)*STRIDE+7];
        assert!(zoom(6)-zoom(5) > zoom(13)-zoom(12));
        assert!(engine.score.windows(STRIDE*2).step_by(STRIDE)
            .all(|pair| pair[7] <= pair[STRIDE+7]));
    }

    #[test]
    fn evolving_texture_outpaces_a_steady_tone_at_equal_amplitude() {
        let rate = 16384;
        let size = rate * 12;
        let distance = |moving: bool| {
            let mut engine = Engine::new();
            engine.input = (0..size*2).map(|i| {
                let t = (i%size) as f32 / rate as f32;
                let drift = if moving { 1800.*(t*3.).sin() } else { 0. };
                (std::f32::consts::TAU*960.*t + drift).sin() * 0.3
            }).collect();
            engine.analyse(rate);
            let frames = engine.score.chunks_exact(STRIDE);
            frames.last().unwrap()[7] - engine.score[6*(rate/HOP)*STRIDE+7]
        };
        assert!(distance(true) > distance(false) + 1.);
    }

    // Arbitrary test signals, independent of the tempo estimate or the grain engine.
    fn motion(signal: impl Fn(f32) -> f32) -> Vec<f32> {
        let rate = 44100;
        let size = rate * 4;
        let mut engine = Engine::new();
        engine.input = (0..size*2).map(|i| signal((i%size) as f32 / rate as f32)).collect();
        engine.analyse(rate);
        engine.score.chunks_exact(STRIDE).map(|row| row[7]+0.235*row[0]).collect()
    }

    fn speed(path: &[f32], from: f32, to: f32) -> f32 {
        let index = |t: f32| (t*44100./HOP as f32).round() as usize;
        (path[index(to)] - path[index(from)]) / (to-from)
    }

    #[test]
    fn repeated_attacks_push_then_release_even_above_the_bass_range() {
        for frequency in [70., 2300.] {
            let path = motion(|t| {
                let age = (t + 0.25) % 0.5;
                let hit = (-24.*age).exp() * (frequency * std::f32::consts::TAU * age).sin();
                hit + 0.09 * (890.*t).sin()
            });
            for start in [1.25, 1.75, 2.25, 2.75, 3.25] {
                let attack = speed(&path,start,start+0.07);
                let rest = speed(&path,start+0.29,start+0.41);
                assert!(attack > rest+1., "{frequency} Hz: {attack} vs {rest}");
            }
        }
    }

    #[test]
    fn sustained_rough_low_sound_has_more_momentum_than_high_sound() {
        let mean = |frequency: f32| {
            let path = motion(|t| {
                let modulation = 0.52 + 0.45*(83.*t).sin();
                modulation * (frequency*std::f32::consts::TAU*t).sin()
            });
            speed(&path,2.,3.75)
        };
        let low = mean(75.);
        let high = mean(2400.);
        assert!(low > high+0.25, "low {low}, high {high}");
    }

    #[test]
    fn lens_responds_to_rising_pitch_even_at_constant_gain() {
        let run = |start: usize, end: usize| {
            let mut drift = Drift::default();
            for frame in 0..1200 {
                let t = (frame as f32/800.-0.5).max(0.);
                let mut spectrum = [0.; PITCHES];
                spectrum[start] += 1.-t;
                spectrum[end] += t;
                drift.update(spectrum, 0.01);
            }
            drift.lens
        };
        for band in [0, 7, 16] {
            assert!(run(band, band+1) > 0.8);
            assert!(run(band+1, band) < 0.001);
            assert!(run(band, band) < 0.001);
        }
    }

    #[test]
    fn uniform_loudness_swell_preserves_field_of_view() {
        let mut drift = Drift::default();
        for frame in 0..1000 {
            let gain = frame as f32/1000.;
            drift.update(std::array::from_fn(|i| gain/(1+i) as f32), 0.01);
            assert!(drift.lens < 0.001);
        }
    }

    #[test]
    fn changing_attacks_bend_an_otherwise_constant_texture() {
        let rate = 44100;
        let size = rate * 4;
        let measure = |pulsed: bool| {
            let mut engine = Engine::new();
            engine.input = (0..size*2).map(|i| {
                let t = (i%size) as f32 / rate as f32;
                let gain = if pulsed { (-19.*(t%0.29)).exp() } else { 0.3 };
                gain*(t*std::f32::consts::TAU*240.).sin()
            }).collect();
            engine.analyse(rate);
            let frames = engine.score.chunks_exact(STRIDE).rev().take(80);
            frames.map(|frame| frame[9]).sum::<f32>() / 80.
        };
        assert!(measure(true) > measure(false) + 0.35);
    }

    #[test]
    fn quiet_repeated_motion_survives_under_a_loud_sustained_tone() {
        let rate = 44100;
        let size = rate * 2;
        let mut engine = Engine::new();
        engine.input = (0..size*2).map(|i| {
            let t = (i%size) as f32 / rate as f32;
            let bed = 0.75 * (t*std::f32::consts::TAU*880.).sin();
            let age = t%0.125;
            bed + 0.045*(-80.*age).exp()*(t*std::f32::consts::TAU*130.).sin()
        }).collect();
        engine.analyse(rate);
        let detail = |t: f32| {
            let at = (t*rate as f32 / HOP as f32).round() as usize * STRIDE;
            engine.score[at+10]
        };
        for i in 8..15 {
            let time = i as f32*0.125;
            let attack = detail(time).max(detail(time+0.012));
            let rest = detail(time+0.085);
            assert!(attack > rest+0.10, "attack {attack}, rest {rest}");
        }
    }
}
