//! An editor owns a small, isolated authoring World. Only explicitly registered
//! scene components enter BRP. The renderer and simulation stay in the main App.
use bevy::prelude::*;
pub use bevy_druid::exports::druid::bevy_editor::editor::{Mode, Prefab};
use bevy_remote::{builtin_methods as brp, schemas::SchemaTypesMetadata};

use serde_json::{Value, json};
use std::cell::RefCell;
#[cfg(feature = "brush")]
pub mod brush;
mod history;
pub mod viewport;
use history::History;
#[derive(Resource, Default)]
struct Session {
    #[cfg(feature = "brush")]
    brush: Option<brush::Brush>,
    history: History,
    view: viewport::View,
}

fn restore<S: Scene>(w: &mut World, bytes: &[u8]) -> Result<(), String> {
    let mut next = empty::<S>();
    S::load(&mut next, bytes)?;
    S::apply(&mut next, Mode::Edit)?;
    *w = next;
    Ok(())
}

fn edit<S: Scene, T>(
    w: &mut World,
    session: &mut Session,
    label: &str,
    change: impl FnOnce(&mut World) -> Result<T, String>,
) -> Result<T, String> {
    let before = S::save(w)?;
    let result = (|| {
        let value = change(w)?;
        let after = S::save(w)?;
        let limits = S::history_limits();
        if before != after && (limits.0 == 0 || before.len() + after.len() + label.len() > limits.1)
        {
            return Err("Edit exceeds undo budget".into());
        }
        S::apply(w, Mode::Edit)?;
        session
            .history
            .record(label, before.clone(), after, limits)?;
        Ok(value)
    })();
    if result.is_err() {
        restore::<S>(w, &before)?;
    }
    result
}

fn replay<S: Scene>(w: &mut World, session: &mut Session, redo: bool) -> Result<(), String> {
    let (bytes, cursor) = session.history.target(redo)?;
    restore::<S>(w, bytes)?;
    session.history.restored(cursor);
    session.view.selected = None;
    session.view.cancel = true;
    Ok(())
}

