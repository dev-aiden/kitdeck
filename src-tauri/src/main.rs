// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().any(|arg| arg == "--daemon") {
        reynr_lib::run_daemon();
        return;
    }
    reynr_lib::run();
}
