use std::{env, fs, path::PathBuf};
fn main() {
    println!("cargo:rerun-if-env-changed=DRUID_WIT_PATH");
    let source = env::var_os("DRUID_WIT_PATH").map(PathBuf::from);
    let deps = source
        .clone()
        .unwrap_or_else(|| PathBuf::from("wit"))
        .join("deps");
    let root = source.unwrap_or_default();
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("wit");
    println!("cargo:rerun-if-changed={}", deps.display());
    if out.exists() {
        fs::remove_dir_all(&out).unwrap();
    }
    fn copy(src: &std::path::Path, dst: &std::path::Path) {
        fs::create_dir_all(dst).unwrap();
        for entry in fs::read_dir(src).unwrap() {
            let e = entry.unwrap();
            let target = dst.join(e.file_name());
            if e.path().is_dir() {
                copy(&e.path(), &target)
            } else {
                fs::copy(e.path(), target).unwrap();
            }
        }
    }
    copy(&deps, &out.join("deps"));
    for name in ["guest.wit", "backend.wit"] {
        let path = root.join(name);
        println!("cargo:rerun-if-changed={}", path.display());
        let mut wit = fs::read_to_string(path).unwrap();
        if name == "guest.wit"
            && env::var_os("CARGO_FEATURE_EDITOR_BINDINGS").is_some()
            && !wit.contains("export druid:bevy-editor/")
        {
            wit.insert_str(
                wit.rfind('}').unwrap(),
                "  export druid:bevy-editor/editor@0.1.0;\n",
            );
        }
        fs::write(out.join(name), wit).unwrap();
    }
    println!("cargo:rustc-env=DRUID_WIT_PATH={}", out.display());
}
