//! Responsive presentation geometry. Simulation and checkpoints keep their own coordinates.
#[derive(Clone, Copy)]
pub struct Bounds {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}
impl Bounds {
    pub fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.x && x < self.x + self.width && y >= self.y && y < self.y + self.height
    }
}
pub struct Layout {
    pub width: f32,
    pub height: f32,
    pub field: Bounds,
    pub buttons: Vec<Bounds>,
    world_top: f32,
    world_bottom: f32,
}
impl Layout {
    pub fn new(width: f32, height: f32, count: usize, world_top: f32, world_bottom: f32) -> Self {
        let columns = if width < 640. {
            if count == 4 {
                2
            } else {
                count.min(3)
            }
        } else {
            count
        };
        let rows = count.div_ceil(columns);
        let button_height = if height < 420. { 44. } else { 48. };
        let bottom = if height < 420. { 12. } else { 32. };
        let controls_top = height - bottom - rows as f32 * (button_height + 8.);
        let compact_navigation = height <= 480. && width >= 640.;
        let right = if compact_navigation { 192. } else { 104. };
        let button_width = (width - right - (columns - 1) as f32 * 8.) / columns as f32;
        let buttons = (0..count)
            .map(|i| Bounds {
                x: 16. + (i % columns) as f32 * (button_width + 8.),
                y: controls_top + (i / columns) as f32 * (button_height + 8.),
                width: button_width,
                height: button_height,
            })
            .collect();
        let top = 100.;
        // Keep gameplay above the floating navigation; touch buttons use its left side.
        let field_bottom = if compact_navigation {
            controls_top
        } else {
            controls_top.min(height - 188.)
        };
        Self {
            width,
            height,
            buttons,
            field: Bounds {
                x: 16.,
                y: top,
                width: width - 32.,
                height: (field_bottom - top - 20.).max(40.),
            },
            world_top,
            world_bottom,
        }
    }
    pub fn point(&self, x: f32, y: f32) -> (f32, f32) {
        (
            self.field.x + x / 960. * self.field.width,
            self.field.y
                + (y - self.world_top) / (self.world_bottom - self.world_top) * self.field.height,
        )
    }
    pub fn world(&self, x: f32, y: f32) -> (f32, f32) {
        (
            (x - self.field.x) / self.field.width * 960.,
            self.world_top
                + (y - self.field.y) / self.field.height * (self.world_bottom - self.world_top),
        )
    }
    pub fn hit(&self, x: f32, y: f32) -> Option<usize> {
        self.buttons.iter().position(|bounds| bounds.contains(x, y))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn portrait_controls_are_touch_sized_and_field_uses_the_height() {
        for (w, h) in [
            (320., 568.),
            (390., 844.),
            (430., 932.),
            (844., 390.),
            (1440., 900.),
        ] {
            for count in [2, 4, 6] {
                let l = Layout::new(w, h, count, 50., 600.);
                assert!(l.field.height > h * 0.25);
                let nav_top = h - 20. - if h <= 480. && w >= 640. { 60. } else { 156. };
                assert!(l.field.y + l.field.height <= nav_top);
                for (i, b) in l.buttons.iter().enumerate() {
                    assert!(b.width >= 44. && b.height >= 44.);
                    assert!(b.y + b.height <= h && b.x + b.width <= w - 80.);
                    assert_eq!(l.hit(b.x + b.width / 2., b.y + 20.), Some(i));
                }
                let (x, y) = l.point(320., 400.);
                let p = l.world(x, y);
                assert!((p.0 - 320.).abs() < 0.001 && (p.1 - 400.).abs() < 0.001);
            }
        }
    }
}
