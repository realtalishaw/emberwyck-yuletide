"""Build AND render Emberwyck's Blender scenes in the cloud (Modal), so this Mac does none of the work.

Run from the yuletide folder, with MODAL_PROFILE=kalosa-lookbench in front of each command:

    # 1. build: run one of the blender/*.py scripts on a cloud CPU. The .blend files it saves stay in the
    #    cloud (a Modal Volume); the small notes it writes to media/ (*.json) come back to this Mac.
    uvx --python 3.12 modal run blender/cloud.py::build --script ball.py --args "--piece ball --save"

    # 2. previews: chosen frames of a scene saved in the cloud, one GPU each, back to blender/frames/<piece>/
    uvx --python 3.12 modal run blender/cloud.py::render --piece ball --frames 1,250,390 --samples 32 --pct 50

    # 3. the whole film, in small chunks across many GPUs at once (same cost, sooner)
    uvx --python 3.12 modal run blender/cloud.py::render --piece ball --chunk 5

    # what is saved in the cloud; copy a scene down to blender/out/ (only if you want to open it here)
    uvx --python 3.12 modal run blender/cloud.py::ls
    uvx --python 3.12 modal run blender/cloud.py::fetch --piece ball

Every command prints what it cost. Building uses a CPU machine (a cent or two a run); rendering uses
NVIDIA L4 GPUs (about $0.80 an hour each). The Blender is the same 5.3 build as render_modal.py.

Only the scripts in blender/ go up (no photos, nothing from training/ or data/). Older scripts that write
text with the Mac's system fonts (lib.FONTS) should still be built on the Mac: the cloud has no such fonts.
"""
import os, glob, time, subprocess
import modal

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
VER, REL = "5.3.0", "5.3"
MIRROR = f"https://mirrors.ocf.berkeley.edu/blender/release/Blender{REL}"
GPU = os.environ.get("RENDER_GPU", "L4")
GPU_RATE, CPU_RATE = 0.80, 0.40           # $ an hour: an L4, and an 8-core build machine (approximate)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("wget", "xz-utils", "libx11-6", "libxi6", "libxxf86vm1", "libxfixes3", "libxrender1", "libxkbcommon0",
                 "libsm6", "libice6", "libgl1", "libegl1", "libglu1-mesa", "libgomp1", "libdbus-1-3")
    .run_commands(
        f"wget -q {MIRROR}/blender-{VER}-linux-x64.tar.xz -O /tmp/b.tar.xz",
        f"wget -q {MIRROR}/blender-{VER}.sha256 -O /tmp/b.sha256",
        f"cd /tmp && grep 'blender-{VER}-linux-x64.tar.xz' b.sha256 | sed 's#  .*#  b.tar.xz#' | sha256sum -c -",
        "mkdir -p /opt/blender && tar -xJf /tmp/b.tar.xz -C /opt/blender --strip-components=1 && rm /tmp/b.tar.xz",
    )
    .env({"NVIDIA_DRIVER_CAPABILITIES": "all"})
)
app = modal.App("emberwyck-yuletide-cloud", image=image)
vol = modal.Volume.from_name("emberwyck-blender", create_if_missing=True)
VOL = "/vol"
BLENDER = "/opt/blender/blender"

GPU_SETUP = r"""
import bpy, sys
s = bpy.context.scene
prefs = bpy.context.preferences.addons['cycles'].preferences
got = 'CPU'
for kind in ('OPTIX', 'CUDA'):
    try: prefs.compute_device_type = kind
    except TypeError: continue
    prefs.get_devices()
    if any(d.type == kind for d in prefs.devices):
        for d in prefs.devices: d.use = d.type == kind
        s.cycles.device = 'GPU'; got = kind
        s.cycles.denoiser = 'OPENIMAGEDENOISE'
        try: s.cycles.denoising_use_gpu = True
        except AttributeError: pass
        break
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
samples, pct = (int(a[0]) if a else 0), (int(a[1]) if len(a) > 1 else 100)
if samples: s.cycles.samples = samples
s.render.resolution_percentage = pct
s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
print('DEVICE', got, flush=True)
"""


# ---------- in the cloud ----------
@app.function(cpu=8, memory=32768, timeout=60 * 60, volumes={VOL: vol})
def build_remote(scripts: dict, script: str, args: list) -> dict:
    """Lay the scripts out as yuletide/blender/*.py, with blender/out/ on the Volume, and run one."""
    work = "/work/yuletide"
    os.makedirs(f"{work}/blender", exist_ok=True); os.makedirs(f"{work}/media", exist_ok=True)
    os.makedirs(f"{VOL}/out", exist_ok=True)
    if not os.path.exists(f"{work}/blender/out"): os.symlink(f"{VOL}/out", f"{work}/blender/out")
    for name, src in scripts.items():
        with open(f"{work}/blender/{name}", "w") as f: f.write(src)
    vol.reload()
    t0 = time.time()
    before = {p: os.path.getmtime(p) for p in glob.glob(f"{VOL}/out/*")}
    r = subprocess.run([BLENDER, "-b", "--factory-startup", "-P", f"blender/{script}", "--", *args], cwd=work, capture_output=True, text=True)
    vol.commit()
    saved = sorted(os.path.basename(p) for p in glob.glob(f"{VOL}/out/*") if before.get(p) != os.path.getmtime(p))
    media = {os.path.basename(p): open(p, "rb").read() for p in glob.glob(f"{work}/media/*") if os.path.getsize(p) < 5_000_000}
    log = r.stdout + r.stderr
    return {"ok": r.returncode == 0, "seconds": round(time.time() - t0, 1), "saved": saved, "media": media, "log": log[-6000:]}


