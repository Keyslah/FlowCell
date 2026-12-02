"""main-texture-sample: renders specs with render_pieces.py in background Blender, two processes at a time.

Each spec renders into <work>/render/<spec name>/ with its log at <work>/render/<spec name>.log. The user's own
Blender is never touched (--background --factory-startup, Keys.blend opened read-only, nothing saved).
Stops starting new specs after the first failure and exits 1.
Usage: python run_blender.py <work>/job.json <spec name or wildcard, e.g. "sample-*"> [...]"""
import json
import os
import subprocess
import sys
import time

sys.dont_write_bytecode = True   # no __pycache__ inside the repo's skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HERE, load_job, work  # noqa: E402

job = load_job(sys.argv[1])
tools = job["_tools"]
for name in ("blender", "addons", "keys_blend"):
    if not os.path.exists(tools[name]):
        raise SystemExit(f"{name} not found: {tools[name]} (set tools.{name} in job.json)")
import fnmatch  # noqa: E402
# Names may use wildcards ("sample-*") over the specs folder.
specs = sorted(f[:-5] for f in os.listdir(work(job, "specs")) if f.endswith(".json"))
queue = []
for pattern in sys.argv[2:]:
    hits = [s for s in specs if fnmatch.fnmatch(s, pattern)] if any(c in pattern for c in "*?[") else [pattern]
    queue += [s for s in hits if s not in queue]
active, failed = {}, False
out = work(job, "render")
os.makedirs(out, exist_ok=True)
while queue or active:
    while queue and len(active) < 2:
        name = queue.pop(0)
        spec_path = work(job, "specs", f"{name}.json")
        spec = json.load(open(spec_path, encoding="utf-8"))
        dest = os.path.join(out, name)
        os.makedirs(dest, exist_ok=True)
        log = open(os.path.join(out, f"{name}.log"), "w", encoding="utf-8")
        cmd = [tools["blender"], "--background", "--factory-startup", "--python", os.path.join(HERE, "render_pieces.py"),
               "--", tools["addons"], tools["keys_blend"], spec["material_blend"], spec_path, dest]
        active[name] = (subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT), log, time.monotonic())
        print("START", name, flush=True)
    for name, (proc, log, start) in list(active.items()):
        code = proc.poll()
        if code is not None:
            log.close()
            print("DONE", name, "exit", code, "seconds", round(time.monotonic() - start, 1), flush=True)
            del active[name]
            if code:
                failed = True
                queue.clear()
    if active:
        time.sleep(2)
sys.exit(1 if failed else 0)
