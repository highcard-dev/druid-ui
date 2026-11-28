use crate::druid::openui::{animation, audio, canvas, host, video, webgl, webgpu};
use std::{
    cell::{Cell, RefCell},
    f32::consts::TAU,
};

fn point(x: f32, y: f32) -> canvas::Point {
    canvas::Point { x, y }
}
fn fill(color: &str, width: f32, height: f32) -> canvas::DrawCommand {
    canvas::DrawCommand::FillRect(canvas::PaintedRect {
        bounds: canvas::Rect {
            x: 0.,
            y: 0.,
            width,
            height,
        },
        color: color.into(),
    })
}
fn path(
    commands: &mut Vec<canvas::DrawCommand>,
    points: impl Iterator<Item = (f32, f32)>,
    color: &str,
) {
    commands.push(canvas::DrawCommand::BeginPath);
    for (i, (x, y)) in points.enumerate() {
        commands.push(if i == 0 {
            canvas::DrawCommand::MoveTo(point(x, y))
        } else {
            canvas::DrawCommand::LineTo(point(x, y))
        });
    }
    commands.push(canvas::DrawCommand::Stroke(color.into()));
}

struct Gl {
    context: u32,
    surface: u32,
    program: u32,
    buffer: u32,
}
impl Gl {
    fn new(surface: u32) -> Result<Self, String> {
        let context = webgl::open(surface)?;
        let program =
            webgl::create_program(context, include_str!("orb.vert"), include_str!("orb.frag"))?;
        let buffer = webgl::create_buffer(context, &[-1., -1., 3., -1., -1., 3.], false)?;
        Ok(Self {
            context,
            surface,
            program,
            buffer,
        })
    }
    fn draw(&self, time: f32) -> Result<(), String> {
        webgl::draw(
            self.context,
            self.program,
            &[webgl::Attribute {
                buffer: self.buffer,
                location: 0,
                components: 2,
                stride: 0,
                offset: 0,
            }],
            &[
                webgl::Uniform {
                    name: "time".into(),
                    values: vec![time],
                },
                webgl::Uniform {
                    name: "resolution".into(),
                    values: {
                        let m = canvas::get_metrics(self.surface)?;
                        vec![m.backing_width as f32, m.backing_height as f32]
                    },
                },
            ],
            4,
            0,
            3,
            None,
        )
    }
}
struct Gpu {
    device: u32,
    surface: u32,
    uniform: u32,
    compute: u32,
    render: u32,
    compute_group: u32,
    render_group: u32,
}
impl Gpu {
    async fn new(surface: u32) -> Result<Self, String> {
        let device = webgpu::request_device(None).await?;
        let info = webgpu::get_device_info(device)?;
        let stars = webgpu::create_buffer(device, 16384 * 16, 128)?;
        let uniform = webgpu::create_buffer(device, 16, 64 | 8)?;
        let compute_layout = webgpu::create_bind_group_layout(
            device,
            &[
                gpu_buffer_layout(0, 4, webgpu::BufferBindingType::Storage, 16384 * 16),
                gpu_buffer_layout(1, 4, webgpu::BufferBindingType::Uniform, 16),
            ],
        )?;
        let render_layout = webgpu::create_bind_group_layout(
            device,
            &[
                gpu_buffer_layout(0, 1, webgpu::BufferBindingType::ReadOnlyStorage, 16384 * 16),
                gpu_buffer_layout(1, 1, webgpu::BufferBindingType::Uniform, 16),
            ],
        )?;
        let compute_shader =
            webgpu::create_shader(device, include_str!("galaxy.wgsl").into()).await?;
        let render_shader =
            webgpu::create_shader(device, include_str!("stars.wgsl").into()).await?;
        let compute = webgpu::create_compute_pipeline(
            device,
            webgpu::ComputePipelineDescriptor {
                stage: webgpu::ShaderStage {
                    shader: compute_shader,
                    entry: "evolve".into(),
                },
                layouts: vec![compute_layout],
            },
        )
        .await?;
        let render = webgpu::create_render_pipeline(
            device,
            gpu_render_descriptor(
                render_shader,
                "vertex",
                "fragment",
                info.preferred_format,
                vec![render_layout],
            ),
        )
        .await?;
        let bindings = [
            gpu_buffer_binding(0, stars, 16384 * 16),
            gpu_buffer_binding(1, uniform, 16),
        ];
        let compute_group = webgpu::create_bind_group(compute_layout, &bindings)?;
        let render_group = webgpu::create_bind_group(render_layout, &bindings)?;
        let metrics = canvas::get_metrics(surface)?;
        webgpu::configure_surface(
            device,
            surface,
            webgpu::SurfaceConfiguration {
                format: info.preferred_format,
                alpha: webgpu::AlphaMode::Opaque,
                width: metrics.backing_width,
                height: metrics.backing_height,
            },
        )?;
        Ok(Self {
            device,
            surface,
            uniform,
            compute,
            render,
            compute_group,
            render_group,
        })
    }
    fn draw(&self, time: f32) -> Result<(), String> {
        let mut bytes = [0u8; 16];
        let metrics = canvas::get_metrics(self.surface)?;
        for (i, v) in [
            time,
            metrics.backing_width as f32,
            metrics.backing_height as f32,
            16384.,
        ]
        .iter()
        .enumerate()
        {
            bytes[i * 4..i * 4 + 4].copy_from_slice(&v.to_le_bytes());
        }
        webgpu::write_buffer(self.uniform, 0, &bytes)?;
        let frame = webgpu::begin_frame(self.device)?;
        let result = (|| {
            webgpu::encode_compute_pass(
                frame,
                webgpu::ComputePassDescriptor { timestamps: None },
                &[
                    webgpu::ComputeCommand::Pipeline(self.compute),
                    webgpu::ComputeCommand::Group(webgpu::GroupCommand {
                        index: 0,
                        group: self.compute_group,
                        dynamic_offsets: vec![],
                    }),
                    webgpu::ComputeCommand::Dispatch(webgpu::DispatchCommand {
                        x: 256,
                        y: 1,
                        z: 1,
                    }),
                ],
            )?;
            webgpu::encode_render_pass(
                frame,
                &gpu_surface_pass(self.surface),
                &[
                    webgpu::RenderCommand::Pipeline(self.render),
                    webgpu::RenderCommand::Group(webgpu::GroupCommand {
                        index: 0,
                        group: self.render_group,
                        dynamic_offsets: vec![],
                    }),
                    webgpu::RenderCommand::Draw(webgpu::DrawCommand {
                        vertices: 6,
                        instances: 16384,
                        first_vertex: 0,
                        first_instance: 0,
                    }),
                ],
            )?;
            webgpu::submit_frame(frame)
        })();
        if result.is_err() {
            let _ = webgpu::destroy(frame);
        }
        result
    }
}

