//! Mouse interaction stays on the render side. Only finished edits enter the
//! authoring queue. Rendered objects carry an explicit link to the scene.
use super::*;
use bevy::camera::{ClearColorConfig, visibility::RenderLayers};
use bevy::core_pipeline::tonemapping::{DebandDither, Tonemapping};
use bevy::gizmos::transform_gizmo::TransformGizmoMeshMarker;
use bevy::input::{keyboard::KeyboardFocusLost, mouse::AccumulatedMouseScroll};

#[derive(Component)]
pub struct Editable(pub Entity);
#[derive(Component)]
pub struct PlacementSurface;
#[derive(Component)]
pub struct EditorCamera;

#[derive(Default)]
pub(super) struct View {
    pub enabled: bool,
    pub editing: bool,
    pub selected: Option<Entity>,
    pub tool: String,
    pub prefab: Option<String>,
    pub error: Option<String>,
    focus: bool,
    snap: bool,
    local: bool,
    fly: bool,
    pub(super) cancel: bool,
    pivot: Vec3,
    last: Option<Vec2>,
}

impl View {
    pub fn command(&mut self, w: &World, method: &str, p: &Value) -> Result<Value, String> {
        match method {
            "editor.select" => {
                let id = p["id"]
                    .as_str()
                    .and_then(|s| s.parse().ok())
                    .and_then(Entity::try_from_bits)
                    .filter(|e| w.entities().contains(*e))
                    .ok_or("Unknown selection")?;
                self.selected = Some(id);
            }
            "editor.set_tool" => {
                let tool = p["tool"].as_str().ok_or("Missing tool")?;
                if !matches!(tool, "select" | "move" | "rotate" | "scale") {
                    return Err("Unknown tool".into());
                }
                self.tool = tool.into();
                self.prefab = None;
            }
            "editor.set_camera" => {
                self.fly = match p["mode"].as_str() {
                    Some("fly") => true,
                    Some("orbit") => false,
                    _ => return Err("Unknown camera mode".into()),
                }
            }
            "editor.focus" => self.focus = true,
            "editor.set_snap" => {
                self.snap = p["enabled"].as_bool().unwrap_or(false);
                self.local = p["local"].as_bool().unwrap_or(false);
            }
            "editor.cancel" => self.cancel = true,
            _ => return Err("Unsupported editor operation".into()),
        }
        Ok(Value::Null)
    }
}

/// Add after DruidEditorPlugin. The game marks its edit camera and supplies
/// Editable(authoring_id) on the rendered roots.
pub struct DruidViewport3dPlugin<S>(std::marker::PhantomData<S>);
impl<S> Default for DruidViewport3dPlugin<S> {
    fn default() -> Self {
        Self(std::marker::PhantomData)
    }
}
impl<S: Scene> Plugin for DruidViewport3dPlugin<S> {
    fn build(&self, app: &mut App) {
        app.world_mut().resource_mut::<Session>().view.enabled = true;
        if !app.is_plugin_added::<TransformGizmoPlugin>() {
            app.add_plugins(TransformGizmoPlugin);
        }
        app.add_systems(Update, preserve_scene_under_gizmos)
            .add_systems(Update, (navigate, interact::<S>).chain())
            .add_systems(PostUpdate, commit_drag::<S>.after(TransformGizmoSystems));
    }
}

// Bevy 0.20 spawns the overlay with the default clear color. Its camera
// marker is private, so identify it by the gizmos' exclusive render layer.
fn preserve_scene_under_gizmos(
    mut commands: Commands,
    editor: Query<&Msaa, (With<EditorCamera>, Or<(Added<EditorCamera>, Changed<Msaa>)>)>,
    handles: Query<&RenderLayers, With<TransformGizmoMeshMarker>>,
    mut cameras: Query<
        (Entity, &RenderLayers, &mut Camera),
        (With<Camera3d>, Without<EditorCamera>),
    >,
) {
    let (Some(layer), Ok(msaa)) = (handles.iter().next(), editor.single()) else {
        return;
    };
    for (entity, layers, mut camera) in &mut cameras {
        if layers == layer && camera.order == 1 {
            camera.clear_color = ClearColorConfig::None;
            // Match the editor sample count to share its render target. A
            // separate, uncleared target retains trails from previous frames.
            // Keep the unlit axis colors intact without the optional Bevy LUTs.
            commands
                .entity(entity)
                .insert((*msaa, Tonemapping::None, DebandDither::Disabled));
        }
    }
}

