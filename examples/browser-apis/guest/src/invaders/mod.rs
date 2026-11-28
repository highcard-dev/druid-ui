mod game;
#[path = "../../../../starter-game/guest/src/layout.rs"]
mod layout;
use crate::druid::openui::{animation, audio, canvas, host};
use crate::exports::druid::openui::keyboard::{EventKind, KeyEvent};
use game::{Effects, Game, Input, Phase, HEIGHT, PLAYER_Y, WIDTH};
use std::cell::{Cell, RefCell};

const COLORS: [&str; 7] = [
    "#3c5669", "#80edcf", "#c6adff", "#ffa5bd", "#ffc781", "#f4f6e9", "#578b79",
];
const ALIEN_A: [&str; 8] = [
    "00100000100",
    "00010001000",
    "00111111100",
    "01101110110",
    "11111111111",
    "10111111101",
    "10100000101",
    "00011011000",
];
const ALIEN_B: [&str; 8] = [
    "00100000100",
    "10010001001",
    "10111111101",
    "11101110111",
    "11111111111",
    "01111111110",
    "00100000100",
    "01000000010",
];
const SHIP: [&str; 7] = [
    "0000001000000",
    "0000011100000",
    "0000011100000",
    "0111111111110",
    "1111111111111",
    "1111111111111",
    "1111111111111",
];
struct Frame {
    surface: u32,
    game: Game,
    batches: [Vec<f32>; 7],
}
struct Sound {
    context: u32,
    buffers: [u32; 3],
}
thread_local! {
    static FRAME: RefCell<Option<Frame>> = const { RefCell::new(None) };
    static RUNNING: Cell<bool> = const { Cell::new(false) };
    static TOUCH:RefCell<std::collections::BTreeMap<u32,u8>>=const {RefCell::new(std::collections::BTreeMap::new())};
    static HELD: Cell<u8> = const { Cell::new(0) };
    static SOUND: RefCell<Option<Sound>> = const { RefCell::new(None) };
    static AUDIBLE: Cell<bool> = const { Cell::new(false) };
    static AUDIO_BUSY: Cell<bool> = const { Cell::new(false) };
}
pub fn report(error: String) {
    host::log(&error);
}
fn rect(out: &mut Vec<f32>, x: f32, y: f32, w: f32, h: f32) {
    out.extend_from_slice(&[x, y, w, h]);
}
fn sprite(out: &mut Vec<f32>, rows: &[&str], x: f32, y: f32, size: f32) {
    let left = x - rows[0].len() as f32 * size / 2.;
    for (row, line) in rows.iter().enumerate() {
        for (col, pixel) in line.bytes().enumerate() {
            if pixel == b'1' {
                rect(
                    out,
                    left + col as f32 * size,
                    y + row as f32 * size,
                    size,
                    size,
                );
            }
        }
    }
}
fn fill(color: &str, x: f32, y: f32, w: f32, h: f32) -> canvas::DrawCommand {
    canvas::DrawCommand::FillRect(canvas::PaintedRect {
        bounds: canvas::Rect {
            x,
            y,
            width: w,
            height: h,
        },
        color: color.into(),
    })
}
impl Frame {
    fn draw(&mut self) -> Result<(), String> {
        let g = &self.game;
        let m = canvas::get_metrics(self.surface)?;
        let l = layout::Layout::new(m.css_width, m.css_height, 6, 55., 605.);
        crate::render::draw(
            self.surface,
            l.width,
            l.height,
            &[
                fill("#08101b", 0., 0., l.width, l.height),
                fill(
                    "#0c1827",
                    l.field.x,
                    l.field.y,
                    l.field.width,
                    l.field.height,
                ),
            ],
        )?;
        for batch in &mut self.batches {
            batch.clear();
        }
        for i in 0..95 {
            let x = l.field.x + ((i * 211 + 83) % 960) as f32 / 960. * l.field.width;
            let y = l.field.y
                + ((((i * 97) % 640) as f32 + g.time * (4. + (i % 3) as f32 * 3.)) % HEIGHT)
                    / HEIGHT
                    * l.field.height;
            rect(&mut self.batches[0], x, y, 1., 2.);
        }
        let pixel = (l.field.width / WIDTH * 3.)
            .min(l.field.height / 550. * 5.)
            .clamp(1.5, 3.);
        for e in g.enemies.iter().filter(|e| e.alive) {
            let (x, y) = l.point(e.x, e.y - 12.);
            sprite(
                &mut self.batches[1 + e.row],
                if (g.time * 3.) as u32 % 2 == 0 {
                    &ALIEN_A
                } else {
                    &ALIEN_B
                },
                x,
                y,
                pixel,
            );
        }
        for block in g.blocks.iter().filter(|b| b.alive) {
            let (x, y) = l.point(block.x, block.y);
            rect(
                &mut self.batches[6],
                x,
                y,
                (5. / WIDTH * l.field.width).max(2.),
                (5. / 550. * l.field.height).max(2.),
            );
        }
        if g.phase != Phase::GameOver && (g.invulnerable <= 0. || (g.time * 12.) as u32 % 2 == 0) {
            let (x, y) = l.point(g.x, PLAYER_Y - 9.);
            sprite(&mut self.batches[1], &SHIP, x, y, pixel);
        }
        for b in &g.bullets {
            let (x, y) = l.point(b.x, b.y);
            rect(
                &mut self.batches[if b.enemy { 3 } else { 5 }],
                x - 1.5,
                y - 5.,
                3.,
                10.,
            );
        }
        for p in &g.particles {
            let (x, y) = l.point(p.x, p.y);
            rect(&mut self.batches[4], x, y, 3., 3.);
        }
        for (batch, color) in self.batches.iter().zip(COLORS) {
            if !batch.is_empty() {
                crate::render::rectangles(self.surface, l.width, l.height, batch, color)?;
            }
        }
        let text = |value: String, x, y, size| {
            canvas::DrawCommand::FillText(canvas::Text {
                value,
                at: canvas::Point { x, y },
                font: format!("600 {size}px monospace"),
                color: "#d5f6e7".into(),
            })
        };
        let mut hud = vec![
            text("INVADERS".into(), 16., 34., 18),
            text(
                format!("SCORE {:06}  BEST {:06}", g.score, g.best),
                16.,
                63.,
                12,
            ),
            text(format!("LIVES {}   WAVE {}", g.lives, g.wave), 16., 84., 12),
        ];
        for (i, (b, label)) in l
            .buttons
            .iter()
            .zip([
                "← LEFT",
                "RIGHT →",
                "FIRE",
                "PAUSE",
                "RESTART",
                if AUDIBLE.get() {
                    "SOUND ON"
                } else {
                    "SOUND OFF"
                },
            ])
            .enumerate()
        {
            let held = TOUCH.with(|t| {
                t.borrow()
                    .values()
                    .any(|bit| *bit == [2, 8, 16, 0, 0, 0][i] && i < 3)
            });
            hud.push(fill(
                if held { "#35655d" } else { "#1b3042" },
                b.x,
                b.y,
                b.width,
                b.height,
            ));
            hud.push(text(label.into(), b.x + 6., b.y + 29., 11));
        }
        let overlay = match g.phase {
            Phase::Ready => Some(("READY, PILOT?", "TAP THE ARENA OR FIRE")),
            Phase::Paused => Some(("TAKE A BREATHER.", "PRESS P TO RESUME")),
            Phase::GameOver => Some(("THEY GOT THROUGH.", "TAP FIRE TO TRY AGAIN")),
            Phase::Playing => None,
        };
        if let Some((title, hint)) = overlay {
            let cy = l.field.y + l.field.height * 0.55;
            hud.push(fill("#08101bf2", 16., cy - 55., l.width - 32., 110.));
            hud.push(text(title.into(), 28., cy - 8., 20));
            hud.push(text(hint.into(), 28., cy + 24., 12));
        }
        crate::render::draw(self.surface, l.width, l.height, &hud)
    }
}
pub fn init(surface: u32) -> Result<(), String> {
    let game = crate::wasi::keyvalue::store::open("default")
        .ok()
        .and_then(|bucket| bucket.get("checkpoint").ok().flatten())
        .and_then(|bytes| Game::restore(&bytes))
        .unwrap_or_else(Game::new);
    let mut frame = Frame {
        surface,
        game,
        batches: std::array::from_fn(|_| Vec::with_capacity(4096)),
    };
    frame.draw()?;
    FRAME.with(|f| f.replace(Some(frame)));
    wit_bindgen::spawn_local(async {
        if let Err(e) = start().await {
            report(e);
        }
    });
    Ok(())
}
fn input() -> Input {
    let held = HELD.get()
        | TOUCH.with(|touch| touch.borrow().values().fold(0, |bits, value| bits | value));
    Input {
        left: held & 3 != 0,
        right: held & 12 != 0,
        fire: held & 16 != 0,
    }
}
fn set_key(code: &str, pressed: bool) {
    let bit = match code {
        "KeyA" => 1,
        "ArrowLeft" => 2,
        "KeyD" => 4,
        "ArrowRight" => 8,
        "Space" => 16,
        _ => return,
    };
    HELD.set(if pressed {
        HELD.get() | bit
    } else {
        HELD.get() & !bit
    });
}
pub async fn key(event: KeyEvent) -> Result<(), String> {
    if event.kind == EventKind::Blur {
        HELD.set(0);
        TOUCH.with(|t| t.borrow_mut().clear());
        return Ok(());
    }
    if event.kind == EventKind::Up {
        set_key(&event.code, false);
        return Ok(());
    }
    if event.control || event.alt || event.meta {
        return Ok(());
    }
    set_key(&event.code, true);
    if event.repeat {
        return Ok(());
    }
    match event.code.as_str() {
        "Space" => control("play").await,
        "KeyP" => control("pause").await,
        "KeyR" => control("restart").await,
        "KeyM" => control("sound").await,
        _ => Ok(()),
    }
}
async fn start() -> Result<(), String> {
    if RUNNING.replace(true) {
        return Ok(());
    }
    let mut last = animation::next_frame().await?;
    let mut accumulator = 0.;
    let mut saved = last;
    loop {
        let now = animation::next_frame().await?;
        accumulator += ((now - last) / 1000.).clamp(0., 0.1) as f32;
        last = now;
        let effects = FRAME.with(|f| {
            let mut frames = f.borrow_mut();
            let frame = frames.as_mut().ok_or("Game is not initialized")?;
            let mut effects = Effects::default();
            while accumulator >= 1. / 120. {
                let fx = frame.game.step(1. / 120., input());
                accumulator -= 1. / 120.;
                effects.shot |= fx.shot;
                effects.hit |= fx.hit;
                effects.hurt |= fx.hurt;
            }
            frame.draw()?;
            Ok::<_, String>(effects)
        })?;
        if AUDIBLE.get() {
            SOUND.with(|s| {
                if let Some(sound) = s.borrow().as_ref() {
                    for (active, buffer) in [effects.shot, effects.hit, effects.hurt]
                        .into_iter()
                        .zip(sound.buffers)
                    {
                        if active {
                            audio::play(sound.context, buffer, 0., 0.12, false)?;
                        }
                    }
                }
                Ok::<_, String>(())
            })?;
        }
        if now - saved >= 1000. {
            saved = now;
            checkpoint();
        }
    }
}
pub fn checkpoint() {
    let bytes = FRAME.with(|frame| frame.borrow().as_ref().map(|frame| frame.game.checkpoint()));
    if let Some(bytes) = bytes {
        if let Err(error) = crate::wasi::keyvalue::store::open("default")
            .and_then(|bucket| bucket.set("checkpoint", &bytes))
        {
            report(format!("Checkpoint unavailable: {error:?}"));
        }
    }
}
impl Sound {
    fn new() -> Result<Self, String> {
        let context = audio::open(Some(48000.))?;
        let mut buffers = [0; 3];
        for (i, (duration, from, to)) in [(0.09, 900., 190.), (0.17, 230., 60.), (0.35, 130., 28.)]
            .into_iter()
            .enumerate()
        {
            let count = (48000. * duration) as u32;
            let buffer = audio::create_buffer(context, 1, count, 48000.)?;
            let samples: Vec<f32> = (0..count)
                .map(|sample| {
                    let t = sample as f32 / 48000.;
                    let progress = t / duration;
                    let phase =
                        std::f32::consts::TAU * (from * t + (to - from) * t * t / (2. * duration));
                    (if phase.sin() > 0. { 0.5 } else { -0.5 }) * (1. - progress).powi(2)
                })
                .collect();
            audio::write_channel(buffer, 0, &samples, 0)?;
            buffers[i] = buffer;
        }
        Ok(Self { context, buffers })
    }
}
async fn sound() -> Result<(), String> {
    if AUDIO_BUSY.replace(true) {
        return Ok(());
    }
    let result = async {
        let context = SOUND.with(|s| {
            let mut sound = s.borrow_mut();
            if sound.is_none() {
                *sound = Some(Sound::new()?);
            }
            Ok::<_, String>(sound.as_ref().unwrap().context)
        })?;
        if AUDIBLE.get() {
            audio::suspend(context).await?;
        } else {
            audio::resume(context).await?;
        }
        AUDIBLE.set(!AUDIBLE.get());
        Ok(())
    }
    .await;
    AUDIO_BUSY.set(false);
    result
}
async fn control(action: &str) -> Result<(), String> {
    if action == "sound" {
        return sound().await;
    }
    FRAME.with(|f| {
        if let Some(frame) = f.borrow_mut().as_mut() {
            match action {
                "play" => frame.game.play(),
                "restart" => {
                    HELD.set(0);
                    frame.game.restart();
                }
                "pause" => {
                    HELD.set(0);
                    frame.game.pause();
                }
                _ => (),
            }
        }
    });
    Ok(())
}

