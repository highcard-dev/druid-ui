//! Translate a 3D stroke into the millimeter XZ footprint used by Brush WIT.
pub use crate::entity::druid::world_brush::types::*;
use bevy::prelude::Vec3;
pub fn footprint(points: &[Vec3]) -> Result<Footprint, String> {
    if points.is_empty() || points.len() > 512 {
        return Err("Invalid stroke length".into());
    }
    let mut line = Vec::new();
    for p in points {
        if !p.is_finite() || p.abs().max_element() > 2_000_000. {
            return Err("Outside brush range".into());
        }
        line.push(Point {
            x: (p.x * 1000.).round() as i32,
            z: (p.z * 1000.).round() as i32,
        });
    }
    Ok(if line.len() == 1 {
        Footprint::Dab(line[0])
    } else {
        Footprint::Line(line)
    })
}
