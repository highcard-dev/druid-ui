const d = @import("druid");
const settings = @import("settings.zig");
const std = @import("std");
extern "c" fn calloc(usize, usize) ?*anyopaque;
extern "c" fn free(?*anyopaque) void;
// Per-task storage is shared with the generated C ABI, not a global pending call.
const Task = extern struct {
    init: bool,
    action: d.druid_string_t,
    params: d.druid_string_t,
    result: d.druid_openui_host_result_string_string_t,
    subtask: u32,
    set: u32,
};
fn finish(task: *Task) u32 {
    var key: d.druid_string_t = undefined;
    const action = task.action.ptr[0..task.action.len];
    d.druid_string_set(&key, if (task.init) "$init" else if (std.mem.eql(u8, action, "First")) "$first" else if (std.mem.eql(u8, action, "Second")) "$second" else "$message");
    if (task.result.is_err) {
        d.druid_openui_host_log(&task.result.val.err);
        var err: d.druid_string_t = undefined;
        d.druid_string_set(&err, "\"Host rejected the request\"");
        d.druid_openui_state_set_value(&key, &err);
    } else d.druid_openui_state_set_value(&key, &task.result.val.ok);
    d.druid_openui_host_result_string_string_free(&task.result);
    if (task.subtask != 0) {
        d.druid_waitable_join(task.subtask, 0);
        d.druid_subtask_drop(task.subtask);
    }
    if (task.set != 0) d.druid_waitable_set_drop(task.set);
    d.druid_string_free(&task.action);
    d.druid_string_free(&task.params);
    const init = task.init;
    free(task);
    d.druid_context_set_0(null);
    if (init) d.exports_druid_openui_client_init_return() else d.exports_druid_openui_client_handle_action_return();
    return d.DRUID_CALLBACK_CODE_EXIT;
}
fn start(task: *Task) u32 {
    d.druid_context_set_0(task);
    var operation: d.druid_string_t = undefined;
    d.druid_string_set(&operation, "echo");
    const status = d.druid_openui_host_call(operation, task.params, &task.result);
    task.subtask = status >> 4;
    if ((status & 0xf) == d.DRUID_SUBTASK_RETURNED) return finish(task);
    task.set = d.druid_waitable_set_new();
    d.druid_waitable_join(task.subtask, task.set);
    return 2 | (task.set << 4);
}
fn callback(event: *d.druid_event_t) u32 {
    const task: *Task = @ptrCast(@alignCast(d.druid_context_get_0().?));
    if (event.event == d.DRUID_EVENT_SUBTASK and event.code == d.DRUID_SUBTASK_RETURNED) return finish(task);
    return 2 | (task.set << 4);
}
export fn exports_druid_openui_client_init() u32 {
    const task: *Task = @ptrCast(@alignCast(calloc(1, @sizeOf(Task)) orelse @trap()));
    task.init = true;
    var key: d.druid_string_t = undefined;
    var seed: d.druid_string_t = undefined;
    d.druid_string_set(&key, "$seed");
    if (d.druid_openui_state_get_value(&key, &seed)) {
        var decorated: d.druid_string_t = undefined;
        d.example_native_extension_decorate(&seed, &decorated);
        d.druid_string_set(&key, "$copied");
        d.druid_openui_state_set_value(&key, &decorated);
        d.druid_string_free(&decorated);
        d.druid_string_free(&seed);
    }
    d.druid_string_dup(&task.params, settings.initial_json);
    return start(task);
}
export fn exports_druid_openui_client_init_callback(event: *d.druid_event_t) u32 {
    return callback(event);
}
export fn exports_druid_openui_client_handle_action(action: *d.druid_string_t, params: *d.druid_string_t) u32 {
    const task: *Task = @ptrCast(@alignCast(calloc(1, @sizeOf(Task)) orelse @trap()));
    task.action = action.*;
    task.params = params.*;
    return start(task);
}
export fn exports_druid_openui_client_handle_action_callback(event: *d.druid_event_t) u32 {
    return callback(event);
}
