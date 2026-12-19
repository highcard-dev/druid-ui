#include "druid.h"

druid_callback_code_t
exports_druid_openui_canvas_client_init(uint32_t surface) {
  uint8_t red[] = {255, 0, 0, 255};
  druid_list_u8_t bytes = {red, 4};
  druid_string_t err;
  druid_openui_canvas_write_pixels(surface, &bytes, 1, 1, 0, 0, &err);
  exports_druid_openui_canvas_client_init_return();
  return DRUID_CALLBACK_CODE_EXIT;
}
druid_callback_code_t
exports_druid_openui_canvas_client_init_callback(druid_event_t *event) {
  return DRUID_CALLBACK_CODE_EXIT;
}

druid_callback_code_t exports_druid_openui_viewport_client_resize(
    exports_druid_openui_viewport_client_metrics_t *size) {
  exports_druid_openui_viewport_client_resize_return();
  return DRUID_CALLBACK_CODE_EXIT;
}
druid_callback_code_t
exports_druid_openui_viewport_client_resize_callback(druid_event_t *event) {
  return DRUID_CALLBACK_CODE_EXIT;
}

druid_callback_code_t exports_druid_openui_keyboard_handle_event(
    exports_druid_openui_keyboard_key_event_t *event) {
  exports_druid_openui_keyboard_handle_event_return();
  return DRUID_CALLBACK_CODE_EXIT;
}
druid_callback_code_t
exports_druid_openui_keyboard_handle_event_callback(druid_event_t *event) {
  return DRUID_CALLBACK_CODE_EXIT;
}

druid_callback_code_t exports_druid_openui_pointer_handle_event(
    exports_druid_openui_pointer_pointer_event_t *event) {
  exports_druid_openui_pointer_handle_event_return();
  return DRUID_CALLBACK_CODE_EXIT;
}
druid_callback_code_t
exports_druid_openui_pointer_handle_event_callback(druid_event_t *event) {
  return DRUID_CALLBACK_CODE_EXIT;
}
