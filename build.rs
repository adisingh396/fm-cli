use std::{
    env, fs,
    path::{Path, PathBuf},
};

fn source_files(dir: &Path, files: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).expect("read engine source directory") {
        let path = entry.expect("read source entry").path();
        if path.is_dir() {
            source_files(&path, files);
        } else if path.extension().and_then(|e| e.to_str()) == Some("rs") {
            files.push(path);
        }
    }
}

fn main() {
    let root = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let mut files = vec![
        root.join("Cargo.toml"),
        root.join("Cargo.lock"),
        root.join("build.rs"),
        // These frozen opportunity profiles are compiled into the match engine.
        // Changing them must change the identifier even if Rust is unchanged.
        root.join("data/benchmarks/match-environments.json"),
    ];
    source_files(&root.join("src"), &mut files);
    files.sort();
    // Stable FNV-1a source fingerprint, a build identifier (not a security hash).
    // Web assets are read at runtime and intentionally excluded.
    let mut hash = 0xcbf29ce484222325u64;
    println!("cargo:rerun-if-changed=src");
    for file in files {
        println!("cargo:rerun-if-changed={}", file.display());
        let name = file
            .strip_prefix(&root)
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/");
        for byte in name
            .bytes()
            .chain([0])
            .chain(fs::read(&file).expect("read build input"))
        {
            hash = (hash ^ byte as u64).wrapping_mul(0x100000001b3);
        }
    }
    println!("cargo:rustc-env=FM_ENGINE_BUILD={hash:016x}");
}
