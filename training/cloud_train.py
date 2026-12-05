"""Train the wand finder on a rented cloud GPU (Modal) instead of this computer.

    cd <the game's folder>
    MODAL_PROFILE=<your workspace> uvx modal run training/cloud_train.py

What it does:
  1. Packs the labelled pictures (training-data/frames + labels.json, and training-data/webcam + its labels.json
     if there are any) and sends them to one Modal GPU container for the length of the run. They are passed as
     the job's input, not baked into a stored image.
  2. Trains twice, side by side on two GPU containers: once holding some frames back, to measure accuracy on
     pictures the network has not seen, and once on everything, which is the one the game would use.
  3. Brings back training/cloud-out/wandnet.onnx (the new model), heldout.onnx and both logs.
     It does NOT replace models/wandnet.onnx: compare the numbers first, then copy it over.

Options:  --epochs 80   --gpu-check   (just report which GPU the container got, and stop)
"""
import io, os, subprocess, sys, tarfile
import modal

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
GPU = os.environ.get("WAND_GPU", "T4")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install("torch==2.4.1", "torchvision==0.19.1", "opencv-python-headless==4.10.0.84", "numpy<2", "onnx==1.16.2")
    # the training code and the starter weights only — no pictures
    .add_local_file(os.path.join(HERE, "train.py"), "/work/training/train.py")
    .add_local_file(os.path.join(HERE, "wandnet.py"), "/work/training/wandnet.py")
    .add_local_file(os.path.join(HERE, "weights", "mobilenet_v3_large-8738ca79.pth"), "/work/training/weights/mobilenet_v3_large-8738ca79.pth")
)
app = modal.App("emberwyck-wand-train", image=image)


@app.function(gpu=GPU, cpu=16, memory=16384, timeout=60 * 60)
def train(data_tar: bytes, epochs: int, name: str = "wandnet", val: str = "none", gpu_check: bool = False) -> dict:
    import torch
    gpu = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "NO GPU"
    if gpu_check:
        return {"gpu": gpu}
    os.makedirs("/work/data", exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data_tar), mode="r:gz") as t:
        t.extractall("/work/data", filter="data")
    sets = ["/work/data/frames:/work/data/frames/labels.json"]
    if os.path.exists("/work/data/webcam/labels.json"):
        sets.append("/work/data/webcam:/work/data/webcam/labels.json")
    env = dict(os.environ, ARCH="large", WEIGHTS="/work/training/weights/mobilenet_v3_large-8738ca79.pth",
               SC_LO=".38", SC_HI="1.4", WORKERS="16", BATCH="32", STEPS="60")
    out = {"gpu": gpu}
    r = subprocess.run([sys.executable, "train.py", f"/work/{name}", str(epochs), val, *sets],
                       cwd="/work/training", env=env, capture_output=True, text=True)
    log = "\n".join(l for l in (r.stdout + r.stderr).splitlines() if "Warning" not in l and "_C._jit" not in l)
    print(log[-3000:])
    out[name + ".log"] = log.encode()
    if r.returncode == 0:
        out[name + ".onnx"] = open(f"/work/{name}.onnx", "rb").read()
    else:
        out["failed"] = name
    return out


def pack() -> bytes:
    """The labelled pictures and their labels, as one compressed bundle held in memory."""
    import json
    buf = io.BytesIO()
    n = 0
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        for sub, labels in (("frames", os.path.join(ROOT, "training-data", "labels.json")),
                            ("webcam", os.path.join(ROOT, "training-data", "webcam", "labels.json"))):
            if not os.path.exists(labels):
                continue
            L = json.load(open(labels))
            t.add(labels, f"{sub}/labels.json")
            for name in L:                                    # only pictures that have a label
                p = os.path.join(ROOT, "training-data", sub, name)
                if os.path.exists(p):
                    t.add(p, f"{sub}/{name}")
                    n += 1
    print(f"sending {n} labelled pictures ({buf.tell() / 1e6:.1f} MB)")
    return buf.getvalue()


@app.local_entrypoint()
def main(epochs: int = 80, gpu_check: bool = False):
    if gpu_check:
        print("GPU:", train.remote(b"", epochs, gpu_check=True)["gpu"])
        return
    data = pack()
    res = {}
    for r in train.starmap([(data, epochs, "heldout", "block"), (data, epochs, "wandnet", "none")]):
        print("GPU:", r.pop("gpu"))
        failed = r.pop("failed", None)
        res.update(r)
        if failed:
            res["failed"] = failed
    out = os.path.join(HERE, "cloud-out")
    os.makedirs(out, exist_ok=True)
    for name, data in res.items():
        if isinstance(data, bytes):
            open(os.path.join(out, name), "wb").write(data)
            print("saved", os.path.join("training", "cloud-out", name), len(data), "bytes")
    if res.get("failed"):
        print("The", res["failed"], "run failed — see its log in training/cloud-out.")
