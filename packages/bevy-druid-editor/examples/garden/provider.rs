//! This example statically composes one reviewed provider into the game.
wit_bindgen::generate!({
    path: "../bevy-druid/content",
    inline: "package druid:garden; world brushes { import druid:world-brush/provider@0.2.0; }",
    world: "brushes",
    with: {
        "druid:entity/model@0.2.0": bevy_druid::entity,
        "druid:world-brush/types@0.2.0": bevy_druid::brush,
    },
    generate_all,
});
use super::Stroke;
use bevy_druid::brush as b;
use bevy_druid::entity::{Property, Reference, Value};
use druid::world_brush::provider;
pub fn catalog() -> Vec<serde_json::Value> {
    provider::catalog()
        .into_iter()
        .map(|d| serde_json::json!({"id":d.id,"label":d.label,"revision":"garden-2"}))
        .collect()
}

fn pin(id: &str) -> Reference {
    Reference {
        id: id.into(),
        revision: "garden-2".into(),
    }
}

pub fn paint(s: Stroke) -> Result<serde_json::Value, String> {
    let radius_mm = (s.radius * 1000.).round() as u32;
    let resources = ["tree", "house"].map(|id| b::Item {
        pin: pin(id),
        tags: vec![id.into()],
        bounds_mm: vec![],
        schema: "{}".into(),
    });
    let mut generated = Vec::new();
    for (i, p) in s.points.iter().enumerate() {
        let at = b::Point {
            x: (p.x * 1000.).round() as i32,
            z: (p.z * 1000.).round() as i32,
        };
        let r = radius_mm as i32;
        let min = b::Point {
            x: at.x - r,
            z: at.z - r,
        };
        let request = b::Request {
            stroke_id: format!("{}-{i}", s.seed),
            command: b::Instruction {
                brush: b::Key {
                    provider: pin("garden"),
                    brush_id: s.id.clone(),
                },
                shape: b::Footprint::Dab(at),
                radius_mm,
                falloff: 0,
                seed: s.seed as u64 + i as u64,
                parameters: vec![
                    Property {
                        key: "height".into(),
                        data: Value::Number(s.strength as f64),
                    },
                    Property {
                        key: "count".into(),
                        data: Value::Number(if s.id == "forest" { 2. } else { 1. }),
                    },
                ],
                layers: vec![],
            },
            tile: b::Rect {
                min,
                max: b::Point {
                    x: at.x + r,
                    z: at.z + r,
                },
            },
            lattice: b::Grid {
                origin: min,
                step_mm: radius_mm,
                columns: 3,
                rows: 3,
            },
            fields: vec![],
            nearby: vec![],
            resources: resources.to_vec(),
            max_bytes: 65536,
            max_candidates: 2,
        };
        let output = provider::generate(&request).map_err(|e| e.message)?;
        if output.stamps.len() + output.entities.len() > 2
            || !output.calls.is_empty()
            || !output.instances.is_empty()
            || !output.patches.is_empty()
        {
            return Err("Unsupported Garden output".into());
        }
        for e in output.entities {
            if e.prefab.revision != "garden-2" || !matches!(e.prefab.id.as_str(), "tree" | "house")
            {
                return Err("Invalid Garden prefab".into());
            }
            let t = e.pose.ok_or("Missing pose")?.translation;
            if !t.x.is_finite()
                || !t.z.is_finite()
                || (t.x - p.x).abs() > s.radius + 0.01
                || (t.z - p.z).abs() > s.radius + 0.01
            {
                return Err("Invalid placement".into());
            }
            generated.push((e.prefab.id, [t.x, p.y, t.z]));
        }
        for stamp in output.stamps {
            if stamp.value != "raise"
                || stamp.at.x != at.x
                || stamp.at.z != at.z
                || stamp.radius_mm != radius_mm
            {
                return Err("Unsupported terrain stamp".into());
            }
            generated.push(("terrain".into(), p.to_array()));
        }
    }
    Ok(
        serde_json::json!({"revision":"garden-2","id":s.id,"seed":s.seed,"radius":s.radius,"strength":s.strength,"generated":generated}),
    )
}
