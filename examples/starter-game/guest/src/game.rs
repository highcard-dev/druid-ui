//! Deterministic logical-world simulation: independent of WASM, DOM and clocks.
pub const WIDTH: f32 = 960.;
pub const HEIGHT: f32 = 540.;
pub const PADDLE_Y: f32 = 465.;
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Ready,
    Playing,
    Paused,
    Won,
    Lost,
}
pub struct Game {
    pub phase: Phase,
    pub paddle: f32,
    pub x: f32,
    pub y: f32,
    pub score: u32,
    pub lives: u32,
    pub bricks: [bool; 50],
    vx: f32,
    vy: f32,
}
impl Game {
    /// Versioned, bounded save format; independent of WIT and serialization crates.
    pub fn checkpoint(&self) -> Vec<u8> {
        let mut bytes = b"BRK1".to_vec();
        bytes.push(match self.phase {
            Phase::Ready => 0,
            Phase::Playing => 1,
            Phase::Paused => 2,
            Phase::Won => 3,
            Phase::Lost => 4,
        });
        for value in [self.paddle, self.x, self.y, self.vx, self.vy] {
            bytes.extend(value.to_le_bytes());
        }
        bytes.extend(self.score.to_le_bytes());
        bytes.extend(self.lives.to_le_bytes());
        bytes.extend(self.bricks.iter().map(|alive| u8::from(*alive)));
        bytes
    }
    pub fn restore(bytes: &[u8]) -> Option<Self> {
        if bytes.len() != 83 || &bytes[..4] != b"BRK1" {
            return None;
        }
        let mut game = Self::new();
        game.phase = match bytes[4] {
            0 => Phase::Ready,
            1 => Phase::Playing,
            2 => Phase::Paused,
            3 => Phase::Won,
            4 => Phase::Lost,
            _ => return None,
        };
        let values: Vec<f32> = bytes[5..25]
            .chunks_exact(4)
            .map(|value| f32::from_le_bytes(value.try_into().unwrap()))
            .collect();
        if values
            .iter()
            .any(|value| !value.is_finite() || value.abs() > 10000.)
        {
            return None;
        }
        game.paddle = values[0].clamp(70., WIDTH - 70.);
        game.x = values[1];
        game.y = values[2];
        game.vx = values[3];
        game.vy = values[4];
        game.score = u32::from_le_bytes(bytes[25..29].try_into().unwrap());
        game.lives = u32::from_le_bytes(bytes[29..33].try_into().unwrap());
        if game.lives > 3 || bytes[33..].iter().any(|value| *value > 1) {
            return None;
        }
        for (alive, value) in game.bricks.iter_mut().zip(&bytes[33..]) {
            *alive = *value == 1;
        }
        Some(game)
    }
    pub fn new() -> Self {
        Self {
            phase: Phase::Ready,
            paddle: WIDTH / 2.,
            x: WIDTH / 2.,
            y: 435.,
            vx: 210.,
            vy: -280.,
            score: 0,
            lives: 3,
            bricks: [true; 50],
        }
    }
    pub fn launch(&mut self) {
        match self.phase {
            Phase::Ready => self.phase = Phase::Playing,
            Phase::Paused => self.phase = Phase::Playing,
            Phase::Won | Phase::Lost => {
                *self = Self::new();
                self.phase = Phase::Playing;
            }
            _ => (),
        }
    }
    pub fn pause(&mut self) {
        self.phase = match self.phase {
            Phase::Playing => Phase::Paused,
            Phase::Paused => Phase::Playing,
            other => other,
        };
    }
    pub fn move_to(&mut self, x: f32) {
        self.paddle = x.clamp(70., WIDTH - 70.);
        if self.phase == Phase::Ready {
            self.x = self.paddle;
        }
    }
    /// Returns true when a collision should produce a sound.
    pub fn step(&mut self, dt: f32, direction: f32) -> bool {
        if self.phase != Phase::Playing && self.phase != Phase::Ready {
            return false;
        }
        self.move_to(self.paddle + direction * 620. * dt);
        if self.phase != Phase::Playing {
            return false;
        }
        let previous_y = self.y;
        self.x += self.vx * dt;
        self.y += self.vy * dt;
        let mut hit = false;
        if self.x < 8. || self.x > WIDTH - 8. {
            self.x = self.x.clamp(8., WIDTH - 8.);
            self.vx = -self.vx;
            hit = true;
        }
        if self.y < 55. {
            self.y = 55.;
            self.vy = self.vy.abs();
            hit = true;
        }
        if self.vy > 0.
            && previous_y + 8. <= PADDLE_Y
            && self.y + 8. >= PADDLE_Y
            && (self.x - self.paddle).abs() < 78.
        {
            self.y = PADDLE_Y - 8.;
            self.vy = -self.vy.abs();
            self.vx = (self.x - self.paddle) * 5.;
            hit = true;
        }
        for (i, alive) in self.bricks.iter_mut().enumerate() {
            let (x, y) = brick_position(i);
            if *alive
                && self.x + 8. >= x
                && self.x - 8. <= x + 80.
                && self.y + 8. >= y
                && self.y - 8. <= y + 22.
            {
                *alive = false;
                self.score += 10;
                self.vy = -self.vy;
                hit = true;
                break;
            }
        }
        if !self.bricks.iter().any(|alive| *alive) {
            self.phase = Phase::Won;
        }
        if self.y > HEIGHT + 8. {
            self.lives -= 1;
            self.phase = if self.lives == 0 {
                Phase::Lost
            } else {
                Phase::Ready
            };
            self.x = self.paddle;
            self.y = 435.;
            self.vy = -280.;
        }
        hit
    }
}

