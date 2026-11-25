//! Bounded versioned snapshots, including the deterministic random generator.
use super::*;
struct Reader<'a>(&'a [u8], usize);
impl Reader<'_> {
    fn word(&mut self) -> Option<u32> {
        let bytes = self.0.get(self.1..self.1 + 4)?;
        self.1 += 4;
        Some(u32::from_le_bytes(bytes.try_into().ok()?))
    }
    fn float(&mut self) -> Option<f32> {
        let value = f32::from_bits(self.word()?);
        if value.is_finite() && value.abs() < 1e9 {
            Some(value)
        } else {
            None
        }
    }
    fn boolean(&mut self) -> Option<bool> {
        match self.word()? {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        }
    }
    fn count(&mut self, max: usize) -> Option<usize> {
        let n = self.word()? as usize;
        if n <= max {
            Some(n)
        } else {
            None
        }
    }
}
impl Game {
    pub fn checkpoint(&self) -> Vec<u8> {
        let mut words = vec![
            match self.phase {
                Phase::Ready => 0,
                Phase::Playing => 1,
                Phase::Paused => 2,
                Phase::GameOver => 3,
            },
            self.score,
            self.best,
            self.lives,
            self.wave,
            self.seed,
        ];
        words.extend(
            [
                self.x,
                self.time,
                self.invulnerable,
                self.direction,
                self.cooldown,
                self.enemy_cooldown,
            ]
            .map(f32::to_bits),
        );
        words.push(self.enemies.len() as u32);
        for e in &self.enemies {
            words.extend([
                e.x.to_bits(),
                e.y.to_bits(),
                e.row as u32,
                u32::from(e.alive),
            ]);
        }
        words.push(self.bullets.len() as u32);
        for b in &self.bullets {
            words.extend([b.x.to_bits(), b.y.to_bits(), u32::from(b.enemy)]);
        }
        words.push(self.blocks.len() as u32);
        for b in &self.blocks {
            words.extend([b.x.to_bits(), b.y.to_bits(), u32::from(b.alive)]);
        }
        words.push(self.particles.len() as u32);
        for p in &self.particles {
            words.extend([p.x, p.y, p.vx, p.vy, p.life].map(f32::to_bits));
        }
        b"INV1"
            .iter()
            .copied()
            .chain(words.into_iter().flat_map(u32::to_le_bytes))
            .collect()
    }
    pub fn restore(bytes: &[u8]) -> Option<Self> {
        if bytes.get(..4)? != b"INV1" {
            return None;
        }
        let mut r = Reader(bytes, 4);
        let mut game = Self::new();
        game.phase = match r.word()? {
            0 => Phase::Ready,
            1 => Phase::Playing,
            2 => Phase::Paused,
            3 => Phase::GameOver,
            _ => return None,
        };
        game.score = r.word()?;
        game.best = r.word()?;
        game.lives = r.word()?;
        game.wave = r.word()?;
        game.seed = r.word()?;
        if game.lives > 3 || game.wave == 0 || game.wave > 10000 {
            return None;
        }
        game.x = r.float()?;
        game.time = r.float()?;
        game.invulnerable = r.float()?;
        game.direction = r.float()?;
        game.cooldown = r.float()?;
        game.enemy_cooldown = r.float()?;
        game.enemies.clear();
        for _ in 0..r.count(40)? {
            let x = r.float()?;
            let y = r.float()?;
            let row = r.count(3)?;
            let alive = r.boolean()?;
            game.enemies.push(Enemy { x, y, row, alive });
        }
        game.bullets.clear();
        for _ in 0..r.count(128)? {
            game.bullets.push(Bullet {
                x: r.float()?,
                y: r.float()?,
                enemy: r.boolean()?,
            });
        }
        game.blocks.clear();
        for _ in 0..r.count(384)? {
            game.blocks.push(Block {
                x: r.float()?,
                y: r.float()?,
                alive: r.boolean()?,
            });
        }
        game.particles.clear();
        for _ in 0..r.count(1024)? {
            game.particles.push(Particle {
                x: r.float()?,
                y: r.float()?,
                vx: r.float()?,
                vy: r.float()?,
                life: r.float()?,
            });
        }
        if r.1 != bytes.len() {
            return None;
        }
        Some(game)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn snapshots_resume_the_same_simulation() {
        let mut game = Game::new();
        game.play();
        for _ in 0..90 {
            game.step(
                1. / 120.,
                Input {
                    fire: true,
                    ..Input::default()
                },
            );
        }
        let bytes = game.checkpoint();
        let mut restored = Game::restore(&bytes).unwrap();
        assert_eq!(restored.checkpoint(), bytes);
        for _ in 0..30 {
            game.step(1. / 120., Input::default());
            restored.step(1. / 120., Input::default());
        }
        assert_eq!(restored.checkpoint(), game.checkpoint());
        assert!(Game::restore(&bytes[..32]).is_none());
        assert!(Game::restore(b"INV2").is_none());
    }
}
