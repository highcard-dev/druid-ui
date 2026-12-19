wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"), generate_all});
use druid::openui::{state, viewport};

struct Shell;
impl exports::druid::openui::client::Guest for Shell {
    async fn init() {
        update_label(viewport::get_metrics());
    }
    async fn handle_action(_: String, _: String) {}
}

impl exports::druid::openui::viewport_client::Guest for Shell {
    async fn resize(size: viewport::Metrics) {
        update_label(size);
    }
}

fn update_label(size: viewport::Metrics) {
    let label = format!(
        r#""OpenUI overlay · {:.0} × {:.0} CSS px · Click the game to focus""#,
        size.width, size.height
    );
    state::set_value("$label", &label);
}
export!(Shell);
