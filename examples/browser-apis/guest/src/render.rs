use crate::druid::openui::canvas;
/// Fit logical drawing coordinates into a high-DPI surface without stretching gameplay.
pub fn draw(
    surface: u32,
    width: f32,
    height: f32,
    commands: &[canvas::DrawCommand],
) -> Result<(), String> {
    let m = canvas::get_metrics(surface)?;
    let scale = (m.backing_width as f32 / width).min(m.backing_height as f32 / height);
    let ox = (m.backing_width as f32 - width * scale) / 2.;
    let oy = (m.backing_height as f32 - height * scale) / 2.;
    let point = |p: &canvas::Point| canvas::Point {
        x: ox + p.x * scale,
        y: oy + p.y * scale,
    };
    let rect = |r: &canvas::Rect| canvas::Rect {
        x: ox + r.x * scale,
        y: oy + r.y * scale,
        width: r.width * scale,
        height: r.height * scale,
    };
    let converted: Vec<_> = commands
        .iter()
        .map(|command| match command {
            canvas::DrawCommand::Clear(r) => canvas::DrawCommand::Clear(rect(r)),
            canvas::DrawCommand::FillRect(r) => {
                canvas::DrawCommand::FillRect(canvas::PaintedRect {
                    bounds: rect(&r.bounds),
                    color: r.color.clone(),
                })
            }
            canvas::DrawCommand::StrokeRect(r) => {
                canvas::DrawCommand::StrokeRect(canvas::PaintedRect {
                    bounds: rect(&r.bounds),
                    color: r.color.clone(),
                })
            }
            canvas::DrawCommand::MoveTo(p) => canvas::DrawCommand::MoveTo(point(p)),
            canvas::DrawCommand::LineTo(p) => canvas::DrawCommand::LineTo(point(p)),
            canvas::DrawCommand::LineWidth(w) => canvas::DrawCommand::LineWidth(w * scale),
            canvas::DrawCommand::FillText(t) => canvas::DrawCommand::FillText(canvas::Text {
                value: t.value.clone(),
                at: point(&t.at),
                font: t
                    .font
                    .split_whitespace()
                    .map(|word| {
                        word.strip_suffix("px")
                            .and_then(|v| v.parse::<f32>().ok())
                            .map(|v| format!("{}px", v * scale))
                            .unwrap_or_else(|| word.into())
                    })
                    .collect::<Vec<_>>()
                    .join(" "),
                color: t.color.clone(),
            }),
            other => other.clone(),
        })
        .collect();
    canvas::draw(surface, &converted)
}
pub fn rectangles(
    surface: u32,
    width: f32,
    height: f32,
    rects: &[f32],
    color: &str,
) -> Result<(), String> {
    let m = canvas::get_metrics(surface)?;
    let s = (m.backing_width as f32 / width).min(m.backing_height as f32 / height);
    let ox = (m.backing_width as f32 - width * s) / 2.;
    let oy = (m.backing_height as f32 - height * s) / 2.;
    let data: Vec<_> = rects
        .chunks_exact(4)
        .flat_map(|r| [ox + r[0] * s, oy + r[1] * s, r[2] * s, r[3] * s])
        .collect();
    canvas::fill_rects(surface, &data, color)
}
