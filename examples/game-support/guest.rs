mod runtime;

struct App;
impl exports::druid::openui::canvas_client::Guest for App {
    async fn init(surface: u32) {
        runtime::init(surface);
    }
}
impl exports::druid::openui::viewport_client::Guest for App {
    async fn resize(_: exports::druid::openui::viewport_client::Metrics) {
        runtime::draw();
    }
}
impl exports::druid::openui::keyboard::Guest for App {
    async fn handle_event(event: exports::druid::openui::keyboard::KeyEvent) {
        runtime::key(event).await;
    }
}
impl exports::druid::openui::pointer::Guest for App {
    async fn handle_event(event: exports::druid::openui::pointer::PointerEvent) {
        runtime::pointer(event).await;
    }
}
impl exports::druid::openui::game_session::Guest for App {
    async fn suspend(_: exports::druid::openui::game_session::SuspendReason) {
        runtime::suspend();
    }
}
export!(App);
