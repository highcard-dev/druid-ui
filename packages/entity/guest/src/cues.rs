pub fn reply(state: u32, action: u8, value: u32) -> u64 {
    state as u64 | (action as u64) << 32 | (value as u64) << 40
}
pub fn cue(state: u32, event: u32) -> u64 {
    match event {
        1 => reply(state, 16, 110),
        2 => reply(state, 17, 440),
        _ => reply(state, 0, 0),
    }
}
