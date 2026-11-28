#include "druid.h"
#include "settings.h"
#include <stdlib.h>
#include <string.h>

// One allocation per async task; the component context keeps concurrent calls
// separate.
typedef struct {
  bool init;
  druid_string_t action, params;
  druid_openui_host_result_string_string_t result;
  druid_subtask_t subtask;
  druid_waitable_set_t set;
} task_t;

static druid_callback_code_t finish(task_t *task) {
  druid_string_t key;
  if (task->init)
    druid_string_set(&key, "$init");
  else if (task->action.len == 5 && memcmp(task->action.ptr, "First", 5) == 0)
    druid_string_set(&key, "$first");
  else if (task->action.len == 6 && memcmp(task->action.ptr, "Second", 6) == 0)
    druid_string_set(&key, "$second");
  else
    druid_string_set(&key, "$message");
  druid_string_t *value =
      task->result.is_err ? &task->result.val.err : &task->result.val.ok;
  if (task->result.is_err) {
    druid_openui_host_log(value);
    druid_string_t error;
    druid_string_set(&error, "\"Host rejected the request\"");
    druid_openui_state_set_value(&key, &error);
  } else
    druid_openui_state_set_value(&key, value);
  druid_openui_host_result_string_string_free(&task->result);
  // Drop the completed subtask before destroying its waitable set.
  if (task->subtask) {
    druid_waitable_join(task->subtask, 0);
    druid_subtask_drop(task->subtask);
  }
  if (task->set)
    druid_waitable_set_drop(task->set);
  druid_string_free(&task->action);
  druid_string_free(&task->params);
  bool init = task->init;
  free(task);
  druid_context_set_0(NULL);
  if (init)
    exports_druid_openui_client_init_return();
  else
    exports_druid_openui_client_handle_action_return();
  return DRUID_CALLBACK_CODE_EXIT;
}
static druid_callback_code_t start(task_t *task) {
  druid_context_set_0(task);
  druid_string_t operation;
  druid_string_set(&operation, "echo");
  druid_subtask_status_t status =
      druid_openui_host_call(operation, task->params, &task->result);
  task->subtask = DRUID_SUBTASK_HANDLE(status);
  if (DRUID_SUBTASK_STATE(status) == DRUID_SUBTASK_RETURNED)
    return finish(task);
  task->set = druid_waitable_set_new();
  druid_waitable_join(task->subtask, task->set);
  return DRUID_CALLBACK_CODE_WAIT(task->set);
}
static druid_callback_code_t callback(druid_event_t *event) {
  task_t *task = druid_context_get_0();
  if (event->event == DRUID_EVENT_SUBTASK &&
      event->code == DRUID_SUBTASK_RETURNED)
    return finish(task);
  return DRUID_CALLBACK_CODE_WAIT(task->set);
}
druid_callback_code_t exports_druid_openui_client_init(void) {
  task_t *task = calloc(1, sizeof(task_t));
  if (!task)
    abort();
  task->init = true;
  druid_string_t key, seed;
  druid_string_set(&key, "$seed");
  if (druid_openui_state_get_value(&key, &seed)) {
    druid_string_t decorated;
    example_native_extension_decorate(&seed, &decorated);
    druid_string_set(&key, "$copied");
    druid_openui_state_set_value(&key, &decorated);
    druid_string_free(&decorated);
    druid_string_free(&seed);
  }
  druid_string_dup(&task->params, INITIAL_JSON);
  return start(task);
}
druid_callback_code_t
exports_druid_openui_client_init_callback(druid_event_t *event) {
  return callback(event);
}
druid_callback_code_t
exports_druid_openui_client_handle_action(druid_string_t *action,
                                          druid_string_t *params) {
  task_t *task = calloc(1, sizeof(task_t));
  if (!task)
    abort();
  // Exported string arguments are owned by this task until completion.
  task->action = *action;
  task->params = *params;
  return start(task);
}
druid_callback_code_t
exports_druid_openui_client_handle_action_callback(druid_event_t *event) {
  return callback(event);
}
