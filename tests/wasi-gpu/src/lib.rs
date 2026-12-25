wit_bindgen::generate!({path:env!("DRUID_WIT_PATH"),generate_all});
use druid::openui::{animation, gpu_surface, host};
use wasi::webgpu::webgpu as w;
struct App;
impl exports::druid::openui::canvas_client::Guest for App {
    async fn init(surface: u32) {
        wit_bindgen::spawn_local(async move {
            let gpu = w::get_gpu();
            let adapter = gpu.request_adapter(None).await.unwrap();
            let device = adapter.request_device(None).await.unwrap();
            let context = gpu_surface::open(surface).unwrap();
            let format = gpu.get_preferred_canvas_format();
            context.configure(&w::GpuCanvasConfiguration {
                device: &device,
                format,
                usage: None,
                view_formats: None,
                color_space: None,
                tone_mapping: None,
                alpha_mode: None,
            });
            let shader = device.create_shader_module(&w::GpuShaderModuleDescriptor {
                code: r#"
 @vertex fn vertex(@builtin(vertex_index) n:u32) -> @builtin(position) vec4f {
   let p = array<vec2f,3>(vec2f(-0.75,-0.75),vec2f(0.75,-0.75),vec2f(0,0.75));
   return vec4f(p[n],0.,1.);
 }
 @fragment fn fragment()->@location(0) vec4f {return vec4f(0.,1.,0.,1.);}
 "#
                .into(),
                compilation_hints: None,
                label: None,
            });
            let pipeline = device
                .create_render_pipeline_async(w::GpuRenderPipelineDescriptor {
                    vertex: w::GpuVertexState {
                        buffers: None,
                        module: &shader,
                        entry_point: None,
                        constants: None,
                    },
                    fragment: Some(w::GpuFragmentState {
                        targets: vec![Some(w::GpuColorTargetState {
                            format,
                            blend: None,
                            write_mask: None,
                        })],
                        module: &shader,
                        entry_point: None,
                        constants: None,
                    }),
                    layout: w::GpuLayoutMode::Auto,
                    primitive: None,
                    depth_stencil: None,
                    multisample: None,
                    label: None,
                })
                .await
                .unwrap();
            let q = device.queue();
            for i in 0..150 {
                animation::next_frame().await.unwrap();
                let target = context.get_current_texture().create_view(None);
                let enc = device.create_command_encoder(None);
                let desc = w::GpuRenderPassDescriptor {
                    color_attachments: vec![Some(w::GpuRenderPassColorAttachment {
                        view: &target,
                        resolve_target: None,
                        depth_slice: None,
                        clear_value: Some(w::GpuColor {
                            r: if i < 60 { 1. } else { 0. },
                            g: 0.,
                            b: 0.,
                            a: 1.,
                        }),
                        load_op: w::GpuLoadOp::Clear,
                        store_op: w::GpuStoreOp::Store,
                    })],
                    depth_stencil_attachment: None,
                    occlusion_query_set: None,
                    timestamp_writes: None,
                    max_draw_count: None,
                    label: None,
                };
                let pass = enc.begin_render_pass(&desc);
                pass.set_pipeline(&pipeline);
                if i >= 60 {
                    pass.draw(3, None, None, None);
                }
                pass.end();
                q.submit(&[&enc.finish(None)]);
                if i == 0 {
                    q.on_submitted_work_done().await;
                    host::log("WASI GPU RED");
                }
                if i == 149 {
                    q.on_submitted_work_done().await;
                    host::log("WASI GPU OK");
                }
            }
        });
    }
}
export!(App);
impl exports::druid::openui::viewport_client::Guest for App {
    async fn resize(_: exports::druid::openui::viewport_client::Metrics) {}
}
