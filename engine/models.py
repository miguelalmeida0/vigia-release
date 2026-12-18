"""Real encoders. Heavy imports (torch, transformers, open_clip) happen only here.

E5Small: intfloat/multilingual-e5-small (MIT), 384-d, 'query: ' / 'passage: ' prefixes, mean pooling.
MSClip: ibm-esa-geospatial/Llama3-MS-CLIP-base, OpenCLIP ViT-B/16 whose patch embedding takes 10 Sentinel-2
L2A bands (B02–B08, B8A, B11, B12; B01 and B09 are dropped as in the authors' code), surface reflectance × 10 000
standardised with the SSL4EO-S12 statistics from the MS-CLIP repository. 512-d.
"""
import os
import numpy as np

E5_REPO = "intfloat/multilingual-e5-small"
MSCLIP_REPO, MSCLIP_FILE = "ibm-esa-geospatial/Llama3-MS-CLIP-base", "Llama3_MS_CLIP_weights.pt"
MS_KEEP = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11]  # of engine.encoders.BANDS
MS_MEAN = np.array([925.161, 1183.128, 1338.041, 1667.254, 2233.633, 2460.96, 2555.569, 2619.542, 2406.497, 1841.645], np.float32)
MS_STD = np.array([1205.586, 1223.713, 1399.638, 1403.298, 1378.513, 1434.924, 1491.141, 1454.089, 1473.248, 1365.08], np.float32)
TEMPLATES = ["a satellite image showing {c}.", "a satellite image of {c}.", "a satellite image of the {c}.",
             "The image is a satellite view showing {c}.", "a satellite view of {c}.", "The image shows {c}"]


def _threads():
    import torch
    # Respect the process CPU allocation. Four OpenMP threads on a single
    # allocated core can starve interactive search during background indexing.
    available = len(os.sched_getaffinity(0)) if hasattr(os,"sched_getaffinity") else (os.cpu_count() or 2)
    requested = os.environ.get("OMP_NUM_THREADS","")
    limit = int(requested) if requested.isdecimal() else 4
    torch.set_num_threads(max(1, min(4, available, limit)))
    return torch


class E5Small:
    name = "e5-small"
    semantic = True
    # e5 cosines sit high (unrelated pairs ~0.75); floors are calibrated in tests/engine_tests/test_models.py
    thresholds = {"kind": 0.915, "quake": 0.875, "wildfire": 0.883, "concept": 0.92}
    dense_floor = 0.80

    def __init__(self, repo=E5_REPO):
        torch = _threads()
        from transformers import AutoModel, AutoTokenizer
        self.torch = torch
        self.tok = AutoTokenizer.from_pretrained(repo)
        self.model = AutoModel.from_pretrained(repo).eval()

    def embed(self, texts, kind="passage"):
        torch, prefix = self.torch, "query: " if kind == "query" else "passage: "
        out = []
        with torch.inference_mode():
            for i in range(0, len(texts), 32):
                b = self.tok([prefix + str(t) for t in texts[i:i + 32]], padding=True, truncation=True, max_length=256,
                             return_tensors="pt")
                h = self.model(**b).last_hidden_state
                m = b["attention_mask"].unsqueeze(-1).to(h.dtype)
                v = (h * m).sum(1) / m.sum(1).clamp(min=1e-9)
                out.append(torch.nn.functional.normalize(v, dim=-1).numpy().astype(np.float32))
        return np.concatenate(out) if out else np.zeros((0, 384), np.float32)


def _ms_state(path):
    torch = _threads()
    sd = torch.load(path, map_location="cpu", weights_only=True)
    sd = sd.get("state_dict", sd)
    for prefix in ("clip_base_model.model.", "image_encoder.model.", "model.", ""):
        sub = {k[len(prefix):]: v for k, v in sd.items() if k.startswith(prefix)}
        if "visual.conv1.weight" in sub:
            return sub
    raise RuntimeError("No CLIP weights found in " + str(path))


class MSClip:
    name = "ms-clip"

    def __init__(self, weights=None):
        torch = _threads()
        import open_clip
        if not weights:
            from huggingface_hub import hf_hub_download
            weights = os.environ.get("VIGIA_MSCLIP") or hf_hub_download(MSCLIP_REPO, MSCLIP_FILE)
        import logging
        logging.disable(logging.WARNING)  # open_clip warns that the bare architecture is untrained; the MS-CLIP weights load next
        try:
            model, _, _ = open_clip.create_model_and_transforms("ViT-B-16", pretrained=None)
        finally:
            logging.disable(logging.NOTSET)
        old = model.visual.conv1
        model.visual.conv1 = torch.nn.Conv2d(len(MS_KEEP), old.out_channels, kernel_size=old.kernel_size, stride=old.stride, bias=False)
        missing, _ = model.load_state_dict(_ms_state(weights), strict=False)
        if [k for k in missing if not k.startswith("logit")]:
            raise RuntimeError("MS-CLIP weights are missing " + ", ".join(missing[:5]))
        self.torch, self.model = torch, model.eval()
        self.tokenizer = open_clip.get_tokenizer("ViT-B-16")

    def embed_images(self, x):
        """x: N × 12 × 224 × 224 surface reflectance (engine.encoders.BANDS order)."""
        torch = self.torch
        x = np.asarray(x, np.float32)[:, MS_KEEP] * 10000.0
        x = (x - MS_MEAN[None, :, None, None]) / MS_STD[None, :, None, None]
        out = []
        with torch.inference_mode():
            for i in range(0, len(x), 8):
                f = self.model.encode_image(torch.from_numpy(np.ascontiguousarray(x[i:i + 8])))
                out.append(torch.nn.functional.normalize(f, dim=-1).numpy().astype(np.float32))
        return np.concatenate(out)

    def embed_text(self, texts):
        """Each text averaged over the MS-CLIP prompt templates, as in its zero-shot classifier."""
        torch, out = self.torch, []
        with torch.inference_mode():
            for t in texts:
                f = self.model.encode_text(self.tokenizer([tp.format(c=t) for tp in TEMPLATES]))
                f = torch.nn.functional.normalize(f, dim=-1).mean(0)
                out.append(torch.nn.functional.normalize(f, dim=-1).numpy().astype(np.float32))
        return np.stack(out)
