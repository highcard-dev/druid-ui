//! Deliberately blocks a worker's WASM thread to verify page responsiveness.
wit_bindgen::generate!({ path: env!("DRUID_WIT_PATH"), generate_all });
struct App;
impl exports::druid::openui::canvas_client::Guest for App {
    async fn init(_: u32) {
        loop {
            core::hint::spin_loop();
        }
    }
    async fn resize(_: druid::openui::canvas::Metrics) {}
}
export!(App);
