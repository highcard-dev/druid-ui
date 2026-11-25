#include "druid.h"
#include <stdlib.h>
#include <string.h>

static void check(bool value) { if (!value) __builtin_trap(); }

static void portable_calls(void) {
  druid_string_t name, key;
  druid_string_set(&name, "default");
  druid_string_set(&key, "save");
  wasi_keyvalue_store_own_bucket_t bucket;
  wasi_keyvalue_store_error_t error;
  check(wasi_keyvalue_store_open(&name, &bucket, &error));
  wasi_keyvalue_store_borrow_bucket_t borrowed = wasi_keyvalue_store_borrow_bucket(bucket);
  uint8_t bytes[] = {0, 255, 42};
  druid_list_u8_t data = {bytes, sizeof(bytes)};
  check(wasi_keyvalue_store_method_bucket_set(borrowed, &key, &data, &error));
  druid_option_list_u8_t result;
  check(wasi_keyvalue_store_method_bucket_get(borrowed, &key, &result, &error));
  check(result.is_some && result.val.len == sizeof(bytes) && memcmp(result.val.ptr, bytes, sizeof(bytes)) == 0);
  druid_option_list_u8_free(&result);
  bool exists;
  check(wasi_keyvalue_store_method_bucket_exists(borrowed, &key, &exists, &error) && exists);
  wasi_keyvalue_store_key_response_t keys;
  check(wasi_keyvalue_store_method_bucket_list_keys(borrowed, NULL, &keys, &error));
  check(keys.keys.len == 1);
  wasi_keyvalue_store_key_response_free(&keys);
  check(wasi_keyvalue_store_method_bucket_delete(borrowed, &key, &error));
  check(wasi_keyvalue_store_method_bucket_get(borrowed, &key, &result, &error) && !result.is_some);
  wasi_keyvalue_store_bucket_drop_own(bucket);
  wasi_clocks_wall_clock_datetime_t wall;
  wasi_clocks_wall_clock_now(&wall);
  check(wall.seconds > 0);
  uint64_t before = wasi_clocks_monotonic_clock_now();
  wasi_io_poll_own_pollable_t timer = wasi_clocks_monotonic_clock_subscribe_duration(20000000);
  wasi_io_poll_method_pollable_block(wasi_io_poll_borrow_pollable(timer));
  check(wasi_clocks_monotonic_clock_now() - before >= 20000000);
  wasi_io_poll_pollable_drop_own(timer);
  wasi_random_random_get_random_bytes(16, &data);
  check(data.len == 16);
  druid_list_u8_free(&data);
}

typedef struct {
  bool init;
  druid_string_t value;
  test_druid_interop_host_result_string_string_t result;
  uint32_t subtask, set;
} task_t;

static druid_callback_code_t finish(task_t *task) {
  exports_test_druid_interop_client_result_string_string_t result;
  result.is_err = task->result.is_err;
  if (result.is_err) result.val.err = task->result.val.err;
  else result.val.ok = task->result.val.ok;
  if (task->subtask) { druid_waitable_join(task->subtask, 0); druid_subtask_drop(task->subtask); }
  if (task->set) druid_waitable_set_drop(task->set);
  if (task->init) exports_test_druid_interop_client_init_return(result);
  else exports_test_druid_interop_client_handle_action_return(result);
  test_druid_interop_host_result_string_string_free(&task->result);
  druid_string_free(&task->value);
  free(task);
  druid_context_set_0(NULL);
  return DRUID_CALLBACK_CODE_EXIT;
}
static druid_callback_code_t start(task_t *task) {
  druid_context_set_0(task);
  druid_subtask_status_t status = test_druid_interop_host_delayed(task->value, &task->result);
  task->subtask = DRUID_SUBTASK_HANDLE(status);
  if (DRUID_SUBTASK_STATE(status) == DRUID_SUBTASK_RETURNED) return finish(task);
  task->set = druid_waitable_set_new();
  druid_waitable_join(task->subtask, task->set);
  return DRUID_CALLBACK_CODE_WAIT(task->set);
}
static druid_callback_code_t callback(druid_event_t *event) {
  task_t *task = druid_context_get_0();
  if (event->event == DRUID_EVENT_SUBTASK && event->code == DRUID_SUBTASK_RETURNED) return finish(task);
  return DRUID_CALLBACK_CODE_WAIT(task->set);
}
druid_callback_code_t exports_test_druid_interop_client_init(void) {
  portable_calls();
  task_t *task = calloc(1, sizeof(task_t));
  check(task != NULL);
  task->init = true;
  druid_string_dup(&task->value, "ready 🌳");
  return start(task);
}
druid_callback_code_t exports_test_druid_interop_client_init_callback(druid_event_t *event) { return callback(event); }
druid_callback_code_t exports_test_druid_interop_client_handle_action(druid_string_t *value) {
  task_t *task = calloc(1, sizeof(task_t));
  check(task != NULL);
  task->value = *value;
  return start(task);
}
druid_callback_code_t exports_test_druid_interop_client_handle_action_callback(druid_event_t *event) { return callback(event); }
