use tauri::plugin::Plugin;
use tauri::{ipc::Invoke, AppHandle, RunEvent, Url, Webview, Window, Wry};

/// Keeps a plugin's script out of the page shown in the preview.
///
/// Such scripts are meant for Reynr's own page, but WebView2 runs them in every frame. There they
/// replaced the page's `alert()`, `confirm()` and `Notification` with versions that cannot work, and
/// caught clicks on its links.
pub struct MainOnly<P>(pub P);

impl<P: Plugin<Wry>> Plugin<Wry> for MainOnly<P> {
    fn name(&self) -> &'static str {
        self.0.name()
    }

    fn initialization_script(&self) -> Option<String> {
        let script = self.0.initialization_script()?;
        Some(format!("if (window === window.top) {{\n{script}\n}}"))
    }

    fn initialize(&mut self, app: &AppHandle<Wry>, config: serde_json::Value) -> Result<(), Box<dyn std::error::Error>> {
        self.0.initialize(app, config)
    }

    fn window_created(&mut self, window: Window<Wry>) {
        self.0.window_created(window);
    }

    fn webview_created(&mut self, webview: Webview<Wry>) {
        self.0.webview_created(webview);
    }

    fn on_navigation(&mut self, webview: &Webview<Wry>, url: &Url) -> bool {
        self.0.on_navigation(webview, url)
    }

    fn on_page_load(&mut self, webview: &Webview<Wry>, payload: &tauri::webview::PageLoadPayload<'_>) {
        self.0.on_page_load(webview, payload);
    }

    fn on_event(&mut self, app: &AppHandle<Wry>, event: &RunEvent) {
        self.0.on_event(app, event);
    }

    fn extend_api(&mut self, invoke: Invoke<Wry>) -> bool {
        self.0.extend_api(invoke)
    }
}
