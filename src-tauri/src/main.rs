// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().is_some_and(|a| a == "task") {
        std::process::exit(reynr_lib::run_task_command(&args[1..]));
    }
    if args.first().is_some_and(|a| a == "usage") {
        std::process::exit(reynr_lib::run_usage_command());
    }
    if std::env::args().any(|arg| arg == "--daemon") {
        reynr_lib::run_daemon();
        return;
    }
    reynr_lib::run();
}
