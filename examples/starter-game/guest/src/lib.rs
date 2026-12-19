wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"),generate_all});
use druid::openui::{animation, audio, canvas, host};
use std::cell::{Cell, RefCell};
mod game;
mod layout;
mod render;
use game::{Game, Phase, PADDLE_Y, WIDTH};
struct App;
struct Frame {
    surface: u32,
    game: Game,
}
thread_local! {
    static FRAME:RefCell<Option<Frame>>=const {RefCell::new(None)};
    static KEYS:Cell<u8>=const {Cell::new(0)};
    static SOUND:Cell<Option<(u32,u32)>>=const {Cell::new(None)};
    static MUTED:Cell<bool>=const {Cell::new(true)};
    static AUDIO_BUSY:Cell<bool>=const {Cell::new(false)};
    static SAVE_AVAILABLE:Cell<bool>=const {Cell::new(true)};
}
fn checkpoint() {
    if !SAVE_AVAILABLE.get() {
        return;
    }
    let bytes = FRAME.with(|frame| frame.borrow().as_ref().map(|frame| frame.game.checkpoint()));
    if let Some(bytes) = bytes {
        if let Err(error) = wasi::keyvalue::store::open("default")
            .and_then(|bucket| bucket.set("checkpoint", &bytes))
        {
            SAVE_AVAILABLE.set(false);
            host::log(&format!(
                "Checkpoint unavailable: {error:?}. This session remains playable."
            ));
        }
    }
}
fn rect(x: f32, y: f32, width: f32, height: f32, color: &str) -> canvas::DrawCommand {
    canvas::DrawCommand::FillRect(canvas::PaintedRect {
        bounds: canvas::Rect {
            x,
            y,
            width,
            height,
        },
        color: color.into(),
    })
}
fn text(x: f32, y: f32, value: String, size: u32, color: &str) -> canvas::DrawCommand {
    canvas::DrawCommand::FillText(canvas::Text {
        value,
        at: canvas::Point { x, y },
        font: format!("{size}px monospace"),
        color: color.into(),
    })
}
impl Frame {
    fn layout(&self) -> Result<layout::Layout, String> {
        let m = canvas::get_metrics(self.surface)?;
        Ok(layout::Layout::new(m.css_width, m.css_height, 4, 45., 490.))
    }
    fn draw(&self) -> Result<(), String> {
        let g = &self.game;
        let l = self.layout()?;
        let mut commands = vec![
            rect(0., 0., l.width, l.height, "#080e17"),
            text(16., 34., "BREAKOUT".into(), 18, "#80edcf"),
            text(
                16.,
                68.,
                format!("SCORE {:04}    LIVES {}", g.score, g.lives),
                14,
                "#d5f6e7",
            ),
            rect(
                l.field.x,
                l.field.y,
                l.field.width,
                l.field.height,
                "#111c2c",
            ),
        ];
        let (px, py) = l.point(g.paddle, PADDLE_Y);
        commands.push(rect(
            px - l.field.width * 70. / WIDTH,
            py,
            l.field.width * 140. / WIDTH,
            12.,
            "#80edcf",
        ));
        let (bx, by) = l.point(g.x, g.y);
        let ball = (l.field.width / 90.).clamp(5., 9.);
        commands.push(rect(bx - ball, by - ball, ball * 2., ball * 2., "#ffffff"));
        for (i, alive) in g.bricks.iter().enumerate() {
            if *alive {
                let (x, y) = game::brick_position(i);
                let (x, y) = l.point(x, y);
                commands.push(rect(
                    x,
                    y,
                    80. / WIDTH * l.field.width,
                    (22. / 445. * l.field.height).max(8.),
                    ["#c6adff", "#ffa5bd", "#ffc781", "#80edcf", "#77bbff"][i / 10],
                ));
            }
        }
        for (bounds, label) in l.buttons.iter().zip([
            "START",
            "PAUSE",
            "RESTART",
            if MUTED.get() { "SOUND OFF" } else { "SOUND ON" },
        ]) {
            commands.push(rect(
                bounds.x,
                bounds.y,
                bounds.width,
                bounds.height,
                "#1b3042",
            ));
            commands.push(text(
                bounds.x + 10.,
                bounds.y + 29.,
                label.into(),
                12,
                "#d5f6e7",
            ));
        }
        if g.phase != Phase::Playing {
            let cy = l.field.y + l.field.height * 0.58;
            commands.push(rect(16., cy - 45., l.width - 32., 100., "#080e17ee"));
            commands.push(text(
                30.,
                cy - 6.,
                match g.phase {
                    Phase::Ready => "TAP OR SPACE",
                    Phase::Paused => "PAUSED",
                    Phase::Won => "YOU WIN!",
                    Phase::Lost => "GAME OVER",
                    _ => "",
                }
                .into(),
                22,
                "#ffffff",
            ));
            commands.push(text(
                30.,
                cy + 25.,
                if g.phase == Phase::Paused {
                    "TAP START TO RESUME"
                } else {
                    "DRAG TO MOVE THE PADDLE"
                }
                .into(),
                12,
                "#a2c4bb",
            ));
        }
        render::draw(self.surface, l.width, l.height, &commands)
    }
}
async fn toggle_sound() -> Result<(), String> {
    if AUDIO_BUSY.replace(true) {
        return Ok(());
    }
    let result = async {
        let (context, buffer) = if let Some(sound) = SOUND.get() {
            sound
        } else {
            let context = audio::open(Some(48000.))?;
            let buffer = audio::create_buffer(context, 1, 4800, 48000.)?;
            let pcm: Vec<_> = (0..4800)
                .map(|i| {
                    let t = i as f32 / 48000.;
                    (t * 660. * std::f32::consts::TAU).sin() * (1. - t * 10.) * 0.2
                })
                .collect();
            audio::write_channel(buffer, 0, &pcm, 0)?;
            SOUND.set(Some((context, buffer)));
            (context, buffer)
        };
        if MUTED.get() {
            audio::resume(context).await?;
            audio::play(context, buffer, 0., 0.2, false)?;
        } else {
            audio::suspend(context).await?;
        }
        MUTED.set(!MUTED.get());
        Ok::<_, String>(())
    }
    .await;
    AUDIO_BUSY.set(false);
    result
}
async fn control(code: &str) -> Result<(), String> {
    if code == "KeyM" {
        return toggle_sound().await;
    }
    FRAME.with(|f| {
        if let Some(frame) = f.borrow_mut().as_mut() {
            match code {
                "Space" => frame.game.launch(),
                "KeyP" => {
                    KEYS.set(0);
                    frame.game.pause();
                }
                "KeyR" => {
                    KEYS.set(0);
                    frame.game = Game::new();
                }
                _ => (),
            }
        }
    });
    checkpoint();
    Ok(())
}
async fn run() -> Result<(), String> {
    let mut last = animation::next_frame().await?;
    let mut accumulator = 0.;
    let mut saved = last;
    loop {
        let now = animation::next_frame().await?;
        accumulator += ((now - last) / 1000.).clamp(0., 0.1) as f32;
        last = now;
        let hit = FRAME.with(|f| {
            let mut state = f.borrow_mut();
            let frame = state.as_mut().unwrap();
            let mut hit = false;
            while accumulator >= 1. / 120. {
                hit |= frame.game.step(
                    1. / 120.,
                    f32::from(KEYS.get() & 12 != 0) - f32::from(KEYS.get() & 3 != 0),
                );
                accumulator -= 1. / 120.;
            }
            frame.draw()?;
            Ok::<_, String>(hit)
        })?;
        if hit && !MUTED.get() {
            if let Some((context, buffer)) = SOUND.get() {
                audio::play(context, buffer, 0., 0.15, false)?;
            }
        }
        if now - saved >= 1000. {
            saved = now;
            checkpoint();
        }
    }
}
impl exports::druid::openui::canvas_client::Guest for App {
    async fn init(surface: u32) {
        let game = wasi::keyvalue::store::open("default")
            .ok()
            .and_then(|bucket| bucket.get("checkpoint").ok().flatten())
            .and_then(|bytes| Game::restore(&bytes))
            .unwrap_or_else(Game::new);
        FRAME.with(|f| f.replace(Some(Frame { surface, game })));
        wit_bindgen::spawn_local(async {
            if let Err(e) = run().await {
                host::log(&e);
            }
        });
    }
}
impl exports::druid::openui::viewport_client::Guest for App {
    async fn resize(_: exports::druid::openui::viewport_client::Metrics) {
        FRAME.with(|f| {
            if let Some(frame) = f.borrow().as_ref() {
                let _ = frame.draw();
            }
        });
    }
}
impl exports::druid::openui::game_session::Guest for App {
    async fn suspend(_: exports::druid::openui::game_session::SuspendReason) {
        KEYS.set(0);
        checkpoint();
    }
}
impl exports::druid::openui::keyboard::Guest for App {
    async fn handle_event(event: exports::druid::openui::keyboard::KeyEvent) {
        use exports::druid::openui::keyboard::EventKind;
        if event.kind == EventKind::Blur {
            KEYS.set(0);
            FRAME.with(|f| {
                if let Some(frame) = f.borrow_mut().as_mut() {
                    if frame.game.phase == Phase::Playing {
                        frame.game.pause();
                    }
                }
            });
            return;
        }
        if event.control || event.alt || event.meta {
            return;
        }
        let bit = match event.code.as_str() {
            "ArrowLeft" => 1,
            "KeyA" => 2,
            "ArrowRight" => 4,
            "KeyD" => 8,
            _ => 0,
        };
        KEYS.set(if event.kind == EventKind::Up {
            KEYS.get() & !bit
        } else {
            KEYS.get() | bit
        });
        if event.kind == EventKind::Down && !event.repeat {
            if let Err(e) = control(&event.code).await {
                host::log(&e);
            }
        }
    }
}
impl exports::druid::openui::pointer::Guest for App {
    async fn handle_event(event: exports::druid::openui::pointer::PointerEvent) {
        use exports::druid::openui::pointer::EventKind;
        if matches!(event.kind, EventKind::Cancel | EventKind::Blur) {
            KEYS.set(0);
            return;
        }
        if matches!(event.kind, EventKind::Down | EventKind::Move) {
            let metrics = FRAME
                .with(|f| f.borrow().as_ref().map(|f| canvas::get_metrics(f.surface)))
                .transpose();
            if let Ok(Some(m)) = metrics {
                let l = layout::Layout::new(m.css_width, m.css_height, 4, 45., 490.);
                if let Some(button) = l.hit(event.x, event.y) {
                    if event.kind == EventKind::Down {
                        if let Err(e) = control(["Space", "KeyP", "KeyR", "KeyM"][button]).await {
                            host::log(&e);
                        }
                    }
                    return;
                }
                let (x, _) = l.world(event.x, event.y);
                FRAME.with(|f| {
                    if let Some(frame) = f.borrow_mut().as_mut() {
                        frame.game.move_to(x);
                        if event.kind == EventKind::Down {
                            frame.game.launch();
                        }
                    }
                });
            }
        }
    }
}
export!(App);
