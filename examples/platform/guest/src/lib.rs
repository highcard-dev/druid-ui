wit_bindgen::generate!({ path: env!("DRUID_WIT_PATH"), generate_all });
use druid::openui::state;

struct Welcome;
impl exports::druid::openui::client::Guest for Welcome {
    async fn init() {}

    async fn handle_action(action: String, _params: String) {
        if action == "Greet" {
            state::set_value("$message", &serde_json::json!("Hello from Druid!").to_string());
        }
    }
}
export!(Welcome);
