//! Cover-space frequency analysis and inverse density maps. The original
//! RGBA texture never passes through these filters.
use std::cell::RefCell;

const STAGES: usize = 12;
const SIDE: usize = 112;
type Pixel = [u8; 4];

fn grid(w: usize, h: usize) -> (usize, usize) {
    let side = w.max(h);
    let extent = |n: usize| ((n * SIDE + side / 2) / side).max(4);
    (extent(w), extent(h))
}

// Reduce an octave, then compare each pixel to the bilinear expansion of
// the coarser image. Include chroma edges even at constant luminance.
fn octave(src: &[Pixel], w: usize, h: usize, nx: usize, ny: usize,
          energy: &mut [f32], weight: f32) -> Vec<Pixel> {
    let (a,b) = (w.div_ceil(2),h.div_ceil(2));
    let mut low = vec![[0;4];a*b];
    for y in 0..b {
        for x in 0..a {
            let i = 2*y*w + 2*x;
            let right = usize::from(2*x+1 < w);
            let down = if 2*y+1 < h { w } else { 0 };
            for c in 0..3 {
                let sum = src[i][c] as u16 + src[i+right][c] as u16
                    + src[i+down][c] as u16 + src[i+down+right][c] as u16;
                low[y*a+x][c] = ((sum+2)/4) as u8;
            }
        }
    }
    let neighbour = |i: usize, n: usize| {
        if i%2 == 0 { (i/2).saturating_sub(1) } else { (i/2+1).min(n-1) }
    };
    // Pool fine residuals before reducing their resolution. In particular
    // a one-pixel checkerboard must not disappear into its average colour.
    let (cols,rows) = (nx.min(w), ny.min(h));
    let mut band = vec![0.;cols*rows];
    let mut count = vec![0u32;cols*rows];
    let xs: Vec<_> = (0..w).map(|x| (neighbour(x,a),x*cols/w)).collect();
    for y in 0..h {
        let v = neighbour(y,b)*a;
        let u = y/2*a;
        let row = y*rows/h*cols;
        for (x,&(j,col)) in xs.iter().enumerate() {
            let i = x/2;
            let delta = |c: usize| {
                let p = 9*low[u+i][c] as i32 + 3*low[u+j][c] as i32
                    + 3*low[v+i][c] as i32 + low[v+j][c] as i32;
                src[y*w+x][c] as f32 - p as f32/16.
            };
            let (r,g,b) = (delta(0),delta(1),delta(2));
            let l = 0.213*r+0.715*g+0.072*b;
            band[row+col] += 0.46*l*l + 0.18*(r*r+g*g+b*b);
            count[row+col] += 1;
        }
    }
    for (v,n) in band.iter_mut().zip(count) {
        *v = (*v/n as f32).sqrt()*weight;
    }
    for y in 0..ny {
        for x in 0..nx {
            energy[y*nx+x] += band[((2*y+1)*rows/(2*ny))*cols+(2*x+1)*cols/(2*nx)];
        }
    }
    low
}

// A reflecting box filter preserves the total mass in each line.
fn diffuse(src: &[f32], nx: usize, ny: usize, vertical: bool, radius: usize) -> Vec<f32> {
    let (lines,n,stride,step) = if vertical { (nx,ny,1,nx) } else { (ny,nx,nx,1) };
    let mut out = vec![0.;src.len()];
    for line in 0..lines {
        let start = line*stride;
        let at = |i: usize| src[start+step*i];
        if radius >= n {
            let mean = (0..n).map(at).sum::<f32>()/n as f32;
            for i in 0..n { out[start+i*step] = mean; }
            continue;
        }
        let mut sum = (0..radius).map(at).sum::<f32>()*2. + at(radius);
        for i in 0..n {
            out[start+i*step] = sum/(2*radius+1) as f32;
            let left = if i<radius { radius-1-i } else { i-radius };
            let right = i+radius+1;
            sum += at(if right<n {right} else {2*n-1-right}) - at(left);
        }
    }
    out
}

