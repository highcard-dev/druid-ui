use druid_gallery_runtime as rt;
struct App;
impl rt::exports::druid::openui::canvas_client::Guest for App {
    async fn init(surface: u32) {
        if let Err(e) = rt::scene::init(surface, SCENE).await {
            rt::druid::openui::host::log(&e);
        }
    }
}
impl rt::exports::druid::openui::viewport_client::Guest for App {
    async fn resize(_: rt::exports::druid::openui::viewport_client::Metrics) {
        if let Err(e) = rt::scene::resize() {
            rt::druid::openui::host::log(&e);
        }
    }
}
impl rt::exports::druid::openui::keyboard::Guest for App {
    async fn handle_event(event: rt::exports::druid::openui::keyboard::KeyEvent) {
        if let Err(e) = rt::scene::key(event).await {
            rt::druid::openui::host::log(&e);
        }
    }
}
impl rt::exports::druid::openui::pointer::Guest for App {
    async fn handle_event(event: rt::exports::druid::openui::pointer::PointerEvent) {
        if let Err(e) = rt::scene::input(event).await {
            rt::druid::openui::host::log(&e);
        }
    }
}
rt::export!(App with_types_in rt);
