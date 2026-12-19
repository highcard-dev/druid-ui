const d = @import("druid");

export fn exports_druid_openui_canvas_client_init(surface: u32) u32 {
    var red = [_]u8{ 255, 0, 0, 255 };
    var bytes = d.druid_list_u8_t{ .ptr = &red, .len = 4 };
    var err: d.druid_string_t = undefined;
    _ = d.druid_openui_canvas_write_pixels(surface, &bytes, 1, 1, 0, 0, &err);
    d.exports_druid_openui_canvas_client_init_return();
    return d.DRUID_CALLBACK_CODE_EXIT;
}
export fn exports_druid_openui_canvas_client_init_callback(event: *d.druid_event_t) u32 {
    _ = event;
    return d.DRUID_CALLBACK_CODE_EXIT;
}

export fn exports_druid_openui_viewport_client_resize(size: *d.exports_druid_openui_viewport_client_metrics_t) u32 {
    _ = size;
    d.exports_druid_openui_viewport_client_resize_return();
    return d.DRUID_CALLBACK_CODE_EXIT;
}
export fn exports_druid_openui_viewport_client_resize_callback(event: *d.druid_event_t) u32 {
    _ = event;
    return d.DRUID_CALLBACK_CODE_EXIT;
}

export fn exports_druid_openui_keyboard_handle_event(event: *d.exports_druid_openui_keyboard_key_event_t) u32 {
    _ = event;
    d.exports_druid_openui_keyboard_handle_event_return();
    return d.DRUID_CALLBACK_CODE_EXIT;
}
export fn exports_druid_openui_keyboard_handle_event_callback(event: *d.druid_event_t) u32 {
    _ = event;
    return d.DRUID_CALLBACK_CODE_EXIT;
}

export fn exports_druid_openui_pointer_handle_event(event: *d.exports_druid_openui_pointer_pointer_event_t) u32 {
    _ = event;
    d.exports_druid_openui_pointer_handle_event_return();
    return d.DRUID_CALLBACK_CODE_EXIT;
}
export fn exports_druid_openui_pointer_handle_event_callback(event: *d.druid_event_t) u32 {
    _ = event;
    return d.DRUID_CALLBACK_CODE_EXIT;
}
