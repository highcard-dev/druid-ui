//! Example glue shared by four independent guests; no SDK implementation lives here.
use crate::druid::openui::{animation, canvas, fullscreen, gamepad, host, pointer_lock};
use crate::wasi::{
    clocks::{monotonic_clock as clock, wall_clock},
    io::poll::Pollable,
    keyvalue::store,
    random::random,
};
use std::cell::{Cell, RefCell};
#[path = "../starter-game/guest/src/layout.rs"]
mod layout;
#[path = "../starter-game/guest/src/render.rs"]
mod render;
#[path = "simulation.rs"]
mod simulation;
use simulation::Arena;

struct Frame {
    surface: u32,
    mask: u16,
    moves: u32,
    cursor: usize,
    dark: bool,
    arena: Arena,
    seed: u32,
    seeded: bool,
    token: u64,
    target: (f32, f32),
    born: u64,
    best: u64,
    hits: u32,
    paused: bool,
    message: String,
}
thread_local! {
    static FRAME: RefCell<Option<Frame>> = const { RefCell::new(None) };
    static TIMER: RefCell<Option<Pollable>> = const { RefCell::new(None) };
    static KEYS: Cell<u16> = const { Cell::new(0) };
    static LOOK: Cell<(f32,f32)> = const { Cell::new((0., 0.)) };
    static AIM: Cell<(f32,f32)> = const { Cell::new((480., 120.)) };
    static TOUCH: Cell<Option<(f32,f32)>> = const { Cell::new(None) };
    static ACTIVE: Cell<bool> = const { Cell::new(true) };
}
fn with_frame<T>(f: impl FnOnce(&mut Frame) -> T) -> T {
    FRAME.with(|frame| f(frame.borrow_mut().as_mut().unwrap()))
}
fn message(value: impl Into<String>) {
    with_frame(|frame| frame.message = value.into());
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
fn text(x: f32, y: f32, value: impl Into<String>, size: u32, color: &str) -> canvas::DrawCommand {
    canvas::DrawCommand::FillText(canvas::Text {
        value: value.into(),
        at: canvas::Point { x, y },
        font: format!("{size}px monospace"),
        color: color.into(),
    })
}
fn diamond(x: f32, y: f32, size: f32, color: &str, commands: &mut Vec<canvas::DrawCommand>) {
    commands.extend([
        canvas::DrawCommand::BeginPath,
        canvas::DrawCommand::MoveTo(canvas::Point { x, y: y - size }),
        canvas::DrawCommand::LineTo(canvas::Point { x: x + size, y }),
        canvas::DrawCommand::LineTo(canvas::Point { x, y: y + size }),
        canvas::DrawCommand::LineTo(canvas::Point { x: x - size, y }),
        canvas::DrawCommand::ClosePath,
        canvas::DrawCommand::Fill(color.into()),
    ]);
}
fn save() -> bool {
    if !matches!(crate::KIND, "persistence" | "gamepad") {
        return true;
    }
    let bytes = with_frame(|frame| {
        if crate::KIND == "gamepad" {
            frame.arena.checkpoint()
        } else {
            simulation::puzzle_checkpoint(frame.mask, frame.moves, frame.dark, frame.cursor)
        }
    });
    let result = store::open("default").and_then(|bucket| bucket.set("checkpoint", &bytes));
    let committed = result.is_ok();
    message(match result {
        Ok(()) => "Save committed on this device".into(),
        Err(error) => format!("Save unavailable: {error:?}"),
    });
    committed
}
fn restore() {
    if !matches!(crate::KIND, "persistence" | "gamepad") {
        return;
    }
    match store::open("default").and_then(|bucket| bucket.get("checkpoint")) {
        Ok(Some(bytes)) => {
            let mut upgraded = false;
            let restored = with_frame(|frame| {
                if crate::KIND == "gamepad" {
                    if let Some(arena) = Arena::restore(&bytes) {
                        frame.arena = arena;
                        return true;
                    }
                } else if let Some(state) = simulation::restore_puzzle(&bytes) {
                    frame.mask = state.mask;
                    frame.moves = state.moves;
                    frame.dark = state.dark;
                    frame.cursor = state.cursor;
                    upgraded = state.upgraded;
                    return true;
                }
                false
            });
            message(if restored {
                "Restored device checkpoint"
            } else {
                "Unknown save version — press R to reset"
            });
            if upgraded && save() {
                message("Upgraded PUZ0 checkpoint to PUZ1");
            }
        }
        Ok(None) => message("No checkpoint yet — play, then reload"),
        Err(error) => message(format!("Storage unavailable: {error:?}")),
    }
}
fn pulse() {
    let now = clock::now();
    with_frame(|frame| {
        let mut next = || {
            if frame.seeded {
                simulation::random(&mut frame.seed)
            } else {
                random::get_random_u64() as u32
            }
        };
        frame.target = (120. + (next() % 720) as f32, 170. + (next() % 250) as f32);
        frame.born = now;
    });
}
fn reset_timer() {
    TIMER.with(|timer| timer.replace(Some(clock::subscribe_duration(1_000_000_000))));
}
pub fn init(surface: u32) {
    ACTIVE.set(true);
    FRAME.with(|frame| {
        frame.replace(Some(Frame {
            surface,
            mask: simulation::puzzle(),
            moves: 0,
            cursor: 0,
            dark: false,
            arena: Arena::new(),
            seed: 0xdecafbad,
            seeded: false,
            token: random::get_random_u64(),
            target: (480., 280.),
            born: clock::now(),
            best: u64::MAX,
            hits: 0,
            paused: false,
            message: "Ready".into(),
        }))
    });
    restore();
    if crate::KIND == "clocks-randomness" {
        pulse();
        reset_timer();
    }
    draw();
    wit_bindgen::spawn_local(async {
        if let Err(error) = run().await {
            host::log(&error);
        }
    });
}
async fn run() -> Result<(), String> {
    let mut last = animation::next_frame().await?;
    let mut saved = last;
    let mut accumulator = 0.;
    while ACTIVE.get() {
        let now = animation::next_frame().await?;
        if !ACTIVE.get() {
            break;
        }
        accumulator += ((now - last) / 1000.).clamp(0., 0.1) as f32;
        last = now;
        if crate::KIND == "clocks-randomness"
            && TIMER.with(|timer| {
                timer
                    .borrow()
                    .as_ref()
                    .map(|timer| timer.ready())
                    .unwrap_or(false)
            })
        {
            pulse();
            reset_timer();
        }
        let pads = if crate::KIND == "gamepad" {
            gamepad::snapshot()
        } else {
            Vec::new()
        };
        with_frame(|frame| {
            let keys = KEYS.get();
            let mut movement = [
                f32::from(keys & 2 != 0) - f32::from(keys & 1 != 0),
                f32::from(keys & 8 != 0) - f32::from(keys & 4 != 0),
            ];
            let pointer = AIM.get();
            let mut aim = [pointer.0 - frame.arena.x, pointer.1 - frame.arena.y];
            let mut fire = keys & 16 != 0;
            if let Some(pad) = pads.first() {
                let axis = |i: usize| {
                    let value = pad.axes.get(i).copied().unwrap_or(0.);
                    if value.abs() < 0.15 {
                        0.
                    } else {
                        value.signum() * (value.abs() - 0.15) / 0.85
                    }
                };
                movement = [axis(0), axis(1)];
                if axis(2).hypot(axis(3)) > 0.1 {
                    aim = [axis(2), axis(3)];
                    fire = true;
                }
                fire |= pad
                    .buttons
                    .first()
                    .map(|button| button.pressed)
                    .unwrap_or(false);
            }
            if let Some((x, y)) = TOUCH.get() {
                frame.arena.x = x.clamp(24., 936.);
                frame.arena.y = y.clamp(100., 495.);
                fire = true;
                aim = [0., -1.];
            }
            while accumulator >= 1. / 120. {
                if !frame.paused {
                    frame.arena.step(1. / 120., movement, aim, fire);
                }
                accumulator -= 1. / 120.;
            }
        });
        draw();
        if now - saved >= 1000. {
            saved = now;
            if crate::KIND == "gamepad" {
                save();
            }
        }
    }
    Ok(())
}
fn draw_arena(frame: &Frame) -> Result<(), String> {
    let m = canvas::get_metrics(frame.surface)?;
    let l = layout::Layout::new(m.css_width, m.css_height, 2, 60., 540.);
    let game = &frame.arena;
    let mut commands = vec![
        rect(0., 0., l.width, l.height, "#080e17"),
        text(16., 34., "ORBIT / ARENA", 18, "#80edcf"),
        text(
            16.,
            66.,
            format!(
                "SCORE {:04}  BEST {:04}  HULL {}",
                game.score, game.best, game.health
            ),
            12,
            "#dce9f5",
        ),
        text(
            16.,
            88.,
            if gamepad::snapshot().is_empty() {
                "NO CONTROLLER — DRAG TO MOVE + FIRE"
            } else {
                "CONTROLLER READY — LEFT MOVE / RIGHT AIM"
            },
            10,
            "#a2b6cd",
        ),
        rect(
            l.field.x,
            l.field.y,
            l.field.width,
            l.field.height,
            "#101c2d",
        ),
    ];
    for i in 0..6 {
        if game.alive & (1 << i) != 0 {
            let (x, y) = game.enemy(i);
            let (x, y) = l.point(x, y);
            diamond(
                x,
                y,
                (l.field.width / 24.).clamp(12., 22.),
                ["#c6adff", "#ffa5bd", "#ffc781"][i % 3],
                &mut commands,
            );
        }
    }
    for shot in &game.shots {
        let (x, y) = l.point(shot[0], shot[1]);
        commands.push(rect(x - 2., y - 5., 4., 10., "#f4f8ff"));
    }
    let (x, y) = l.point(game.x, game.y);
    diamond(x, y, 12., "#80edcf", &mut commands);
    if game.health == 0 || frame.paused {
        commands.push(text(
            24.,
            l.field.y + l.field.height / 2.,
            if game.health == 0 {
                "HULL LOST — RESTART"
            } else {
                "PAUSED"
            },
            20,
            "#ffffff",
        ));
    }
    for (b, label) in l
        .buttons
        .iter()
        .zip([if frame.paused { "RESUME" } else { "PAUSE" }, "RESTART"])
    {
        commands.push(rect(b.x, b.y, b.width, b.height, "#1b3042"));
        commands.push(text(b.x + 10., b.y + 29., label, 12, "#dce9f5"));
    }
    render::draw(frame.surface, l.width, l.height, &commands)
}
pub fn draw() {
    let result = with_frame(|frame| {
        if crate::KIND == "gamepad" {
            return draw_arena(frame);
        }
        let mut commands = vec![rect(
            0.,
            0.,
            960.,
            540.,
            if frame.dark { "#162d39" } else { "#101c2d" },
        )];
        match crate::KIND {
            "persistence" => {
                commands.extend([
                    text(32., 42., "LOCAL / LIGHTS OUT", 25, "#80edcf"),
                    text(
                        32.,
                        76.,
                        format!(
                            "MOVES {:03}    {}",
                            frame.moves,
                            if frame.mask == 0 {
                                "SOLVED ✓"
                            } else {
                                "Turn every tile dark"
                            }
                        ),
                        17,
                        "#dce9f5",
                    ),
                ]);
                for i in 0..16 {
                    let x = 288. + (i % 4) as f32 * 96.;
                    let y = 103. + (i / 4) as f32 * 88.;
                    commands.push(rect(
                        x,
                        y,
                        82.,
                        74.,
                        if frame.mask & (1 << i) != 0 {
                            "#80edcf"
                        } else {
                            "#22384c"
                        },
                    ));
                    if i == frame.cursor {
                        commands.push(canvas::DrawCommand::StrokeRect(canvas::PaintedRect {
                            bounds: canvas::Rect {
                                x: x - 4.,
                                y: y - 4.,
                                width: 90.,
                                height: 82.,
                            },
                            color: "#d3b6ff".into(),
                        }));
                    }
                }
                commands.push(text(
                    32.,
                    474.,
                    "ARROWS + SPACE / TAP TILE     M THEME     R RESET",
                    15,
                    "#b9cce2",
                ));
            }
            "clocks-randomness" => {
                let wall = wall_clock::now();
                let elapsed = clock::now().saturating_sub(frame.born) / 1_000_000;
                commands.extend([
                    text(32., 42., "TIME / REACTION LAB", 25, "#80edcf"),
                    text(
                        32.,
                        76.,
                        format!(
                            "UTC {:02}:{:02}:{:02}    MONOTONIC +{} ms",
                            wall.seconds / 3600 % 24,
                            wall.seconds / 60 % 60,
                            wall.seconds % 60,
                            elapsed
                        ),
                        17,
                        "#dce9f5",
                    ),
                    text(
                        32.,
                        109.,
                        format!(
                            "{}    SECURE SAMPLE {:016x}",
                            if frame.seeded {
                                "SEEDED REPLAY"
                            } else {
                                "WEB CRYPTO TARGETS"
                            },
                            frame.token
                        ),
                        15,
                        "#9db3ce",
                    ),
                ]);
                diamond(
                    frame.target.0,
                    frame.target.1,
                    32.,
                    "#c6adff",
                    &mut commands,
                );
                commands.push(text(
                    32.,
                    446.,
                    format!(
                        "HITS {}   BEST {}",
                        frame.hits,
                        if frame.best == u64::MAX {
                            "—".into()
                        } else {
                            format!("{} ms", frame.best)
                        }
                    ),
                    20,
                    "#e6f0fc",
                ));
                commands.push(text(
                    32.,
                    482.,
                    "TAP TARGET / SPACE     D SEEDED     C CANCEL TIMER     R ARM",
                    14,
                    "#b9cce2",
                ));
            }
            _ => {
                let metrics = canvas::get_metrics(frame.surface)?;
                let state = fullscreen::state();
                let locked = pointer_lock::state().region.as_deref() == Some("canvas");
                commands.extend([
                    text(32., 144., format!("POINTER LOCK {locked} / CLICK TO AIM / L TO TOGGLE"), 17, "#9db3ce"),
                    text(32., 42., "DISPLAY / FULLSCREEN", 25, "#80edcf"),
                    text(
                        32.,
                        80.,
                        format!(
                            "{} × {} backing pixels / DPR {:.2}",
                            metrics.backing_width, metrics.backing_height, metrics.pixel_ratio
                        ),
                        18,
                        "#dce9f5",
                    ),
                    text(
                        32.,
                        112.,
                        format!("FULLSCREEN {}  / API {}", state.active, state.supported),
                        17,
                        "#9db3ce",
                    ),
                ]);
                let time = clock::now() as f32 / 1e9;
                for i in 0..18 {
                    let angle = time * 0.45 + i as f32 * std::f32::consts::TAU / 18.;
                    diamond(
                        480. + angle.cos() * 260.,
                        280. + angle.sin() * 120.,
                        12. + (i % 3) as f32 * 6.,
                        ["#80edcf", "#c6adff", "#ffc781"][i % 3],
                        &mut commands,
                    );
                }
                commands.push(text(
                    32.,
                    482.,
                    "HOST BUTTON ENTERS FULLSCREEN     F REQUEST / ESC EXIT",
                    15,
                    "#b9cce2",
                ));
            }
        }
        commands.push(text(32., 517., frame.message.clone(), 13, "#91abc7"));
        render::draw(frame.surface, 960., 540., &commands)
    });
    if let Err(error) = result {
        host::log(&error);
    }
}
fn hit() {
    let elapsed = clock::now();
    with_frame(|frame| {
        let elapsed = elapsed.saturating_sub(frame.born) / 1_000_000;
        frame.best = frame.best.min(elapsed);
        frame.hits += 1;
        frame.message = format!("Reaction: {elapsed} ms");
    });
    pulse();
    reset_timer();
}
pub async fn key(event: crate::exports::druid::openui::keyboard::KeyEvent) {
    use crate::exports::druid::openui::keyboard::EventKind;
    if event.kind == EventKind::Blur {
        KEYS.set(0);
        TOUCH.set(None);
        return;
    }
    if event.control || event.meta || event.alt {
        return;
    }
    let bit = match event.code.as_str() {
        "KeyA" | "ArrowLeft" => 1,
        "KeyD" | "ArrowRight" => 2,
        "KeyW" | "ArrowUp" => 4,
        "KeyS" | "ArrowDown" => 8,
        "Space" => 16,
        _ => 0,
    };
    KEYS.set(if event.kind == EventKind::Up {
        KEYS.get() & !bit
    } else {
        KEYS.get() | bit
    });
    if event.kind != EventKind::Down || event.repeat {
        return;
    }
    match event.code.as_str() {
        "KeyR" => {
            with_frame(|frame| {
                frame.mask = simulation::puzzle();
                frame.moves = 0;
                frame.dark = false;
                let best = frame.arena.best;
                frame.arena = Arena::new();
                frame.arena.best = best;
                frame.seed = 0xdecafbad;
                frame.hits = 0;
                frame.best = u64::MAX;
            });
            reset_timer();
            save();
        }
        "KeyM" => {
            with_frame(|frame| frame.dark = !frame.dark);
            save();
        }
        "KeyP" => {
            with_frame(|frame| frame.paused = !frame.paused);
        }
        "KeyD" if crate::KIND == "clocks-randomness" => {
            with_frame(|frame| {
                frame.seeded = !frame.seeded;
                frame.seed = 0xdecafbad;
            });
            pulse();
            reset_timer();
        }
        "KeyC" => {
            TIMER.with(|timer| timer.replace(None));
            message("Timer cancelled and pollable dropped");
        }
        "KeyL" if crate::KIND == "fullscreen" => {
            let result = if pointer_lock::state().active {
                pointer_lock::exit().await
            } else {
                pointer_lock::request("canvas".to_owned()).await
            };
            if let Err(error) = result {
                message(format!("Click the canvas to aim: {error}"));
            }
        }
        "KeyF" => match fullscreen::request().await {
            Ok(()) => message("Fullscreen entered"),
            Err(error) => message(format!("Use the host fullscreen button: {error}")),
        },
        "Space" if crate::KIND == "clocks-randomness" => hit(),
        "Space" if crate::KIND == "persistence" => {
            with_frame(|frame| {
                frame.mask = simulation::toggle(frame.mask, frame.cursor);
                frame.moves += 1;
            });
            save();
        }
        "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" if crate::KIND == "persistence" => {
            let delta = match event.code.as_str() {
                "ArrowLeft" => -1,
                "ArrowRight" => 1,
                "ArrowUp" => -4,
                _ => 4,
            };
            with_frame(|frame| {
                frame.cursor = (frame.cursor as i32 + delta).rem_euclid(16) as usize
            });
        }
        _ => (),
    }
    draw();
}
pub async fn pointer(event: crate::exports::druid::openui::pointer::PointerEvent) {
    use crate::exports::druid::openui::pointer::{DeviceKind, EventKind};
    if matches!(
        event.kind,
        EventKind::Cancel | EventKind::Blur | EventKind::Up
    ) {
        TOUCH.set(None);
        KEYS.set(KEYS.get() & !16);
        return;
    }
    if crate::KIND == "fullscreen" && pointer_lock::state().active {
        if event.kind == EventKind::Move && (event.movement_x != 0. || event.movement_y != 0.) {
            let (yaw, pitch) = LOOK.get();
            let yaw = (yaw + event.movement_x * 0.15).rem_euclid(360.);
            let pitch = (pitch - event.movement_y * 0.15).clamp(-89., 89.);
            LOOK.set((yaw, pitch));
            message(format!("Mouse look / yaw {yaw:.1} / pitch {pitch:.1}"));
        }
        return;
    }
    let (x, y) = if crate::KIND == "gamepad" {
        let l = layout::Layout::new(event.width, event.height, 2, 60., 540.);
        if let Some(button) = l.hit(event.x, event.y) {
            TOUCH.set(None);
            if event.kind == EventKind::Down {
                with_frame(|frame| {
                    if button == 0 {
                        frame.paused = !frame.paused;
                    } else {
                        let best = frame.arena.best;
                        frame.arena = Arena::new();
                        frame.arena.best = best;
                        frame.paused = false;
                    }
                });
                save();
            }
            return;
        }
        l.world(event.x, event.y)
    } else {
        let scale = (event.width / 960.).min(event.height / 540.);
        if scale <= 0. {
            return;
        }
        (
            (event.x - (event.width - 960. * scale) / 2.) / scale,
            (event.y - (event.height - 540. * scale) / 2.) / scale,
        )
    };
    AIM.set((x, y));
    if crate::KIND == "gamepad" && event.buttons != 0 {
        if event.device == DeviceKind::Touch {
            TOUCH.set(Some((x, y)));
        } else {
            KEYS.set(KEYS.get() | 16);
        }
    }
    if event.kind != EventKind::Down {
        return;
    }
    if crate::KIND == "persistence" && (288.0..672.0).contains(&x) && (103.0..455.0).contains(&y) {
        let cell = ((x - 288.) / 96.) as usize + ((y - 103.) / 88.) as usize * 4;
        with_frame(|frame| {
            frame.cursor = cell;
            frame.mask = simulation::toggle(frame.mask, cell);
            frame.moves += 1;
        });
        save();
    } else if crate::KIND == "clocks-randomness"
        && with_frame(|frame| (x - frame.target.0).hypot(y - frame.target.1) < 45.)
    {
        hit();
    }
    draw();
}
pub fn suspend() {
    ACTIVE.set(false);
    KEYS.set(0);
    TOUCH.set(None);
    TIMER.with(|timer| timer.replace(None));
    save();
}
