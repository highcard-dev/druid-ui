wit_bindgen::generate!({ path: env!("DRUID_WIT_PATH"), world: "game-interop", generate_all });

struct App;
export!(App);

impl exports::test::druid_interop::client::Guest for App {
    async fn init() -> Result<String, String> {
        use wasi::{
            clocks::{monotonic_clock, wall_clock},
            keyvalue::store,
            random::random,
        };
        let bucket = store::open("default").map_err(|e| format!("{e:?}"))?;
        let expected = "checkpoint 🌳".as_bytes();
        bucket.set("save", expected).map_err(|e| format!("{e:?}"))?;
        assert_eq!(bucket.get("save").unwrap().as_deref(), Some(expected));
        assert!(bucket.exists("save").unwrap());
        assert!(bucket
            .list_keys(None)
            .unwrap()
            .keys
            .contains(&"save".to_string()));
        bucket.set("scratch", &[0, 255]).unwrap();
        bucket.delete("scratch").unwrap();
        assert_eq!(bucket.get("scratch").unwrap(), None);
        assert!(wall_clock::now().seconds > 0);
        let before = monotonic_clock::now();
        let timer = monotonic_clock::subscribe_duration(20_000_000);
        timer.block();
        assert!(monotonic_clock::now() - before >= 20_000_000);
        assert_eq!(random::get_random_bytes(16).len(), 16);
        test::druid_interop::host::delayed("ready 🌳".to_string()).await
    }

    async fn handle_action(value: String) -> Result<String, String> {
        test::druid_interop::host::delayed(value).await
    }
}