pub fn gpu_buffer_layout(
    binding: u32,
    visibility: u32,
    kind: webgpu::BufferBindingType,
    size: u32,
) -> webgpu::LayoutEntry {
    webgpu::LayoutEntry {
        binding,
        visibility,
        layout: webgpu::BindingLayout::Buffer(webgpu::BufferLayout {
            kind,
            dynamic: false,
            min_binding_size: size,
        }),
    }
}
pub fn gpu_buffer_binding(binding: u32, buffer: u32, size: u32) -> webgpu::Binding {
    webgpu::Binding {
        binding,
        resource: webgpu::BindingResource::Buffer(webgpu::BufferBinding {
            buffer,
            offset: 0,
            size: Some(size),
        }),
    }
}
pub fn gpu_render_descriptor(
    shader: u32,
    vertex: &str,
    fragment: &str,
    format: webgpu::TextureFormat,
    layouts: Vec<u32>,
) -> webgpu::RenderPipelineDescriptor {
    webgpu::RenderPipelineDescriptor {
        vertex: webgpu::ShaderStage {
            shader,
            entry: vertex.into(),
        },
        fragment: Some(webgpu::ShaderStage {
            shader,
            entry: fragment.into(),
        }),
        layouts,
        vertex_buffers: vec![],
        primitive: webgpu::PrimitiveState {
            topology: webgpu::PrimitiveTopology::TriangleList,
            front: webgpu::FrontFace::Ccw,
            cull: webgpu::CullMode::None,
            strip_index_format: None,
        },
        depth: None,
        colors: vec![webgpu::ColorTarget {
            format,
            blend: None,
            write_mask: 15,
        }],
        sample_count: 1,
        alpha_to_coverage: false,
    }
}
pub fn gpu_surface_pass(surface: u32) -> webgpu::RenderPassDescriptor {
    webgpu::RenderPassDescriptor {
        colors: vec![webgpu::ColorAttachment {
            target: webgpu::AttachmentTarget::Surface(surface),
            resolve: None,
            load: webgpu::LoadOp::Clear,
            store: webgpu::StoreOp::Store,
            clear: webgpu::Color {
                r: 0.048,
                g: 0.079,
                b: 0.059,
                a: 1.,
            },
        }],
        depth: None,
        timestamps: None,
    }
}