#[cfg(test)]
mod checkpoint_tests {
    use super::*;
    #[test]
    fn checkpoint_preserves_simulation_and_rejects_corruption() {
        let mut game = Game::new();
        game.launch();
        game.step(0.03, 1.);
        let bytes = game.checkpoint();
        assert_eq!(Game::restore(&bytes).unwrap().checkpoint(), bytes);
        assert!(Game::restore(&bytes[..20]).is_none());
        let mut invalid = bytes.clone();
        invalid[4] = 99;
        assert!(Game::restore(&invalid).is_none());
        let mut restored = Game::restore(&bytes).unwrap();
        game.step(0.02, -1.);
        restored.step(0.02, -1.);
        assert_eq!(game.checkpoint(), restored.checkpoint());
    }
}
pub fn brick_position(i: usize) -> (f32, f32) {
    (35. + (i % 10) as f32 * 89., 85. + (i / 10) as f32 * 32.)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paused_game_does_not_advance() {
        let mut g = Game::new();
        g.launch();
        g.pause();
        let pos = (g.x, g.y);
        g.step(1., 1.);
        assert_eq!(pos, (g.x, g.y));
    }
    #[test]
    fn paddle_is_bounded() {
        let mut g = Game::new();
        g.move_to(-100.);
        assert_eq!(g.paddle, 70.);
        g.move_to(2000.);
        assert_eq!(g.paddle, 890.);
    }
    #[test]
    fn brick_collision_scores_once() {
        let mut g = Game::new();
        g.launch();
        g.x = 60.;
        g.y = 90.;
        g.step(0., 0.);
        assert!(!g.bricks[0]);
        assert_eq!(g.score, 10);
    }
    #[test]
    fn misses_consume_three_lives_and_restart_resets() {
        let mut g = Game::new();
        for i in 0..3 {
            g.launch();
            g.y = 600.;
            g.step(0., 0.);
            assert_eq!(g.lives, 2 - i);
        }
        assert_eq!(g.phase, Phase::Lost);
        g.launch();
        assert_eq!(g.lives, 3);
    }
    #[test]
    fn clearing_last_brick_wins() {
        let mut g = Game::new();
        g.launch();
        g.bricks = [false; 50];
        g.bricks[0] = true;
        g.x = 60.;
        g.y = 90.;
        g.step(0., 0.);
        assert_eq!(g.phase, Phase::Won);
    }
    #[test]
    fn paddle_bounce_points_upward() {
        let mut g = Game::new();
        g.launch();
        g.x = g.paddle;
        g.y = PADDLE_Y - 10.;
        g.vy = 280.;
        assert!(g.step(1. / 120., 0.));
        assert!(g.vy < 0.);
    }
}
