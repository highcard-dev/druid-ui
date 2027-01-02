#[cfg(feature="garden")]
wit_bindgen::generate!({generate_all,path:"../wit-v2",world:"procedural-brush"});
#[cfg(feature="garden")]
use druid::entity::model::Value;
#[cfg(not(feature="garden"))]
wit_bindgen::generate!({generate_all,path:"../wit",world:"procedural-brush"});
#[cfg(not(feature="garden"))]
use druid::entity::model::{Rotation, Value, Vector};
use druid::world_brush::types::*;
use exports::druid::world_brush::provider::Guest;
struct Pack;
type Recipe = (String, String, String, String, Vec<String>, String);
fn recipes() -> Vec<Recipe> {
    serde_json::from_str(if cfg!(feature="garden"){include_str!("garden.json")}else if cfg!(feature="gallery"){include_str!("gallery.json")}else if cfg!(feature = "game") {
        include_str!("game.json")
    } else if cfg!(feature = "external") {
        include_str!("external.json")
    } else {
        include_str!("shared.json")
    })
    .unwrap()
}
fn action(op: &str) -> (&str, &str) {
    match op.as_bytes()[0] {
        b'@' => ("entities", &op[1..]),
        b'#' => ("director", &op[1..]),
        b'%' => ("decals", &op[1..]),
        b'+' | b'~' => ("nature", op),
        b'^' => ("entities", op),
        _ => ("terrain", op),
    }
}
fn random(seed: &mut u32) -> f32 {
    *seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
    (*seed >> 8) as f32 / 16777216.
}
fn children(id:&str)->Vec<Key>{
 if id!="climate.oasis"{return vec![]}
 vec![Key{provider:Reference{id:"shared".into(),revision:option_env!("SHARED_PIN").unwrap_or("").into()},brush_id:"water.pond".into()}]
}
impl Guest for Pack {
    fn catalog() -> Vec<Descriptor> {
        recipes().into_iter().map(|(id,label,category,summary,labels,ops)|{
 let mut writes=vec![]; let requires=vec![];
 for op in ops.split_whitespace(){let (k,_)=action(op);
 if !writes.contains(&k.to_string()){writes.push(k.to_string());}}
 if matches!(ops.as_str(),"^railSpan"|"^woodSpan"|"^stairFlight"){writes.push("terrain".into());writes.push("nature".into());}
 let mut schema=serde_json::json!({});
 if ops.contains("flatten")||ops.contains("rock_ridge")||ops.contains("ramp"){schema["height"]=serde_json::json!([-20,40,3]);}
 if ops.contains('+')||ops.contains("~paint")||ops=="biome:forest"{schema["spacing"]=serde_json::json!([3,25,6]);}
 if writes.iter().any(|k|k!="entities"){schema["strength"]=serde_json::json!([0.01,1.0,0.8]);}
 if ops.contains("#ambush"){schema["burst"]=serde_json::json!([1,80,75]);}
 if ops.contains("@fuel-drum"){schema["health"]=serde_json::json!([1,1000,40]);}
 if id=="climate.oasis"{writes.extend(["decals".into(),"terrain".into()]);}
 let children=children(&id);
 if ops.contains('@'){schema["count"]=serde_json::json!([1,64,3]);}
 if ops.contains("#set"){schema["density"]=serde_json::json!([0,25,1]);}
 Descriptor{id,label,category,summary,labels,thumbnail:None,schema:schema.to_string(),defaults:vec![],reads:vec!["height-mm".into()],writes,halo_mm:0,requires,children}
 }).collect()
    }
    fn generate(req: Request) -> Result<Output, Diagnostic> {
        let fail = || Diagnostic {
            code: "invalid".into(),
            message: "Unsupported brush or input".into(),
            at: None,
        };
        let cmd = req.command;
        let id = cmd.brush.brush_id.clone();
        let ops = recipes()
            .into_iter()
            .find(|r| r.0 == id)
            .ok_or_else(fail)?
            .5;
        let ps = match cmd.shape.clone() {
            Footprint::Dab(p) => vec![p],
            Footprint::Line(v) | Footprint::Spline(v) | Footprint::Polygon(v) => v,
            _ => return Err(fail()),
        };
        let num = |key: &str, def: f64| {
            cmd.parameters
                .iter()
                .find_map(|p| {
                    if p.key == key {
                        if let Value::Number(v) = p.data {
                            Some(v)
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                })
                .unwrap_or(def)
        };
        let mut out = Output {
            stamps: vec![],
            patches: vec![],
            entities: vec![],
            instances: vec![],
            calls: vec![],
            warnings: vec![],
        };
        for key in children(&id){
            let mut child=cmd.clone();child.brush=key;
            child.radius_mm=(cmd.radius_mm*2/3).max(2000);
            out.calls.push(Child{local_key:"water".into(),command:child});
        }
        let mut seed = cmd.seed as u32;
        let r = cmd.radius_mm as f32 / 1000.;
        let mut slot = 0;
        for op in ops.split_whitespace() {
            let (k, v) = action(op);

            let weight = cmd
                .layers
                .iter()
                .find(|l| l.channel == k)
                .map(|l| l.weight)
                .unwrap_or(65535);
            if weight == 0 {
                continue;
            }
            if v.starts_with('^') {
                out.stamps.push(Stamp{at:ps[0],radius_mm:cmd.radius_mm,strength:weight,channel:k.into(),value:v[1..].into(),amount:0});
            } else if k == "entities" {
                let choices: Vec<_> = req
                    .resources
                    .iter()
                    .filter(|a| {
                        if v == "choice" {
                            a.tags.iter().any(|t| t == "selected")
                        } else {
                            a.tags.iter().any(|t| t == v)
                        }
                    })
                    .collect();
                if choices.is_empty() {
                    return Err(fail());
                }
                let n = if id.ends_with("single-stamp") {
                    1
                } else {
                    num("count", 1.).clamp(1., 64.) as usize
                };
                for i in 0..n {
                    slot += 1;
                    let t = (i as f32 + 0.5) / n as f32;
                    let p = ps.get((t * ps.len() as f32) as usize).ok_or_else(fail)?;
                    let mut dx = 0.;
                    let mut dz = 0.;
                    if n > 1 || slot > 1 {
                        if id.ends_with(".row") || v == "fence" || v == "wall" {
                            dx = (t * 2. - 1.) * r;
                        } else if id.ends_with(".grid") {
                            let w = (n as f32).sqrt().ceil();
                            dx = (i as f32 % w - (w - 1.) / 2.) * r * 1.4 / w;
                            dz = ((i as f32 / w).floor() - (w - 1.) / 2.) * r * 1.4 / w;
                        } else if !id.ends_with(".spline-placement") || ps.len() == 1 {
                            let rad = if id.ends_with(".perimeter") {
                                r
                            } else {
                                r * random(&mut seed).sqrt()
                                    * if id.ends_with(".cluster") { 0.38 } else { 0.92 }
                            };
                            let a = if id.ends_with(".perimeter") {
                                t
                            } else {
                                random(&mut seed)
                            } * std::f32::consts::TAU;
                            dx = rad * a.cos();
                            dz = rad * a.sin();
                        }
                    }
                    let pin = choices[(random(&mut seed) * choices.len() as f32) as usize]
                        .pin
                        .clone();
                    out.entities.push(Placement {
                        local_key: format!("e{slot}"),
                        prefab: pin,
                        pose: Some(Transform {
                            translation: Vector {
                                x: p.x as f32 / 1000. + dx,
                                y: 0.,
                                z: p.z as f32 / 1000. + dz,
                            },
                            orientation: Rotation {
                                x: 0.,
                                y: 0.,
                                z: 0.,
                                w: 1.,
                            },
                            scale: Vector {
                                x: 1.,
                                y: 1.,
                                z: 1.,
                            },
                        }),
                        overrides: if v=="fuel-drum"{vec![Property{key:"health".into(),data:Value::Number(num("health",40.).round())}]}else{vec![]},
                        coverage: weight,
                    });
                }
            } else {
                for p in &ps {
                    let amount = if k == "director" {
                        if v=="ambush"{num("burst",75.).round()}else{num("density", 1.)}
                    } else {
                        num("height", 3.)
                    };
                    out.stamps.push(Stamp {
                        at: *p,
                        radius_mm: cmd.radius_mm,
                        strength: (num("strength", 0.8) * weight as f64).max(656.) as u16,
                        channel: k.into(),
                        value: v.into(),
                        amount: (amount * 1000.) as i32,
                    });
                    if matches!(v,"ramp"|"refuge"|"ambush") {
                        break;
                    }
                }
            }
        }
        Ok(out)
    }
}
export!(Pack);
