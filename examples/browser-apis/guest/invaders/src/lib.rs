wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"),generate_all});
#[path = "../../src/invaders/mod.rs"]
mod invaders;
#[path = "../../src/render.rs"]
mod render;
struct App;
impl exports::druid::openui::game_session::Guest for App {
    async fn suspend(_: exports::druid::openui::game_session::SuspendReason) {
        invaders::checkpoint();
    }
}
impl exports::druid::openui::canvas_client::Guest for App {
    async fn init(surface: u32) {
        if let Err(e) = invaders::init(surface) {
            invaders::report(e);
        }
    }
}
impl exports::druid::openui::viewport_client::Guest for App {
    async fn resize(_: exports::druid::openui::viewport_client::Metrics) {
        if let Err(e) = invaders::resize() {
            invaders::report(e);
        }
    }
}
impl exports::druid::openui::keyboard::Guest for App {
    async fn handle_event(event: exports::druid::openui::keyboard::KeyEvent) {
        if let Err(e) = invaders::key(event).await {
            invaders::report(e);
        }
    }
}
impl exports::druid::openui::pointer::Guest for App {
    async fn handle_event(event: exports::druid::openui::pointer::PointerEvent) {
        if let Err(e) = invaders::pointer(event).await {
            invaders::report(e);
        }
    }
}
export!(App);