fn frequencies(mut image: Vec<Pixel>, mut w: usize, mut h: usize) -> Vec<f32> {
    let (nx,ny) = grid(w,h);
    let mut energy = vec![0.;nx*ny];
    let mut weight = 1.;
    loop {
        image = octave(&image,w,h,nx,ny,&mut energy,weight);
        w = w.div_ceil(2);
        h = h.div_ceil(2);
        if w.max(h)<=16 { break; }
        weight *= 0.68;
    }
    // Estimate neighbourhood activity, then rank it within this cover.
    // Use a soft tie around each rank so flat areas stay connected.
    for _ in 0..2 {
        for axis in [false,true] {
            energy = diffuse(&energy,nx,ny,axis,2);
        }
    }
    for v in &mut energy { *v = v.max(0.).ln_1p(); }
    let mut sorted = energy.clone();
    sorted.sort_unstable_by(f32::total_cmp);
    let n = sorted.len();
    let contrast = ((sorted[n-1]-sorted[0])/0.45).min(1.);
    let percentile = |value: f32| {
        let mut rank = 0;
        for j in -4..4 {
            let limit = value + (j as f32+0.5)*0.04;
            rank += sorted.partition_point(|&e| e<limit);
        }
        rank as f32 / (8*n) as f32
    };
    // A flat sky might occupy half the cover. Give a tied minimum the
    // bottom of the range even when its median rank is quite high.
    let lo = percentile(sorted[0]);
    let span = (percentile(sorted[n-1])-lo).max(0.25);
    for v in &mut energy {
        *v = contrast * (percentile(*v)-lo)/span;
    }
    energy
}

// Invert one diffusion step by matching cumulative mass along each line.
// This gives a monotone map between the line's endpoints. Alternating
// short steps before longer ones lets mass flow around detailed features
// without shearing an entire row toward a single patch.
fn inverse_step(before: &[f32], after: &[f32], nx: usize, ny: usize, vertical: bool) -> Vec<f32> {
    let (lines,n,stride,step) = if vertical { (nx,ny,1,nx) } else { (ny,nx,nx,1) };
    let mut offsets = vec![0.;(n+1)*lines];
    for l in 0..lines {
        let at = |i: usize| l*stride+i*step;
        let (mut current,mut goal,mut j) = (0.,0.,0);
        for i in 1..n {
            goal += after[at(i-1)];
            while j+1<n && current+before[at(j)]<goal {
                current += before[at(j)];
                j += 1;
            }
            offsets[l*(n+1)+i] = j as f32+(goal-current)/before[at(j)]-i as f32;
        }
    }
    offsets
}

fn transport(mut density: Vec<f32>, nx: usize, ny: usize) -> Vec<[f32;2]> {
    let mut steps = Vec::new();
    for (pass,radius) in [2,4,8,16,32,64,SIDE].into_iter().enumerate() {
        for vertical in [pass%2==1,pass%2==0] {
            let next = diffuse(&density,nx,ny,vertical,radius);
            let offsets = inverse_step(&density,&next,nx,ny,vertical);
            steps.push((vertical,offsets));
            density = next;
        }
    }
    // Walk from uniform density back to the requested sampling density.
    // Include all four edges so mirrored repeats meet continuously.
    let mut points = Vec::with_capacity((nx+1)*(ny+1));
    for y in 0..=ny {
        for x in 0..=nx {
            let mut p = [x as f32,y as f32];
            for (vertical,offsets) in steps.iter().rev() {
                let (axis,n,lines) = if *vertical { (1,ny,nx) } else { (0,nx,ny) };
                let u = p[axis];
                let v = (p[1-axis]-0.5).clamp(0.,(lines-1) as f32);
                let i = (u as usize).min(n-1);
                let j = (v as usize).min(lines-2);
                let sample = |row: usize| {
                    let k = row*(n+1)+i;
                    offsets[k]+(u-i as f32)*(offsets[k+1]-offsets[k])
                };
                let a = sample(j);
                p[axis] = (u+a+(v-j as f32)*(sample(j+1)-a)).clamp(0.,n as f32);
            }
            points.push([(p[0]-x as f32)/nx as f32,(p[1]-y as f32)/ny as f32]);
        }
    }
    points
}

