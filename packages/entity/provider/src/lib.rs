#[path = "../../guest/src/cues.rs"]
mod cues;
wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"),world:"entity",generate_all});
use druid::openui::{http, viewport};
use exports::druid::{
    content::entity_provider,
    openui::{canvas_client, viewport_client},
};
struct Entity;
impl canvas_client::Guest for Entity {
    async fn init(_: u32) {}
}
impl viewport_client::Guest for Entity {
    async fn resize(_: viewport::Metrics) {}
}
impl entity_provider::Guest for Entity {
    async fn describe() -> Result<String, String> {
        let response = http::request(http::RequestOptions {
            url: "druid-asset:///entity.json".into(),
            method: "GET".into(),
            headers: vec![],
            body: None,
        })
        .await?;
        if response.status != 200 || response.body.len() > 65536 {
            return Err("Invalid entity envelope".into());
        }
        String::from_utf8(response.body).map_err(|_| "Invalid entity encoding".into())
    }
    async fn process_batch(payload: Vec<u8>) -> Result<Vec<u8>, String> {
        if payload.len() > 512 * 16 || payload.len() % 16 != 0 {
            return Err("Invalid batch size".into());
        }
        let mut out = Vec::with_capacity(payload.len() / 2);
        for row in payload.chunks_exact(16) {
            let state = u32::from_le_bytes(row[..4].try_into().unwrap());
            let event = u32::from_le_bytes(row[4..8].try_into().unwrap());
            out.extend_from_slice(&cues::cue(state, event).to_le_bytes());
        }
        Ok(out)
    }
}
export!(Entity);
