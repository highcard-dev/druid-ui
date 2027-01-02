//! Compact reference game. Brushes save pinned strokes alongside editable props.
use bevy::{
    core_pipeline::tonemapping::{DebandDither, Tonemapping},
    prelude::*,
};
use bevy_druid_editor::prelude::*;
use serde_json::{Value, json};
use std::cell::RefCell;
#[path = "garden/provider.rs"]
mod provider;
#[path = "garden/terrain.rs"]
mod terrain;

#[derive(Default)]
struct Garden;
#[derive(Resource, Default)]
struct Layers(Vec<Value>);
#[derive(Component)]
struct Prop;
#[derive(Component)]
struct Preview;
#[derive(Component)]
struct PlayCamera;
type Frame = (Mode, Vec<(Entity, Transform)>, Vec<Value>);
thread_local! { static FRAME:RefCell<Option<Frame>>=const{RefCell::new(None)}; }

impl Scene for Garden {
    fn register(w: &mut World) {
        w.resource::<AppTypeRegistry>()
            .write()
            .register::<Transform>();
        w.init_resource::<Layers>();
    }
    fn prefabs() -> Vec<Prefab> {
        vec![Prefab {
            id: "block".into(),
            label: "Block".into(),
            category: "Garden".into(),
        }]
    }
    fn spawn(w: &mut World, id: &str) -> Result<Entity, String> {
        if id != "block" {
            return Err("Unknown block".into());
        }
        Ok(w.spawn((Prop, Transform::default())).id())
    }
    fn save(w: &mut World) -> Result<Vec<u8>, String> {
        let props: Vec<_> = w
            .query_filtered::<&Transform, With<Prop>>()
            .iter(w)
            .map(|t| {
                (
                    t.translation.to_array(),
                    t.rotation.to_array(),
                    t.scale.to_array(),
                )
            })
            .collect();
        serde_json::to_vec(&(props, &w.resource::<Layers>().0)).map_err(|e| e.to_string())
    }
    fn load(w: &mut World, data: &[u8]) -> Result<(), String> {
        type Saved = (Vec<([f32; 3], [f32; 4], [f32; 3])>, Vec<Value>);
        let (props, layers): Saved = serde_json::from_slice(data).map_err(|e| e.to_string())?;
        for (t, r, s) in props {
            w.spawn((
                Prop,
                Transform {
                    translation: t.into(),
                    rotation: Quat::from_array(r),
                    scale: s.into(),
                },
            ));
        }
        w.resource_mut::<Layers>().0 = layers;
        Ok(())
    }
    fn apply(w: &mut World, mode: Mode) -> Result<(), String> {
        let props: Vec<_> = w
            .query_filtered::<(Entity, &Transform), With<Prop>>()
            .iter(w)
            .map(|(e, t)| (e, *t))
            .collect();
        if props.iter().any(|(_, t)| {
            !t.rotation.is_normalized()
                || !t.translation.is_finite()
                || !t.scale.is_finite()
                || t.scale.min_element() <= 0.
        }) {
            return Err("Invalid block pose".into());
        }
        let layers = &w.resource::<Layers>().0;
        if layers.len() > 64
            || layers.iter().any(|l| {
                !matches!(l["revision"].as_str(), Some("garden-1" | "garden-2"))
                    || !matches!(l["id"].as_str(), Some("forest" | "terrain" | "settlement"))
                    || if l["revision"] == "garden-1" {
                        l["points"].as_array().is_none_or(|a| a.len() > 512)
                    } else {
                        l["generated"].as_array().is_none_or(|a| {
                            a.len() > 1024
                                || a.iter().any(|entry| {
                                    !matches!(entry[0].as_str(), Some("house" | "terrain" | "tree"))
                                        || serde_json::from_value::<[f32; 3]>(entry[1].clone())
                                            .map_or(true, |p| !Vec3::from_array(p).is_finite())
                                })
                        })
                    }
            })
        {
            return Err("Invalid or oversized brush layer".into());
        }
        FRAME.with_borrow_mut(|frame| *frame = Some((mode, props, layers.clone())));
        Ok(())
    }
}

impl BrushScene for Garden {
    fn catalog() -> Vec<Value> {
        provider::catalog()
    }
    fn paint(w: &mut World, s: Stroke) -> Result<(), String> {
        let layer = provider::paint(s)?;
        w.resource_mut::<Layers>().0.push(layer);
        Ok(())
    }
    fn layers(w: &World) -> Value {
        json!(
            w.resource::<Layers>()
                .0
                .iter()
                .map(|l| json!({"id":l["id"],"hidden":l["hidden"]}))
                .collect::<Vec<_>>()
        )
    }
    fn change_layer(w: &mut World, i: usize, p: Option<&Value>) -> Result<(), String> {
        let layers = &mut w.resource_mut::<Layers>().0;
        if i >= layers.len() {
            return Err("Unknown layer".into());
        }
        if let Some(p) = p {
            if let Some(hidden) = p["hidden"].as_bool() {
                layers[i]["hidden"] = json!(hidden);
            }
            if let Some(to) = p["to"].as_u64() {
                if to >= layers.len() as u64 {
                    return Err("Invalid order".into());
                }
                let layer = layers.remove(i);
                layers.insert(to as usize, layer);
            }
        } else {
            layers.remove(i);
        }
        Ok(())
    }
}

