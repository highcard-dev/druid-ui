mod race;
mod scenery;
use bevy::prelude::*;
use race::*;

fn main() {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "Sunwake".into(),
                fit_canvas_to_parent: true,
                ..default()
            }),
            ..default()
        }))
        .init_resource::<Run>()
        .add_systems(Startup, scenery::setup)
        .add_systems(Update, (play, animate, hud).chain())
        .run();
}

#[derive(Resource, Default, Deref, DerefMut)]
struct Run(Race);
#[derive(Component)]
enum Actor {
    Boat,
    Gate(usize),
    Reef(usize),
    Drift(f32, f32),
    Spark(f32),
}
#[derive(Component)]
enum Label {
    Title,
    Hint,
    Score,
    Status,
    Flash,
}

fn play(
    time: Res<Time>,
    keys: Res<ButtonInput<KeyCode>>,
    mouse: Res<ButtonInput<MouseButton>>,
    touch: Res<Touches>,
    win: Single<&Window>,
    mut run: ResMut<Run>,
) {
    let tap = touch
        .iter_just_pressed()
        .next()
        .map(|t| t.position())
        .or_else(|| {
            mouse
                .just_pressed(MouseButton::Left)
                .then(|| win.cursor_position())
                .flatten()
        });
    let left = keys.just_pressed(KeyCode::KeyA) || keys.just_pressed(KeyCode::ArrowLeft);
    let right = keys.just_pressed(KeyCode::KeyD) || keys.just_pressed(KeyCode::ArrowRight);
    let enter = keys.just_pressed(KeyCode::Space) || keys.just_pressed(KeyCode::Enter);
    let pause = keys.just_pressed(KeyCode::KeyP) || keys.just_pressed(KeyCode::Escape);
    let r = &mut run.0;
    if keys.just_pressed(KeyCode::KeyR) {
        r.start();
        return;
    }
    match r.phase {
        Phase::Racing => {
            if pause || enter || tap.is_some_and(|p| p.y < 65. && p.x > win.width() - 145.) {
                r.phase = Phase::Paused;
                return;
            }
            let direction = if let Some(p) = tap {
                if p.x < win.width() / 2. { -1 } else { 1 }
            } else {
                right as i32 - left as i32
            };
            r.steer(direction);
            r.tick(time.delta_secs().min(0.08));
        }
        Phase::Paused => {
            if tap.is_some() || pause || enter {
                r.phase = Phase::Racing
            }
        }
        _ => {
            if enter || tap.is_some() || left || right {
                r.start()
            }
        }
    }
}
fn animate(
    time: Res<Time>,
    run: Res<Run>,
    mut parts: Query<(&Actor, &mut Transform, &mut Visibility)>,
    mut camera: Single<&mut Projection, With<Camera3d>>,
    window: Single<&Window>,
) {
    let r = &run.0;
    let t = time.elapsed_secs();
    if let Projection::Perspective(lens) = &mut **camera {
        let fov = (0.84_f32)
            .max(2. * (0.48 * window.height() / window.width().max(1.)).atan())
            .min(1.7);
        if lens.fov != fov {
            lens.fov = fov
        }
    }
    for (actor, mut pos, mut visibility) in &mut parts {
        match *actor {
            Actor::Boat => {
                pos.translation.x = r.x;
                pos.translation.y =
                    0.43 + 0.045 * (t * 4.).sin() + if r.hit { r.flash * 0.35 } else { 0. };
                pos.rotation = Quat::from_rotation_z(
                    (r.x - r.lane as f32 * LANE) * 0.12
                        + if r.hit { r.flash * (t * 48.).sin() } else { 0. },
                );
            }
            Actor::Gate(i) | Actor::Reef(i) => {
                let z = r.distance - FIRST - GAP * i as f32;
                *visibility = if i >= r.next && z > -88. {
                    Visibility::Inherited
                } else {
                    Visibility::Hidden
                };
                pos.translation.z = z;
                if matches!(actor, Actor::Gate(_)) {
                    pos.translation.y = 1.05 + 0.11 * (t * 2.7 + i as f32).sin();
                    pos.rotation = Quat::from_rotation_y((t * 2. + i as f32).sin() * 0.16)
                        * Quat::from_rotation_x(std::f32::consts::FRAC_PI_2);
                }
            }
            Actor::Drift(z, speed) => {
                pos.translation.z = 7. - (7. - z - r.distance * speed).rem_euclid(96.);
            }
            Actor::Spark(angle) => {
                *visibility = if r.flash > 0. {
                    Visibility::Inherited
                } else {
                    Visibility::Hidden
                };
                let d = 2.2 * (1. - r.flash / 0.46);
                pos.translation = Vec3::new(
                    r.x + d * angle.cos(),
                    0.55 + d * (1. + angle.sin()),
                    d * 0.4,
                );
                pos.scale = Vec3::splat(r.flash * 0.28);
            }
        }
    }
}

