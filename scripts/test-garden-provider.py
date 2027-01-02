"""Smoke-test the local sandbox with the three reference recipes."""
import json
import struct
import subprocess
import sys
from pathlib import Path

host, wasm = sys.argv[1:]
data = Path(wasm).read_bytes()
point = dict(x=0,z=0)
pin = dict(id="garden",revision="local")
resources = [dict(pin=dict(id=name,revision="local"), tags=[name],
                  bounds_mm=[],schema="{}") for name in ("house","tree")]
requests = [None]
for name in ("forest", "terrain", "settlement"):
    command = dict(brush=dict(provider=pin,brush_id=name),shape={"Dab":point},
                   radius_mm=3000,falloff=0,seed=5,parameters=[],layers=[])
    requests.append(dict(stroke_id="preview",command=command,
                         tile=dict(min=point,max=dict(x=5000,z=5000)),
                         lattice=dict(origin=point,step_mm=1000,columns=5,rows=5),
                         fields=[],nearby=[],resources=resources,
                         max_bytes=65536,max_candidates=32))
payload = struct.pack("<I", len(data)) + data
payload += b"".join(json.dumps(r).encode()+b"\n" for r in requests)
result = subprocess.run([host], input=payload, stdout=subprocess.PIPE,
                        check=True, timeout=30)
catalog, forest, terrain, settlement = map(json.loads,result.stdout.splitlines())
assert [r["id"] for r in catalog] == ["forest","terrain","settlement"]
assert forest["Ok"]["entities"][0]["prefab"]["id"] == "tree"
assert terrain["Ok"]["stamps"][0]["value"] == "raise"
assert len(settlement["Ok"]["entities"]) == 2
print("Garden provider returned all three expected outputs")
