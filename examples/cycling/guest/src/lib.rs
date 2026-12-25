wit_bindgen::generate!({path: env!("DRUID_WIT_PATH"),generate_all});
mod ble;
use ble::*;
use cycling::*;
use druid::{
    browser::bluetooth::{get_availability, DeviceEvent},
    openui::{animation, state},
};
use serde_json::{json, Value};
use std::{
    cell::RefCell,
    collections::{BTreeMap, VecDeque},
};
thread_local! {
 static RUN:RefCell<Option<Session>>=RefCell::new(None);
 static INPUT:RefCell<VecDeque<(String,Value)>>=RefCell::new(VecDeque::new());
 static READY:RefCell<Vec<(String,Res<Peripheral>)>>=RefCell::new(vec![]);
}
struct Session {
    devices: BTreeMap<String, Peripheral>,
    mock: bool,
    simulated_target: f64,
    gear: u8,
    physical: f64,
    road: Road,
    grade: f64,
    trainer: Sample,
    crank: [Cranks; 2],
    last_power: f64,
    last_rpm: f64,
    last_speed: f64,
    ftms_power: f64,
    ftms_rpm: f64,
    pads: [Handlebars; 2],
    seen: [bool; 2],
    shifts: Shifts,
    recent: [String; 2],
    pending: Option<(u8, f64)>,
    control: bool,
    mode: String,
    queue: Option<Vec<u8>>,
    fan: Option<u8>,
    sent: Option<u8>,
    actual: Option<u8>,
    auto: bool,
    fan_time: f64,
    road_time: f64,
    chart: VecDeque<i16>,
    log: VecDeque<Value>,
    message: String,
    last: f64,
    chart_time: f64,
    supported: bool,
}
impl Session {
    fn new(supported: bool) -> Self {
        Self {
            devices: BTreeMap::new(),
            mock: false,
            simulated_target: 0.,
            gear: 16,
            physical: 42. / 14.,
            road: Road {
                speed: 0.,
                load: 0.,
            },
            grade: 0.,
            trainer: Sample::default(),
            crank: Default::default(),
            last_power: -5000.,
            last_rpm: -5000.,
            last_speed: -5000.,
            ftms_power: -5000.,
            ftms_rpm: -5000.,
            pads: Default::default(),
            seen: [false; 2],
            shifts: Shifts::default(),
            recent: Default::default(),
            pending: None,
            control: false,
            mode: "Free".into(),
            queue: None,
            fan: None,
            sent: None,
            actual: None,
            auto: false,
            fan_time: 0.,
            road_time: 0.,
            chart: VecDeque::new(),
            log: VecDeque::new(),
            message: "Pair equipment or start the simulator.".into(),
            last: 0.,
            chart_time: 0.,
            supported,
        }
    }
    fn reset(&mut self, role: &str) {
        match role {
            "trainer" => {
                self.trainer = Sample::default();
                self.grade = 0.;
                self.last_power = -5000.;
                self.crank = Default::default();
                self.control = false;
                self.queue = None;
                self.pending = None;
                self.mode = "Free".into();
                self.road = Road {
                    speed: 0.,
                    load: 0.,
                };
                self.ftms_power = -5000.;
                self.ftms_rpm = -5000.;
            }
            "ride" | "second" => {
                let n = usize::from(role == "second");
                self.pads[n] = Default::default();
                self.recent[n].clear();
                self.shifts = Shifts::default();
                self.seen[n] = false
            }
            "fan" => {
                self.sent = None;
                self.fan = None;
                self.auto = false;
                self.actual = None
            }
            _ => {}
        }
    }
    async fn remove(&mut self, role: &str) {
        if let Some(p) = self.devices.remove(role) {
            if role == "trainer" && self.control && self.pending.is_none() {
                let _ = p.command(vec![8, 1]).await;
            }
            let _ = p.device.disconnect().await;
        }
        self.reset(role);
    }
    fn shift(&mut self, n: i8) {
        self.gear = self.gear.saturating_add_signed(n).clamp(1, 24)
    }
    async fn action(&mut self, op: &str, p: Value) -> Res<()> {
        let role = p["role"].as_str().unwrap_or("");
        let v = p["value"].as_f64().unwrap_or(0.);
        match op {
            "stop" | "simulate" => {
                for role in ["trainer", "fan", "ride", "second", "explorer"] {
                    self.remove(role).await
                }
                *self = Self::new(self.supported);
                self.mock = op == "simulate";
                self.message = if self.mock {
                    "Simulation only · Bluetooth is disconnected"
                } else {
                    "Disconnected"
                }
                .into();
            }
            "disconnect" => {
                self.remove(role).await;
                self.message = "Disconnected".into()
            }
            "shift" => self.shift(v.signum() as i8),
            "setup" => {
                let teeth = p["cog"].as_f64().unwrap_or_default();
                if !(8. ..=40.).contains(&teeth) || !(20. ..=80.).contains(&v) {
                    return Err("Check chainring and cog sizes".into());
                }
                self.physical = v / teeth;
            }
            "fan" | "auto" => {
                if !self.mock && !self.devices.contains_key("fan") {
                    return Err("Pair HEADWIND first".into());
                }
                self.auto = op == "auto";
                self.fan = Some(v.clamp(0., 100.) as u8)
            }
            "control" => {
                if self.mock {
                    self.control = true
                } else if self.devices.contains_key("trainer")
                    && !self.control
                    && self.pending.is_none()
                {
                    if self.trainer.watts.is_none() {
                        return Err(
                            "Pedal until power is available before requesting control".into()
                        );
                    }
                    self.queue = Some(vec![0])
                } else {
                    return Err("Pair a trainer or finish the pending command".into());
                }
            }
            "erg" | "resistance" | "road" | "free" => {
                if !self.control {
                    return Err("Request trainer control first".into());
                }
                if op != "free"
                    && !self.mock
                    && (animation::now() - self.last_power > 3000.
                        || self.trainer.rpm.unwrap_or_default() < 30.)
                {
                    return Err("Pedal above 30 rpm with fresh power before changing load".into());
                }
                let (features, w, r) = self
                    .devices
                    .get("trainer")
                    .map(|d| (d.features, d.watts, d.resistance))
                    .unwrap_or((u32::MAX, Some((0, 500, 1)), Some((0, 1000, 1))));
                if self.pending.is_some() && op != "free" {
                    return Err("Waiting for trainer acknowledgement".into());
                }
                let cmd = match op {
                    "erg" if features & 8 != 0 && (30. ..=500.).contains(&v) => {
                        target(5, v as i16, w)
                    }
                    "resistance" if features & 4 != 0 => target(4, (v * 10.).round() as i16, r),
                    "road" if features & (1 << 13) != 0 => {
                        if self.mode != "road" {
                            self.road.load = 0.;
                        }
                        self.grade = v.clamp(-6., 8.);
                        Some(road(self.road.load))
                    }
                    "free" => Some(vec![8, 1]),
                    _ => None,
                }
                .ok_or("Unsupported target or out of range")?;
                if op != "road" {
                    self.grade = 0.;
                    self.road.load = 0.;
                }
                self.mode = op.into();
                self.queue = Some(cmd);
                if self.mock {
                    self.control = op != "free";
                    self.simulated_target = v;
                    self.message = format!("Simulated {op} · {v}");
                    self.queue = None;
                }
            }
            "read" | "write" | "descriptors" | "subscribe" => {
                self.message = self
                    .devices
                    .get_mut("explorer")
                    .ok_or("Pair an explorer device first")?
                    .inspect(v as u32, op, p["data"].as_str().unwrap_or(""))
                    .await?;
            }
            _ => return Err("Unknown action".into()),
        }
        Ok(())
    }
    fn packet(&mut self, role: &str, key: &str, b: &[u8], now: f64) {
        if self.log.len() >= 40 {
            self.log.pop_front();
        }
        self.log
            .push_back(json!({"ms":now as u64,"role":role,"uuid":key,"hex":hex(b)}));
        match role {
            "trainer" => {
                let s = match key {
                    "2ad2" => indoor(b),
                    "2a63" => self.crank[0].parse(b, true),
                    "2a5b" => self.crank[1].parse(b, false),
                    "2ad9" => {
                        if let [0x80, op, result, ..] = b {
                            if self.pending.map(|x| x.0) == Some(*op) {
                                self.pending = None;
                                self.message = format!("FTMS 0x{op:02x} · result {result}");
                                if *result != 1 {
                                    self.queue = None;
                                    // A rejected target may leave the previous target active.
                                    // Keep Stop available while we still own control.
                                    if *result == 5 || matches!(*op, 0 | 7) {
                                        self.control = false;
                                    }
                                    self.mode = "Target rejected".into();
                                    self.message.push_str(" · rejected")
                                } else {
                                    match *op {
                                        0 => self.queue = Some(vec![7]),
                                        7 => self.control = true,
                                        8 => self.control = false,
                                        _ => {}
                                    }
                                }
                            }
                        }
                        None
                    }
                    "2ada" if b.first() == Some(&0xff) => {
                        self.control = false;
                        self.pending = None;
                        self.queue = None;
                        self.message = "Control lost".into();
                        None
                    }
                    _ => None,
                };
                if let Some(s) = s {
                    if key == "2ad2" {
                        if s.watts.is_some() {
                            self.ftms_power = now
                        }
                        if s.rpm.is_some() {
                            self.ftms_rpm = now
                        }
                    }
                    if s.watts.is_some() && (key == "2ad2" || now - self.ftms_power > 2000.) {
                        self.last_power = now;
                        self.trainer.watts = s.watts
                    }
                    if s.rpm.is_some() && (key == "2ad2" || now - self.ftms_rpm > 2000.) {
                        self.last_rpm = now;
                        self.trainer.rpm = s.rpm
                    }
                    if s.speed.is_some() {
                        self.trainer.speed = s.speed;
                        self.last_speed = now
                    }
                    self.trainer.hr = s.hr.or(self.trainer.hr);
                    self.trainer.distance = s.distance.or(self.trainer.distance);
                    self.trainer.resistance = s.resistance.or(self.trainer.resistance);
                }
            }
            "ride" | "second" => {
                let i = usize::from(role == "second");
                if let Some(n) = self.pads[i].update(b) {
                    self.seen[i] = true;
                    let labels = self.pads[i].labels();
                    if !labels.is_empty() {
                        self.recent[i] = labels
                    }
                    if self.shifts.accept(i, n, now) {
                        self.shift(n)
                    }
                }
            }
            "fan" => {
                if let Some(speed) = feedback(b) {
                    self.actual = Some(speed)
                }
            }
            _ => {}
        }
    }
    async fn poll(&mut self, role: &str, now: f64) -> Res<()> {
        for _ in 0..48 {
            let Some(d) = self.devices.get(role) else {
                break;
            };
            match d.device.poll_event().await? {
                None => break,
                Some(DeviceEvent::Disconnected) => return Err(format!("{role} disconnected")),
                Some(DeviceEvent::Failure(e)) => return Err(e.into()),
                Some(DeviceEvent::ValueChanged(n)) => {
                    if let Some(a) = d.items.iter().find(|a| a.id == n.characteristic_id) {
                        let key = a.uuid.clone();
                        self.packet(role, &key, &n.value, n.timestamp_ms)
                    }
                }
            }
        }
        if role == "trainer" && self.pending.is_some_and(|(_, start)| now - start > 4000.) {
            return Err("Trainer did not acknowledge command".into());
        }
        Ok(())
    }
    async fn tick(&mut self, now: f64) {
        let dt = ((now - self.last) / 1000.).clamp(0., 0.5);
        self.last = now;
        for (role, result) in READY.take() {
            match result {
                Ok(d) if !self.mock => {
                    self.reset(&role);
                    self.message = format!("Connected · {}", d.name);
                    self.devices.insert(role, d);
                }
                Err(e) => self.message = e,
                _ => {}
            }
        }
        for (op, p) in INPUT.take() {
            if let Err(e) = self.action(&op, p).await {
                self.message = e
            }
        }
        for role in ["trainer", "ride", "second", "fan", "explorer"] {
            if let Err(e) = self.poll(role, now).await {
                self.remove(role).await;
                self.message = e
            }
        }
        if self.mock {
            let t = now / 2000.;
            let w = match self.mode.as_str() {
                "erg" => self.simulated_target + t.sin() * 2.,
                "resistance" => 80. + self.simulated_target * 3. + t.sin() * 10.,
                "road" => (170. + self.road.load * 18. + t.sin() * 12.).max(0.),
                _ => 180. + t.sin() * 48.,
            } as i16;
            let [a, b] = w.to_le_bytes();
            self.packet(
                "trainer",
                "2ad2",
                &[68, 0, 184, 11, (166. + t.cos() * 10.) as u8, 0, a, b],
                now,
            );
            self.pads[0].levers[0] = (t.sin() * 60.) as i32;
            self.pads[0].levers[1] = (t.cos() * 45.) as i32;
            self.seen[0] = true;
        }
        if now - self.last_power > 3000. {
            self.trainer.watts = None
        }
        if now - self.last_rpm > 3000. {
            self.trainer.rpm = None
        }
        if now - self.last_speed > 3000. {
            self.trainer.speed = None
        }
        let w = self.trainer.watts.unwrap_or_default();
        if now - self.chart_time >= 500. {
            self.chart_time = now;
            if self.chart.len() >= 60 {
                self.chart.pop_front();
            }
            self.chart.push_back(w);
        }
        // Some trainers only provide cadence. Approximate flywheel speed
        // using the configured drivetrain and a 2.105 m wheel circumference.
        let trainer_speed = self.trainer.speed.map(|kph| kph / 3.6).or_else(|| {
            self.trainer
                .rpm
                .map(|rpm| rpm * self.physical * 2.105 / 60.)
        });
        self.road.advance(
            w as f64,
            self.grade,
            ratio(self.gear),
            self.physical,
            trainer_speed.unwrap_or_default(),
            dt,
        );
        if self.mode != "road" {
            self.road.load = 0.;
        }
        if self.control
            && !self.mock
            && self.trainer.watts.is_none()
            && now - self.last_power > 5000.
        {
            self.remove("trainer").await;
            self.message = "No fresh power data · trainer disconnected".into();
        }
        if self.control
            && !self.mock
            && self.mode == "road"
            && now - self.road_time >= 500.
            && self.pending.is_none()
            && self.queue.is_none()
        {
            self.road_time = now;
            if self.trainer.watts.is_some()
                && self.trainer.rpm.unwrap_or_default() >= 30.
                && trainer_speed.is_some()
            {
                self.queue = Some(road(self.road.load))
            } else {
                self.queue = Some(road(0.));
                self.road.load = 0.
            }
        }
        if !self.mock && self.pending.is_none() {
            if let Some(cmd) = self.queue.take() {
                if let Some(d) = self.devices.get("trainer") {
                    let op = cmd[0];
                    match d.command(cmd).await {
                        Ok(()) => self.pending = Some((op, now)),
                        Err(e) => {
                            self.remove("trainer").await;
                            self.message = e
                        }
                    }
                }
            }
        }
        if self.auto {
            self.fan = Some((self.road.speed * 8.).clamp(0., 100.) as u8)
        }
        if let Some(n) = self.fan {
            if self.sent != Some(n) && now - self.fan_time >= 500. {
                self.fan_time = now;
                if self.mock {
                    self.sent = Some(n);
                    self.actual = Some(n)
                } else if let Some(d) = self.devices.get("fan") {
                    match d.fan(n, self.sent.unwrap_or(0) == 0).await {
                        Ok(()) => self.sent = Some(n),
                        Err(e) => {
                            self.remove("fan").await;
                            self.message = e
                        }
                    }
                }
            }
        }
        self.render();
    }
    fn render(&self) {
        let names = self
            .devices
            .iter()
            .map(|(k, d)| (k.clone(), d.name.clone()))
            .collect::<BTreeMap<_, _>>();
        let pads = self
            .pads
            .map(|p| json!({"buttons":p.labels(),"levers":p.levers,"axes":p.gamepad().axes,"keys":p.gamepad().buttons}));
        let values = json!({
            "names":names,
            "mock":self.mock,
            "supported":self.supported,
            "gear":self.gear,
            "ratio":ratio(self.gear),
            "mode":self.mode,
            "grade":self.grade,
            "load":self.road.load,
            "speed":self.road.speed*3.6,
            "watts":self.trainer.watts,
            "rpm":self.trainer.rpm,
            "kph":self.trainer.speed,
            "hr":self.trainer.hr,
            "distance":self.trainer.distance,
            "control":self.control,
            "waiting":self.pending.is_some(),
            "pads":pads,
            "seen":self.seen,
            "recent":self.recent,
            "auto":self.auto,
            "fan":self.actual,
            "sent":self.sent,
            "chart":self.chart,
            "message":self.message,
            "log":self.log,
            "attributes":self.devices.get("explorer").map(|d|d.attributes()),
            "limits":self.devices.get("trainer").map(|d|json!({"watts":d.watts,
            "resistance":d.resistance,
            "features":d.features}))
        });
        state::set_value("$bike", &values.to_string());
        let show = |key: &str, text: String| state::set_value(key, &json!(text).to_string());
        show("$notice", self.message.clone());
        show(
            "$equipment",
            if self.mock {
                "SIMULATION".into()
            } else {
                names.values().cloned().collect::<Vec<_>>().join(" · ")
            },
        );
        let metric = |x: Option<f64>| x.map(|n| format!("{n:.1}")).unwrap_or_else(|| "—".into());
        show(
            "$summary",
            format!(
                "{} W · {} rpm · {} km/h · Gear {} / 24 · {} · Fan {}%",
                metric(self.trainer.watts.map(f64::from)),
                metric(self.trainer.rpm),
                metric(self.trainer.speed),
                self.gear,
                self.mode,
                metric(self.actual.map(f64::from))
            ),
        );
        show(
            "$controls",
            format!(
                "{} {} · Levers {:?} {:?}",
                self.pads[0].labels(),
                self.pads[1].labels(),
                self.pads[0].levers,
                self.pads[1].levers
            ),
        );
    }
}
async fn update(now: f64) {
    if let Some(mut s) = RUN.take() {
        s.tick(now).await;
        RUN.set(Some(s));
    }
}
struct App;
impl exports::druid::openui::client::Guest for App {
    async fn init() {
        let a = get_availability().await;
        let s = Session::new(a.supported && a.secure_context);
        s.render();
        RUN.set(Some(s));
        wit_bindgen::spawn_local(async {
            let mut last = 0.;
            while let Ok(now) = animation::next_frame().await {
                if now - last >= 100. {
                    last = now;
                    if RUN.with_borrow(|s| {
                        s.as_ref().is_some_and(|s| s.mock || !s.devices.is_empty())
                    }) || !INPUT.with_borrow(VecDeque::is_empty)
                        || !READY.with_borrow(Vec::is_empty)
                    {
                        update(now).await;
                    }
                }
            }
        });
    }
    async fn handle_action(op: String, params: String) {
        let p: Value = serde_json::from_str(&params).unwrap_or_default();
        if op == "pair" {
            let role = p["role"].as_str().unwrap_or("").to_string();
            if RUN.with_borrow(|s| {
                s.as_ref()
                    .is_some_and(|s| s.mock || s.devices.contains_key(&role))
            }) {
                return;
            }
            let d = Peripheral::pair(
                &role,
                p["services"].as_str().unwrap_or(""),
                p["writes"].as_bool().unwrap_or(false),
            )
            .await;
            READY.with_borrow_mut(|q| q.push((role, d)));
        } else {
            INPUT.with_borrow_mut(|q| q.push_back((op, p)))
        }
        update(animation::now()).await;
    }
}
export!(App);