@app.function(cpu=2, memory=8192, timeout=10 * 60, volumes={VOL: vol})
def info_remote(piece: str) -> list:
    vol.reload()
    code = "import bpy;s=bpy.context.scene;print('RANGE',s.frame_start,s.frame_end,s.render.resolution_x,s.render.resolution_y,s.cycles.samples)"
    out = subprocess.run([BLENDER, "-b", f"{VOL}/out/{piece}.blend", "--python-expr", code], capture_output=True, text=True).stdout
    line = next(l for l in out.splitlines() if l.startswith("RANGE"))
    return [int(x) for x in line.split()[1:]]


@app.function(gpu=GPU, cpu=8, memory=16384, timeout=60 * 60, max_containers=40, volumes={VOL: vol})
def render_remote(piece: str, start: int, end: int, samples: int = 0, pct: int = 100) -> dict:
    import tempfile
    work = tempfile.mkdtemp()
    with open(f"{work}/gpu.py", "w") as f: f.write(GPU_SETUP)
    gpu = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True).stdout.strip()
    t0 = time.time()
    r = subprocess.run([BLENDER, "-b", f"{VOL}/out/{piece}.blend", "-P", f"{work}/gpu.py", "-o", f"{work}/f_####",
                        "-F", "PNG", "-s", str(start), "-e", str(end), "-a", "--", str(samples), str(pct)], capture_output=True, text=True)
    log = r.stdout + r.stderr
    frames = {int(os.path.basename(p)[2:6]): open(p, "rb").read() for p in sorted(glob.glob(f"{work}/f_*.png"))}
    out = {"gpu": gpu, "device": next((l.split()[1] for l in log.splitlines() if l.startswith("DEVICE")), "?"),
           "seconds": round(time.time() - t0, 1), "frames": frames}
    if r.returncode != 0 or not frames: out["log"] = log[-4000:]
    return out


@app.function(cpu=1, memory=1024, timeout=10 * 60, volumes={VOL: vol})
def ls_remote() -> list:
    vol.reload()
    return sorted((os.path.basename(p), os.path.getsize(p), os.path.getmtime(p)) for p in glob.glob(f"{VOL}/out/*"))


@app.function(cpu=1, memory=2048, timeout=10 * 60, volumes={VOL: vol})
def fetch_remote(piece: str) -> bytes:
    vol.reload()
    return open(f"{VOL}/out/{piece}.blend", "rb").read()


# ---------- on this Mac ----------
@app.local_entrypoint()
def build(script: str, args: str = ""):
    scripts = {os.path.basename(p): open(p).read() for p in glob.glob(os.path.join(HERE, "*.py"))
               if os.path.basename(p) not in ("render_modal.py", "cloud.py")}
    if script not in scripts: raise SystemExit(f"no blender/{script}")
    t0 = time.time()
    r = build_remote.remote(scripts, script, args.split())
    for name, data in r["media"].items():
        if name.endswith(".json"):
            with open(os.path.join(ROOT, "media", name), "wb") as f: f.write(data)
            print(f"  media/{name} updated")
    print(r["log"][-2500:] if not r["ok"] else "\n".join(r["log"].splitlines()[-12:]))
    print(f"{'built' if r['ok'] else 'FAILED'}: saved in the cloud: {', '.join(r['saved']) or 'nothing'}")
    print(f"wall {time.time() - t0:.0f}s, build {r['seconds']:.0f}s (about ${r['seconds'] / 3600 * CPU_RATE:.3f})")


@app.local_entrypoint()
def render(piece: str, frames: str = "", chunk: int = 5, samples: int = 0, pct: int = 100):
    start, end, w, h, spp = info_remote.remote(piece)
    if frames:
        jobs = [(int(f), int(f)) for f in frames.split(",") if f.strip()]
    else:
        jobs = [(a, min(a + chunk - 1, end)) for a in range(start, end + 1, chunk)]
    print(f"{piece}: frames {start}-{end}, {w}x{h} at {pct}%, {samples or spp} samples; {len(jobs)} job(s)")
    dest = os.path.join(HERE, "frames", piece)
    os.makedirs(dest, exist_ok=True)
    t0, gpu_s, got = time.time(), 0, 0
    for (a, e), r in zip(jobs, render_remote.starmap([(piece, a, e, samples, pct) for a, e in jobs], return_exceptions=True)):
        if isinstance(r, Exception): print(f"  {a}-{e}: FAILED {r}"); continue
        gpu_s += r["seconds"]
        for n, data in r["frames"].items():
            with open(os.path.join(dest, f"{n:04d}.png"), "wb") as f: f.write(data)
            got += 1
        if "log" in r: print(f"  {a}-{e}: problem on {r['gpu']}:\n{r['log']}")
    print(f"{got} frame(s) in blender/frames/{piece}/")
    print(f"wall {time.time() - t0:.0f}s, GPU time {gpu_s / 60:.1f} min (about ${gpu_s / 3600 * GPU_RATE:.2f})")


@app.local_entrypoint()
def ls():
    for name, size, mtime in ls_remote.remote():
        print(f"{name:32s} {size / 1e6:7.1f} MB  {time.strftime('%b %d %H:%M', time.localtime(mtime))}")


@app.local_entrypoint()
def fetch(piece: str):
    data = fetch_remote.remote(piece)
    os.makedirs(os.path.join(HERE, "out"), exist_ok=True)
    with open(os.path.join(HERE, "out", piece + ".blend"), "wb") as f: f.write(data)
    print(f"blender/out/{piece}.blend ({len(data) / 1e6:.1f} MB)")
