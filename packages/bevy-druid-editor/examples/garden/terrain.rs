//! Rebuild a pickable height field from visible stamps. Each stroke contributes
//! its strongest dab per vertex, so slow drags do not build spikes.
use bevy::{mesh::VertexAttributeValues, prelude::*};

const SIZE: f32 = 60.;
const CELLS: usize = 120;
const SIDE: usize = CELLS + 1;
const STEP: f32 = SIZE / CELLS as f32;

pub struct Terrain {
    heights: Vec<f32>,
    stroke: Vec<f32>,
}

impl Terrain {
    pub fn new() -> Self {
        Self {
            heights: vec![0.; SIDE * SIDE],
            stroke: vec![0.; SIDE * SIDE],
        }
    }

    pub fn dab(&mut self, p: Vec3, radius: f32, strength: f32) {
        let center = (p.xz() + Vec2::splat(SIZE / 2.)) / STEP;
        let r = (radius / STEP).clamp(1., SIZE / STEP * 3.);
        let min = (center - r).floor().max(Vec2::ZERO).as_uvec2();
        let max = (center + r)
            .ceil()
            .min(Vec2::splat(CELLS as f32))
            .as_uvec2();
        for z in min.y..=max.y {
            for x in min.x..=max.x {
                let d2 = Vec2::new(x as f32, z as f32).distance_squared(center) / (r * r);
                let height = strength.clamp(0., 1.) * (1. - d2).max(0.).powi(2);
                let sample = &mut self.stroke[z as usize * SIDE + x as usize];
                *sample = sample.max(height);
            }
        }
    }

    pub fn finish_stroke(&mut self) {
        for (height, dab) in self.heights.iter_mut().zip(&mut self.stroke) {
            *height += std::mem::take(dab);
        }
    }

    pub fn mesh(self) -> Mesh {
        let mut mesh = Plane3d::default()
            .mesh()
            .size(SIZE, SIZE)
            .subdivisions(CELLS as u32 - 1)
            .build()
            .with_removed_attribute(Mesh::ATTRIBUTE_UV_0);
        if let Some(VertexAttributeValues::Float32x3(vertices)) =
            mesh.attribute_mut(Mesh::ATTRIBUTE_POSITION)
        {
            for (p, height) in vertices.iter_mut().zip(self.heights) {
                p[1] = height;
            }
        }
        mesh.compute_smooth_normals();
        mesh
    }
}