pub struct Clip {
    decoder: u32,
    frames: Vec<&'static [u8]>,
    cursor: usize,
    last: f32,
    timestamp: f64,
}
impl Clip {
    async fn new(surface: u32) -> Result<Self, String> {
        let bytes = include_bytes!("../../fixtures/aurora.ivf");
        let mut frames = Vec::new();
        let mut offset = 32;
        while offset + 12 <= bytes.len() {
            let length = u32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap()) as usize;
            let end = offset + 12 + length;
            if end > bytes.len() {
                return Err("Incomplete bundled video frame".into());
            }
            frames.push(&bytes[offset + 12..end]);
            offset = end;
        }
        if frames.is_empty() {
            return Err("Bundled video contains no frames".into());
        }
        let decoder = video::create_decoder(surface, "vp8".into(), 480, 270, vec![]).await?;
        Ok(Self {
            decoder,
            frames,
            cursor: 0,
            last: -1.,
            timestamp: 0.,
        })
    }
    fn draw(&mut self, time: f32) -> Result<(), String> {
        let frame_tick = (time * 24.).floor();
        if frame_tick == self.last || video::queue_size(self.decoder)? > 2 {
            return Ok(());
        }
        let key = self.frames[self.cursor][0] & 1 == 0;
        video::decode(
            self.decoder,
            key,
            self.timestamp,
            Some(1_000_000. / 24.),
            self.frames[self.cursor],
        )?;
        self.timestamp += 1_000_000. / 24.;
        self.cursor = (self.cursor + 1) % self.frames.len();
        self.last = frame_tick;
        Ok(())
    }
}
struct Sound {
    context: u32,
    buffer: u32,
    voice: u32,
    start: f64,
}
fn sample(t: f32) -> f32 {
    [220., 275., 330., 440.]
        .iter()
        .map(|f| (t * f * TAU).sin())
        .sum::<f32>()
        * 0.11
}
impl Sound {
    async fn new() -> Result<Self, String> {
        let context = audio::open(Some(48000.))?;
        if let Err(error) = audio::resume(context).await {
            audio::close(context)?;
            return Err(error);
        }
        let buffer = audio::create_buffer(context, 1, 96000, 48000.)?;
        let pcm: Vec<_> = (0..96000).map(|i| sample(i as f32 / 48000.)).collect();
        audio::write_channel(buffer, 0, &pcm, 0)?;
        let start = audio::time(context)? + 0.02;
        let voice = audio::play(context, buffer, start, 0.12, true)?;
        Ok(Self {
            context,
            buffer,
            voice,
            start,
        })
    }
    fn close(self) -> Result<(), String> {
        audio::stop(self.voice)?;
        audio::close(self.buffer)?;
        audio::close(self.context)
    }
}
struct Scene {
    surface: u32,
    kind: String,
    gl: Option<Gl>,
    gpu: Option<Gpu>,
    clip: Option<Clip>,
    error: Option<String>,
}
thread_local! {
    static SCENE:RefCell<Option<Scene>>=const {RefCell::new(None)};
    static PAUSED:Cell<bool>=const {Cell::new(false)};
    static PLAYER:Cell<Option<u32>>=const {Cell::new(None)};
    static SOUND:RefCell<Option<Sound>>=const {RefCell::new(None)};
    static AUDIO_BUSY:Cell<bool>=const {Cell::new(false)};
    static POINTER:Cell<[f32;3]>=const {Cell::new([320.,200.,1.])};
    static PRESSED:Cell<bool>=const {Cell::new(false)};
}
pub fn pointer(event: crate::exports::druid::openui::pointer::PointerEvent) {
    use crate::exports::druid::openui::pointer::EventKind;
    let mut value = POINTER.get();
    match event.kind {
        EventKind::Move | EventKind::Down | EventKind::Enter => {
            value[0] = (event.x * 640. / event.width.max(1.)).clamp(0., 640.);
            value[1] = (event.y * 400. / event.height.max(1.)).clamp(0., 400.);
            PRESSED.set(event.buttons & 1 != 0);
        }
        EventKind::Wheel if !event.control && !event.meta => {
            value[2] = (value[2] - event.wheel_y * 0.001).clamp(0.4, 1.5)
        }
        EventKind::Up | EventKind::Cancel | EventKind::Blur => PRESSED.set(false),
        _ => (),
    }
    POINTER.set(value);
}
pub async fn init(surface: u32, kind: &str) -> Result<(), String> {
    let mut scene = Scene {
        surface,
        kind: kind.into(),
        gl: None,
        gpu: None,
        clip: None,
        error: None,
    };
    let result = match kind {
        "gl" => Gl::new(surface).map(|gl| scene.gl = Some(gl)),
        "gpu" => Gpu::new(surface).await.map(|gpu| scene.gpu = Some(gpu)),
        "decoded" => Clip::new(surface).await.map(|clip| scene.clip = Some(clip)),
        "video" => match video::open("player", "./media/aurora.webm", true, true) {
            Ok(id) => {
                PLAYER.set(Some(id));
                video::play(id).await
            }
            Err(e) => Err(e),
        },
        _ => Ok(()),
    };
    if let Err(error) = result {
        host::log(&error);
        scene.error = Some(error);
    }
    SCENE.with(|s| s.replace(Some(scene)));
    wit_bindgen::spawn_local(async {
        if let Err(e) = start().await {
            host::log(&e);
        }
    });
    Ok(())
}
pub fn resize(_: canvas::Metrics) -> Result<(), String> {
    SCENE.with(|s| {
        if let Some(gpu) = s.borrow().as_ref().and_then(|s| s.gpu.as_ref()) {
            let m = canvas::get_metrics(gpu.surface)?;
            let info = webgpu::get_device_info(gpu.device)?;
            webgpu::configure_surface(
                gpu.device,
                gpu.surface,
                webgpu::SurfaceConfiguration {
                    format: info.preferred_format,
                    alpha: webgpu::AlphaMode::Opaque,
                    width: m.backing_width,
                    height: m.backing_height,
                },
            )?;
        }
        Ok(())
    })
}
fn orbit(surface: u32, time: f32) -> Result<(), String> {
    let [cx, cy, scale] = POINTER.get();
    let mut commands = vec![
        fill("#111d17", 640., 400.),
        canvas::DrawCommand::LineWidth(0.75),
    ];
    for ring in 0..5 {
        path(
            &mut commands,
            (0..=160).map(|i| {
                let a = i as f32 / 160. * TAU;
                let r = (65. + ring as f32 * 22. + (a * 5. + time * 0.35).sin() * 12.) * scale;
                (cx + a.cos() * r, cy + a.sin() * r * 0.83)
            }),
            ["#355a46", "#416c4d", "#4e7a54", "#62875d", "#7f9e6a"][ring],
        );
    }
    crate::render::draw(surface, 640., 400., &commands)?;
    let particles: Vec<_> = (0..1000)
        .flat_map(|i| {
            let seed = i as f32 * 2.399963;
            let radius = (i as f32 / 1000.).sqrt() * 155. * scale;
            let a = seed + time * 0.08 + (radius * 0.03 + time * 0.12).sin() * 0.25;
            let size = if i % 9 == 0 { 2.2 } else { 1.1 };
            [
                cx + a.cos() * radius,
                cy + a.sin() * radius * 0.83,
                size,
                size,
            ]
        })
        .collect();
    crate::render::rectangles(
        surface,
        640.,
        400.,
        &particles,
        if PRESSED.get() { "#f3bd7d" } else { "#c3e0a7" },
    )
}
fn waveform(surface: u32, time: f32, playing: bool) -> Result<(), String> {
    let mut commands = vec![
        fill("#211e17", 640., 400.),
        canvas::DrawCommand::LineWidth(1.),
    ];
    for y in [100., 200., 300.] {
        path(&mut commands, [(40., y), (600., y)].into_iter(), "#353024");
    }
    for row in 0..3 {
        path(
            &mut commands,
            (0..=400).map(|i| {
                let x = 40. + i as f32 / 400. * 560.;
                let y = 200. + sample(time + i as f32 / 400. * 0.025 + row as f32 * 0.0003) * 130.;
                (x, y)
            }),
            ["#695239", "#b48d5d", "#f0c58a"][row],
        );
    }
    commands.push(canvas::DrawCommand::FillText(canvas::Text {
        value: if playing {
            "220 + 275 + 330 + 440 Hz".into()
        } else {
            "SOUND OFF · CLICK OR PRESS M".into()
        },
        at: point(40., 355.),
        font: "11px monospace".into(),
        color: "#a38b67".into(),
    }));
    crate::render::draw(surface, 640., 400., &commands)
}
fn clock(surface: u32, time: f32) -> Result<(), String> {
    let mut commands = vec![
        fill("#121d17", 640., 400.),
        canvas::DrawCommand::LineWidth(1.),
    ];
    for i in 0..120 {
        let a = i as f32 / 120. * TAU - TAU / 4.;
        let end = if i % 10 == 0 { 147. } else { 143. };
        path(
            &mut commands,
            [
                (320. + a.cos() * 134., 200. + a.sin() * 134.),
                (320. + a.cos() * end, 200. + a.sin() * end),
            ]
            .into_iter(),
            if i % 10 == 0 { "#72906a" } else { "#314b37" },
        );
    }
    let a = time * 0.7 - TAU / 4.;
    path(
        &mut commands,
        [(320., 200.), (320. + a.cos() * 107., 200. + a.sin() * 107.)].into_iter(),
        "#bad79e",
    );
    commands.push(canvas::DrawCommand::FillText(canvas::Text {
        value: format!(
            "{:02}:{:02}.{:01}",
            (time as u32 / 60) % 60,
            time as u32 % 60,
            (time.fract() * 10.) as u32
        ),
        at: point(247., 265.),
        font: "24px monospace".into(),
        color: "#d0e1bf".into(),
    }));
    crate::render::draw(surface, 640., 400., &commands)
}
pub async fn start() -> Result<(), String> {
    let mut last = animation::next_frame().await?;
    let mut time = 0f32;
    loop {
        let now = animation::next_frame().await?;
        if !PAUSED.get() {
            time += ((now - last) / 1000.).clamp(0., 0.1) as f32;
            SCENE.with(|state| {
                let mut state = state.borrow_mut();
                let s = state.as_mut().unwrap();
                if let Some(e) = &s.error {
                    let _ = crate::render::draw(
                        s.surface,
                        640.,
                        400.,
                        &[
                            fill("#111d17", 640., 400.),
                            canvas::DrawCommand::FillText(canvas::Text {
                                value: e.clone(),
                                at: point(15., 200.),
                                font: "14px monospace".into(),
                                color: "#ffc781".into(),
                            }),
                        ],
                    );
                    return Ok(());
                }
                match s.kind.as_str() {
                    "orbit" => orbit(s.surface, time)?,
                    "audio" => waveform(s.surface, time, SOUND.with(|s| s.borrow().is_some()))?,
                    "clock" => clock(s.surface, time)?,
                    "gl" => {
                        if let Some(gl) = &s.gl {
                            gl.draw(time)?;
                        }
                    }
                    "gpu" => {
                        if let Some(gpu) = &s.gpu {
                            gpu.draw(time)?;
                        }
                    }
                    "decoded" => {
                        if let Some(clip) = &mut s.clip {
                            clip.draw(time)?;
                        }
                    }
                    "video" => {
                        if let Some(player) = PLAYER.get() {
                            video::draw_frame(player, s.surface)?;
                        }
                    }
                    _ => (),
                }
                Ok::<_, String>(())
            })?;
        }
        last = now;
    }
}
pub async fn toggle_motion() -> Result<(), String> {
    let paused = !PAUSED.get();
    PAUSED.set(paused);
    if let Some(id) = PLAYER.get() {
        if paused {
            video::pause(id)?;
        } else {
            video::play(id).await?;
        }
    }
    let context = SOUND.with(|s| s.borrow().as_ref().map(|s| s.context));
    if let Some(context) = context {
        if paused {
            audio::suspend(context).await?;
        } else {
            audio::resume(context).await?;
        }
    }
    Ok(())
}
pub async fn toggle_sound() -> Result<(), String> {
    if AUDIO_BUSY.replace(true) {
        return Ok(());
    }
    let result = async {
        let sound = SOUND.with(|s| s.borrow_mut().take());
        if let Some(sound) = sound {
            sound.close()?;
        } else {
            let sound = Sound::new().await?;
            if PAUSED.get() {
                audio::suspend(sound.context).await?;
            }
            SOUND.with(|s| s.replace(Some(sound)));
        }
        Ok(())
    }
    .await;
    AUDIO_BUSY.set(false);
    result
}
pub async fn key(event: crate::exports::druid::openui::keyboard::KeyEvent) -> Result<(), String> {
    use crate::exports::druid::openui::keyboard::EventKind;
    if event.kind != EventKind::Down || event.repeat || event.control || event.alt || event.meta {
        return Ok(());
    }
    match event.code.as_str() {
        "Space" => toggle_motion().await,
        "KeyM" => toggle_sound().await,
        _ => Ok(()),
    }
}
pub async fn input(
    event: crate::exports::druid::openui::pointer::PointerEvent,
) -> Result<(), String> {
    use crate::exports::druid::openui::pointer::EventKind;
    let kind = SCENE.with(|s| {
        s.borrow()
            .as_ref()
            .map(|s| s.kind.clone())
            .unwrap_or_default()
    });
    if kind == "orbit" {
        pointer(event);
    } else if event.kind == EventKind::Down {
        if kind == "audio" {
            toggle_sound().await?;
        } else {
            toggle_motion().await?;
        }
    }
    Ok(())
}
