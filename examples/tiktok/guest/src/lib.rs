use serde_json::{json, Value};
use std::cell::Cell;
wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"),world:"scrolling-client",generate_all});
use druid::openui::{animation, canvas, scroll, state};
use exports::druid::openui::{keyboard, pointer};
struct Feed;
const GAMES: [(&str, &str); 3] = [
    ("breakout", "Breakout"),
    ("invaders", "Space Invaders"),
    ("arena", "Orbit Arena"),
];
thread_local! {
    static INDEX: Cell<usize> = const {Cell::new(0)};
    static GENERATION: Cell<u64> = const {Cell::new(0)};
    static DRAG: Cell<Option<Drag>> = const {Cell::new(None)};
    static WHEEL: Cell<f64> = const {Cell::new(-1000.)};
}
#[derive(Clone, Copy)]
struct Drag {
    id: u32,
    y: f64,
    offset: f64,
    started: f64,
    height: f64,
}
fn game_url(index: usize) -> String {
    let broken = index == 1 && state::get_value("$broken").as_deref() == Some("true");
    let file = if broken { "missing" } else { GAMES[index].0 };
    format!("./{file}.wasm")
}
fn set(key: &str, value: Value) {
    state::set_value(key, &value.to_string());
}
fn publish(index: usize) {
    INDEX.set(index);
    for (i, _) in GAMES.iter().enumerate() {
        set(
            &format!("$activity{i}"),
            json!(if i == index {
                "active"
            } else if i.abs_diff(index) == 1 {
                "standby"
            } else {
                "inactive"
            }),
        );
        set(&format!("$selected{i}"), json!(i == index));
    }
}
fn cancel() -> u64 {
    let n = GENERATION.get() + 1;
    GENERATION.set(n);
    n
}
fn navigate(target: isize) {
    let target = target.clamp(0, GAMES.len() as isize - 1) as usize;
    let Ok(view) = scroll::metrics("pages") else {
        return;
    };
    let epoch = cancel();
    DRAG.replace(None);
    let from = view.y;
    let start = animation::now();
    wit_bindgen::spawn_local(async move {
        while GENERATION.get() == epoch {
            let Ok(view) = scroll::metrics("pages") else {
                return;
            };
            let t = if view.reduced_motion {
                1.
            } else {
                ((animation::now() - start) / 280.).clamp(0., 1.)
            };
            let y = from + (target as f64 * view.height - from) * (1. - (1. - t).powi(3));
            if scroll::scroll_to("pages", 0., y).is_err() {
                return;
            }
            if t >= 1. {
                publish(target);
                return;
            }
            if animation::next_frame().await.is_err() {
                return;
            }
        }
    });
}
impl exports::druid::openui::client::Guest for Feed {
    async fn init() {
        for (i, (_, title)) in GAMES.iter().enumerate() {
            if let Ok(handle) = canvas::open(&format!("handle{i}"), 60, 60) {
                use canvas::{DrawCommand as D, Point, Text};
                let mut commands = vec![D::BeginPath];
                for j in 0..40 {
                    let angle = j as f32 * std::f32::consts::TAU / 40.;
                    let p = Point {
                        x: 30. + 28. * angle.cos(),
                        y: 30. + 28. * angle.sin(),
                    };
                    commands.push(if j == 0 { D::MoveTo(p) } else { D::LineTo(p) });
                }
                commands.extend([
                    D::ClosePath,
                    D::Fill("#98f5d8".into()),
                    D::FillText(Text {
                        value: "↕".into(),
                        at: Point { x: 20., y: 39. },
                        font: "bold 26px system-ui".into(),
                        color: "#101c2a".into(),
                    }),
                ]);
                let _ = canvas::draw(handle, &commands);
            }
            set(&format!("$url{i}"), json!(game_url(i)));
            set(&format!("$title{i}"), json!(title));
        }
        publish(0);
    }
    async fn handle_action(name: String, params: String) {
        let index = INDEX.get();
        match name.as_str() {
            "Previous" => navigate(index as isize - 1),
            "Next" => navigate(index as isize + 1),
            "Retry" => {
                let url = format!("{}?reload={}", game_url(index), cancel());
                set(&format!("$url{index}"), json!(url));
            }
            "ChildStatus" => {
                if let Ok(v) = serde_json::from_str::<Value>(&params) {
                    if let Some(i) = GAMES
                        .iter()
                        .position(|(id, _)| Some(*id) == v["id"].as_str())
                    {
                        set(&format!("$status{i}"), v["status"].clone());
                    }
                }
            }
            _ => {}
        }
    }
}
impl pointer::Guest for Feed {
    async fn handle_event(e: pointer::PointerEvent) {
        use pointer::EventKind::*;
        let index = INDEX.get();
        if (e.region != format!("knob{index}")
            && !(e.region == format!("chrome{index}") && matches!(e.kind, Wheel)))
            || e.control
            || e.alt
            || e.meta
        {
            return;
        }
        let Ok(view) = scroll::metrics("pages") else {
            return;
        };
        let y = f64::from(e.y);
        match e.kind {
            Down if e.button == 0 && DRAG.get().is_none() => {
                cancel();
                DRAG.replace(Some(Drag {
                    id: e.pointer_id,
                    y,
                    offset: view.y,
                    started: e.timestamp,
                    height: view.height,
                }));
            }
            Move | Up => {
                let Some(d) = DRAG.get() else { return };
                if d.id != e.pointer_id {
                    return;
                }
                if view.height != d.height {
                    navigate(index as isize);
                    return;
                }
                let delta = y - d.y;
                let offset = (d.offset - delta).clamp(
                    index.saturating_sub(1) as f64 * view.height,
                    (index + 1) as f64 * view.height,
                );
                let _ = scroll::scroll_to("pages", 0., offset);
                if matches!(e.kind, Up) {
                    let advance = delta.abs() >= view.height * 0.18
                        || (delta.abs() >= 28.
                            && delta.abs() / (e.timestamp - d.started).max(1.) >= 0.4);
                    navigate(index as isize - if advance { delta.signum() as isize } else { 0 });
                }
            }
            Cancel | Blur if DRAG.get().is_some() => navigate(index as isize),
            Wheel if e.wheel_y.abs() > 1. && e.timestamp - WHEEL.get() > 320. => {
                WHEEL.set(e.timestamp);
                navigate(index as isize + e.wheel_y.signum() as isize);
            }
            _ => {}
        }
    }
}
impl keyboard::Guest for Feed {
    async fn handle_event(e: keyboard::KeyEvent) {
        if !matches!(e.kind, keyboard::EventKind::Down) || e.repeat || e.meta || e.control || e.alt
        {
            return;
        }
        let i = INDEX.get() as isize;
        match e.code.as_str() {
            "ArrowUp" | "PageUp" => navigate(i - 1),
            "ArrowDown" | "PageDown" => navigate(i + 1),
            "Home" => navigate(0),
            "End" => navigate(GAMES.len() as isize - 1),
            _ => {}
        }
    }
}
export!(Feed);
