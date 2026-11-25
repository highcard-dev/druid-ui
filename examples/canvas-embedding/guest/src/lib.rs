wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"),world:"openui-client"});
struct Shell;
impl exports::druid::openui::client::Guest for Shell {
    async fn init() {}
    async fn handle_action(_: String, _: String) {}
}
export!(Shell);
