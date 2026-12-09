wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"),generate_all,pub_export_macro:true});
#[path = "../../src/render.rs"]
mod render;
#[path = "../../src/gallery.rs"]
pub mod scene;
