use crate::druid::browser::bluetooth::*;
use cycling::*;
use serde_json::{json, Value};
pub const FAN: &str = "a026ee0c-0a7d-4ab3-97fa-f1500f9feb8b";
const FAN_CHAR: &str = "a026e038-0a7d-4ab3-97fa-f1500f9feb8b";
const RIDE: &str = "00000001-19ca-4651-86e5-fa29dcdd09d1";
const RIDE_SERVICES: &[&str] = &["fc82", RIDE];
const ASYNC: &str = "00000002-19ca-4651-86e5-fa29dcdd09d1";
const RX: &str = "00000003-19ca-4651-86e5-fa29dcdd09d1";
const TX: &str = "00000004-19ca-4651-86e5-fa29dcdd09d1";
pub type Res<T> = Result<T, String>;
impl From<BluetoothError> for String {
    fn from(e: BluetoothError) -> String {
        format!("{:?} · {}", e.code, e.message)
    }
}
fn short(s: String) -> String {
    if s.starts_with("0000") && s.ends_with("-0000-1000-8000-00805f9b34fb") {
        s[4..8].to_string()
    } else {
        s
    }
}
// Each entry is an alternative. Some advertisements omit the local name.
// Both Ride halves can use "Zwift SF2". Device IDs 7/8 distinguish them.
fn discovery_filters(role: &str) -> Vec<DeviceFilter> {
    let (names, services): (&[&str], &[&str]) = match role {
        "trainer" => (&["KICKR", "Wahoo", "WAHOO"], &["1826", "1818", "1816"]),
        "ride" | "second" => (&["Zwift", "ZWIFT", "Ride", "RIDE"], RIDE_SERVICES),
        _ => return vec![],
    };
    let empty = || DeviceFilter {
        name: None,
        name_prefix: None,
        services: vec![],
        manufacturer_data: vec![],
        service_data: vec![],
    };
    let mut filters: Vec<_> = names
        .iter()
        .map(|name| DeviceFilter {
            name_prefix: Some((*name).into()),
            ..empty()
        })
        .chain(services.iter().map(|service| DeviceFilter {
            services: vec![(*service).into()],
            ..empty()
        }))
        .collect();
    if matches!(role, "ride" | "second") {
        for side in [8, 7] {
            filters.push(DeviceFilter {
                manufacturer_data: vec![ManufacturerDataFilter {
                    company_identifier: 0x094a,
                    data_prefix: vec![side],
                    mask: None,
                }],
                ..empty()
            });
        }
    }
    filters
}

