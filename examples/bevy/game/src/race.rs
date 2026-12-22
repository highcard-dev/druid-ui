pub const GATES: usize = 18;
pub const FIRST: f32 = 14.;
pub const GAP: f32 = 16.;
pub const LANE: f32 = 2.45;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Phase {
    Dock,
    Racing,
    Paused,
    Wrecked,
    Finished,
}

pub fn route(i: usize) -> i32 {
    [0, 1, 0, -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, -1, 0, 1][i]
}
pub fn reef(i: usize) -> i32 {
    let gold = route(i);
    if gold == 0 {
        if i % 2 == 0 { -1 } else { 1 }
    } else {
        -gold
    }
}

pub struct Race {
    pub phase: Phase,
    pub distance: f32,
    pub x: f32,
    pub lane: i32,
    pub next: usize,
    pub rings: usize,
    pub hull: usize,
    pub streak: usize,
    pub points: usize,
    pub best: usize,
    pub flash: f32,
    pub hit: bool,
}
impl Default for Race {
    fn default() -> Self {
        Self {
            phase: Phase::Dock,
            distance: 0.,
            x: 0.,
            lane: 0,
            next: 0,
            rings: 0,
            hull: 3,
            streak: 0,
            points: 0,
            best: 0,
            flash: 0.,
            hit: false,
        }
    }
}
impl Race {
    pub fn start(&mut self) {
        *self = Self {
            phase: Phase::Racing,
            best: self.best,
            ..Self::default()
        };
    }
    pub fn steer(&mut self, step: i32) {
        self.lane = (self.lane + step).clamp(-1, 1)
    }
    pub fn tick(&mut self, dt: f32) {
        if self.phase != Phase::Racing {
            return;
        }
        self.flash = (self.flash - dt).max(0.);
        let dx = self.lane as f32 * LANE - self.x;
        self.x += dx.clamp(-dt * 17., dt * 17.);
        self.distance += dt * (12. + self.next as f32 * 0.52);
        if self.distance < FIRST + GAP * self.next as f32 {
            return;
        }
        let i = self.next;
        self.next += 1;
        let collected = (self.x - route(i) as f32 * LANE).abs() < 1.1;
        self.hit = (self.x - reef(i) as f32 * LANE).abs() < 1.12;
        if collected {
            self.rings += 1;
            self.streak += 1;
            self.points += 100 * self.streak.min(5);
            self.flash = 0.36;
        } else {
            self.streak = 0;
            if self.hit {
                self.hull -= 1;
                self.flash = 0.45;
            }
        }
        self.best = self.best.max(self.points);
        if self.hull == 0 {
            self.phase = Phase::Wrecked
        } else if self.next == GATES {
            self.phase = Phase::Finished
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn perfect_route_and_retry() {
        let mut race = Race::default();
        race.start();
        for _ in 0..2400 {
            if race.next == GATES {
                break;
            }
            race.lane = route(race.next);
            race.tick(1. / 60.);
        }
        assert_eq!(race.phase, Phase::Finished);
        assert_eq!(race.rings, GATES);
        assert_eq!(race.points, 8000);
        race.start();
        assert_eq!(race.best, 8000);
        assert_eq!(race.points, 0);
    }
    #[test]
    fn pause_and_crash() {
        let mut r = Race::default();
        r.phase = Phase::Paused;
        r.tick(1.);
        assert_eq!(r.distance, 0.);
        r.start();
        for _ in 0..500 {
            r.lane = reef(r.next);
            r.tick(1. / 60.);
        }
        assert_eq!(r.phase, Phase::Wrecked);
        assert_eq!(r.next, 3);
        assert_eq!(r.hull, 0);
    }
}
