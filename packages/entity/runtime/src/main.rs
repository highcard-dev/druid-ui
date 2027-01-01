use anyhow::{Result, ensure};
use std::io::{self, Read, Write};
use wasmtime::{
    Config, Engine, Store, StoreLimitsBuilder,
    component::{Component, Linker},
};
fn main() -> Result<()> {
    let mut cfg = Config::new();
    cfg.consume_fuel(true)
        .wasm_component_model(true)
        .cranelift_opt_level(wasmtime::OptLevel::None);
    let engine = Engine::new(&cfg)?;
    let limits = StoreLimitsBuilder::new()
        .memory_size(16 << 20)
        .memories(1)
        .tables(2)
        .instances(4)
        .table_elements(4096)
        .build();
    let mut store = Store::new(&engine, limits);
    store.limiter(|s| s);
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut len = [0u8; 4];
    input.read_exact(&mut len)?;
    let bytes = u32::from_le_bytes(len) as usize;
    ensure!(bytes > 0 && bytes <= 4194304);
    let mut wasm = vec![0; bytes];
    input.read_exact(&mut wasm)?;
    if std::env::args().nth(1).as_deref() == Some("--client") {
        let module = wasmtime::Module::new(&engine, wasm)?;
        ensure!(module.imports().next().is_none(), "guest imports forbidden");
        store.set_fuel(1000000)?;
        let guest = wasmtime::Instance::new(&mut store, &module, &[])?;
        let mem = guest
            .get_memory(&mut store, "memory")
            .ok_or_else(|| anyhow::anyhow!("No memory"))?;
        ensure!(
            mem.ty(&store).maximum().is_some_and(|p| p <= 256),
            "unbounded client memory"
        );
        let role = guest.get_typed_func::<(), u32>(&mut store, "describe")?;
        ensure!(role.call(&mut store, ())? == 2, "wrong authority");
        guest.get_typed_func::<(u32, u32, u32, u32), u64>(&mut store, "process")?;
        output.write_all(b"RDY1")?;
        return Ok(());
    }
    let component = Component::new(&engine, wasm)?;
    ensure!(
        component.component_type().imports(&engine).next().is_none(),
        "guest imports forbidden"
    );
    store.set_fuel(1000000)?;
    let instance = Linker::new(&engine).instantiate(&mut store, &component)?;
    let describe = instance.get_typed_func::<(), (u32,)>(&mut store, "describe")?;
    let run = instance.get_typed_func::<(u32, u32, u32, u32), (u64,)>(&mut store, "process")?;
    ensure!(describe.call(&mut store, ())?.0 == 1, "wrong authority");
    output.write_all(b"RDY1")?;
    output.flush()?;
    while input.read_exact(&mut len).is_ok() {
        let n = u32::from_le_bytes(len);
        ensure!(n > 0 && n <= 512);
        store.set_fuel(2000000)?;
        let mut reply = Vec::with_capacity(n as usize * 8);
        for _ in 0..n {
            let mut args = [0u32; 4];
            for v in &mut args {
                input.read_exact(&mut len)?;
                *v = u32::from_le_bytes(len);
            }
            let (value,) = run.call(&mut store, (args[0], args[1], args[2], args[3]))?;
            reply.extend(value.to_le_bytes());
        }
        output.write_all(&reply)?;
        output.flush()?;
    }
    Ok(())
}
