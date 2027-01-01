wit_bindgen::generate!({path:"../wit", world:"studio"});
use druid::entity::{authoring, model::*, viewport};
use exports::druid::entity::workspace::Guest;
struct Studio;
impl Guest for Studio {
    fn catalog() -> Vec<Descriptor> {
        authoring::describe()
    }
    fn refresh(counter: u64, ids: Vec<String>) -> Result<(), String> {
        let mut changed = Vec::new();
        let mut removed = Vec::new();
        for id in ids {
            match authoring::inspect(&id) {
                Ok(entity) => changed.push(entity),
                Err(_) => removed.push(id),
            }
        }
        viewport::update(counter, &changed, &removed)
    }
    fn submit(batch: Transaction, preview: bool) -> Result<Change, String> {
        let mut change = authoring::apply(&batch, preview)?;
        if !preview {
            if let Err(message) = Self::refresh(change.counter, change.affected.clone()) {
                change
                    .warnings
                    .push(format!("Viewport needs a refresh: {message}"));
            }
        }
        Ok(change)
    }
    fn build(counter: u64) -> Result<Vec<u8>, String> {
        let errors = authoring::validate();
        if !errors.is_empty() {
            return Err(errors.join("\n"));
        }
        authoring::compile(counter)
    }
}
export!(Studio);
