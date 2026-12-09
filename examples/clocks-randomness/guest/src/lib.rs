wit_bindgen::generate!({ path: env!("DRUID_WIT_PATH"), generate_all });
const KIND: &str = "clocks-randomness";
include!("../../../game-support/guest.rs");
