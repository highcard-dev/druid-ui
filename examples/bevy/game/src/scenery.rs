use super::*;
use bevy::{
    asset::RenderAssetUsages, core_pipeline::tonemapping::Tonemapping,
    render::render_resource::PrimitiveTopology,
};
use std::f32::consts::{FRAC_PI_2, TAU};
fn rgb(value: u32) -> Color {
    Color::srgb_u8((value >> 16) as u8, (value >> 8) as u8, value as u8)
}
fn sky() -> Mesh {
    let mut points = Vec::<[f32; 3]>::new();
    let mut colors = Vec::<[f32; 4]>::new();
    let mut stripe =
        |x1: f32, x2: f32, x3: f32, x4: f32, y: f32, h: f32, z: f32, c: u32, d: u32| {
            let a = rgb(c).to_linear().to_f32_array();
            let b = rgb(d).to_linear().to_f32_array();
            points.extend([
                [x1, y, z],
                [x2, y, z],
                [x4, h, z],
                [x1, y, z],
                [x4, h, z],
                [x3, h, z],
            ]);
            colors.extend([a, a, b, a, b, b]);
        };
    let bands = [
        (-10., 0xff9365),
        (1., 0xff9976),
        (10., 0xf96784),
        (23., 0x873982),
        (38., 0x342566),
        (64., 0x111033),
        (240., 0x0e1029),
    ];
    for pair in bands.windows(2) {
        let [(y, a), (h, b)] = [pair[0], pair[1]];
        stripe(-420., 420., -420., 420., y, h, -130., a, b);
    }
    // A cut-paper sunset with progressively thinner gaps above the horizon.
    for i in 0..64 {
        let y = i as f32 / 32. - 1.;
        let x = 11. * (1. - y * y).max(0.).sqrt();
        let w = 11. * (1. - (y + 1. / 32.).powi(2)).max(0.).sqrt();
        if (i < 30 && i % 5 == 1) || (i < 16 && i % 5 == 2) {
            continue;
        }
        let col = if i < 18 {
            0xffb653
        } else if i < 32 {
            0xffdc79
        } else {
            0xffef99
        };
        stripe(
            -x,
            x,
            -w,
            w,
            9. + 11. * y,
            9. + 11. * (y + 1. / 32.),
            -122.,
            col,
            col,
        );
    }
    for j in 0..2 {
        let z = -112. + j as f32 * 11.;
        for side in [-1., 1.] {
            for i in 0..27 {
                let x = side * (8. + i as f32 * 8.3);
                let h = 2. + (i as f32 * 7.339 + j as f32 * 2.).sin().abs() * 12. + j as f32 * 0.4;
                stripe(
                    x - 12.,
                    x + 12.,
                    x + 1.,
                    x + 1.,
                    -2.,
                    h,
                    z,
                    if j == 0 { 0x713065 } else { 0x321f54 },
                    if j == 0 { 0xbf527e } else { 0x6a337f },
                );
            }
        }
    }
    let count = points.len();
    Mesh::new(
        PrimitiveTopology::TriangleList,
        RenderAssetUsages::default(),
    )
    .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, points)
    .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, vec![[0., 0., 1.]; count])
    .with_inserted_attribute(Mesh::ATTRIBUTE_COLOR, colors)
}

