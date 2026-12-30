//! Persist a small library per edition across random loopback ports.
//! The client supplies JSON data only. It never specifies a filesystem path.
use super::reply;
use std::{
    env, fs,
    io::{self, Read, Write},
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

static WRITER: Mutex<()> = Mutex::new(());
const LIMIT: usize = 1024 * 1024;

fn directory() -> Option<PathBuf> {
    let path = |key| env::var_os(key).map(PathBuf::from).filter(|p| p.is_absolute());
    let root = if cfg!(windows) {
        path("APPDATA")
    } else if cfg!(target_os = "macos") {
        path("HOME").map(|home| home.join("Library/Application Support"))
    } else {
        path("XDG_CONFIG_HOME").or_else(|| path("HOME").map(|home| home.join(".config")))
    };
    root.map(|base| base.join("audio-fractal"))
}

pub fn handle(input: impl Read, mut socket: impl Write, edition: &str, size: usize) -> io::Result<()> {
    let file = match edition {
        "2D" => "presets-2d.json",
        "3D" => "presets-3d.json",
        _ => return reply(&mut socket, "400 Bad Request", "text/plain", b"Unknown preset edition."),
    };
    if size > 2*LIMIT+1 {
        return reply(&mut socket, "413 Payload Too Large", "text/plain", b"Preset library full.");
    }
    let Some(dir) = directory() else {
        return reply(&mut socket, "500 Internal Server Error", "text/plain", b"No settings folder available.");
    };
    let mut body = vec![0;size];
    input.take(size as u64).read_exact(&mut body)?;
    let result = library(dir, file, &body);
    match result {
        Ok(Some(data)) => reply(&mut socket, "200 OK", "application/json", &data),
        Ok(None) => reply(&mut socket, "409 Conflict", "text/plain", b"Settings changed elsewhere. Reopen Presets."),
        Err(e) => {
            eprintln!("Presets: {e}");
            reply(&mut socket, "500 Internal Server Error", "text/plain", b"Cannot access presets. Check the launcher.")
        }
    }
}

fn library(dir: PathBuf, file: &str, body: &[u8]) -> io::Result<Option<Vec<u8>>> {
    let _guard = WRITER.lock().unwrap();
    let path = dir.join(file);
    let current = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind()==io::ErrorKind::NotFound => b"[]".to_vec(),
        Err(e) => return Err(e),
    };
    if body.is_empty() { return Ok(Some(current)); }

    // One compact JSON array per line. Reject a stale edit from another tab.
    let mut lines = body.splitn(2, |&b| b==b'\n');
    if lines.next()!=Some(current.as_slice()) { return Ok(None); }
    let next = lines.next().unwrap_or_default();
    if next.len()>LIMIT || !next.starts_with(b"[") || !next.ends_with(b"]")
        || next.contains(&b'\n') || std::str::from_utf8(next).is_err() {
        return Err(io::Error::other("Invalid preset library"));
    }
    fs::create_dir_all(&dir)?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let temp = dir.join(format!(".{file}-{}-{stamp}",std::process::id()));
    let mut out = fs::File::create_new(&temp)?;
    let result = out.write_all(next).and_then(|_| out.sync_all());
    drop(out);
    if let Err(e) = result.and_then(|_| fs::rename(&temp,&path)) {
        let _ = fs::remove_file(temp);
        return Err(e);
    }
    Ok(Some(next.to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn library_roundtrip_and_conflict() {
        let dir = env::temp_dir().join(format!("fractal-presets-test-{}",std::process::id()));
        let read = |file, bytes: &[u8]| library(dir.clone(),file,bytes).unwrap();
        let data = br#"[["Night",{}]]"#;
        assert_eq!(read("2d",b"").unwrap(),b"[]");
        read("2d",&[b"[]\n".as_slice(),data].concat());
        assert_eq!(read("2d",b"").unwrap(),data);
        assert_eq!(read("3d",b"").unwrap(),b"[]");
        assert_eq!(read("2d",b"[]\n[]"),None);
        assert_eq!(read("2d",&[data.as_slice(),b"\n[]"].concat()).unwrap(),b"[]");
        fs::remove_file(dir.join("2d")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
