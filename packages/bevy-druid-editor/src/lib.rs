//! An editor owns a small, isolated authoring World. Only explicitly registered
//! scene components enter BRP. The renderer and simulation stay in the main App.
pub use bevy_druid::exports::druid::bevy_editor::editor::{Mode, Prefab};
use bevy::prelude::*;
use bevy_remote::{builtin_methods as brp, schemas::SchemaTypesMetadata};
use futures_channel::oneshot;
use serde_json::{Value, json};
use std::cell::RefCell;

pub trait Scene: Default + Send + Sync + 'static {
    fn register(world: &mut World);
    fn prefabs() -> Vec<Prefab>;
    fn spawn(world: &mut World, id: &str) -> Result<Entity, String>;
    fn load(world: &mut World, bytes: &[u8]) -> Result<(), String>;
    fn save(world: &mut World) -> Result<Vec<u8>, String>;
    fn apply(world: &mut World, mode: Mode) -> Result<(), String>;
}
fn empty<S: Scene>() -> World {
    let mut world = World::new();
    world.init_resource::<AppTypeRegistry>();
    world.init_resource::<SchemaTypesMetadata>();
    S::register(&mut world);
    world
}
pub struct DruidEditorPlugin<S: Scene>(pub S);
type Job = Box<dyn FnOnce(&mut World, &mut Option<Mode>)>;
thread_local! { static QUEUE:RefCell<Vec<Job>>=const{RefCell::new(Vec::new())}; }
impl<S: Scene> Plugin for DruidEditorPlugin<S> {
    fn build(&self, app: &mut App) {
        let mut scene = empty::<S>();
        let mut mode = None;
        app.add_systems(First, move || {
            let jobs = QUEUE.with(|q| std::mem::take(&mut *q.borrow_mut()));
            for job in jobs {
                job(&mut scene, &mut mode);
            }
        });
    }
}
async fn submit<T: 'static>(
    f: impl FnOnce(&mut World, &mut Option<Mode>) -> Result<T, String> + 'static,
) -> Result<T, String> {
    let (tx, mut rx) = oneshot::channel();
    QUEUE.with(|q| {
        q.borrow_mut().push(Box::new(move |w, m| {
            let _ = tx.send(f(w, m));
        }))
    });
    // A wit-bindgen task must wait on a host event while the Bevy app advances.
    for _ in 0..300 {
        bevy_druid::druid::openui::animation::next_frame().await?;
        if let Some(result) = rx.try_recv().map_err(|_|"Editor stopped")? {
            return result;
        }
    }
    Err("Editor did not start".into())
}
fn editing(mode: &Option<Mode>) -> Result<(), String> {
    if matches!(mode, Some(Mode::Edit)) {
        Ok(())
    } else {
        Err("Open a scene in edit mode first".into())
    }
}
pub async fn open<S: Scene>(bytes: Option<Vec<u8>>) -> Result<(), String> {
    submit(move |world, mode| {
        let mut next = empty::<S>();
        if let Some(data) = bytes {
            S::load(&mut next, &data)?;
        }
        S::apply(&mut next, Mode::Edit)?;
        *world = next;
        *mode = Some(Mode::Edit);
        Ok(())
    })
    .await
}
pub async fn save<S: Scene>() -> Result<Vec<u8>, String> {
    submit(|w, m| {
        editing(m)?;
        S::save(w)
    })
    .await
}
pub async fn spawn<S: Scene>(id: String) -> Result<String, String> {
    submit(move |w, m| {
        editing(m)?;
        let entity = S::spawn(w, &id)?;
        if let Err(e) = S::apply(w, Mode::Edit) {
            w.despawn(entity);
            return Err(e);
        }
        Ok(entity.to_bits().to_string())
    })
    .await
}
pub async fn set_mode<S: Scene>(target: Mode) -> Result<(), String> {
    submit(move |w, m| {
        match (*m, target) {
            (None, _) | (Some(Mode::Edit), Mode::Paused) => {
                return Err("Invalid mode transition".into());
            }
            _ => {}
        }
        S::apply(w, target)?;
        *m = Some(target);
        Ok(())
    })
    .await
}
pub async fn request<S: Scene>(text: String) -> Result<String, String> {
    if text.len() > 65536 {
        return Err("Request too large".into());
    }
    submit(move |w, m| {
        editing(m)?;
        let req: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        if req["jsonrpc"] != "2.0" {
            return Err("Expected JSON-RPC 2.0".into());
        }
        let params = In(req.get("params").cloned());
        let method = req["method"].as_str().unwrap_or_default();
        let write = matches!(method, "world.mutate_components" | "world.despawn_entity");
        let before = if write { Some(S::save(w)?) } else { None };
        let result = match method {
            "registry.schema" => brp::export_registry_types(params, w),
            "world.query" => brp::process_remote_query_request(params, w),
            "world.get_components" => brp::process_remote_get_components_request(params, w),
            "world.mutate_components" => brp::process_remote_mutate_components_request(params, w),
            "world.despawn_entity" => brp::process_remote_despawn_entity_request(params, w),
            _ => return Err("Unsupported editor operation".into()),
        };
        let mut response = json!({"jsonrpc":"2.0","id":req["id"]});
        match result {
            Ok(value) => {
                if let Some(snapshot) = before {
                    if let Err(error) = S::apply(w, Mode::Edit) {
                        let mut restored = empty::<S>();
                        S::load(&mut restored, &snapshot)?;
                        *w = restored;
                        return Err(error);
                    }
                }
                response["result"] = value;
            }
            Err(error) => response["error"] = json!(error),
        }
        Ok(response.to_string())
    })
    .await
}

#[macro_export]
macro_rules! editor {
    ($guest:ty,$scene:ty) => {
        impl $crate::runtime::exports::druid::bevy_editor::editor::Guest for $guest {
            async fn open(scene: Option<Vec<u8>>) -> Result<(), String> {
                $crate::open::<$scene>(scene).await
            }
            async fn request(text: String) -> Result<String, String> {
                $crate::request::<$scene>(text).await
            }
            async fn list_prefabs() -> Result<Vec<$crate::Prefab>, String> {
                Ok(<$scene as $crate::Scene>::prefabs())
            }
            async fn spawn_prefab(id: String) -> Result<String, String> {
                $crate::spawn::<$scene>(id).await
            }
            async fn set_mode(mode: $crate::Mode) -> Result<(), String> {
                $crate::set_mode::<$scene>(mode).await
            }
            async fn save() -> Result<Vec<u8>, String> {
                $crate::save::<$scene>().await
            }
        }
    };
}

#[doc(hidden)]
pub use bevy_druid as runtime;
pub mod prelude {
    pub use crate::{DruidEditorPlugin, Scene, Mode, Prefab};
}
