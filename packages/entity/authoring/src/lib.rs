wit_bindgen::generate!({path:"../wit", world:"game-authoring",additional_derives:[serde::Serialize]});
use druid::entity::model::*;
use exports::druid::entity::authoring::Guest;
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
};
type Scene = BTreeMap<String, Entity>;
#[derive(Default)]
struct Draft {
    catalog: Vec<Descriptor>,
    scene: Scene,
    past: Vec<Scene>,
    future: Vec<Scene>,
    counter: u64,
    receipts: BTreeMap<String, (Vec<u8>, Change)>,
}
thread_local! {static DOC:RefCell<Draft>=RefCell::default();}
fn validate(scene: &Scene) -> Result<(), String> {
    for (id, e) in scene {
        if id.is_empty() || id.len() > 128 {
            return Err("Invalid entity ID".into());
        }
        let mut keys = BTreeSet::new();
        for c in &e.components {
            if !keys.insert(&c.type_id) || c.type_id.is_empty() || c.version == 0 {
                return Err(format!("Invalid or repeated component on {id}"));
            }
            let mut props = BTreeSet::new();
            for p in &c.properties {
                if !props.insert(&p.key) {
                    return Err(format!("Duplicate property {} on {id}", p.key));
                }
                match &p.data {
                    Value::Link(target) if !scene.contains_key(target) => {
                        return Err(format!("Missing {target} on {id}"));
                    }
                    Value::Number(v) if !v.is_finite() => return Err("Non-finite property".into()),
                    Value::Spatial(t)
                        if ![
                            t.translation.x,
                            t.translation.y,
                            t.translation.z,
                            t.scale.x,
                            t.scale.y,
                            t.scale.z,
                            t.orientation.x,
                            t.orientation.y,
                            t.orientation.z,
                            t.orientation.w,
                        ]
                        .iter()
                        .all(|v| v.is_finite()) =>
                    {
                        return Err("Non-finite transform".into());
                    }
                    _ => {}
                }
            }
        }
    }
    Ok(())
}
fn history(expected: u64, redo: bool) -> Result<Change, String> {
    DOC.with_borrow_mut(|d| {
        if expected != d.counter {
            return Err("Stale revision".into());
        }
        let (src, dst) = if redo {
            (&mut d.future, &mut d.past)
        } else {
            (&mut d.past, &mut d.future)
        };
        let snapshot = src.pop().ok_or("History boundary")?;
        let affected = d
            .scene
            .keys()
            .chain(snapshot.keys())
            .cloned()
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        dst.push(std::mem::replace(&mut d.scene, snapshot));
        d.counter += 1;
        Ok(Change {
            counter: d.counter,
            affected,
            warnings: vec![],
        })
    })
}
struct Author;
impl Guest for Author {
    fn open(catalog: Vec<Descriptor>, objects: Vec<Entity>) -> Result<(), String> {
        let mut scene = Scene::new();
        for e in objects {
            if scene.insert(e.id.clone(), e).is_some() {
                return Err("Repeated entity".into());
            }
        }
        validate(&scene)?;
        DOC.set(Draft {
            catalog,
            scene,
            ..Default::default()
        });
        Ok(())
    }
    fn describe() -> Vec<Descriptor> {
        DOC.with_borrow(|d| d.catalog.clone())
    }
    fn inspect(id: String) -> Result<Entity, String> {
        DOC.with_borrow(|d| d.scene.get(&id).cloned().ok_or("Entity missing".into()))
    }
    fn apply(batch: Transaction, preview: bool) -> Result<Change, String> {
        DOC.with_borrow_mut(|d| {
            let bytes = serde_json::to_vec(&batch).map_err(|e| e.to_string())?;
            if batch.id.is_empty() || batch.operations.is_empty() || batch.operations.len() > 4096 {
                return Err("Invalid operation batch".into());
            }
            if let Some((before, receipt)) = d.receipts.get(&batch.id) {
                return if *before == bytes {
                    Ok(receipt.clone())
                } else {
                    Err("Operation ID reused".into())
                };
            }
            if batch.expected != d.counter {
                return Err("Stale revision".into());
            }
            let mut scene = d.scene.clone();
            let mut affected = vec![];
            for op in batch.operations {
                let key = match op {
                    Edit::Remove(id) => {
                        scene.remove(&id).ok_or("Missing entity")?;
                        id
                    }
                    Edit::Set((id, c)) => {
                        let e = scene.get_mut(&id).ok_or("Missing entity")?;
                        if let Some(prev) = e.components.iter_mut().find(|p| p.type_id == c.type_id)
                        {
                            *prev = c;
                        } else {
                            e.components.push(c);
                        }
                        id
                    }
                    Edit::Create(e) => {
                        let id = e.id.clone();
                        if scene.insert(id.clone(), e).is_some() {
                            return Err("Duplicate ID".into());
                        }
                        id
                    }
                    Edit::Instantiate((pin, id, mut properties)) => {
                        let desc = d
                            .catalog
                            .iter()
                            .find(|p| {
                                p.id == pin.id
                                    && serde_json::from_str::<serde_json::Value>(&p.schema)
                                        .is_ok_and(|s| s["pin"] == pin.revision)
                            })
                            .ok_or("Unknown package revision")?;
                        let name = pin.id.clone();
                        properties.push(Property {
                            key: "package".into(),
                            data: Value::Asset(pin),
                        });
                        let e = Entity {
                            id: id.clone(),
                            name,
                            components: vec![Component {
                                type_id: desc.id.clone(),
                                version: desc.version,
                                properties,
                            }],
                            tags: vec![],
                        };
                        if scene.insert(id.clone(), e).is_some() {
                            return Err("Duplicate ID".into());
                        }
                        id
                    }
                };
                affected.push(key)
            }
            validate(&scene)?;
            let receipt = Change {
                counter: d.counter + u64::from(!preview),
                affected,
                warnings: vec![],
            };
            if !preview {
                if d.past.len() >= 32 {
                    d.past.remove(0);
                }
                d.past.push(std::mem::replace(&mut d.scene, scene));
                d.future.clear();
                d.counter += 1;
                d.receipts.insert(batch.id, (bytes, receipt.clone()));
            }
            Ok(receipt)
        })
    }
    fn undo(expected: u64) -> Result<Change, String> {
        history(expected, false)
    }
    fn redo(expected: u64) -> Result<Change, String> {
        history(expected, true)
    }
    fn validate() -> Vec<String> {
        DOC.with_borrow(|d| validate(&d.scene).err().into_iter().collect())
    }
    fn compile(expected: u64) -> Result<Vec<u8>, String> {
        DOC.with_borrow(|d| {
            if expected != d.counter {
                return Err("Stale revision".into());
            }
            serde_json::to_vec(&d.scene).map_err(|e| e.to_string())
        })
    }
}
export!(Author);
