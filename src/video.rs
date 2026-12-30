//! One local export at a time. Each frame is acknowledged only after
//! FFmpeg has accepted it, bounding both memory and queued work.
use super::{ffmpeg, reply, LIMIT};
use std::{
    env, fs::{self, File},
    io::{self, Read, Write},
    path::PathBuf,
    process::{Child, Stdio},
    sync::{Mutex, Once},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

static JOB: Mutex<Option<Job>> = Mutex::new(None);
static SWEEPER: Once = Once::new();

struct Job {
    id: String,
    dir: PathBuf,
    encoder: Option<Child>,
    frame_bytes: u64,
    frames: u64,
    next: u64,
    used: Instant,
}
impl Drop for Job {
    fn drop(&mut self) {
        if let Some(mut encoder) = self.encoder.take() {
            let _ = encoder.kill();
            let _ = encoder.wait();
        }
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn temp_dir() -> io::Result<PathBuf> {
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let dir = env::temp_dir().join(format!("fractal-movie-{}-{stamp}", std::process::id()));
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(&dir)?;
    Ok(dir)
}

impl Job {
    // All FFmpeg options and paths are chosen here. Only the uploaded
    // audio sees a format probe, with file and network protocols disabled.
    fn start(&mut self, input: impl Read, size: u64, seekable: bool,
             settings: [u64; 6]) -> io::Result<&'static str> {
        let [w,h,fps,preset,processed,_] = settings;
        let source = self.dir.join("source");
        let audio = self.dir.join("audio.mka");
        let mut file = File::create(&source)?;
        if io::copy(&mut input.take(size), &mut file)? != size {
            return Err(io::Error::other("Incomplete audio upload"));
        }
        drop(file);
        let (protocol, url) = if seekable { ("fd", "fd:") } else { ("pipe", "pipe:0") };
        let prepare = |codec: &str| -> io::Result<bool> {
            let result = ffmpeg().args(["-nostdin", "-v", "error", "-y",
                "-protocol_whitelist", protocol, "-i", url, "-map", "0:a:0",
                "-map_metadata", "-1", "-map_chapters", "-1", "-c:a", codec,
                "-f", "matroska"]).arg(&audio)
                .stdin(File::open(&source)?).status()?;
            Ok(result.success() && fs::metadata(&audio)?.len() > 0)
        };
        let kind = if processed == 0 && prepare("copy")? {
            "Original audio"
        } else if prepare("flac")? {
            if processed == 1 { "Processed FLAC" } else { "FLAC fallback" }
        } else {
            return Err(io::Error::other("Could not embed audio. Try processed FLAC."));
        };
        fs::remove_file(source)?;
        let encoder = ffmpeg().args(["-nostdin", "-v", "error",
            "-f", "rawvideo", "-pixel_format", "rgba", "-video_size", &format!("{w}x{h}"),
            "-framerate", &fps.to_string(), "-i", "pipe:0",
            "-protocol_whitelist", "file", "-f", "matroska", "-i"]).arg(audio)
            .args(["-map", "0:v:0", "-map", "1:a:0", "-c:a", "copy",
                "-vf", "vflip,scale=out_color_matrix=bt709:out_range=tv",
                "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                "-c:v", "libsvtav1", "-preset", &preset.to_string(), "-crf", "26",
                "-pix_fmt", "yuv420p10le", "-f", "matroska"])
            .arg(self.dir.join("movie.mkv"))
            .stdin(Stdio::piped()).spawn()?;
        self.encoder = Some(encoder);
        Ok(kind)
    }

    fn frame(&mut self, input: impl Read) -> io::Result<()> {
        let pipe = self.encoder.as_mut().unwrap().stdin.as_mut().unwrap();
        if io::copy(&mut input.take(self.frame_bytes), pipe)? != self.frame_bytes {
            return Err(io::Error::other("Incomplete video frame"));
        }
        self.next += 1;
        Ok(())
    }
}

pub fn handle<'a>(request: &str, mut input: impl Read, mut socket: impl Write,
              field: impl Fn(&str) -> &'a str, seekable: bool) -> io::Result<()> {
    let size = field("Content-Length").parse::<u64>().unwrap_or(0);
    let mut form = String::new();
    let download = request == "POST /video/download HTTP/1.1";
    let id = if download && size == 35 {
        input.by_ref().take(size).read_to_string(&mut form)?;
        form.strip_prefix("id=").unwrap_or("")
    } else {
        field("X-Export")
    };
    let bad = |out: &mut _, msg: &[u8]| reply(out, "400 Bad Request", "text/plain", msg);
    if id.len()!=32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return bad(&mut socket, b"Invalid export ID");
    }
    let mut slot = JOB.lock().unwrap();
    if request == "POST /video/start HTTP/1.1" {
        if slot.is_some() {
            return reply(&mut socket,"409 Conflict","text/plain",b"An export is already running.");
        }
        let settings = field("X-Video").split(',').map(str::parse::<u64>).collect::<Result<Vec<_>,_>>();
        let Ok([w,h,fps,preset,processed,frames]) = <[u64;6]>::try_from(settings.unwrap_or_default()) else {
            return bad(&mut socket,b"Invalid export settings");
        };
        if !(1..=LIMIT).contains(&size) || !(64..=3840).contains(&w) || !(64..=3840).contains(&h)
            || w*h>3840*2160 || w%2!=0 || h%2!=0 || !matches!(fps,24|30|60)
            || !matches!(preset,6|8) || processed>1 || !(1..=600_000).contains(&frames) {
            return bad(&mut socket,b"Invalid size, duration or export settings");
        }
        let encoders = ffmpeg().args(["-hide_banner","-encoders"]).output()?;
        if !String::from_utf8_lossy(&encoders.stdout).split_whitespace().any(|s|s=="libsvtav1") {
            return bad(&mut socket,b"Install FFmpeg with libsvtav1 support and restart the launcher.");
        }
        let mut job = Job { id:id.to_owned(), dir:temp_dir()?, encoder:None,
            frame_bytes:w*h*4, frames, next:0, used:Instant::now() };
        let kind = match job.start(input,size,seekable,[w,h,fps,preset,processed,frames]) {
            Ok(kind) => kind,
            Err(e) => {
                eprintln!("Video preparation: {e}");
                return bad(&mut socket,b"Could not prepare audio. Try processed FLAC or check the launcher.");
            }
        };
        job.used = Instant::now();
        reply(&mut socket,"200 OK","text/plain",kind.as_bytes())?;
        *slot = Some(job);
        SWEEPER.call_once(|| {
            std::thread::spawn(|| loop {
                std::thread::sleep(Duration::from_secs(30));
                let mut slot = JOB.lock().unwrap();
                if slot.as_ref().is_some_and(|job| job.used.elapsed()>Duration::from_secs(300)) {
                    *slot = None;
                }
            });
        });
        return Ok(());
    }
    let Some(job) = slot.as_mut().filter(|j| j.id==id) else {
        return reply(&mut socket,"404 Not Found","text/plain",b"Export has expired.");
    };
    job.used = Instant::now();
    if request == "POST /video/cancel HTTP/1.1" {
        *slot = None;
    } else if request == "POST /video/frame HTTP/1.1" && job.next<job.frames
        && size==job.frame_bytes && field("X-Frame").parse::<u64>()==Ok(job.next) {
        if let Err(e) = job.frame(input) {
            eprintln!("Video encoder: {e}");
            *slot = None;
            return bad(&mut socket,b"Frame failed. Check FFmpeg and available disk space.");
        }
    } else if request == "POST /video/finish HTTP/1.1" && job.next==job.frames && job.encoder.is_some() {
        let result = job.encoder.as_mut().unwrap().wait();
        if !result.is_ok_and(|status| status.success()) {
            *slot = None;
            return bad(&mut socket,b"Encoding failed. Check the launcher and available disk space.");
        }
        job.encoder = None;
    } else if download && job.encoder.is_none() {
        let job = slot.take().unwrap();
        drop(slot);
        let mut movie = File::open(job.dir.join("movie.mkv"))?;
        let bytes = movie.metadata()?.len();
        write!(socket,"HTTP/1.1 200 OK\r\nContent-Type: video/x-matroska\r\nContent-Disposition: attachment; filename=\"Audio Fractal.mkv\"\r\nContent-Length: {bytes}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n")?;
        io::copy(&mut movie,&mut socket)?;
        return Ok(());
    } else {
        return bad(&mut socket,b"Unexpected video frame or command.");
    }
    reply(&mut socket,"200 OK","text/plain",b"")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn post(action: &str, data: &[u8], settings: &str, frame: u64) -> (String, Vec<u8>) {
        let host = "localhost:8000";
        let request = format!("POST /video/{action} HTTP/1.1\r\nHost: {host}\r\nOrigin: http://{host}\r\nContent-Length: {}\r\nX-Export: 0123456789abcdef0123456789abcdef\r\nX-Video: {settings}\r\nX-Frame: {frame}\r\n\r\n", data.len());
        let mut response = Vec::new();
        super::super::respond(Cursor::new(request).chain(data), &mut response, host,
                              super::super::has_fd().unwrap()).unwrap();
        let body = response.windows(4).position(|w| w == b"\r\n\r\n").unwrap() + 4;
        (String::from_utf8_lossy(&response[..body]).into(), response[body..].to_vec())
    }

    #[test]
    #[ignore = "requires FFmpeg with libsvtav1 and libmp3lame, plus ffprobe"]
    fn export_mkv() {
        let scratch = temp_dir().unwrap();
        for (codec,format,processed,expected) in [
            ("libmp3lame","mp3",0,"mp3"), ("pcm_s16le","wav",1,"flac")
        ] {
            let sound = ffmpeg().args(["-v","error","-f","lavfi","-i","sine=duration=0.5",
                "-c:a",codec,"-f",format,"pipe:1"]).output().unwrap();
            assert!(sound.status.success());
            let settings = format!("128,96,24,8,{processed},12");
            let pixels = vec![111;128*96*4];
            let ok = |action, data: &[u8], i| {
                let (header, bytes) = post(action,data,&settings,i);
                assert!(header.contains("200 OK"),"{}: {}",action,String::from_utf8_lossy(&bytes));
                bytes
            };
            assert!(post("start",&sound.stdout,"0,96,24,8,0,12",0).0.contains("400"));
            ok("start",&sound.stdout,0);
            let dir = JOB.lock().unwrap().as_ref().unwrap().dir.clone();
            assert!(post("frame",&pixels,&settings,1).0.contains("400"));
            assert!(post("finish",&[],&settings,0).0.contains("400"));
            ok("cancel",&[],0);
            assert!(!dir.exists());
            ok("start",&sound.stdout,0);
            for i in 0..12 { ok("frame",&pixels,i); }
            ok("finish",&[],0);
            let movie = ok("download",b"id=0123456789abcdef0123456789abcdef",0);
            let path = scratch.join("test.mkv");
            fs::write(&path,movie).unwrap();
            let probe = std::process::Command::new("ffprobe")
                .args(["-v","error","-count_frames","-show_entries",
                       "stream=codec_name,pix_fmt,nb_read_frames,r_frame_rate","-of","compact"])
                .arg(&path).output().unwrap();
            let text = String::from_utf8_lossy(&probe.stdout);
            assert!(probe.status.success() && text.contains("codec_name=av1") &&
                text.contains("yuv420p10le") && text.contains("r_frame_rate=24/1") &&
                text.contains("nb_read_frames=12") && text.contains(&format!("codec_name={expected}")),
                "{text}");
        }
        fs::remove_dir_all(scratch).unwrap();
    }
}
