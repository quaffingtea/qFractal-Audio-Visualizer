//! Read a small music-selected window from one of the local cache pyramids.
//! The client sends four integers, never a filename or an arbitrary byte offset.
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};

const TILE: usize = 256;
const TYPES: [&str; 6] = ["mandelbrot", "burning-ship", "lyapunov", "nebulabrot", "dla", "flame"];
const ESCAPE: &str = "inspiration/fractal/escape_res10000_iter2500.mfield";
const PYRAMIDS: &str = "inspiration/playground/fractal-cache";

pub fn available() -> bool {
    std::path::Path::new(ESCAPE).is_file() || std::path::Path::new(PYRAMIDS).is_dir()
}

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Invalid field or region")
}

// The supplied Mandelbrot archive stores escape.npy uncompressed as the
// first ZIP entry. Only that layout and the supplied C-order NPYs are read.
fn payload(file: &mut File, mandelbrot: bool, side: usize) -> io::Result<u64> {
    if mandelbrot {
        let mut local = [0; 30];
        file.read_exact(&mut local)?;
        if &local[..4] != b"PK\x03\x04" || local[8..10] != [0, 0] || local[26..28] != [10, 0] {
            return Err(invalid());
        }
        let mut name = [0; 10];
        file.read_exact(&mut name)?;
        if &name != b"escape.npy" { return Err(invalid()); }
        file.seek(SeekFrom::Current(u16::from_le_bytes([local[28], local[29]]) as i64))?;
    }
    let mut header = [0; 10];
    file.read_exact(&mut header)?;
    if &header[..8] != b"\x93NUMPY\x01\x00" { return Err(invalid()); }
    let mut info = vec![0; u16::from_le_bytes([header[8], header[9]]) as usize];
    file.read_exact(&mut info)?;
    let info = String::from_utf8_lossy(&info);
    let dtype = if mandelbrot { "'<i4'" } else { "'<f4'" };
    if !info.contains(dtype) || !info.contains("'fortran_order': False")
        || !info.contains(&format!("{side}, {side})")) {
        return Err(invalid());
    }
    file.stream_position()
}

pub fn read([id, u, v, level]: [u16; 4]) -> io::Result<Vec<u8>> {
    let name = TYPES.get(id as usize).ok_or_else(invalid)?;
    if level > 5 { return Err(invalid()); }
    let side = if id == 0 { 10000 } else { 16384 >> level };
    let step = if id == 0 { 1 << level } else { 1 };
    let mut file = if id == 0 {
        File::open(ESCAPE)?
    } else {
        File::open(format!("{PYRAMIDS}/{name}/{side}/field.npy"))?
    };
    let offset = payload(&mut file, id == 0, side)?;
    let span = TILE * step;
    let start = |c: u16| (c as usize * side / 65535).saturating_sub(span / 2).min(side - span);
    let (x, y) = (start(u), start(v));
    let mut row = vec![0; span * 4];
    let mut patch = vec![0f32; TILE*TILE];
    for (j, out) in patch.chunks_exact_mut(TILE).enumerate() {
        file.seek(SeekFrom::Start(offset + 4*((y+j*step)*side+x) as u64))?;
        file.read_exact(&mut row)?;
        for (dst, bytes) in out.iter_mut().zip(row.chunks_exact(4*step)) {
            let word = bytes[..4].try_into().unwrap();
            let t = f32::from_le_bytes(word);
            *dst = match id {
                0 => {
                    let escape = i32::from_le_bytes(word);
                    if escape == 2500 { 0. } else { (escape as f32).ln_1p() }
                }
                1 => t.max(0.).ln_1p(),
                2 => (t*5.).tanh(),
                4 => if t < 0. { 0. } else { 1.-0.45*t },
                _ => t.ln_1p(), // orbit density or flame hit count, first plane
            };
        }
    }
    if id == 4 {
        // Extend the thin branches into a continuous distance field.
        for _ in 0..2 {
            for i in 0..patch.len() {
                if i%TILE > 0 { patch[i] = patch[i].max(patch[i-1]*0.89); }
                if i>=TILE { patch[i] = patch[i].max(patch[i-TILE]*0.89); }
            }
            patch.reverse();
        }
    }
    let mut ranked = patch.clone();
    ranked.sort_unstable_by(f32::total_cmp);
    let low = ranked[patch.len()/50];
    let high = ranked[patch.len()-1-patch.len()/50];
    if high-low < 0.0001 { return Err(invalid()); }
    Ok(patch.iter().map(|x| (255.*(x-low)/(high-low)).round() as u8).collect())
}