pub fn setup(
    server: Res<AssetServer>,
    mut commands: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut mats: ResMut<Assets<StandardMaterial>>,
) {
    // Geometry is colored by materials and vertex colors. Omitting unused
    // UVs also avoids compiling texture sampling on WebGPU implementations
    // that reject texture handles in local let bindings.
    let mut solid = |mesh: Mesh| meshes.add(mesh.with_removed_attribute(Mesh::ATTRIBUTE_UV_0));
    let cube = solid(Cuboid::default().into());
    let peak = solid(Cone::new(1., 1.).mesh().resolution(6).build());
    let stone = solid(Sphere::new(1.).mesh().ico(0).unwrap());
    let ring = solid(Torus::new(0.94, 1.12).into());
    let mut mat = |c, flat| {
        mats.add(StandardMaterial {
            base_color: rgb(c),
            unlit: flat,
            cull_mode: None,
            ..default()
        })
    };
    let sky_mat = mat(0xffffff, true);
    let deep = mat(0x163663, true);
    let water = mat(0x227eac, true);
    let surf = mat(0x42c8d3, true);
    let foam = mat(0xb7ffff, true);
    let light = mat(0xffcc5d, true);
    let yellow = mat(0xffed94, true);
    let white = mat(0xfff3db, true);
    let rose = mat(0xff5264, true);
    let coral = mat(0xff2653, true);
    let plum = mat(0x4e2354, true);
    let ink = mat(0x161b42, true);
    let indigo = mat(0x393363, true);
    let sand = mat(0xfa9670, true);
    let rock = mat(0x72549a, false);
    let jade = mat(0x1b8c81, true);
    let leaf = mat(0x51e6af, true);
    let lit = mat(0x41bdb5, false);
    let part = |mesh: &Handle<Mesh>, material: &Handle<StandardMaterial>, x, y, z, sx, sy, sz| {
        (
            Mesh3d(mesh.clone()),
            MeshMaterial3d(material.clone()),
            Transform::from_xyz(x, y, z).with_scale(Vec3::new(sx, sy, sz)),
        )
    };
    commands.spawn((
        Camera3d::default(),
        Tonemapping::None,
        bevy::core_pipeline::tonemapping::DebandDither::Disabled,
        Msaa::Off,
        Transform::from_xyz(0., 3.55, 9.).looking_at(Vec3::new(0., 1.94, 0.), Vec3::Y),
    ));
    commands.spawn((
        DirectionalLight {
            illuminance: 10500.,
            ..default()
        },
        Transform::from_xyz(-4., 8., 5.).looking_at(Vec3::ZERO, Vec3::Y),
    ));
    commands.spawn((Mesh3d(meshes.add(sky())), MeshMaterial3d(sky_mat)));
    commands.spawn(part(&cube, &deep, 0., -0.18, -62., 360., 0.3, 154.));
    commands.spawn(part(&cube, &water, 0., -0.08, -55., 8.4, 0.16, 132.));
    for s in [-1., 1.] {
        commands.spawn(part(&cube, &surf, s * 4.12, 0., -55., 0.18, 0.05, 132.));
        for i in 0..20 {
            let z = 5. - i as f32 * 4.8;
            commands.spawn((
                part(&cube, &foam, s * 1.23, 0.01, z, 0.035, 0.02, 1.45),
                Actor::Drift(z, 1.),
            ));
            commands.spawn((
                part(&cube, &rose, s * 4.13, 0.04, z, 0.21, 0.04, 2.1),
                Actor::Drift(z, 1.),
            ));
        }
        for i in 0..8 {
            let z = 4. - i as f32 * 12. - s * 3.;
            let size = 1. + (i as f32 * 2.7 + s).sin().abs() * 2.;
            let x = s * (6.8 + size);
            commands
                .spawn((
                    Transform::from_xyz(x, 0., z),
                    Visibility::Inherited,
                    Actor::Drift(z, 1.),
                ))
                .with_children(|c| {
                    c.spawn(part(
                        &stone,
                        &sand,
                        0.,
                        -0.45,
                        0.,
                        size + 1.6,
                        1.1,
                        size * 1.9,
                    ));
                    c.spawn(part(
                        &stone,
                        &rock,
                        s * 1.3,
                        0.,
                        -1.,
                        size + 0.9,
                        size * 1.1,
                        size * 1.45,
                    ));
                    c.spawn(part(
                        &peak,
                        &indigo,
                        s * 2.1,
                        1.4,
                        -2.,
                        size * 1.6,
                        size * 3.,
                        size * 1.4,
                    ));
                    let px = -s * size;
                    let height = 1.5 + size * 0.8;
                    c.spawn(part(&cube, &ink, px, height / 2., 0., 0.18, height, 0.18));
                    for n in 0..7 {
                        let a = n as f32 * TAU / 7.;
                        let (m, b, mut t) = part(
                            &stone,
                            if n % 2 == 0 { &leaf } else { &jade },
                            px + a.sin() * 0.61,
                            height,
                            0.61 * a.cos(),
                            0.42,
                            0.15,
                            1.12,
                        );
                        t.rotation = Quat::from_rotation_y(a) * Quat::from_rotation_x(0.25);
                        c.spawn((m, b, t));
                    }
                    c.spawn(part(
                        &cube,
                        &ink,
                        s * (5.2 - x.abs()),
                        0.47,
                        2.,
                        0.14,
                        0.95,
                        0.14,
                    ));
                    c.spawn(part(
                        &cube,
                        &light,
                        s * (5.2 - x.abs()),
                        1.,
                        2.,
                        0.16,
                        0.28,
                        0.16,
                    ));
                });
        }
    }
    for i in 0..120 {
        let n = i as f32;
        let z = 7. - (n * 17.53) % 96.;
        let x = (n * 31.737).sin() * 23.;
        let m = if x.abs() < 4. {
            &surf
        } else if x.abs() < 7. {
            &water
        } else {
            &indigo
        };
        commands.spawn((
            part(
                &cube,
                m,
                x,
                0.014,
                z,
                0.15 + (n * 27.).sin().abs() * 1.25,
                0.012,
                0.095,
            ),
            Actor::Drift(z, 1.),
        ));
    }
    for i in 0..GATES {
        let z = -FIRST - i as f32 * GAP;
        let x = route(i) as f32 * LANE;
        commands
            .spawn((
                Mesh3d(ring.clone()),
                MeshMaterial3d(light.clone()),
                Transform::from_xyz(x, 1., z).with_rotation(Quat::from_rotation_x(FRAC_PI_2)),
                Actor::Gate(i),
            ))
            .with_children(|c| {
                c.spawn(part(&ring, &yellow, 0., -0.06, 0., 0.955, 0.7, 0.955));
                for n in 0..8 {
                    let a = n as f32 * TAU / 8.;
                    c.spawn(part(
                        &stone,
                        &white,
                        a.cos() * 1.05,
                        -0.13,
                        a.sin() * 1.05,
                        0.058,
                        0.066,
                        0.058,
                    ));
                }
            });
        let x = reef(i) as f32 * LANE;
        commands
            .spawn((
                Transform::from_xyz(x, 0., z),
                Visibility::Inherited,
                Actor::Reef(i),
            ))
            .with_children(|c| {
                c.spawn(part(&stone, &plum, 0., 0.12, 0., 1.24, 0.78, 1.));
                c.spawn(part(&cube, &coral, 0., 0.59, 0., 1.8, 0.18, 0.55));
                for j in [-1., 0., 1.] {
                    c.spawn(part(
                        &peak,
                        &rose,
                        j * 0.55,
                        0.87,
                        0.,
                        0.37,
                        if j == 0. { 1.43 } else { 0.87 },
                        0.38,
                    ));
                }
            });
    }
    // Twin jet hydroplane, facing down the negative Z axis.
    commands
        .spawn((Actor::Boat, Transform::default(), Visibility::Inherited))
        .with_children(|c| {
            c.spawn(part(&stone, &ink, 0., -0.32, 0., 0.92, 0.09, 1.39));
            c.spawn(part(&stone, &white, 0., 0., -0.1, 0.68, 0.39, 1.66));
            c.spawn(part(&stone, &lit, 0., 0.23, -0.3, 0.45, 0.38, 0.96));
            c.spawn(part(&cube, &ink, 0., 0.16, 0.48, 0.8, 0.28, 0.38));
            c.spawn(part(&cube, &rose, 0., 0.14, 0.73, 0.5, 0.14, 0.22));
            for s in [-1., 1.] {
                let (m, b, mut t) = part(&cube, &rose, 0.67 * s, 0., 0.22, 0.47, 0.26, 1.46);
                t.rotation = Quat::from_rotation_y(0.32 * s);
                c.spawn((m, b, t));
                c.spawn(part(&cube, &ink, s * 0.73, 0., 0.86, 0.44, 0.36, 0.48));
                c.spawn(part(&cube, &foam, s * 0.73, 0., 1.12, 0.31, 0.18, 0.07));
                c.spawn(part(&cube, &white, s * 0.77, 0.32, 0.71, 0.09, 0.49, 0.46));
                c.spawn(part(&cube, &rose, s * 0.77, 0.59, 0.71, 0.105, 0.08, 0.5));
                for k in 0..8 {
                    let n = k as f32;
                    c.spawn(part(
                        &cube,
                        if k % 2 == 0 { &foam } else { &surf },
                        s * (0.74 + n * 0.058),
                        -0.26,
                        1.26 + n * 0.46,
                        0.24 + n * 0.045,
                        0.045,
                        0.41,
                    ));
                }
            }
        });
    for i in 0..22 {
        commands.spawn((
            part(
                &cube,
                if i % 2 == 0 { &yellow } else { &white },
                0.,
                0.,
                0.,
                1.,
                1.,
                1.,
            ),
            Actor::Spark(TAU * i as f32 / 22.),
        ));
    }
    for (label, node) in [
        (
            Label::Title,
            Node {
                top: percent(6),
                width: percent(100),
                ..default()
            },
        ),
        (
            Label::Score,
            Node {
                top: px(14),
                left: px(18),
                ..default()
            },
        ),
        (
            Label::Status,
            Node {
                top: px(14),
                right: px(18),
                ..default()
            },
        ),
        (
            Label::Hint,
            Node {
                bottom: percent(0),
                padding: UiRect::vertical(px(12)),
                width: percent(100),
                ..default()
            },
        ),
        (
            Label::Flash,
            Node {
                bottom: percent(9),
                margin: UiRect::bottom(px(18)),
                width: percent(100),
                ..default()
            },
        ),
    ] {
        commands.spawn((
            TextShadow {
                offset: if matches!(label, Label::Title) {
                    Vec2::new(1., 5.)
                } else {
                    Vec2::new(1., 2.)
                },
                color: rgb(0x261330),
            },
            BackgroundColor(if matches!(label, Label::Hint) {
                Color::srgba(0.055, 0.035, 0.17, 0.82)
            } else {
                Color::NONE
            }),
            label,
            Text::new(""),
            TextFont::from_font_size(px(20)).with_font(server.load("hud.ttf")),
            TextColor(Color::WHITE),
            TextLayout::justify(Justify::Center),
            Node {
                position_type: PositionType::Absolute,
                ..node
            },
        ));
    }
}
