//! Pure deterministic rules shared by the focused examples, not by the SDK.
pub fn toggle(mask: u16, cell: usize) -> u16 {
    let mut result = mask;
    for i in 0..16 {
        let distance = (i % 4i32 - cell as i32 % 4).abs() + (i / 4i32 - cell as i32 / 4).abs();
        if distance <= 1 {
            result ^= 1 << i;
        }
    }
    result
}
pub fn puzzle() -> u16 {
    [0, 3, 6, 11, 14].into_iter().fold(0, toggle)
}
pub struct PuzzleSave {
    pub mask: u16,
    pub moves: u32,
    pub dark: bool,
    pub cursor: usize,
    pub upgraded: bool,
}
pub fn puzzle_checkpoint(mask: u16, moves: u32, dark: bool, cursor: usize) -> Vec<u8> {
    let mut bytes = b"PUZ1".to_vec();
    bytes.extend((mask as u32).to_le_bytes());
    bytes.extend(moves.to_le_bytes());
    bytes.extend([u8::from(dark), cursor as u8]);
    bytes
}
pub fn restore_puzzle(bytes: &[u8]) -> Option<PuzzleSave> {
    let upgraded = bytes.len() == 12 && bytes.get(..4)? == b"PUZ0";
    if !upgraded
        && (bytes.len() != 14 || bytes.get(..4)? != b"PUZ1" || bytes[12] > 1 || bytes[13] > 15)
    {
        return None;
    }
    let mask = u32::from_le_bytes(bytes[4..8].try_into().ok()?);
    if mask > 65535 {
        return None;
    }
    Some(PuzzleSave {
        mask: mask as u16,
        moves: u32::from_le_bytes(bytes[8..12].try_into().ok()?),
        dark: !upgraded && bytes[12] == 1,
        cursor: if upgraded { 0 } else { bytes[13] as usize },
        upgraded,
    })
}
pub fn random(seed: &mut u32) -> u32 {
    *seed ^= *seed << 13;
    *seed ^= *seed >> 17;
    *seed ^= *seed << 5;
    *seed
}