#[derive(Resource)]
struct Palette(Handle<Mesh>, [Handle<StandardMaterial>; 4]);
fn setup(
    mut commands: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut mats: ResMut<Assets<StandardMaterial>>,
) {
    // Like Sunwake, avoid generating texture sampling code for solid colors.
    let cube =
        meshes.add(Mesh::from(Cuboid::default()).with_removed_attribute(Mesh::ATTRIBUTE_UV_0));
    let colors = [
        (0.9, 0.66, 0.23),
        (0.14, 0.45, 0.24),
        (0.42, 0.58, 0.35),
        (0.72, 0.32, 0.13),
    ]
    .map(|(r, g, b)| mats.add(Color::srgb(r, g, b)));
    commands.insert_resource(Palette(cube, colors));
    let pose = Transform::from_xyz(11., 13., 17.).looking_at(Vec3::ZERO, Vec3::Y);
    commands.spawn((
        Camera3d::default(),
        Tonemapping::None,
        DebandDither::Disabled,
        Msaa::Off,
        EditorCamera,
        pose,
    ));
    commands.spawn((
        Camera3d::default(),
        Tonemapping::None,
        DebandDither::Disabled,
        Msaa::Off,
        PlayCamera,
        Camera {
            is_active: false,
            ..default()
        },
        pose,
    ));
    commands.spawn((
        DirectionalLight::default(),
        Transform::from_xyz(6., 10., 5.).looking_at(Vec3::ZERO, Vec3::Y),
    ));
}
fn render(
    mut commands: Commands,
    old: Query<Entity, With<Preview>>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut play: Query<&mut Camera, With<PlayCamera>>,
    palette: Res<Palette>,
) {
    let Some((mode, props, layers)) = FRAME.with_borrow_mut(Option::take) else {
        return;
    };
    for mut c in &mut play {
        c.is_active = mode != Mode::Edit;
    }
    for e in &old {
        commands.entity(e).despawn();
    }
    for (id, t) in props {
        commands.spawn((
            Preview,
            Editable(id),
            Mesh3d(palette.0.clone()),
            MeshMaterial3d(palette.1[0].clone()),
            t,
        ));
    }
    let mut ground = terrain::Terrain::new();
    for layer in layers.iter().filter(|l| l["hidden"] != true) {
        let mut seed = layer["seed"].as_u64().unwrap_or(1) as u32;
        let mut random = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            seed as f32 / u32::MAX as f32
        };
        let radius = layer["radius"].as_f64().unwrap_or(1.) as f32;
        let strength = layer["strength"].as_f64().unwrap_or(1.) as f32;
        let composed = layer["revision"] == "garden-2";
        for item in layer[if composed { "generated" } else { "points" }]
            .as_array()
            .into_iter()
            .flatten()
        {
            let (kind, p) = if composed {
                (&item[0], &item[1])
            } else {
                (&layer["id"], item)
            };
            let Ok(a) = serde_json::from_value::<[f32; 3]>(p.clone()) else {
                continue;
            };
            let mut at = Vec3::from_array(a);
            let (index, scale) = match kind.as_str() {
                Some("terrain") => {
                    ground.dab(at, radius, strength);
                    continue;
                }
                Some("tree") => (1, Vec3::new(0.6, 1.5 + random() * 2., 0.6)),
                Some("forest") => {
                    at += Vec3::new(random() - 0.5, 0., random() - 0.5) * radius;
                    (1, Vec3::new(0.6, 1.5 + random() * 2., 0.6))
                }
                _ => (3, Vec3::new(2., 2. + random(), 2.)),
            };
            at.y += scale.y / 2.;
            commands.spawn((
                Preview,
                PlacementSurface,
                Mesh3d(palette.0.clone()),
                MeshMaterial3d(palette.1[index].clone()),
                Transform::from_translation(at).with_scale(scale),
            ));
        }
        if layer["id"] == "terrain" {
            ground.finish_stroke();
        }
    }
    commands.spawn((
        Preview,
        PlacementSurface,
        Mesh3d(meshes.add(ground.mesh())),
        MeshMaterial3d(palette.1[2].clone()),
    ));
}
fn configure(app: &mut App) {
    app.add_plugins((
        DruidEditorPlugin(Garden),
        DruidViewport3dPlugin::<Garden>::default(),
        DruidBrushPlugin::<Garden>::default(),
    ))
    .add_systems(Startup, setup)
    .add_systems(Update, render);
}
bevy_druid::game!(configure);
bevy_druid_editor::editor!(DruidGame, Garden);
