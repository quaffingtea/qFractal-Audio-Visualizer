//! Package the GPU and Rust DSP code together for offline use.
use std::{process::Command, fs};
mod server;
fn main() {
    let volume = std::env::args().any(|arg| arg == "--3d");
    if std::env::args().any(|arg| arg == "--build") {
        build(volume);
        return;
    }
    // A source checkout has no generated pages. Portable builds include them.
    if !std::path::Path::new(server::player_file(volume)).exists() && std::path::Path::new("web/index.html").is_file() {
        build(volume);
    }
    if let Err(e) = server::serve(!std::env::args().any(|arg| arg == "--no-open"), volume) {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

fn build(volume: bool) {
    fs::create_dir_all("target").unwrap();
    let result =
        Command::new("rustc").args(["--edition=2021",
                            "--target=wasm32-unknown-unknown", "--crate-type=cdylib",
                            "-O", "-Cstrip=symbols", "src/lib.rs", "-o",
                            "target/dsp.wasm"]).status().unwrap();
    assert!(result.success(),"Install the target with rustup target add wasm32-unknown-unknown");
    let bytes = fs::read("target/dsp.wasm").unwrap();
    let alphabet =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut encoded = String::new();
    for chunk in bytes.chunks(3) {
        let mut bits = 0u32;
        for &b in chunk { bits = bits << 8 | b as u32; }
        bits <<= (3 - chunk.len()) * 8;
        for i in 0..4 {
            encoded.push(if i > chunk.len() {
                    '='
                } else {
                    alphabet[(bits >> (18 - i * 6) & 63) as usize] as char
                });
        }
    }
    let controls = if volume { "3d" } else { "classic" };
    let renderer = if volume { "3d/" } else { "" };
    let read = |file: &str| fs::read_to_string(format!("web/{file}")).unwrap();
    let mut page = read("index.html")
        .replace("<!--EDITION-->", if volume { " 3D" } else { "" })
        .replace("/*STYLE*/", &read(&format!("{controls}/style.css")))
        .replace("<!--STATUS-->", if volume { r#"<div id="baking" role="status" hidden></div>"# } else { "" })
        .replace("<!--EXPLORE-->", &read(&format!("{controls}/explore.html")))
        .replace("<!--FUNNEL-->", &read(&format!("{controls}/funnel.html")))
        .replace("<!--DETAIL-->", &read(&format!("{controls}/detail.html")))
        .replace("<!--SETTINGS-->", &read(&format!("{controls}/settings.html")))
        .replace("/*PLAYER*/", &read("player.js"))
        .replace("/*SHARED*/", &read("shared.js"))
        .replace("/*VIEW*/", &read("view.js"))
        .replace("/*PRESETS*/", &read("presets.js"))
        .replace("/*VIDEO*/", &read("video.js"))
        .replace("/*APP*/", &read(&format!("{renderer}app.js")));
    if volume {
        page = page.replace("/*BUNDLED_PRESETS*/", "");
    } else {
        let saved = fs::read_to_string("presets/Mandelbrot.json").unwrap();
        let ray = fs::read_to_string("presets/Mandelbrot-Raymarch.json").unwrap();
        let presets = format!(r#"["Mandelbrot · Projection",{saved}],["Mandelbrot · Raymarch",{ray}]"#);
        page = page.replace("/*BUNDLED_PRESETS*/", &presets)
            .replace("/*SPATIAL*/", &read("spatial.js"))
            .replace("/*EXPLORE*/", &read("explore.js"))
            .replace("/*RAYMARCH*/", &read("raymarch.js"))
            .replace("/*SHADER*/", &read("world.frag"));
    }
    for (name, file) in [("VOLUME", "volume.frag"), ("TUNNEL", "tunnel.frag"),
                         ("RESOLVE", "resolve.frag"), ("GLOW", "glow.frag")] {
        page = page.replace(&format!("/*{name}*/"), &read(&format!("{renderer}{file}")));
    }
    if !volume {
        page = page.replace("/*PROJECTOR*/", &read("projector.glsl"));
    }
    page = page.replace("/*BRIGHT*/", &read("bright.frag"))
        .replace("/*COLOUR*/", &read("colour.glsl"))
        .replace("/*LENS*/", &read("lens.glsl"))
        .replace("__WASM__", &encoded);
    let output = server::player_file(volume);
    fs::write(output, page).unwrap();
    let args = if volume { " -- --3d" } else { "" };
    println!("Built {output}. Run cargo run --release{args} for FFmpeg playback.");
}
