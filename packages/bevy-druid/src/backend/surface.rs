use crate::backend::webgpu::{
    GpuCanvasConfiguration, GpuCanvasContext, GpuDevice, GpuQueue, GpuTexelCopyTextureInfo,
    GpuTexture, GpuTextureDescriptor,
};
use std::sync::{Arc, Mutex};
use wgpu::custom::{
    DispatchAdapter, DispatchDevice, DispatchSurfaceOutputDetail, DispatchTexture,
    SurfaceInterface, SurfaceOutputDetailInterface,
};
use wgpu::{
    CompositeAlphaMode, PresentMode, SurfaceCapabilities, SurfaceColorSpaces,
    SurfaceFormatCapabilities, SurfaceStatus, TextureFormat, TextureUsages,
};

use crate::backend::convert;
use crate::backend::device::WasdkDevice;
use crate::backend::gap::wasi_gap;
use crate::backend::texture::WasdkTexture;

/// What the view's canvas serves: its one format, presented at the view's frames, blended as
/// WebGPU's canvas blends, for drawing into, sampling and copying to and from.
pub(crate) fn capabilities(format: TextureFormat) -> SurfaceCapabilities {
    SurfaceCapabilities {
        formats: vec![format],
        format_capabilities: vec![SurfaceFormatCapabilities {
            format,
            color_spaces: SurfaceColorSpaces::SRGB,
        }],
        present_modes: vec![PresentMode::Fifo],
        alpha_modes: vec![
            CompositeAlphaMode::Opaque,
            CompositeAlphaMode::PreMultiplied,
        ],
        usages: TextureUsages::RENDER_ATTACHMENT
            | TextureUsages::TEXTURE_BINDING
            | TextureUsages::COPY_SRC
            | TextureUsages::COPY_DST,
    }
}

/// Refuses a present mode other than the view's: its frames come at the screen's refresh, which
/// is `Fifo`, and what an automatic mode falls back to.
fn check_present_mode(mode: PresentMode) {
    match mode {
        PresentMode::Fifo | PresentMode::AutoVsync | PresentMode::AutoNoVsync => {}
        other => wasi_gap(format_args!(
            "the present mode {other:?}: a view presents at its frames"
        )),
    }
}

/// The surface behind a [`wgpu::Surface`] on a view: `surface.as_custom::<WasdkSurface>()`.
#[derive(Debug)]
pub struct WasdkSurface {
    context: Arc<GpuCanvasContext>,
    target: Mutex<Option<Arc<Target>>>,
    /// The one format the view's canvas is drawn in.
    format: TextureFormat,
}

impl WasdkSurface {
    /// A surface on `view`, through a canvas context of its own, drawn in `format`.
    pub(crate) fn new(id: u32, format: TextureFormat) -> WasdkSurface {
        WasdkSurface {
            context: crate::backend::druid::openui::gpu_surface::open(id)
                .expect("open Druid canvas")
                .into(),
            target: Mutex::default(),
            format,
        }
    }
}

impl SurfaceInterface for WasdkSurface {
    fn get_capabilities(&self, _adapter: &DispatchAdapter) -> SurfaceCapabilities {
        capabilities(self.format)
    }

    /// Sets the view's canvas to `width` by `height`, then configures its canvas context as
    /// WebGPU's canvas is configured; the present mode and the frame latency have no counterpart,
    /// a view presenting at its frames.
    fn configure(&self, device: &DispatchDevice, config: &wgpu::SurfaceConfiguration) {
        check_present_mode(config.present_mode);

        let (color_space, tone_mapping) = convert::color_space_to_wasi(config.color_space);
        let view_formats: Vec<_> = config
            .view_formats
            .iter()
            .map(|format| convert::texture_format_to_wasi(*format))
            .collect();
        let owner = WasdkDevice::of_dispatch(device);
        let size = wgpu::Extent3d {
            width: config.width,
            height: config.height,
            depth_or_array_layers: 1,
        };
        // WebGPU expires swapchain textures on a browser turn. A component can
        // yield during pipeline compilation. Acquire the swapchain only at present.
        let texture = owner.device.create_texture(&GpuTextureDescriptor {
            size: convert::extent_to_wasi(size),
            mip_level_count: None,
            sample_count: None,
            dimension: None,
            format: convert::texture_format_to_wasi(config.format),
            usage: convert::texture_usages_to_wasi(config.usage | TextureUsages::COPY_SRC),
            view_formats: Some(view_formats.clone()),
            texture_binding_view_dimension: None,
            label: Some("Druid frame".into()),
        });
        *self.target.lock().unwrap() = Some(Arc::new(Target {
            device: owner.device.clone(),
            texture: texture.into(),
            context: self.context.clone(),
            size,
        }));
        self.context.configure(&GpuCanvasConfiguration {
            device: WasdkDevice::of_dispatch(device).gpu_device(),
            format: convert::texture_format_to_wasi(config.format),
            usage: Some(convert::texture_usages_to_wasi(
                config.usage | TextureUsages::COPY_DST,
            )),
            view_formats: Some(view_formats),
            color_space,
            tone_mapping,
            alpha_mode: Some(convert::alpha_mode_to_wasi(config.alpha_mode)),
        });
    }

    /// The canvas's texture for this frame, of the size configured. A lost device hands out an
    /// invalid texture, which the canvas cannot tell from a good one, so it is handed out as good:
    /// the program hears of the loss through the device.
    fn get_current_texture(
        &self,
    ) -> (
        Option<DispatchTexture>,
        SurfaceStatus,
        DispatchSurfaceOutputDetail,
    ) {
        let target = self
            .target
            .lock()
            .unwrap()
            .clone()
            .expect("unconfigured surface");
        (
            Some(DispatchTexture::custom(WasdkTexture::new(
                target.texture.clone(),
            ))),
            SurfaceStatus::Good,
            DispatchSurfaceOutputDetail::custom(WasdkSurfaceOutputDetail(target)),
        )
    }
}
#[derive(Debug)]
struct Target {
    device: Arc<GpuDevice>,
    context: Arc<GpuCanvasContext>,
    texture: Arc<GpuTexture>,
    size: wgpu::Extent3d,
}
#[derive(Debug)]
pub struct WasdkSurfaceOutputDetail(Arc<Target>);
downcast!(WasdkSurfaceOutputDetail: dispatch DispatchSurfaceOutputDetail);
impl WasdkSurfaceOutputDetail {
    pub(crate) fn present(&self, queue: &GpuQueue) {
        fn copy_info(t: &GpuTexture) -> GpuTexelCopyTextureInfo<'_> {
            GpuTexelCopyTextureInfo {
                texture: t,
                mip_level: None,
                origin: None,
                aspect: None,
            }
        }
        let target = &self.0;
        let encoder = target.device.create_command_encoder(None);
        let output = target.context.get_current_texture();
        if output.width() != target.size.width || output.height() != target.size.height {
            return;
        }
        encoder.copy_texture_to_texture(
            &copy_info(&target.texture),
            &copy_info(&output),
            convert::extent_to_wasi(target.size),
        );
        queue.submit(&[&encoder.finish(None)]);
    }
}
impl SurfaceOutputDetailInterface for WasdkSurfaceOutputDetail {
    fn texture_discard(&self) {}
    fn texture_release(&self) {}
}