fn hud(
    run: Res<Run>,
    win: Single<&Window>,
    mut labels: Query<(&Label, &mut Text, &mut TextFont, &mut TextColor)>,
) {
    let r = &run.0;
    let small = win.width() < 580.;
    let cream = Color::srgb_u8(255, 248, 213);
    let mint = Color::srgb_u8(115, 255, 235);
    let (headline, hint) = match r.phase {
        Phase::Dock => ("SUNWAKE", "Tap to launch   /   Space"),
        Phase::Paused => ("PAUSED", "Tap to resume   /   Space"),
        Phase::Finished => ("FINISH", "Tap to race again   /   Space"),
        Phase::Wrecked => ("WRECKED", "Tap to retry   /   Space"),
        Phase::Racing => (
            " ",
            if small {
                "Tap left or right to steer"
            } else {
                "A / D   STEER      |      P   PAUSE      |      R   RESTART"
            },
        ),
    };
    for (kind, mut text, mut font, mut color) in &mut labels {
        let (s, size, c) = match kind {
            Label::Title => (
                headline.to_string(),
                (win.width() * 0.128).min(win.height() * 0.112).min(106.),
                cream,
            ),
            Label::Hint => (hint.to_string(), if small { 16. } else { 20. }, cream),
            Label::Score => (
                if r.phase == Phase::Dock {
                    "01   /   CORAL BAY".into()
                } else {
                    format!("{:05}    {}/{}", r.points, r.rings, GATES)
                },
                if small { 14. } else { 19. },
                mint,
            ),
            Label::Status => (
                if r.phase == Phase::Racing {
                    format!("HULL  {}   II", r.hull)
                } else {
                    format!("BEST  {:05}", r.best)
                },
                if small { 14. } else { 19. },
                cream,
            ),
            Label::Flash => {
                if r.phase == Phase::Racing && r.flash > 0. {
                    (
                        if r.hit {
                            "HULL HIT".into()
                        } else {
                            format!("+{}", r.streak.min(5) * 100)
                        },
                        26.,
                        if r.hit {
                            Color::srgb_u8(255, 96, 98)
                        } else {
                            mint
                        },
                    )
                } else if matches!(r.phase, Phase::Finished | Phase::Wrecked) {
                    (
                        format!("{} rings    /    {} pts", r.rings, r.points),
                        21.,
                        cream,
                    )
                } else if r.phase == Phase::Dock {
                    (
                        "Catch gold rings. Avoid red reefs.".into(),
                        if small { 15. } else { 18. },
                        cream,
                    )
                } else {
                    (String::new(), 20., cream)
                }
            }
        };
        if text.0 != s {
            text.0 = s;
        }
        if !matches!(font.font_size, FontSize::Px(old) if old==size) {
            font.font_size = FontSize::Px(size);
        }
        if color.0 != c {
            color.0 = c;
        }
    }
}