pub struct Arena {
    pub x: f32,
    pub y: f32,
    pub time: f32,
    pub score: u32,
    pub best: u32,
    pub health: u32,
    pub alive: u32,
    pub shots: Vec<[f32; 4]>,
    cooldown: f32,
    hurt: f32,
}
impl Arena {
    pub fn new() -> Self {
        Self {
            x: 480.,
            y: 320.,
            time: 0.,
            score: 0,
            best: 0,
            health: 3,
            alive: 63,
            shots: Vec::new(),
            cooldown: 0.,
            hurt: 0.,
        }
    }
    pub fn enemy(&self, index: usize) -> (f32, f32) {
        let angle = self.time * 0.35 + index as f32 * std::f32::consts::TAU / 6.;
        (480. + angle.cos() * 280., 290. + angle.sin() * 180.)
    }
    pub fn step(&mut self, dt: f32, movement: [f32; 2], aim: [f32; 2], fire: bool) {
        if self.health == 0 {
            return;
        }
        let dt = dt.clamp(0., 0.05);
        self.time += dt;
        self.hurt = (self.hurt - dt).max(0.);
        self.x = (self.x + movement[0].clamp(-1., 1.) * dt * 320.).clamp(24., 936.);
        self.y = (self.y + movement[1].clamp(-1., 1.) * dt * 320.).clamp(100., 495.);
        self.cooldown -= dt;
        let length = aim[0].hypot(aim[1]);
        if fire && self.cooldown <= 0. && length > 0.1 && self.shots.len() < 32 {
            self.shots.push([
                self.x,
                self.y,
                aim[0] / length * 640.,
                aim[1] / length * 640.,
            ]);
            self.cooldown = 0.12;
        }
        for shot in &mut self.shots {
            shot[0] += shot[2] * dt;
            shot[1] += shot[3] * dt;
        }
        for i in 0..6 {
            if self.alive & (1 << i) == 0 {
                continue;
            }
            let (x, y) = self.enemy(i);
            if self.hurt <= 0. && (self.x - x).hypot(self.y - y) < 27. {
                self.health -= 1;
                self.hurt = 2.;
                self.x = 480.;
                self.y = 320.;
            }
            if let Some(shot) = self
                .shots
                .iter_mut()
                .find(|shot| (shot[0] - x).hypot(shot[1] - y) < 26.)
            {
                shot[0] = -100.;
                self.alive &= !(1 << i);
                self.score += 100;
                self.best = self.best.max(self.score);
            }
        }
        self.shots
            .retain(|shot| shot[0] >= 0. && shot[0] <= 960. && shot[1] >= 70. && shot[1] <= 520.);
        if self.alive == 0 {
            self.alive = 63;
        }
    }
    pub fn checkpoint(&self) -> Vec<u8> {
        let mut words = vec![
            self.x.to_bits(),
            self.y.to_bits(),
            self.time.to_bits(),
            self.cooldown.to_bits(),
            self.hurt.to_bits(),
            self.score,
            self.best,
            self.health,
            self.alive,
            self.shots.len() as u32,
        ];
        for shot in &self.shots {
            words.extend(shot.map(f32::to_bits));
        }
        b"ARN1"
            .iter()
            .copied()
            .chain(words.into_iter().flat_map(u32::to_le_bytes))
            .collect()
    }
    pub fn restore(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < 44 || bytes.get(..4)? != b"ARN1" || bytes.len() % 4 != 0 {
            return None;
        }
        let words: Vec<u32> = bytes[4..]
            .chunks_exact(4)
            .map(|v| u32::from_le_bytes(v.try_into().unwrap()))
            .collect();
        if words[7] > 3
            || words[8] > 63
            || words[9] > 32
            || words.len() != 10 + words[9] as usize * 4
        {
            return None;
        }
        let floats: Vec<f32> = words[..5]
            .iter()
            .chain(words[10..].iter())
            .map(|v| f32::from_bits(*v))
            .collect();
        if floats.iter().any(|v| !v.is_finite() || v.abs() > 1e8) {
            return None;
        }
        Some(Self {
            x: floats[0],
            y: floats[1],
            time: floats[2],
            cooldown: floats[3],
            hurt: floats[4],
            score: words[5],
            best: words[6],
            health: words[7],
            alive: words[8],
            shots: floats[5..]
                .chunks_exact(4)
                .map(|v| v.try_into().unwrap())
                .collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn puzzle_upgrades_old_saves_without_changing_progress() {
        let old = [
            b"PUZ0".as_slice(),
            &42u32.to_le_bytes(),
            &7u32.to_le_bytes(),
        ]
        .concat();
        let state = restore_puzzle(&old).unwrap();
        assert!(state.upgraded);
        assert_eq!(state.mask, 42);
        assert_eq!(state.moves, 7);
        let updated = puzzle_checkpoint(state.mask, state.moves, state.dark, state.cursor);
        assert!(!restore_puzzle(&updated).unwrap().upgraded);
        assert!(restore_puzzle(b"PUZ2").is_none());
    }
    #[test]
    fn puzzle_is_solvable_and_toggling_twice_is_identity() {
        let mask = puzzle();
        assert_eq!(toggle(toggle(mask, 5), 5), mask);
        assert_eq!([0, 3, 6, 11, 14].into_iter().fold(mask, toggle), 0);
    }
    #[test]
    fn seeded_sequences_repeat() {
        let mut a = 0xdecafbad;
        let mut b = a;
        for _ in 0..100 {
            assert_eq!(random(&mut a), random(&mut b));
        }
    }
    #[test]
    fn arena_resumes_deterministically() {
        let mut a = Arena::new();
        for _ in 0..45 {
            a.step(1. / 120., [1., 0.], [0., -1.], true);
        }
        let mut b = Arena::restore(&a.checkpoint()).unwrap();
        a.step(1. / 120., [-1., 1.], [1., 0.], true);
        b.step(1. / 120., [-1., 1.], [1., 0.], true);
        assert_eq!(a.checkpoint(), b.checkpoint());
        assert!(Arena::restore(b"ARN2").is_none());
    }
}
