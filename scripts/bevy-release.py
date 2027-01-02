"""Check the release pair and fetch the exact archives Cargo users receive."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import time
import tomllib
from urllib.request import urlopen


def fetch(url):
    with urlopen(url, timeout=30) as response:
        return response.read()


def indexed(name, version):
    lines = fetch(f"https://index.crates.io/be/vy/{name}").splitlines()
    return next((row for row in map(json.loads, lines) if row["vers"] == version), None)


def archive(name, version, manifest, row):
    stem = f"{name}-{version}"
    data = fetch(f"https://static.crates.io/crates/{name}/{stem}.crate")
    if row["yanked"] or hashlib.sha256(data).hexdigest() != row["cksum"]:
        sys.exit(f"Unusable registry archive for {stem}")
    dest = Path("dist-bevy", stem + ".crate")
    dest.parent.mkdir(exist_ok=True)
    dest.write_bytes(data)
    files = subprocess.check_output(
        ["cargo", "package", "--list", "--manifest-path", manifest], text=True
    ).splitlines()
    generated = {".cargo_vcs_info.json", "Cargo.lock", "Cargo.toml"}
    with tarfile.open(dest) as package:
        actual = {p.removeprefix(stem + "/") for p in package.getnames()}
        if actual - generated != set(files) - generated:
            sys.exit(f"Published file list differs for {stem}")
        for path in actual - generated:
            source = "Cargo.toml" if path == "Cargo.toml.orig" else path
            if package.extractfile(f"{stem}/{path}").read() != (manifest.parent / source).read_bytes():
                sys.exit(f"Published source differs for {stem}/{path}")
    print(f"Verified {dest}")


def main(mode, version):
    if mode not in ("check", "publish") or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        sys.exit("Expected check or publish and a stable version")
    manifests = {}
    for name in ("bevy-druid", "bevy-druid-editor"):
        manifest = Path("packages", name, "Cargo.toml")
        package = tomllib.loads(manifest.read_text())["package"]
        if (package["name"], package["version"], package["license"]) != (name, version, "MIT"):
            sys.exit(f"Check name, version and license in {manifest}")
        manifests[name] = manifest

    for name, manifest in manifests.items():
        row = indexed(name, version)
        if row is None:
            if mode == "check":
                continue
            # The preceding job checks the pair with the starter's platform patches.
            subprocess.run(["cargo", "publish", "--registry", "crates-io",
                            "--manifest-path", manifest, "--no-verify",
                            "--target", "wasm32-unknown-unknown"], check=True)
            for _ in range(24):
                row = indexed(name, version)
                if row:
                    break
                time.sleep(5)
            if not row:
                sys.exit(f"Waiting for {name} in the index timed out")
        archive(name, version, manifest, row)


if __name__ == "__main__":
    main(*sys.argv[1:])
