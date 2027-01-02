wit_bindgen::generate!({path:"../wit", world:"entity-behavior"});
struct Plugin;
mod cues;
use cues::{cue, reply};
impl Guest for Plugin {
    fn describe() -> u32 {
        if cfg!(feature = "client") { 2 } else { 1 }
    }
    fn process(state: u32, event: u32, amount: u32, setting: u32) -> u64 {
        // Presentation observes authoritative state transitions. It can only
        // ask the host to render a cue, never initiate gameplay.
        if cfg!(feature = "client") {
            return cue(state, event);
        }
        match (state, event) {
            (0, _) => 0,
            (u32::MAX, 2) => reply(0, 2, 0),
            (u32::MAX, _) => reply(state, 0, 0),
            (_, 1) if amount >= state => reply(
                u32::MAX,
                1,
                if cfg!(feature = "fast") {
                    (setting / 2).max(1)
                } else {
                    setting
                },
            ),
            (_, 1) => reply(state - amount, 0, 0),
            _ => reply(state, 0, 0),
        }
    }
}
export!(Plugin);
