//! Shared scalar textures. Each plane is row-major, with row zero at v=0
//! in both the CPU sampler and the WebGL array (no implicit Y flip).
use crate::method::Grain;

const SIDE: usize = 512;
const AREA: usize = SIDE * SIDE;
pub const COUNT: usize = 6;
static DATA: &[u8; COUNT * AREA] = include_bytes!("../assets/fields.r8");

// Regions where the supplied fields carry detail. Order matches pack_fields.py.
const FOCUS: [[f32; 2]; COUNT] = [
    [0.49, 0.39], [0.48, 0.51], [0.65, 0.55],
    [0.48, 0.50], [0.50, 0.50], [0.55, 0.44],
];

#[no_mangle]
pub extern "C" fn fields_ptr() -> *const u8 { DATA.as_ptr() }
#[no_mangle]
pub extern "C" fn focus_ptr() -> *const f32 { FOCUS[0].as_ptr() }

fn mirror(index: i32) -> usize {
    let n = index.rem_euclid(2 * SIDE as i32) as usize;
    n.min(2 * SIDE - 1 - n)
}

fn sample(id: usize, u: f32, v: f32) -> f32 {
    let x = u * SIDE as f32 - 0.5;
    let y = v * SIDE as f32 - 0.5;
    let col = x.floor() as i32;
    let row = y.floor() as i32;
    let line = |r| {
        let start = id*AREA + mirror(r)*SIDE;
        let a = DATA[start + mirror(col)] as f32;
        let b = DATA[start + mirror(col+1)] as f32;
        a + (b-a)*(x-x.floor())
    };
    (line(row) + (line(row+1)-line(row))*(y-y.floor()))/255.
}

// A grain always follows the field at its own centre, including when a
// block boundary or a seek bisects it. Finer generations probe smaller radii.
pub fn steer(g: &mut Grain, id: usize, level: usize, clock: f32,
             seed: u32, chaos: f32, root: i32) {
    let [x, y] = FOCUS[id];
    let angle = seed as f32 * 0.71 + clock * 0.42 + level as f32 * 2.4;
    let radius = 0.31 * 0.75_f32.powi(level as i32);
    let u = x + radius * angle.cos();
    let v = y + radius * angle.sin();
    let h = sample(id,u,v);
    let delta = 0.086 / (level+1) as f32;
    let dx = sample(id,u+delta,v)-sample(id,u-delta,v);
    let dy = sample(id,u,v+delta)-sample(id,u,v-delta);
    let edge = (dx.abs()+dy.abs()).min(1.);
    let steps = [0.25, 0.5, 0.75, 1., 1.5, 2.];
    g.speed = steps[(h*5.).round() as usize];
    g.pan = (0.32*g.pan + 0.36*angle.sin() + 0.85*dx).clamp(-0.9,0.9);
    g.reverse = dy + chaos*0.22*angle.cos() < -0.08;
    g.delay = (root as f32 * (0.08 + 1.5*(1.-h) + edge*chaos)
        + 0.16*g.delay as f32) as i32;
    g.weight = 0.75 + 0.49*edge + 0.2*h;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn texture_coordinates_match_texel_centres_and_mirrored_edges() {
        for id in 0..COUNT {
            let u = 207.5 / SIDE as f32;
            let v = 186.5 / SIDE as f32;
            let h = DATA[id * AREA + 186 * SIDE + 207] as f32 / 255.;
            assert_eq!(sample(id,u,v), h);
            assert_eq!(sample(id,-u,2.-v), h);
        }
    }
}
