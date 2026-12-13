fn main() {
    // Rebuild Windows resources when only the artwork changes.
    for asset in ["icons/icon.ico", "icons/32x32.png", "icons/128x128.png", "icons/tray-dark.ico", "icons/tray-light.ico"] {
        println!("cargo:rerun-if-changed={asset}");
    }
    tauri_build::build()
}