pub trait Scene: Default + Send + Sync + 'static {
    fn set_transform(w: &mut World, id: Entity, pose: Transform) -> Result<(), String> {
        if !pose.translation.is_finite()
            || !pose.rotation.is_normalized()
            || !pose.scale.is_finite()
        {
            return Err("Invalid transform".into());
        }
        *w.get_mut::<Transform>(id)
            .ok_or("Missing editable transform")? = pose;
        Ok(())
    }
    fn history_limits() -> (usize, usize) {
        (100, 16 * 1024 * 1024)
    }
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
type Job = Box<dyn FnOnce(&mut World, &mut Option<Mode>, &mut Session)>;
thread_local! { static QUEUE:RefCell<Vec<Job>>=const{RefCell::new(Vec::new())}; }
// A connected component has one authoring scene. Keep it available between
// frames so a WIT request never needs to race the app's animation callback.
// First and Last lend the tool state to render systems for exactly one update.
struct Authoring {
    world: World,
    mode: Option<Mode>,
    session: Option<Session>,
}
thread_local! {static AUTHORING:RefCell<Option<Authoring>>=const{RefCell::new(None)};}
impl Authoring {
    fn drain(&mut self) {
        if let Some(session) = self.session.as_mut() {
            for job in QUEUE.take() {
                job(&mut self.world, &mut self.mode, session);
            }
        }
    }
}
impl<S: Scene> Plugin for DruidEditorPlugin<S> {
    fn build(&self, app: &mut App) {
        AUTHORING.set(Some(Authoring {
            world: empty::<S>(),
            mode: None,
            session: None,
        }));
        app.init_resource::<Session>();
        app.add_systems(First, |mut tools: ResMut<Session>| {
            AUTHORING.with_borrow_mut(|state| {
                let a = state.as_mut().unwrap();
                a.drain();
                if let Some(s) = a.session.take() {
                    *tools = s;
                }
            });
        })
        .add_systems(Last, |mut tools: ResMut<Session>| {
            AUTHORING.with_borrow_mut(|state| {
                let a = state.as_mut().unwrap();
                a.session = Some(std::mem::take(&mut *tools));
                a.drain();
            });
        });
    }
}
async fn submit<T: 'static>(
    f: impl FnOnce(&mut World, &mut Option<Mode>, &mut Session) -> Result<T, String> + 'static,
) -> Result<T, String> {
    for _ in 0..300 {
        if AUTHORING.with_borrow(|a| a.as_ref().is_some_and(|a| a.session.is_some())) {
            return AUTHORING.with_borrow_mut(|a| {
                let a = a.as_mut().unwrap();
                f(&mut a.world, &mut a.mode, a.session.as_mut().unwrap())
            });
        }
        bevy_druid::druid::openui::animation::next_frame().await?;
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
    submit(move |world, mode, session| {
        let mut next = empty::<S>();
        if let Some(data) = bytes {
            S::load(&mut next, &data)?;
        }
        S::apply(&mut next, Mode::Edit)?;
        *world = next;
        let enabled = session.view.enabled;
        session.history = History::default();
        session.view = default();
        #[cfg(feature = "brush")]
        if let Some(b) = session.brush.as_mut() {
            b.reset();
        }
        session.view.enabled = enabled;
        session.view.editing = true;
        session.view.tool = "select".into();
        *mode = Some(Mode::Edit);
        Ok(())
    })
    .await
}
pub async fn save<S: Scene>() -> Result<Vec<u8>, String> {
    submit(|w, m, _| {
        editing(m)?;
        S::save(w)
    })
    .await
}
pub async fn spawn<S: Scene>(id: String) -> Result<String, String> {
    submit(move |w, m, session| {
        editing(m)?;
        edit::<S, _>(w, session, "Place prefab", |w| {
            S::spawn(w, &id).map(|e| e.to_bits().to_string())
        })
    })
    .await
}
pub async fn set_mode<S: Scene>(target: Mode) -> Result<(), String> {
    submit(move |w, m, session| {
        match (*m, target) {
            (None, _) | (Some(Mode::Edit), Mode::Paused) => {
                return Err("Invalid mode transition".into());
            }
            _ => {}
        }
        S::apply(w, target)?;
        session.view.editing = matches!(target, Mode::Edit);
        session.view.cancel = true;
        *m = Some(target);
        Ok(())
    })
    .await
}
/// Group a custom authoring operation into the same undo stack as BRP.
/// All affected state must round-trip through Scene::save and Scene::load.
pub async fn transaction<S: Scene>(
    label: String,
    change: impl FnOnce(&mut World) -> Result<(), String> + 'static,
) -> Result<(), String> {
    submit(move |world, mode, session| {
        editing(mode)?;
        edit::<S, _>(world, session, &label, change)
    })
    .await
}

pub async fn request<S: Scene>(text: String) -> Result<String, String> {
    if text.len() > 65536 {
        return Err("Request too large".into());
    }
    submit(move |w, m, session| dispatch::<S>(w, m, session, &text)).await
}
fn dispatch<S: Scene>(
    w: &mut World,
    m: &Option<Mode>,
    session: &mut Session,
    text: &str,
) -> Result<String, String> {
    editing(m)?;
    let req: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if req["jsonrpc"] != "2.0" {
        return Err("Expected JSON-RPC 2.0".into());
    }
    let params = In(req.get("params").cloned());
    let method = req["method"].as_str().unwrap_or_default();
    let mut response = json!({"jsonrpc":"2.0","id":req["id"]});
    #[cfg(feature = "brush")]
    let brushes = session.brush.is_some();
    #[cfg(not(feature = "brush"))]
    let brushes = false;
    let result = match method {
        #[cfg(feature = "brush")]
        name if name.starts_with("brush.") => {
            brush::Brush::command::<S>(w, session, name, &req["params"])
        }
        "editor.capabilities" => {
            Ok(json!({"history":true,"brush":brushes,"viewport3d":session.view.enabled}))
        }
        "editor.history" | "editor.viewport_state" => Ok(
            json!({"selected":session.view.selected.map(|e|e.to_bits().to_string()),"tool":session.view.tool,"error":session.view.error,"cursor":session.history.cursor(),"entries":session.history.labels(),"revision":session.history.revision}),
        ),
        "editor.begin_placement" if session.view.enabled => {
            let id = req["params"]["id"].as_str().ok_or("Missing prefab")?;
            if !S::prefabs().iter().any(|p| p.id == id) {
                return Err("Unknown prefab".into());
            }
            session.view.prefab = Some(id.into());
            session.view.tool = "place".into();
            Ok(Value::Null)
        }
        "editor.undo" | "editor.redo" => {
            replay::<S>(w, session, method == "editor.redo").map(|_| Value::Null)
        }
        "world.mutate_components" | "world.despawn_entity" => {
            let entity: Entity = serde_json::from_value(req["params"]["entity"].clone())
                .map_err(|e| e.to_string())?;
            if !w.entities().contains(entity) {
                return Err("Unknown entity".into());
            }
            let delete = method == "world.despawn_entity";
            edit::<S, _>(
                w,
                session,
                if delete {
                    "Delete entity"
                } else {
                    "Edit component"
                },
                |w| {
                    if delete {
                        brp::process_remote_despawn_entity_request(params, w)
                    } else {
                        brp::process_remote_mutate_components_request(params, w)
                    }
                    .map_err(|e| json!(e).to_string())
                },
            )
        }
        "registry.schema" => {
            brp::export_registry_types(params, w).map_err(|e| json!(e).to_string())
        }
        "world.query" => {
            brp::process_remote_query_request(params, w).map_err(|e| json!(e).to_string())
        }
        "world.get_components" => {
            brp::process_remote_get_components_request(params, w).map_err(|e| json!(e).to_string())
        }
        _ if session.view.enabled => session.view.command(w, method, &req["params"]),
        _ => return Err("Unsupported editor operation".into()),
    };
    match result {
        Ok(v) => response["result"] = v,
        Err(e) => response["error"] = json!({"code":-32000,"message":e}),
    }
    Ok(response.to_string())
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
    #[cfg(feature = "brush")]
    pub use crate::brush::{BrushScene, DruidBrushPlugin, Stroke};
    pub use crate::viewport::{DruidViewport3dPlugin, Editable, EditorCamera, PlacementSurface};
    pub use crate::{DruidEditorPlugin, Mode, Prefab, Scene};
}