fn navigate(
    mut session: ResMut<Session>,
    windows: Query<&Window>,
    keys: Res<ButtonInput<KeyCode>>,
    mouse: Res<ButtonInput<MouseButton>>,
    mut cameras: Query<(&mut Transform, &mut Camera), With<EditorCamera>>,
    targets: Query<(&Editable, &GlobalTransform)>,
    scroll: Res<AccumulatedMouseScroll>,
    time: Res<Time>,
) {
    let view = &mut session.view;
    let Ok((mut pose, mut camera)) = cameras.single_mut() else {
        return;
    };
    camera.is_active = view.editing;
    if !view.editing {
        return;
    }
    if std::mem::take(&mut view.focus)
        && let Some((_, global)) = targets.iter().find(|(t, _)| Some(t.0) == view.selected)
    {
        view.pivot = global.translation();
        pose.translation = view.pivot - pose.forward() * 6.;
    }
    let pos = windows.single().ok().and_then(Window::cursor_position);
    let delta = match (view.last, pos) {
        (Some(a), Some(b)) => b - a,
        _ => Vec2::ZERO,
    };
    view.last = pos;
    let right = pose.right().as_vec3();
    let up = pose.up().as_vec3();
    let forward = pose.forward().as_vec3();
    let dist = pose.translation.distance(view.pivot).max(0.1);
    let orbit =
        mouse.pressed(MouseButton::Left) && keys.any_pressed([KeyCode::AltLeft, KeyCode::AltRight]);
    if orbit || mouse.pressed(MouseButton::Right) {
        let rot = Quat::from_rotation_y(-delta.x * 0.005)
            * Quat::from_axis_angle(right, -delta.y * 0.005);
        pose.rotation = (rot * pose.rotation).normalize();
        if orbit || !view.fly {
            pose.translation = view.pivot + rot * (pose.translation - view.pivot);
        }
        if !orbit {
            let axis = |a, b| keys.pressed(a) as i32 as f32 - keys.pressed(b) as i32 as f32;
            let step = (forward * axis(KeyCode::KeyW, KeyCode::KeyS)
                + right * axis(KeyCode::KeyD, KeyCode::KeyA)
                + Vec3::Y * axis(KeyCode::KeyE, KeyCode::KeyQ))
                * time.delta_secs()
                * 9.;
            pose.translation += step;
            view.pivot += step;
        }
    }
    if mouse.pressed(MouseButton::Middle) {
        let step = (up * delta.y - right * delta.x) * dist * 0.002;
        pose.translation += step;
        view.pivot += step;
    }
    pose.translation += forward * (scroll.delta.y * 0.001).clamp(-0.75, 0.75) * dist;
}

pub(super) fn queue<S: Scene>(
    f: impl FnOnce(&mut World, &mut Session) -> Result<(), String> + 'static,
) {
    QUEUE.with_borrow_mut(|jobs| {
        jobs.push(Box::new(move |w, m, s| {
            if editing(m).is_ok() {
                s.view.error = f(w, s).err();
            }
        }))
    });
}

