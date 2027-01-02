mod assets;
use bevy::{
    prelude::*,
    render::{RenderPlugin, renderer::*, settings::RenderCreation},
    window::{PrimaryWindow, RawHandleWrapper, WindowWrapper},
};
use wgpu::rwh::*;
wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"),world:"guest",generate_all,pub_export_macro:true,default_bindings_module:"bevy_druid"});
use druid::openui::{animation, host, viewport};

struct Canvas(u32);
impl HasWindowHandle for Canvas {
    fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
        // SAFETY: the Web variant carries only the host-issued numeric ID. No pointers.
        Ok(unsafe { WindowHandle::borrow_raw(WebWindowHandle::new(self.0).into()) })
    }
}
impl HasDisplayHandle for Canvas {
    fn display_handle(&self) -> Result<DisplayHandle<'_>, HandleError> {
        Ok(DisplayHandle::web())
    }
}
pub fn run(surface: u32, configure: fn(&mut App)) {
    std::panic::set_hook(Box::new(|e| host::log(&format!("panic {e}"))));
    wit_bindgen::spawn_local(async move {
        let start = animation::now();
        let instance = backend::instance();
        let adapter = instance
            .request_adapter(&Default::default())
            .await
            .expect("WebGPU adapter");
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                required_limits: wgpu::Limits::default().or_worse_values_from(&adapter.limits()),
                ..default()
            })
            .await
            .expect("WebGPU device");
        let resources = RenderCreation::manual(
            RenderDevice::from(device),
            RenderQueue::new(queue),
            RenderAdapterInfo::new(adapter.get_info()),
            RenderAdapter::new(adapter),
            RenderInstance::new(instance),
        );
        let mut app = App::new();
        assets::register(&mut app);
        app.add_plugins(
            DefaultPlugins
                .build()
                .disable::<bevy::app::PanicHandlerPlugin>()
                .set(RenderPlugin {
                    render_creation: resources,
                    synchronous_pipeline_compilation: true,
                    ..default()
                }),
        );
        app.add_plugins(input::DruidInputPlugin);
        configure(&mut app);
        let handle = RawHandleWrapper::new(&WindowWrapper::new(Canvas(surface))).unwrap();
        let world = app.world_mut();
        let id = world
            .query_filtered::<Entity, With<PrimaryWindow>>()
            .single(world)
            .unwrap();
        world.entity_mut(id).insert(handle);
        app.finish();
        app.cleanup();
        host::log(&format!("Druid running in {} ms", animation::now() - start));
        while let Ok(_now) = animation::next_frame().await {
            let size = viewport::get_metrics();
            let w = (size.width * size.pixel_ratio).round().max(1.) as u32;
            let h = (size.height * size.pixel_ratio).round().max(1.) as u32;
            let world = app.world_mut();
            let mut window = world.get_mut::<Window>(id).unwrap();
            let scale_changed = window.scale_factor() != size.pixel_ratio;
            if scale_changed {
                window.resolution.set_scale_factor(size.pixel_ratio);
            }
            if scale_changed || window.physical_width() != w || window.physical_height() != h {
                window.resolution.set_physical_resolution(w, h);
                world.write_message(bevy::window::WindowResized {
                    window: id,
                    width: size.width,
                    height: size.height,
                });
            }
            web_task::tick();
            app.update();
            #[cfg(feature="editor-bindings")]
            {
                static READY:std::sync::Once=std::sync::Once::new();
                READY.call_once(||host::log("Druid editor frame ready"));
            }
        }
    });
}

// Called only when a dependency attempts to use a browser-only API.
#[unsafe(no_mangle)]
pub extern "C" fn druid_forbidden(index: u32) {
    panic!("Disabled browser import {index}");
}

#[doc(hidden)]
pub mod input;

/// Export Druid's canvas lifecycle around an ordinary Bevy app configurator.
#[macro_export]
macro_rules! game {
    ($configure:path) => {
        struct DruidGame;
        impl $crate::exports::druid::openui::canvas_client::Guest for DruidGame {
            async fn init(surface: u32) {
                $crate::run(surface, $configure);
            }
        }
        impl $crate::exports::druid::openui::viewport_client::Guest for DruidGame {
            async fn resize(_: $crate::druid::openui::viewport::Metrics) {}
        }
        impl $crate::exports::druid::openui::keyboard::Guest for DruidGame {
            async fn handle_event(event: $crate::exports::druid::openui::keyboard::KeyEvent) {
                $crate::input::key(event)
            }
        }
        impl $crate::exports::druid::openui::pointer::Guest for DruidGame {
            async fn handle_event(event: $crate::exports::druid::openui::pointer::PointerEvent) {
                $crate::input::pointer(event)
            }
        }
        $crate::export!(DruidGame);
    };
}

mod backend;

#[cfg(feature="entity")]
pub mod entity {
    // Definition metadata uses the exact Druid 0.2 WIT records.
    wit_bindgen::generate!({
        path:"content",
        world:"definitions",
        generate_all,
    });
    pub use druid::entity::model::*;
}
#[cfg(feature="brush")]
pub mod brush;
