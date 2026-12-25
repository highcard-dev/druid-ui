// Device codecs and drivetrain, deliberately independent of WIT and the DOM.
#[derive(Default, Debug, PartialEq)]
pub struct Sample {
    pub watts: Option<i16>,
    pub rpm: Option<f64>,
    pub speed: Option<f64>,
    pub hr: Option<u8>,
    pub distance: Option<u32>,
    pub resistance: Option<f64>,
}
fn pop<const N: usize>(data: &mut &[u8]) -> Option<[u8; N]> {
    let (a, b) = data.split_at_checked(N)?;
    *data = b;
    a.try_into().ok()
}
fn word(data: &mut &[u8]) -> Option<u16> {
    Some(u16::from_le_bytes(pop(data)?))
}
pub fn indoor(mut data: &[u8]) -> Option<Sample> {
    let flags = word(&mut data)?;
    let mut s = Sample::default();
    if flags & 1 == 0 {
        s.speed = Some(word(&mut data)? as f64 / 100.)
    }
    if flags & 2 != 0 {
        word(&mut data)?;
    }
    if flags & 4 != 0 {
        s.rpm = Some(word(&mut data)? as f64 / 2.)
    }
    if flags & 8 != 0 {
        word(&mut data)?;
    }
    if flags & 16 != 0 {
        let [a, b, c] = pop(&mut data)?;
        s.distance = Some(u32::from_le_bytes([a, b, c, 0]))
    }
    if flags & 32 != 0 {
        s.resistance = Some(word(&mut data)? as i16 as f64 / 10.)
    }
    if flags & 64 != 0 {
        s.watts = Some(word(&mut data)? as i16)
    }
    if flags & 128 != 0 {
        word(&mut data)?;
    }
    if flags & 256 != 0 {
        pop::<5>(&mut data)?;
    }
    if flags & 512 != 0 {
        s.hr = Some(pop::<1>(&mut data)?[0])
    }
    Some(s)
}
#[derive(Default)]
pub struct Cranks {
    last: Option<(u16, u16)>,
}
impl Cranks {
    pub fn parse(&mut self, mut data: &[u8], power: bool) -> Option<Sample> {
        let mut s = Sample::default();
        let has_crank = if power {
            let f = word(&mut data)?;
            s.watts = Some(word(&mut data)? as i16);
            if f & 1 != 0 {
                pop::<1>(&mut data)?;
            }
            if f & 4 != 0 {
                word(&mut data)?;
            }
            if f & 16 != 0 {
                pop::<6>(&mut data)?;
            }
            f & 32 != 0
        } else {
            let [f] = pop(&mut data)?;
            if f & 1 != 0 {
                pop::<6>(&mut data)?;
            }
            f & 2 != 0
        };
        if has_crank {
            let n = word(&mut data)?;
            let t = word(&mut data)?;
            if let Some((old, time)) = self.last.replace((n, t)) {
                let dt = t.wrapping_sub(time);
                if dt > 0 {
                    let rpm = n.wrapping_sub(old) as f64 * 61440. / dt as f64;
                    if rpm < 300. {
                        s.rpm = Some(rpm)
                    }
                }
            }
        }
        Some(s)
    }
}
pub fn range(b: &[u8]) -> Option<(i16, i16, i32)> {
    let mut b = b;
    Some((
        word(&mut b)? as i16,
        word(&mut b)? as i16,
        word(&mut b)? as i32,
    ))
}
pub fn target(op: u8, n: i16, limits: Option<(i16, i16, i32)>) -> Option<Vec<u8>> {
    let (min, max, step) = limits?;
    if n < min || n > max || step == 0 || (n as i32 - min as i32) % step != 0 {
        return None;
    }
    let [a, b] = n.to_le_bytes();
    Some(vec![op, a, b])
}
pub fn road(percent: f64) -> Vec<u8> {
    let [a, b] = ((percent.clamp(-6., 8.) * 100.).round() as i16).to_le_bytes();
    vec![0x11, 0, 0, a, b, 40, 51]
}
pub fn ratio(gear: u8) -> f64 {
    0.75 * (5.0_f64 / 0.75).powf((gear.clamp(1, 24) - 1) as f64 / 23.)
}
pub struct Road {
    pub speed: f64,
    pub load: f64,
}
impl Road {
    pub fn advance(
        &mut self,
        watts: f64,
        grade: f64,
        gear: f64,
        physical: f64,
        trainer_speed: f64,
        dt: f64,
    ) {
        // 85 kg rider and bike, 0.004 rolling coefficient, 0.51 kg/m wind coefficient.
        let weight = 85. * 9.81;
        let drag = |v: f64| 0.255 * v * v;
        let force = weight * (grade / 100. + 0.004) + drag(self.speed);
        self.speed =
            (self.speed + dt * (watts.max(0.) / self.speed.max(2.) - force) / 85.).clamp(0., 35.);
        let desired =
            100. * ((force.max(3.) * gear / physical - drag(trainer_speed)) / weight - 0.004);
        self.load += (desired.clamp(-6., 8.) - self.load).clamp(-dt * 2., dt * 2.);
    }
}
fn var(data: &mut &[u8]) -> Option<u32> {
    let mut value = 0;
    for shift in (0..35).step_by(7) {
        let [x] = pop(data)?;
        if shift == 28 && x > 15 {
            return None;
        }
        value |= ((x & 127) as u32) << shift;
        if x < 128 {
            return Some(value);
        }
    }
    None
}
fn block<'a>(data: &mut &'a [u8]) -> Option<&'a [u8]> {
    let len = var(data)? as usize;
    let (head, rest) = data.split_at_checked(len)?;
    *data = rest;
    Some(head)
}
#[derive(Default, Clone, Copy, Debug, PartialEq)]
pub struct Handlebars {
    pub buttons: u32,
    pub levers: [i32; 4],
}
/// Guest-local gamepad view. Buttons 0..3 follow the four face keys,
/// 4/5 are down/up shifts and 12..15 follow the standard D-pad order.
/// Keep the two signed lever axes separate until the rider maps their direction.
pub struct Gamepad {
    pub buttons: [bool; 16],
    pub axes: [f32; 2],
}
impl Handlebars {
    pub fn gamepad(&self) -> Gamepad {
        let masks = [16, 32, 64, 128, 0x300, 0x3000, 0, 0, 0, 0, 0, 0, 2, 8, 1, 4];
        Gamepad {
            buttons: masks.map(|m| self.buttons & m != 0),
            axes: [self.levers[0] as f32 / 100., self.levers[1] as f32 / 100.],
        }
    }
    fn lever(&mut self, mut field: &[u8]) -> Option<()> {
        let mut index = 0;
        let mut val = 0;
        while !field.is_empty() {
            match var(&mut field)? {
                8 => index = var(&mut field)? as usize,
                16 => {
                    let v = var(&mut field)?;
                    val = ((v >> 1) as i32) ^ -((v & 1) as i32)
                }
                _ => return None,
            }
        }
        *self.levers.get_mut(index)? = val.clamp(-100, 100);
        Some(())
    }
    pub fn update(&mut self, mut data: &[u8]) -> Option<i8> {
        if pop::<1>(&mut data)? != [0x23] {
            return None;
        }
        let mut next = *self;
        while !data.is_empty() {
            match var(&mut data)? {
                8 => next.buttons = !var(&mut data)?,
                18 => {
                    let mut group = block(&mut data)?;
                    while !group.is_empty() {
                        if var(&mut group)? != 10 {
                            return None;
                        }
                        next.lever(block(&mut group)?)?;
                    }
                }
                // Ride 2 sends repeated lever messages directly in field 3.
                26 => next.lever(block(&mut data)?)?,
                _ => return None,
            }
        }
        let down = next.buttons & !self.buttons;
        *self = next;
        Some(i8::from(down & 0x3000 != 0) - i8::from(down & 0x300 != 0))
    }
    pub fn labels(&self) -> String {
        [
            "←", "↑", "→", "↓", "A", "B", "Y", "Z", "−", "−", "L1", "L2", "+", "+", "R1", "R2",
        ]
        .iter()
        .enumerate()
        .filter_map(|(i, s)| (self.buttons & (1 << i) != 0).then_some(*s))
        .collect::<Vec<_>>()
        .join(" ")
    }
}
// Ride controllers can mirror the same physical press. Compare device
// timestamps because the guest drains the two notification queues separately.
#[derive(Default)]
pub struct Shifts {
    last: Option<(usize, i8, f64)>,
}
impl Shifts {
    pub fn accept(&mut self, source: usize, step: i8, ms: f64) -> bool {
        if step == 0 {
            return false;
        }
        if self
            .last
            .is_some_and(|(other, n, t)| other != source && step == n && (ms - t).abs() < 100.)
        {
            return false;
        }
        self.last = Some((source, step, ms));
        true
    }
}
pub fn fan_speed(percent: u8) -> Vec<u8> {
    vec![2, percent.min(100), 0, 0]
}
pub fn feedback(packet: &[u8]) -> Option<u8> {
    match packet {
        [0xfd, _, n, 4, ..] if *n <= 100 => Some(*n),
        [0xfd, _, _, 1, ..] => Some(0),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ride_two() {
        let mut pad = Handlebars::default();
        let mut frame = [
            0x23, 8, 0xef, 255, 255, 255, 15, 26, 4, 8, 0, 16, 0, 26, 4, 8, 1, 16, 0,
        ];
        assert_eq!(pad.update(&frame), Some(0));
        assert_eq!(pad.labels(), "A");
        frame[2] = 255;
        frame[18] = 99;
        assert_eq!(pad.update(&frame), Some(0));
        assert_eq!(pad.levers, [0, -50, 0, 0]);
        assert_eq!(pad.buttons, 0);
        let mut shifts = Shifts::default();
        assert!(shifts.accept(0, 1, 150.));
        assert!(!shifts.accept(1, 1, 142.));
        assert!(shifts.accept(0, 1, 201.));
        assert!(shifts.accept(1, -1, 205.));
    }
    #[test]
    fn bike() {
        let b = [0x54, 2, 0xb8, 0xb, 170, 0, 1, 2, 0, 0, 0, 140];
        let s = indoor(&b).unwrap();
        assert_eq!(s.watts, Some(0));
        assert_eq!(s.rpm, Some(85.));
        assert_eq!(s.distance, Some(513));
        assert_eq!(s.speed, Some(30.));
        assert_eq!(s.hr, Some(140));
        for i in 0..b.len() {
            assert!(indoor(&b[..i]).is_none())
        }
    }
    #[test]
    fn rollover() {
        let mut c = Cranks::default();
        c.parse(&[2, 255, 255, 0, 254], false);
        assert_eq!(c.parse(&[2, 0, 0, 0, 2], false).unwrap().rpm, Some(60.))
    }
    #[test]
    fn commands() {
        assert_eq!(road(-2.), [17, 0, 0, 56, 255, 40, 51]);
        assert_eq!(target(5, 201, Some((0, 500, 5))), None);
        assert_eq!(target(5, 300, Some((0, 500, 5))).unwrap(), [5, 44, 1]);
        assert_eq!(feedback(&[253, 1, 35, 4]), Some(35));
        assert_eq!(fan_speed(110)[1], 100)
    }
    #[test]
    fn ride() {
        let mut c = Handlebars::default();
        let b = [35, 8, 255, 223, 255, 255, 15, 18, 6, 10, 4, 8, 1, 16, 99];
        assert_eq!(c.update(&b), Some(1));
        assert_eq!(c.update(&b), Some(0));
        assert_eq!(c.levers[1], -50);
        assert!(c.gamepad().buttons[5]);
        assert_eq!(c.gamepad().axes[1], -0.5);
        assert_eq!(c.update(&[35, 8, 128]), None)
    }
    #[test]
    fn gears() {
        let mut r = Road {
            speed: 5.,
            load: 0.,
        };
        for i in 1..24 {
            assert!(ratio(i) < ratio(i + 1))
        }
        r.advance(300., 8., 5., 2., 4., 0.5);
        assert_eq!(r.load, 1.);
    }
}