fn maps(freq: &[f32], nx: usize, ny: usize) -> Vec<[f32;2]> {
    let mut maps = vec![[0.,0.];(nx+1)*(ny+1)];
    if freq.iter().all(|&f| f==freq[0]) {
        maps.resize(maps.len()*(STAGES+1),[0.,0.]);
        return maps;
    }
    for k in 1..=STAGES {
        let cutoff = 1.16-0.96*k as f32/STAGES as f32;
        let density = freq.iter().map(|&f| {
            let x = ((f-cutoff+0.16)/0.32).clamp(0.,1.);
            1.-0.96*x*x*(3.-2.*x)
        }).collect();
        maps.extend(transport(density,nx,ny));
    }
    maps
}

#[derive(Default)]
struct Cover {
    pixels: Vec<Pixel>,
    frequency: Vec<f32>,
    offsets: Vec<[f32;2]>,
}

thread_local! { static COVER: RefCell<Cover> = RefCell::default(); }

#[no_mangle]
pub extern "C" fn cover_buffer(w: usize, h: usize) -> *mut Pixel {
    COVER.with(|storage| {
        let mut c = storage.borrow_mut();
        c.pixels.resize(w*h,[0;4]);
        c.pixels.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn cover_grid(w: usize, h: usize) -> usize {
    let (nx,ny) = grid(w,h);
    nx | (ny<<8) | ((STAGES+1)<<16)
}

#[no_mangle]
pub extern "C" fn analyse_cover(w: usize, h: usize) -> *const [f32;2] {
    COVER.with(|storage| {
        let mut c = storage.borrow_mut();
        let pixels = std::mem::take(&mut c.pixels);
        let (nx,ny) = grid(w,h);
        c.frequency = frequencies(pixels,w,h);
        c.offsets = maps(&c.frequency,nx,ny);
        c.offsets.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn cover_frequency() -> *const f32 {
    COVER.with(|storage| storage.borrow().frequency.as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn even_colour_and_tiny_covers_stay_put() {
        for (w,h) in [(1,1),(3,17),(213,89)] {
            let (nx,ny) = grid(w,h);
            let f = frequencies(vec![[34,41,95,255];w*h],w,h);
            assert!(f.iter().all(|&x| x==0.));
            assert!(maps(&f,nx,ny).iter().all(|&p| p==[0.,0.]));
        }
    }

    #[test]
    fn equal_contrast_different_wavelengths() {
        let (w,h) = (241,481);
        let pixels = (0..w*h).map(|i| {
            let cycles = if i/w<h/2 { 2. } else { 42. };
            let phase = (i%w) as f32 * cycles*std::f32::consts::TAU/w as f32;
            [((0.5+0.5*phase.sin())*255.) as u8;4]
        }).collect();
        let f = frequencies(pixels,w,h);
        let mean = |s: &[f32]| s.iter().sum::<f32>()/(s.len() as f32);
        assert!(mean(&f[..f.len()/3])+0.35 < mean(&f[2*f.len()/3..]));
    }

    #[test]
    fn low_frequency_half_gains_area_at_quiet_end() {
        // Nearly equal luminance, with the same average RGB on both sides.
        // Fine chroma oscillations alone should change accessibility.
        let (w,h) = (512,255);
        let pixels = (0..w*h).map(|i| {
            if i%w<w/2 { [128,128,100,255] }
            else if (i%w+i/w)%2==0 { [228,98,100,255] }
            else { [28,158,100,255] }
        }).collect();
        let f = frequencies(pixels,w,h);
        let (nx,ny) = grid(w,h);
        assert!(f[nx/4]+0.35 < f[3*nx/4]);
        let all = maps(&f,nx,ny);
        let stride = (nx+1)*(ny+1);
        assert!(all[..stride].iter().all(|&d| d==[0.,0.]));
        for offsets in all.chunks_exact(stride) {
            for y in 0..=ny {
                let mut prev = -1.;
                for x in 0..=nx {
                    let [dx,dy] = offsets[y*(nx+1)+x];
                    let u = x as f32/nx as f32 + dx;
                    assert!(u>prev && (0.0..=1.0).contains(&u));
                    prev = u;
                    if x==0 || x==nx { assert_eq!(dx,0.); }
                    if y==0 || y==ny { assert_eq!(dy,0.); }
                }
            }
        }
        let quiet = &all[STAGES*stride..];
        let shares = quiet.iter().enumerate().filter(|(i,d)| {
            (i%(nx+1)) as f32/(nx as f32)+d[0] < 0.5
        }).count();
        assert!(shares*10 > stride*8, "quiet coverage {shares}/{stride}");
    }
}
