"""Render the Yuletide Ball's Blender pieces on rented NVIDIA GPUs (Modal) instead of this Mac.

    cd yuletide
    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/render_modal.py --pieces envelope,wand,books,uniform

What it does:
  1. Builds (once, then cached by Modal) a Linux machine image with Blender 5.3 from an official Blender mirror,
     checked against Blender's published SHA-256.
  2. Sends each piece's saved scene (blender/out/<piece>.blend — only scenes made in code here, no photos)
     to several GPU containers at once, each rendering a run of frames with Cycles on the GPU (OptiX).
  3. Brings the frames back to blender/frames/<piece>/0001.png … (PNG with transparency).
     Then blender/encode.sh turns them into the web videos in media/.

Options:  --pieces wand          only some pieces
          --chunk 12             frames per container (smaller = more containers at once = sooner, same cost)
          --samples 192          Cycles samples (default: whatever the scene says)
          --check                just report which GPU a container gets and how fast one frame renders
"""
import os, subprocess, glob, time
import modal

HERE = os.path.dirname(os.path.abspath(__file__))
GPU = os.environ.get("RENDER_GPU", "L4")
VER, REL = "5.3.0", "5.3"
MIRROR = f"https://mirrors.ocf.berkeley.edu/blender/release/Blender{REL}"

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
    .env({"NVIDIA_DRIVER_CAPABILITIES": "all"})   # OptiX needs the driver's ray-tracing libraries, not just CUDA
)
app = modal.App("emberwyck-yuletide-render", image=image)

GPU_SETUP = r"""
import bpy, sys
s = bpy.context.scene
prefs = bpy.context.preferences.addons['cycles'].preferences
got = 'CPU'
for kind in ('OPTIX', 'CUDA'):
    try:
        prefs.compute_device_type = kind
    except TypeError:
        continue
    prefs.get_devices()
    if any(d.type == kind for d in prefs.devices):
        for d in prefs.devices: d.use = d.type == kind
        s.cycles.device = 'GPU'; got = kind
        # the OptiX denoiser needs a driver file Modal's machines lack; OpenImageDenoise runs on the GPU too
        s.cycles.denoiser = 'OPENIMAGEDENOISE'
        try: s.cycles.denoising_use_gpu = True
        except AttributeError: pass
        break
samples = int(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else 0
if samples: s.cycles.samples = samples
s.render.resolution_percentage = 100
s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
print('DEVICE', got, flush=True)
"""


@app.function(gpu=GPU, cpu=8, memory=16384, timeout=60 * 60, max_containers=12)
def render(blend: bytes, start: int, end: int, samples: int = 0, check: bool = False) -> dict:
    import tempfile
    work = tempfile.mkdtemp()
    with open(f"{work}/scene.blend", "wb") as f: f.write(blend)
    with open(f"{work}/gpu.py", "w") as f: f.write(GPU_SETUP)
    gpu = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True).stdout.strip()
    t0 = time.time()
    cmd = ["/opt/blender/blender", "-b", f"{work}/scene.blend", "-P", f"{work}/gpu.py", "-o", f"{work}/f_####",
           "-F", "PNG", "-s", str(start), "-e", str(start if check else end), "-a", "--", str(samples)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    log = r.stdout + r.stderr
    device = next((l.split()[1] for l in log.splitlines() if l.startswith("DEVICE")), "?")
    frames = {}
    for p in sorted(glob.glob(f"{work}/f_*.png")):
        frames[int(os.path.basename(p)[2:6])] = open(p, "rb").read()
    out = {"gpu": gpu, "device": device, "seconds": round(time.time() - t0, 1), "frames": frames}
    if r.returncode != 0 or not frames:
        out["log"] = log[-4000:]
    return out


@app.local_entrypoint()
def main(pieces: str = "envelope,wand,books,uniform", chunk: int = 12, samples: int = 0, check: bool = False):
    jobs, plan = [], {}
    for piece in [p.strip() for p in pieces.split(",") if p.strip()]:
        path = os.path.join(HERE, "out", piece + ".blend")
        blend = open(path, "rb").read()
        start, end, w, h, spp = frame_range(path)
        plan[piece] = (start, end)
        print(f"{piece}: frames {start}-{end}, {w}x{h}, {samples or spp} samples, {len(blend) / 1e6:.1f} MB")
        if check:
            jobs.append((piece, blend, start, start)); continue
        for a in range(start, end + 1, chunk):
            jobs.append((piece, blend, a, min(a + chunk - 1, end)))
    t0 = time.time()
    results = render.starmap([(b, a, e, samples, check) for _, b, a, e in jobs], return_exceptions=True)
    gpu_seconds = 0
    for (piece, _, a, e), r in zip(jobs, results):
        if isinstance(r, Exception):
            print(f"  {piece} {a}-{e}: FAILED {r}"); continue
        gpu_seconds += r["seconds"]
        if check:
            print(f"  {piece}: {r['gpu']} via {r['device']}, one frame in {r['seconds']}s (includes start-up)")
        dest = os.path.join(HERE, "frames", piece)
        os.makedirs(dest, exist_ok=True)
        for n, data in r["frames"].items():
            with open(os.path.join(dest, f"{n:04d}.png"), "wb") as f: f.write(data)
        if "log" in r:
            print(f"  {piece} {a}-{e}: problem on {r['gpu']}:\n{r['log']}")
    for piece, (s, e) in plan.items():
        have = len(glob.glob(os.path.join(HERE, "frames", piece, "*.png")))
        print(f"{piece}: {have} of {e - s + 1} frames on this Mac")
    print(f"wall {time.time() - t0:.0f}s, GPU time {gpu_seconds / 60:.1f} min (about ${gpu_seconds / 3600 * 0.8:.2f} at the L4 rate)")


def frame_range(blend_path):
    """Read the scene's frame range with the Blender on this Mac (no GPU time spent)."""
    code = "import bpy;s=bpy.context.scene;print('RANGE',s.frame_start,s.frame_end,s.render.resolution_x,s.render.resolution_y,s.cycles.samples)"
    out = subprocess.run(["blender", "-b", blend_path, "--python-expr", code], capture_output=True, text=True).stdout
    line = next(l for l in out.splitlines() if l.startswith("RANGE"))
    return [int(x) for x in line.split()[1:]]
