use anyhow::{Result, ensure};
use std::io::{self, BufRead, Read, Write};
use wasmtime::{
    Config, Engine, Store, StoreLimitsBuilder,
    component::{Component, Linker},
};
#[cfg(feature = "content-v2")]
wasmtime::component::bindgen!({
 path:"../wit-v2", world:"procedural-brush",
 additional_derives:[serde::Serialize,serde::Deserialize],
});
#[cfg(not(feature = "content-v2"))]
wasmtime::component::bindgen!({
 path:"../wit", world:"procedural-brush",
 additional_derives:[serde::Serialize,serde::Deserialize],
});
fn main() -> Result<()> {
    let mut cfg = Config::new();
    cfg.consume_fuel(true)
        .wasm_component_model(true)
        .cranelift_opt_level(wasmtime::OptLevel::None);
    let engine = Engine::new(&cfg)?;
    let mut len = [0; 4];
    let mut stdin = io::stdin().lock();
    stdin.read_exact(&mut len)?;
    let n = u32::from_le_bytes(len) as usize;
    ensure!(n > 0 && n <= 2097152);
    let mut bytes = vec![0; n];
    stdin.read_exact(&mut bytes)?;
    let component = Component::new(&engine, bytes)?;
    ensure!(
        component
            .component_type()
            .imports(&engine)
            .all(|(k, _)| if cfg!(feature = "content-v2") {
                matches!(
                    k,
                    "druid:entity/model@0.2.0" | "druid:world-brush/types@0.2.0"
                )
            } else {
                matches!(
                    k,
                    "druid:entity/model@0.1.0" | "druid:world-brush/types@0.1.0"
                )
            }),
        "guest imports forbidden"
    );
    loop {
        let mut line = String::new();
        if (&mut stdin).take(4 << 20).read_line(&mut line)? == 0 {
            break;
        }
        let limits = StoreLimitsBuilder::new()
            .memory_size(32 << 20)
            .memories(1)
            .tables(2)
            .instances(4)
            .table_elements(4096)
            .build();
        let mut store = Store::new(&engine, limits);
        store.limiter(|s| s);
        store.set_fuel(30000000)?;
        let instance = ProceduralBrush::instantiate(&mut store, &component, &Linker::new(&engine))?;
        let api = instance.druid_world_brush_provider();
        let input: Option<druid::world_brush::types::Request> = serde_json::from_str(&line)?;
        if let Some(req) = input {
            let res = api.call_generate(&mut store, &req)?;
            serde_json::to_writer(io::stdout(), &res)?;
        } else {
            serde_json::to_writer(io::stdout(), &api.call_catalog(&mut store)?)?;
        }
        println!();
        io::stdout().flush()?;
    }
    Ok(())
}
