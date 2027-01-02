//! Some compiler versions interleave wasm-bindgen and component imports.
//! Stable-partition functions and update references before the SDK link checks.
use std::convert::Infallible;
use wasm_encoder::{
    ImportSection, Module,
    reencode::{Error, Reencode},
};
use wasmparser::{ImportSectionReader, Parser, TypeRef};
#[derive(Default)]
struct Order(Vec<u32>);
impl Reencode for Order {
    type Error = Infallible;
    fn function_index(&mut self, old: u32) -> Result<u32, Error<Infallible>> {
        Ok(self.0.get(old as usize).copied().unwrap_or(old))
    }
    fn parse_import_section(
        &mut self,
        output: &mut ImportSection,
        reader: ImportSectionReader<'_>,
    ) -> Result<(), Error<Infallible>> {
        let mut imports = reader
            .into_imports()
            .collect::<Result<Vec<_>, _>>()?
            .into_iter()
            .enumerate()
            .collect::<Vec<_>>();
        self.0.resize(imports.len(), 0);
        imports.sort_by_key(|(_, i)| {
            matches!(
                i.module,
                "__wbindgen_placeholder__" | "__wbindgen_externref_xform__"
            )
        });
        for (new, (old, i)) in imports.into_iter().enumerate() {
            assert!(
                matches!(i.ty, TypeRef::Func(_)),
                "only function imports supported"
            );
            self.0[old] = new as u32;
            output.import(i.module, i.name, self.entity_type(i.ty)?);
        }
        Ok(())
    }
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let bytes = std::fs::read(args.next().ok_or("missing input")?)?;
    let mut out = Module::new();
    Order::default().parse_core_module(&mut out, Parser::new(0), &bytes)?;
    std::fs::write(args.next().ok_or("missing output")?, out.finish())?;
    Ok(())
}