pub struct Attribute {
    pub id: u32,
    pub uuid: String,
    pub service: String,
    pub c: Characteristic,
    pub p: CharacteristicProperties,
    pub subscribed: bool,
}
impl Attribute {
    pub async fn write(&self, data: Vec<u8>) -> Res<()> {
        if self.p.write {
            self.c.write_value_with_response(data).await?
        } else if self.p.write_without_response {
            self.c.write_value_without_response(data).await?
        } else {
            return Err("Characteristic is read only".into());
        }
        Ok(())
    }
}
pub struct Peripheral {
    pub device: Device,
    pub name: String,
    pub items: Vec<Attribute>,
    pub features: u32,
    pub watts: Option<(i16, i16, i32)>,
    pub resistance: Option<(i16, i16, i32)>,
}
impl Peripheral {
    pub fn find(&self, key: &str) -> Res<&Attribute> {
        self.items
            .iter()
            .find(|i| {
                i.uuid == key
                    && match key {
                        "2ad9" | "2acc" | "2ad8" | "2ad6" | "2ad2" | "2ada" => i.service == "1826",
                        FAN_CHAR => i.service == FAN,
                        RX | TX | ASYNC => RIDE_SERVICES.contains(&i.service.as_str()),
                        _ => true,
                    }
            })
            .ok_or_else(|| format!("Missing characteristic {key}"))
    }
    pub async fn pair(role: &str, services: &str, writable: bool) -> Res<Self> {
        let mut ids = match role {
            "trainer" => vec!["1826", "1818", "1816"],
            "fan" => vec![FAN],
            "ride" | "second" => RIDE_SERVICES.to_vec(),
            "explorer" => services
                .split([',', ' '])
                .filter(|s| !s.is_empty())
                .collect(),
            _ => return Err("Unknown device".into()),
        };
        ids.extend(["180a", "180f"]);
        let filters = discovery_filters(role);
        let device = request_device(RequestOptions {
            accept_all_devices: filters.is_empty(),
            filters,
            exclusion_filters: vec![],
            optional_services: ids.into_iter().map(String::from).collect(),
            allow_writes: role != "explorer" || writable,
        })
        .await?;
        let name = device.name().await?.unwrap_or_else(|| "BLE device".into());
        device.connect().await?;
        let mut items = Vec::new();
        for s in device.get_primary_services(None).await? {
            let service = short(s.uuid().await?);
            for c in s.get_characteristics(None).await? {
                let uuid = short(c.uuid().await?);
                let p = c.properties().await?;
                let subscribed = match role {
                    "trainer" => matches!(
                        (service.as_str(), uuid.as_str()),
                        ("1826", "2ad2" | "2ad9" | "2ada") | ("1818", "2a63") | ("1816", "2a5b")
                    ),
                    "ride" | "second" => {
                        RIDE_SERVICES.contains(&service.as_str())
                            && matches!(uuid.as_str(), ASYNC | TX)
                    }
                    "fan" => service == FAN && uuid == FAN_CHAR,
                    _ => false,
                } && (p.notify || p.indicate);
                if subscribed {
                    c.start_notifications().await?
                }
                items.push(Attribute {
                    id: c.id().await?,
                    service: service.clone(),
                    uuid,
                    c,
                    p,
                    subscribed,
                });
            }
        }
        let mut d = Self {
            device,
            name,
            items,
            features: 0,
            watts: None,
            resistance: None,
        };
        match role {
            "ride" | "second" => {
                if !d.find(ASYNC)?.subscribed {
                    return Err("Ride input notifications unavailable".into());
                }
                d.find(RX)?.write(b"RideOn".to_vec()).await?
            }
            "trainer" => {
                if !d
                    .items
                    .iter()
                    .any(|a| a.subscribed && matches!(a.uuid.as_str(), "2ad2" | "2a63" | "2a5b"))
                {
                    return Err("No cycling measurements discovered".into());
                }
                if let Ok(a) = d.find("2acc") {
                    if let Ok(bytes) = a.c.read_value().await {
                        if let Some(b) = bytes.get(4..8) {
                            d.features = u32::from_le_bytes(b.try_into().unwrap())
                        }
                    }
                }
                if let Ok(a) = d.find("2ad8") {
                    d.watts = a.c.read_value().await.ok().and_then(|b| range(&b))
                }
                if let Ok(a) = d.find("2ad6") {
                    d.resistance = a.c.read_value().await.ok().and_then(|b| range(&b))
                }
            }
            "fan" => {
                d.find(FAN_CHAR)?;
            }
            _ => {}
        }
        Ok(d)
    }
    pub fn attributes(&self) -> Vec<Value> {
        self.items.iter().map(|a|json!({"service":a.service,"id":a.id,"uuid":a.uuid,"read":a.p.read,"write":a.p.write||a.p.write_without_response,"notify":a.p.notify||a.p.indicate,"subscribed":a.subscribed})).collect()
    }
    pub async fn inspect(&mut self, id: u32, op: &str, data: &str) -> Res<String> {
        let a = self
            .items
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or("Unknown characteristic")?;
        match op {
            "read" => Ok(hex(&a.c.read_value().await?)),
            "subscribe" => {
                if a.subscribed {
                    a.c.stop_notifications().await?
                } else {
                    a.c.start_notifications().await?
                }
                a.subscribed = !a.subscribed;
                Ok(format!("Subscribed · {}", a.subscribed))
            }
            "descriptors" => {
                let mut result = vec![];
                for d in a.c.get_descriptors(None).await? {
                    result.push(short(d.uuid().await?))
                }
                Ok(result.join(", "))
            }
            "write" => {
                let b = data
                    .split_whitespace()
                    .map(|x| u8::from_str_radix(x, 16))
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "Use space-separated hexadecimal bytes")?;
                if b.is_empty() {
                    return Err("Empty command".into());
                }
                a.write(b).await?;
                Ok("Write completed".into())
            }
            _ => Err("Unknown operation".into()),
        }
    }
    pub async fn fan(&self, percent: u8, power_on: bool) -> Res<()> {
        let c = self.find(FAN_CHAR)?;
        if power_on && percent > 0 {
            c.write(vec![4, 4, 0, 0]).await?
        }
        c.write(fan_speed(percent)).await
    }
    pub async fn command(&self, cmd: Vec<u8>) -> Res<()> {
        let c = self.find("2ad9")?;
        if !c.subscribed {
            return Err("Control point indications unavailable".into());
        }
        c.write(cmd).await
    }
}
pub fn hex(b: &[u8]) -> String {
    b.iter()
        .map(|x| format!("{x:02x}"))
        .collect::<Vec<_>>()
        .join(" ")
}
