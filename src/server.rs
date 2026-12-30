//! Loopback-only player. No local paths, command options or URLs
//! are accepted from the page. Audio probes read only the upload descriptor.
use std::{
    env, fs,
    io::{self, BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    path::PathBuf,
    process::{Command, Stdio},
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const LIMIT: u64 = 512 * 1024 * 1024;
static DECODING: Mutex<()> = Mutex::new(());
#[path = "regions.rs"]
mod regions;
#[path = "video.rs"]
mod video;
#[path = "presets.rs"]
mod presets;

fn ffmpeg() -> Command {
    Command::new(env::var_os("FFMPEG").unwrap_or_else(|| "ffmpeg".into()))
}

fn reply(socket: &mut impl Write, status: &str, mime: &str, body: &[u8]) -> io::Result<()> {
    write!(socket, "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Frame-Options: DENY\r\n\r\n", body.len())?;
    socket.write_all(body)
}

// Seekable stdin also handles MP4/M4A with metadata at the end.
struct Upload(PathBuf);
impl Drop for Upload {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn handle(socket: TcpStream, seekable: bool) -> io::Result<()> {
    socket.set_read_timeout(Some(Duration::from_secs(30)))?;
    socket.set_write_timeout(Some(Duration::from_secs(30)))?;
    let host = socket.local_addr()?.to_string();
    respond(socket.try_clone()?, socket, &host, seekable)
}

pub fn respond(reader: impl Read, mut socket: impl Write, host: &str, seekable: bool) -> io::Result<()> {
    let mut input = BufReader::new(reader);
    let mut header = String::new();
    while !header.ends_with("\r\n\r\n") {
        if header.len() >= 8192 || input.by_ref().take(8192).read_line(&mut header)? == 0 {
            return Ok(());
        }
    }
    let field = |key: &str| {
        header.lines().filter_map(|s| s.split_once(':'))
            .find(|(k, _)| k.eq_ignore_ascii_case(key))
            .map_or("", |(_, v)| v.trim())
    };
    let request = header.lines().next().unwrap_or_default();
    if field("Host") != host {
        return reply(&mut socket, "403 Forbidden", "text/plain", b"Local access only");
    }
    if matches!(request, "GET / HTTP/1.1" | "GET /3d HTTP/1.1") {
        let mut page = fs::read_to_string(player_file(request == "GET /3d HTTP/1.1"))?
            .replacen(r#"data-decoder="browser""#, r#"data-decoder="ffmpeg""#, 1);
        if request == "GET / HTTP/1.1" && !regions::available() && !page.contains("data-embedded-fields=") {
            page = page.replacen(r#"data-decoder="ffmpeg""#, r#"data-decoder="ffmpeg" data-embedded-fields="1""#, 1);
        }
        return reply(&mut socket, "200 OK", "text/html; charset=utf-8", page.as_bytes());
    }
    if field("Origin") != format!("http://{host}") {
        return reply(&mut socket, "404 Not Found", "text/plain", b"");
    }
    if request == "POST /presets HTTP/1.1" {
        let size = field("Content-Length").parse().unwrap_or(0);
        return presets::handle(input, socket, field("X-Preset-Edition"), size);
    }
    if request.starts_with("POST /video/") {
        return video::handle(request, input, socket, field, seekable);
    }
    if request == "POST /region HTTP/1.1" && field("Content-Length") == "8" {
        let mut bytes = [0; 8];
        input.read_exact(&mut bytes)?;
        let spec = std::array::from_fn(|i| u16::from_le_bytes([bytes[2*i], bytes[2*i+1]]));
        return match regions::read(spec) {
            Ok(data) => reply(&mut socket, "200 OK", "application/octet-stream", &data),
            Err(_) => reply(&mut socket, "404 Not Found", "text/plain", b""),
        };
    }
    if request != "POST /decode HTTP/1.1" {
        return reply(&mut socket, "404 Not Found", "text/plain", b"");
    }
    let rate = field("X-Audio-Rate").parse::<u32>().unwrap_or(0);
    let size = field("Content-Length").parse::<u64>().unwrap_or(0);
    if !(8000..=192000).contains(&rate) || !(1..=LIMIT).contains(&size) {
        return reply(&mut socket, "400 Bad Request", "text/plain", b"Invalid size or rate");
    }
    let Ok(_lock) = DECODING.try_lock() else {
        return reply(&mut socket, "409 Conflict", "text/plain", b"Decoder busy");
    };
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let path = env::temp_dir().join(format!("audio-fractal-{}-{stamp}", std::process::id()));
    let mut options = fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let file = options.read(true).write(true).create_new(true).open(&path)?;
    let _upload = Upload(path);
    // Drop the handle before cleanup even if the transfer fails on Windows.
    let mut file = file;
    if io::copy(&mut input.take(size), &mut file)? != size {
        return Ok(());
    }
    io::Seek::rewind(&mut file)?;
    let (protocol, source) = if seekable { ("fd", "fd:") } else { ("pipe", "pipe:0") };
    let output = ffmpeg()
        .args(["-nostdin", "-v", "error", "-protocol_whitelist", protocol, "-i", source,
               "-map", "0:a:0", "-ac", "2", "-ar", &rate.to_string(),
               "-fs", &LIMIT.to_string(), "-f", "f32le", "pipe:1"])
        .stdin(file).stderr(Stdio::inherit()).output()?;
    let pcm = output.stdout;
    if !output.status.success() || pcm.is_empty() || pcm.len() % 8 != 0 || pcm.len() as u64 >= LIMIT {
        return reply(&mut socket, "422 Unprocessable Content", "text/plain", b"Could not decode audio");
    }
    reply(&mut socket, "200 OK", "application/octet-stream", &pcm)
}

pub fn has_fd() -> io::Result<bool> {
    let formats = ffmpeg().args(["-hide_banner", "-protocols"]).output()
        .map_err(|e| io::Error::new(e.kind(), format!("Install FFmpeg or set FFMPEG to its path. {e}")))?;
    Ok(String::from_utf8_lossy(&formats.stdout).lines().any(|s| s.trim()=="fd"))
}

pub fn player_file(volume: bool) -> &'static str {
    if volume { "Audio Fractal 3D.html" } else { "Audio Fractal.html" }
}

pub fn serve(open: bool, volume: bool) -> io::Result<()> {
    fs::metadata(player_file(volume))?;
    let seekable = has_fd()?;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let path = if volume { "3d" } else { "" };
    let url = format!("http://{}/{path}", listener.local_addr()?);
    println!("Audio Fractal with FFmpeg — {url}\nKeep this window open. Press Ctrl+C to stop.");
    if open {
        #[cfg(target_os = "windows")]
        let _ = Command::new("explorer.exe").arg(&url).spawn();
        #[cfg(target_os = "macos")]
        let _ = Command::new("open").arg(&url).spawn();
        #[cfg(target_os = "linux")]
        let _ = Command::new("xdg-open").arg(&url).spawn();
    }
    for stream in listener.incoming() {
        let socket = stream?;
        std::thread::spawn(move || {
            if let Err(e) = handle(socket, seekable) {
                eprintln!("Decoder connection: {e}");
            }
        });
    }
    Ok(())
}
