//! The game resolves each key to an approved provider and validates its output.
use super::*;
use bevy_druid::brush::{Footprint, footprint};

pub struct Stroke {
    pub id: String,
    pub points: Vec<Vec3>,
    pub shape: Footprint,
    pub radius: f32,
    pub seed: u32,
    pub strength: f32,
    pub parameters: Value,
}
pub trait BrushScene: Scene {
    /// Return descriptors with unique IDs, labels and immutable revision pins.
    fn catalog() -> Vec<Value>;
    fn paint(world: &mut World, stroke: Stroke) -> Result<(), String>;
    fn layers(_world: &World) -> Value {
        json!([])
    }
    fn change_layer(
        _world: &mut World,
        _index: usize,
        _changes: Option<&Value>,
    ) -> Result<(), String> {
        Err("Read only layers".into())
    }
}
pub struct DruidBrushPlugin<S>(std::marker::PhantomData<S>);
impl<S> Default for DruidBrushPlugin<S> {
    fn default() -> Self {
        Self(std::marker::PhantomData)
    }
}
impl<S: BrushScene> Plugin for DruidBrushPlugin<S> {
    fn build(&self, app: &mut App) {
        let mut s = app.world_mut().resource_mut::<Session>();
        s.brush = Some(Brush::new::<S>());
    }
}
pub(super) struct Brush {
    catalog: Vec<Value>,
    id: String,
    radius: f32,
    strength: f32,
    spacing: f32,
    seed: u32,
    parameters: Value,
    points: Vec<Vec3>,
    paint: fn(&mut World, Stroke) -> Result<(), String>,
    layers: fn(&World) -> Value,
    change: fn(&mut World, usize, Option<&Value>) -> Result<(), String>,
}
impl Brush {
    fn new<S: BrushScene>() -> Self {
        let catalog = S::catalog();
        let id = catalog
            .first()
            .and_then(|v| v["id"].as_str())
            .unwrap_or_default()
            .into();
        Self {
            catalog,
            id,
            radius: 3.,
            strength: 1.,
            spacing: 1.,
            seed: 1,
            parameters: json!({}),
            points: vec![],
            paint: S::paint,
            layers: S::layers,
            change: S::change_layer,
        }
    }
    pub fn reset(&mut self) {
        self.points.clear();
    }
    pub fn command<S: Scene>(
        w: &mut World,
        s: &mut Session,
        method: &str,
        p: &Value,
    ) -> Result<Value, String> {
        let b = s.brush.as_mut().ok_or("Brush support unavailable")?;
        match method {
            "brush.catalog" => return Ok(json!(b.catalog)),
            "brush.layers" => return Ok((b.layers)(w)),
            "brush.select" => {
                let id = p["id"].as_str().ok_or("Missing brush")?;
                if !b.catalog.iter().any(|d| d["id"] == id) {
                    return Err("Unknown brush".into());
                }
                b.id = id.into();
                b.parameters = json!({});
                s.view.tool = "brush".into();
                s.view.prefab = None;
            }
            "brush.configure" => {
                let number = |key: &str, current: f32, min: f32, max: f32| -> Result<f32, String> {
                    if p.get(key).is_none() {
                        return Ok(current);
                    }
                    p[key]
                        .as_f64()
                        .map(|n| n as f32)
                        .filter(|n| (min..=max).contains(n))
                        .ok_or_else(|| format!("Invalid {key}"))
                };
                let radius = number("radius", b.radius, 0.1, 128.)?;
                let strength = number("strength", b.strength, 0., 1.)?;
                let spacing = number("spacing", b.spacing, 0.05, 128.)?;
                if let Some(seed) = p.get("seed") {
                    b.seed = seed
                        .as_u64()
                        .and_then(|n| n.try_into().ok())
                        .ok_or("Invalid seed")?
                }
                if p["parameters"].is_object() {
                    b.parameters = p["parameters"].clone();
                }
                b.radius = radius;
                b.strength = strength;
                b.spacing = spacing;
            }
            "brush.update_layer" | "brush.remove_layer" => {
                let i = p["index"]
                    .as_u64()
                    .and_then(|n| n.try_into().ok())
                    .ok_or("Invalid layer")?;
                let change = b.change;
                edit::<S, _>(w, s, "Change brush layer", |w| {
                    change(w, i, (method == "brush.update_layer").then_some(p))
                })?;
                return Ok(Value::Null);
            }
            _ => return Err("Unknown brush action".into()),
        }
        b.reset();
        Ok(Value::Null)
    }
    pub fn draw<S: Scene>(
        &mut self,
        point: Option<Vec3>,
        buttons: &ButtonInput<MouseButton>,
        g: &mut Gizmos,
    ) {
        if let Some(p) = point {
            g.circle(
                Isometry3d::new(
                    p + Vec3::Y * 0.02,
                    Quat::from_rotation_x(-std::f32::consts::FRAC_PI_2),
                ),
                self.radius,
                Color::srgb(0.35, 1., 0.65),
            );
            if buttons.just_pressed(MouseButton::Left) {
                self.points = vec![p];
            }
            if buttons.pressed(MouseButton::Left)
                && self.points.len() < 512
                && self
                    .points
                    .last()
                    .is_some_and(|last| last.distance(p) >= self.spacing)
            {
                self.points.push(p);
            }
        }
        g.linestrip(self.points.iter().copied(), Color::WHITE);
        if buttons.just_released(MouseButton::Left) && !self.points.is_empty() {
            let points = std::mem::take(&mut self.points);
            let (id, radius, seed, strength, parameters, paint) = (
                self.id.clone(),
                self.radius,
                self.seed,
                self.strength,
                self.parameters.clone(),
                self.paint,
            );
            viewport::queue::<S>(move |w, s| {
                let shape = footprint(&points)?;
                edit::<S, _>(w, s, &format!("Paint {id}"), |w| {
                    paint(
                        w,
                        Stroke {
                            id,
                            points,
                            shape,
                            radius,
                            seed,
                            strength,
                            parameters,
                        },
                    )
                })
            });
        }
    }
}