fn interact<S: Scene>(
    mut session: ResMut<Session>,
    mut commands: Commands,
    windows: Query<&Window>,
    cameras: Query<(Entity, &Camera, &GlobalTransform), With<EditorCamera>>,
    mut objects: Query<
        (Entity, &Editable, &mut Transform, Has<TransformGizmoFocus>),
        Without<EditorCamera>,
    >,
    surfaces: Query<(), With<PlacementSurface>>,
    mut rays: MeshRayCast,
    mut settings: ResMut<TransformGizmoSettings>,
    mut state: ResMut<TransformGizmoState>,
    keys: Res<ButtonInput<KeyCode>>,
    mouse: Res<ButtonInput<MouseButton>>,
    mut blur: MessageReader<KeyboardFocusLost>,
    mut gizmos: Gizmos,
) {
    let session = &mut *session;
    let v = &mut session.view;
    let exit_tool =
        std::mem::take(&mut v.cancel) || keys.just_pressed(KeyCode::Escape) || !v.editing;
    // Clicking Studio's toolbar blurs the game. The tool command can reach
    // the session before that blur is processed on the next game frame.
    let cancel = blur.read().count() > 0 || exit_tool;
    if cancel {
        if let Some(id) = state.entity
            && let Ok((_, _, mut t, _)) = objects.get_mut(id)
        {
            *t = state.start_transform;
        }
        *state = default();
    }
    if exit_tool {
        v.prefab = None;
        v.tool = "select".into();
    }
    if v.editing && !mouse.pressed(MouseButton::Right) && !state.active {
        if keys.any_pressed([
            KeyCode::ControlLeft,
            KeyCode::ControlRight,
            KeyCode::SuperLeft,
            KeyCode::SuperRight,
        ]) && keys.just_pressed(KeyCode::KeyZ)
        {
            let redo = keys.any_pressed([KeyCode::ShiftLeft, KeyCode::ShiftRight]);
            queue::<S>(move |w, s| replay::<S>(w, s, redo));
        }
        if keys.just_pressed(KeyCode::KeyF) {
            v.focus = true;
        }
        for (k, name) in [
            (KeyCode::KeyW, "move"),
            (KeyCode::KeyE, "rotate"),
            (KeyCode::KeyR, "scale"),
        ] {
            if keys.just_pressed(k) {
                v.tool = name.into();
                v.prefab = None;
            }
        }
    }
    let alt = keys.any_pressed([KeyCode::AltLeft, KeyCode::AltRight]);
    let transform = matches!(v.tool.as_str(), "move" | "rotate" | "scale") && !alt;
    settings.mode = match v.tool.as_str() {
        "rotate" => TransformGizmoMode::Rotate,
        "scale" => TransformGizmoMode::Scale,
        _ => TransformGizmoMode::Translate,
    };
    settings.space = if v.local {
        TransformGizmoSpace::Local
    } else {
        TransformGizmoSpace::World
    };
    settings.confine_cursor = false;
    settings.snap_translate = v.snap.then_some(1.);
    settings.snap_rotate = v.snap.then_some(15_f32.to_radians());
    settings.snap_scale = v.snap.then_some(0.1);
    for (entity, link, t, focused) in &mut objects {
        let selected = v.editing && Some(link.0) == v.selected;
        if selected && !transform {
            gizmos.cube(*t, Color::srgb(0.2, 1., 0.6));
        }
        if selected && transform && !focused {
            commands.entity(entity).insert(TransformGizmoFocus);
        }
        if (!selected || !transform) && focused {
            commands.entity(entity).remove::<TransformGizmoFocus>();
        }
    }
    #[cfg(feature = "brush")]
    if let Some(b) = session.brush.as_mut() {
        if v.editing && keys.just_pressed(KeyCode::KeyB) {
            v.tool = "brush".into();
            v.prefab = None;
        }
        if cancel || alt || v.tool != "brush" {
            b.reset();
        }
    }
    if cancel || alt || state.active || (transform && state.hovered_axis.is_some()) {
        return;
    }
    let Ok((cam, c, gt)) = cameras.single() else {
        return;
    };
    commands.entity(cam).insert(TransformGizmoCamera);
    // Up and Leave can arrive in one frame. A pending stroke still needs
    // the release event when the cursor no longer has a viewport ray.
    let ray = windows
        .single()
        .ok()
        .and_then(Window::cursor_position)
        .and_then(|pos| c.viewport_to_world(gt, pos).ok());
    let filter = |e| surfaces.contains(e) || objects.contains(e);
    let hit = ray.and_then(|ray| {
        rays.cast_ray(ray, &MeshRayCastSettings::default().with_filter(&filter))
            .first()
    });
    #[cfg(feature = "brush")]
    if v.tool == "brush"
        && let Some(b) = session.brush.as_mut()
    {
        b.draw::<S>(hit.map(|(_, h)| h.point), &mouse, &mut gizmos);
        return;
    }
    let Some(ray) = ray else {
        return;
    };
    if let Some(id) = v.prefab.clone() {
        let Some(mut point) = hit.map(|(_, h)| h.point).or_else(|| {
            ray.intersect_plane(Vec3::ZERO, InfinitePlane3d::new(Vec3::Y))
                .map(|d| ray.get_point(d))
        }) else {
            return;
        };
        if v.snap {
            point.x = point.x.round();
            point.z = point.z.round();
        }
        let pose = Transform::from_translation(point);
        gizmos.cube(pose, Color::srgb(0.2, 1., 0.6));
        if mouse.just_pressed(MouseButton::Left) {
            queue::<S>(move |w, s| {
                let e = edit::<S, _>(w, s, "Place prefab", |w| {
                    let e = S::spawn(w, &id)?;
                    S::set_transform(w, e, pose)?;
                    Ok(e)
                })?;
                s.view.selected = Some(e);
                Ok(())
            });
        }
    } else if mouse.just_pressed(MouseButton::Left) {
        v.selected = hit.and_then(|(e, _)| objects.get(*e).ok().map(|(_, link, _, _)| link.0));
    }
}

fn commit_drag<S: Scene>(
    state: Res<TransformGizmoState>,
    objects: Query<(&Editable, &Transform)>,
    session: Res<Session>,
    mut last: Local<Option<Entity>>,
) {
    let prev = std::mem::replace(&mut *last, state.entity);
    if !state.active
        && session.view.editing
        && let Some(e) = prev
        && let Ok((link, t)) = objects.get(e)
    {
        let (id, pose) = (link.0, *t);
        if pose != state.start_transform && session.view.tool != "select" {
            queue::<S>(move |w, s| {
                edit::<S, _>(w, s, "Transform", |w| S::set_transform(w, id, pose))
            });
        }
    }
}