pub fn resize(_: canvas::Metrics) -> Result<(), String> {
    FRAME.with(|f| {
        if let Some(frame) = f.borrow_mut().as_mut() {
            frame.draw()
        } else {
            Ok(())
        }
    })
}
pub async fn pointer(
    event: crate::exports::druid::openui::pointer::PointerEvent,
) -> Result<(), String> {
    use crate::exports::druid::openui::pointer::EventKind;
    if matches!(event.kind, EventKind::Up | EventKind::Cancel) {
        TOUCH.with(|t| t.borrow_mut().remove(&event.pointer_id));
        return Ok(());
    }
    if event.kind == EventKind::Blur {
        TOUCH.with(|t| t.borrow_mut().clear());
        HELD.set(0);
        return Ok(());
    }
    if !matches!(event.kind, EventKind::Down | EventKind::Move) {
        return Ok(());
    }
    let l = layout::Layout::new(event.width, event.height, 6, 55., 605.);
    let button = l.hit(event.x, event.y);
    if event.kind == EventKind::Move {
        TOUCH.with(|t| {
            let mut t = t.borrow_mut();
            if t.contains_key(&event.pointer_id) {
                if let Some(bit) = button.filter(|i| *i < 3).map(|i| [2, 8, 16][i]) {
                    t.insert(event.pointer_id, bit);
                } else {
                    t.remove(&event.pointer_id);
                }
            }
        });
    } else if let Some(i) = button {
        if i < 3 {
            TOUCH.with(|t| t.borrow_mut().insert(event.pointer_id, [2, 8, 16][i]));
            if i == 2 {
                control("play").await?;
            }
        } else {
            control(["pause", "restart", "sound"][i - 3]).await?;
        }
    } else if l.field.contains(event.x, event.y) {
        control("play").await?;
    }
    Ok(())
}
