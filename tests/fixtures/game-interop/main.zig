const d = @import("druid");
extern "c" fn calloc(usize, usize) ?*anyopaque;
extern "c" fn free(?*anyopaque) void;

fn check(value: bool) void { if (!value) @trap(); }
fn portableCalls() void {
    var name: d.druid_string_t = undefined;
    var key: d.druid_string_t = undefined;
    d.druid_string_set(&name, "default");
    d.druid_string_set(&key, "save");
    var bucket: d.wasi_keyvalue_store_own_bucket_t = undefined;
    var err: d.wasi_keyvalue_store_error_t = undefined;
    check(d.wasi_keyvalue_store_open(&name, &bucket, &err));
    const borrowed = d.wasi_keyvalue_store_borrow_bucket(bucket);
    var bytes = [_]u8{0, 255, 42};
    var data = d.druid_list_u8_t{ .ptr = &bytes, .len = bytes.len };
    check(d.wasi_keyvalue_store_method_bucket_set(borrowed, &key, &data, &err));
    var result: d.druid_option_list_u8_t = undefined;
    check(d.wasi_keyvalue_store_method_bucket_get(borrowed, &key, &result, &err));
    check(result.is_some and result.val.len == bytes.len);
    for (bytes, 0..) |byte, i| check(result.val.ptr[i] == byte);
    d.druid_option_list_u8_free(&result);
    var exists: bool = undefined;
    check(d.wasi_keyvalue_store_method_bucket_exists(borrowed, &key, &exists, &err) and exists);
    var keys: d.wasi_keyvalue_store_key_response_t = undefined;
    check(d.wasi_keyvalue_store_method_bucket_list_keys(borrowed, null, &keys, &err));
    check(keys.keys.len == 1);
    d.wasi_keyvalue_store_key_response_free(&keys);
    check(d.wasi_keyvalue_store_method_bucket_delete(borrowed, &key, &err));
    check(d.wasi_keyvalue_store_method_bucket_get(borrowed, &key, &result, &err) and !result.is_some);
    d.wasi_keyvalue_store_bucket_drop_own(bucket);
    var wall: d.wasi_clocks_wall_clock_datetime_t = undefined;
    d.wasi_clocks_wall_clock_now(&wall);
    check(wall.seconds > 0);
    const before = d.wasi_clocks_monotonic_clock_now();
    const timer = d.wasi_clocks_monotonic_clock_subscribe_duration(20_000_000);
    d.wasi_io_poll_method_pollable_block(d.wasi_io_poll_borrow_pollable(timer));
    check(d.wasi_clocks_monotonic_clock_now() - before >= 20_000_000);
    d.wasi_io_poll_pollable_drop_own(timer);
    d.wasi_random_random_get_random_bytes(16, &data);
    check(data.len == 16);
    d.druid_list_u8_free(&data);
}

const Task = extern struct {
    init: bool,
    value: d.druid_string_t,
    result: d.test_druid_interop_host_result_string_string_t,
    subtask: u32,
    set: u32,
};
fn finish(task: *Task) u32 {
    var result: d.exports_test_druid_interop_client_result_string_string_t = undefined;
    result.is_err = task.result.is_err;
    if (result.is_err) result.val.err = task.result.val.err else result.val.ok = task.result.val.ok;
    if (task.subtask != 0) {
        d.druid_waitable_join(task.subtask, 0);
        d.druid_subtask_drop(task.subtask);
    }
    if (task.set != 0) d.druid_waitable_set_drop(task.set);
    if (task.init) d.exports_test_druid_interop_client_init_return(result) else d.exports_test_druid_interop_client_handle_action_return(result);
    d.test_druid_interop_host_result_string_string_free(&task.result);
    d.druid_string_free(&task.value);
    free(task);
    d.druid_context_set_0(null);
    return d.DRUID_CALLBACK_CODE_EXIT;
}
fn start(task: *Task) u32 {
    d.druid_context_set_0(task);
    const status = d.test_druid_interop_host_delayed(task.value, &task.result);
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
export fn exports_test_druid_interop_client_init() u32 {
    portableCalls();
    const task: *Task = @ptrCast(@alignCast(calloc(1, @sizeOf(Task)) orelse @trap()));
    task.init = true;
    d.druid_string_dup(&task.value, "ready 🌳");
    return start(task);
}
export fn exports_test_druid_interop_client_init_callback(event: *d.druid_event_t) u32 { return callback(event); }
export fn exports_test_druid_interop_client_handle_action(value: *d.druid_string_t) u32 {
    const task: *Task = @ptrCast(@alignCast(calloc(1, @sizeOf(Task)) orelse @trap()));
    task.value = value.*;
    return start(task);
}
export fn exports_test_druid_interop_client_handle_action_callback(event: *d.druid_event_t) u32 { return callback(event); }
