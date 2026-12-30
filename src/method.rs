//! Grain geometry for each coupled visual/audio method. The method numbers
//! match the dropdown and shader. Earlier visual modes use the original tree.
use super::hash;

#[derive(Clone, Copy, Default, PartialEq)]
pub enum Method {
    #[default]
    Original,
    Helix,
    Prism,
    Gravity,
    Silk,
    Field(usize),
}

impl From<u32> for Method {
    fn from(id: u32) -> Self {
        match id {
            4 => Self::Helix,
            5 => Self::Prism,
            6 => Self::Gravity,
            7 => Self::Silk,
            8..=13 => Self::Field((id - 8) as usize),
            _ => Self::Original,
        }
    }
}

pub struct Grain {
    pub speed: f32,
    pub pan: f32,
    pub reverse: bool,
    pub delay: i32,
    pub weight: f32,
}

impl Method {
    pub fn hop(self, root: i32, level: usize) -> i32 {
        match self {
            Self::Prism => root / 3_i32.pow(level as u32),
            Self::Gravity => (root * 2) >> level,
            Self::Silk => (root >> level).max(root / 6),
            _ => root >> level,
        }.max(1)
    }

    pub fn grain(self, root: i32, level: usize, grain: i32, seed: u32, chaos: f32) -> Grain {
        let radix: i32 = if self == Self::Prism { 3 } else { 2 };
        let mut address = seed;
        let mut pan = 0.;
        let mut reverse = false;
        let mut offset = 0;
        for d in 0..=level {
            let digit = (grain / radix.pow((level-d) as u32)) % radix;
            address = hash(address ^ (digit as u32 + 1));
            let dir = 2. * digit as f32 / (radix-1) as f32 - 1.;
            pan = pan * 0.48 + dir * 0.45;
            if self == Self::Prism {
                // Each middle third flips its inherited orientation.
                reverse ^= digit == 1;
            } else if ((address & 255) as f32) < chaos * 128. {
                reverse = !reverse;
            }
            offset += ((address >> 8 & 3) as i32 - 1) * (root / radix.pow(d as u32));
        }
        let n = level as f32;
        let jitter = offset as f32 * chaos;
        let phase = (address >> 8) as f32 / 16777216. * std::f32::consts::TAU;
        let mut g = Grain {
            speed: if level % 3 == 2 { 0.5 } else { 2. },
            pan, reverse, delay: root - jitter as i32, weight: 1.,
        };
        match self {
            Self::Original | Self::Field(_) => {}
            Self::Helix => {
                // The same logarithmic spacing winds through the spiral arms.
                let angle = 2.399963 * (n + grain as f32 * 0.25) + phase * chaos;
                g.pan = angle.sin() * 0.81;
                g.speed = [1.5, 2., 0.75, 1.125, 1.5, 2.][level];
                g.reverse = false;
                g.delay = (root as f32 * 0.618034_f32.powi(level as i32) - jitter * 0.16) as i32;
            }
            Self::Prism => {
                g.speed = if grain % 3 == 1 { 2. } else { 1. };
                g.delay = root / 3 + self.hop(root, level)*(grain%3) - (jitter*0.25) as i32;
                g.weight = 0.83;
            }
            Self::Gravity => {
                g.speed = if level % 2 == 0 { 0.5 } else { 0.25 };
                g.reverse ^= level % 2 == 0;
                g.delay = ((root * 3) >> level) - (jitter*0.42) as i32;
                g.weight = 1.13;
            }
            Self::Silk => {
                // Progressively shorter, slightly detuned copies, paired across stereo.
                let side = if level % 2 == 0 { -1. } else { 1. };
                g.speed = 1. + side * (0.004 + chaos*0.025) * (1. + 0.45*phase.sin());
                g.pan = side * (0.65 + 0.21*phase.cos());
                g.delay = (root as f32*(0.39*0.62_f32.powi(level as i32)
                    + 0.019*chaos*phase.sin())) as i32;
                g.reverse = false;
                g.weight = 0.82;
            }
        }
        g
    }
}
