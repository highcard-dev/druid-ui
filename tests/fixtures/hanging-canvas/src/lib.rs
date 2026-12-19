//! Deliberately blocks a worker's WASM thread to verify page responsiveness.
wit_bindgen::generate!({ path: env!("DRUID_WIT_PATH"), generate_all });
struct App;
impl exports::druid::openui::canvas_client::Guest for App {
    async fn init(_: u32) {
        loop {
            core::hint::spin_loop();
        }
    }
}
impl exports::druid::openui::viewport_client::Guest for App {
    async fn resize(_: exports::druid::openui::viewport_client::Metrics) {}
}
export!(App);
