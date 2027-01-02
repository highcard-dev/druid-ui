use crate::exports::druid::openui::{keyboard as k, pointer as p};
use bevy::{
    input::{
        ButtonState,
        keyboard::{Key, KeyboardFocusLost, KeyboardInput},
        mouse::{MouseButtonInput, MouseScrollUnit, MouseWheel},
        touch::{TouchInput, TouchPhase},
    },
    prelude::*,
};
use std::cell::RefCell;

enum Input {
    Key(k::KeyEvent),
    Pointer(p::PointerEvent),
    Reset,
}
thread_local! {static EVENTS:RefCell<Vec<Input>>=const{RefCell::new(Vec::new())};}
fn push(event: Input) {
    EVENTS.with_borrow_mut(|events| {
        if events.len() >= 256 {
            events.clear();
            events.push(Input::Reset);
        }
        events.push(event);
    });
}
pub fn key(event: k::KeyEvent) {
    push(Input::Key(event))
}
pub fn pointer(event: p::PointerEvent) {
    push(Input::Pointer(event))
}
pub struct DruidInputPlugin;
impl Plugin for DruidInputPlugin {
    fn build(&self, app: &mut App) {
        app.add_systems(First, dispatch);
    }
}

fn dispatch(world: &mut World) {
    let Ok(window) = world
        .query_filtered::<Entity, With<bevy::window::PrimaryWindow>>()
        .single(world)
    else {
        return;
    };
    EVENTS.with_borrow_mut(|events| {
        for e in events.drain(..) {
            match e {
                Input::Key(k::KeyEvent {
                    kind: k::EventKind::Blur,
                    ..
                })
                | Input::Pointer(p::PointerEvent {
                    kind: p::EventKind::Blur,
                    ..
                })
                | Input::Reset => {
                    world.write_message(KeyboardFocusLost);
                    world
                        .resource_mut::<ButtonInput<MouseButton>>()
                        .release_all();
                    world.resource_mut::<Touches>().release_all();
                }
                Input::Key(e) => {
                    let Some(key_code) = physical(&e.code) else {
                        continue;
                    };
                    let logical_key = match e.key.as_str() {
                        " " => Key::Space,
                        "Enter" => Key::Enter,
                        "Escape" => Key::Escape,
                        "ArrowLeft" => Key::ArrowLeft,
                        "ArrowRight" => Key::ArrowRight,
                        "ArrowUp" => Key::ArrowUp,
                        "ArrowDown" => Key::ArrowDown,
                        s => Key::Character(s.into()),
                    };
                    world.write_message(KeyboardInput {
                        key_code,
                        logical_key,
                        window,
                        repeat: e.repeat,
                        text: None,
                        state: if e.kind == k::EventKind::Down {
                            ButtonState::Pressed
                        } else {
                            ButtonState::Released
                        },
                    });
                }
                Input::Pointer(e) => {
                    use p::EventKind::*;
                    let position = Vec2::new(e.x, e.y);
                    if e.device == p::DeviceKind::Touch {
                        let phase = match e.kind {
                            Down => TouchPhase::Started,
                            Move => TouchPhase::Moved,
                            Up => TouchPhase::Ended,
                            Cancel => TouchPhase::Canceled,
                            _ => continue,
                        };
                        world.write_message(TouchInput {
                            window,
                            position,
                            phase,
                            id: e.pointer_id.into(),
                            force: None,
                        });
                    } else {
                        world
                            .get_mut::<Window>(window)
                            .unwrap()
                            .set_cursor_position((e.kind != Leave).then_some(position));
                        if e.kind == Wheel {
                            world.write_message(MouseWheel {
                                phase: TouchPhase::Moved,
                                unit: MouseScrollUnit::Pixel,
                                x: -e.wheel_x,
                                y: -e.wheel_y,
                                window,
                            });
                            continue;
                        }
                        if e.kind == Cancel {
                            world.write_message(KeyboardFocusLost);
                            world
                                .resource_mut::<ButtonInput<MouseButton>>()
                                .release_all();
                            continue;
                        }
                        let state = match e.kind {
                            Down => ButtonState::Pressed,
                            Up => ButtonState::Released,
                            _ => continue,
                        };
                        let button = match e.button {
                            0 => MouseButton::Left,
                            1 => MouseButton::Middle,
                            2 => MouseButton::Right,
                            _ => continue,
                        };
                        world.write_message(MouseButtonInput {
                            window,
                            state,
                            button,
                        });
                    }
                }
            }
        }
    })
}
fn physical(code: &str) -> Option<KeyCode> {
    Some(match code {
        "KeyA" => KeyCode::KeyA,
        "KeyB" => KeyCode::KeyB,
        "KeyC" => KeyCode::KeyC,
        "KeyD" => KeyCode::KeyD,
        "KeyE" => KeyCode::KeyE,
        "KeyF" => KeyCode::KeyF,
        "KeyG" => KeyCode::KeyG,
        "KeyH" => KeyCode::KeyH,
        "KeyI" => KeyCode::KeyI,
        "KeyJ" => KeyCode::KeyJ,
        "KeyK" => KeyCode::KeyK,
        "KeyL" => KeyCode::KeyL,
        "KeyM" => KeyCode::KeyM,
        "KeyN" => KeyCode::KeyN,
        "KeyO" => KeyCode::KeyO,
        "KeyP" => KeyCode::KeyP,
        "KeyQ" => KeyCode::KeyQ,
        "KeyR" => KeyCode::KeyR,
        "KeyS" => KeyCode::KeyS,
        "KeyT" => KeyCode::KeyT,
        "KeyU" => KeyCode::KeyU,
        "KeyV" => KeyCode::KeyV,
        "KeyW" => KeyCode::KeyW,
        "KeyX" => KeyCode::KeyX,
        "KeyY" => KeyCode::KeyY,
        "KeyZ" => KeyCode::KeyZ,
        "Digit0" => KeyCode::Digit0,
        "Digit1" => KeyCode::Digit1,
        "Digit2" => KeyCode::Digit2,
        "Digit3" => KeyCode::Digit3,
        "Digit4" => KeyCode::Digit4,
        "Digit5" => KeyCode::Digit5,
        "Digit6" => KeyCode::Digit6,
        "Digit7" => KeyCode::Digit7,
        "Digit8" => KeyCode::Digit8,
        "Digit9" => KeyCode::Digit9,
        "ArrowLeft" => KeyCode::ArrowLeft,
        "ArrowRight" => KeyCode::ArrowRight,
        "ArrowDown" => KeyCode::ArrowDown,
        "ArrowUp" => KeyCode::ArrowUp,
        "Enter" => KeyCode::Enter,
        "Space" => KeyCode::Space,
        "Escape" => KeyCode::Escape,
        "ShiftLeft" => KeyCode::ShiftLeft,
        "ShiftRight" => KeyCode::ShiftRight,
        "AltLeft" => KeyCode::AltLeft,
        "AltRight" => KeyCode::AltRight,
        "MetaLeft" => KeyCode::SuperLeft,
        "MetaRight" => KeyCode::SuperRight,
        "ControlLeft" => KeyCode::ControlLeft,
        "ControlRight" => KeyCode::ControlRight,
        "Backspace" => KeyCode::Backspace,
        "Tab" => KeyCode::Tab,
        _ => return None,
    })
}
