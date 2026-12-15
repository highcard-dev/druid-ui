wit_bindgen::generate!({ path: env!("DRUID_WIT_PATH"), generate_all });
use druid::{
    browser::websocket,
    openui::{audio_capture, media_devices::*},
};
struct Client;
export!(Client);
impl exports::druid::openui::client::Guest for Client {
    async fn init() {
        let stream = get_user_media(MediaStreamConstraints {
            audio: Some(MediaTrackConstraints { device_id: None }),
            video: None,
        })
        .await
        .unwrap();
        let track = stream.get_audio_tracks().await.unwrap().pop().unwrap();
        let reader = audio_capture::open(&track).await.unwrap();
        assert!(track.enabled().await.unwrap());
        track.set_enabled(false).await.unwrap();
        assert!(reader.read().await.unwrap().is_none());
        track.stop().await.unwrap();
        let socket = websocket::connect("wss://localhost/guest".into(), vec![])
            .await
            .unwrap();
        socket
            .send(websocket::Frame::Text("guest".into()))
            .await
            .unwrap();
        match socket.receive().await.unwrap() {
            websocket::Event::Message(websocket::Frame::Text(reply)) => assert_eq!(reply, "guest"),
            _ => panic!(),
        }
        socket.close(Some(1000), None).await.unwrap();
    }
    async fn handle_action(_: String, _: String) {}
}
