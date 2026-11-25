//! Deliberately blocks a worker's WASM thread to verify page responsiveness.
wit_bindgen::generate!({ path: env!("DRUID_WIT_PATH"), world: "druid-canvas", generate_all });
struct App;
impl exports::druid::openui::canvas_client::Guest for App {
    async fn init(_: u32) {
        loop {
            core::hint::spin_loop();
        }
    }
    async fn resize(_: druid::openui::canvas::Metrics) {}
}
impl exports::druid::openui::keyboard::Guest for App {
    async fn handle_event(_: exports::druid::openui::keyboard::KeyEvent) {}
}
impl exports::druid::openui::pointer::Guest for App {
    async fn handle_event(_: exports::druid::openui::pointer::PointerEvent) {}
}
export!(App);
