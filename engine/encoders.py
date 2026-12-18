"""Text and multispectral image encoders behind one small interface.

Real encoders (multilingual-e5-small, Llama3-MS-CLIP) load lazily. The Hash* stand-ins are
deterministic and dependency-free; tests and machines without the weights use them.
"""
import hashlib, re, unicodedata
import numpy as np

BANDS = ["B01", "B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B09", "B11", "B12"]
CHIP = 224


def fold(text):
    """Lower-case, accent-free text."""
    return "".join(c for c in unicodedata.normalize("NFD", str(text).lower()) if unicodedata.category(c) != "Mn")


def tokens(text):
    return re.findall(r"[a-z0-9]+", fold(text))


def _unit(m):
    m = np.asarray(m, dtype=np.float32)
    n = np.linalg.norm(m, axis=-1, keepdims=True)
    return m / np.maximum(n, 1e-12)


def _seed(s):
    return int.from_bytes(hashlib.blake2b(s.encode(), digest_size=8).digest(), "little")


class HashText:
    """Signed feature hashing of accent-folded tokens and bigrams."""
    name = "hash"
    semantic = False  # hashed buckets collide; meaning-based matching must not trust them

    def __init__(self, dim=64):
        self.dim = dim

    def embed(self, texts, kind="passage"):
        out = np.zeros((len(texts), self.dim), np.float32)
        for i, t in enumerate(texts):
            toks = tokens(t)
            for tok in toks + [a + " " + b for a, b in zip(toks, toks[1:])]:
                h = _seed(tok)
                out[i, h % self.dim] += 1.0 if (h >> 32) & 1 else -1.0
        return _unit(out)


class HashImage:
    """Projects per-band means. A text's 'signature' is a fixed 12-band pattern, so a test chip
    painted with that pattern matches the text."""
    name = "hash"

    def __init__(self, dim=64):
        self.dim = dim
        self.P = np.random.default_rng(7).standard_normal((len(BANDS), dim)).astype(np.float32)

    def signature(self, text):
        return np.random.default_rng(_seed(fold(text))).uniform(0.02, 0.6, len(BANDS)).astype(np.float32)

    def _project(self, means):
        # a flat chip centres to ~0; the small constant gives it a fixed direction instead of rounding noise
        centred = means - means.mean(axis=-1, keepdims=True) + 1e-3
        return _unit(centred @ self.P)

    def embed_images(self, x):
        x = np.asarray(x, np.float32)
        return self._project(x.reshape(x.shape[0], x.shape[1], -1).mean(axis=2))

    def embed_text(self, texts):
        return self._project(np.stack([self.signature(t) for t in texts]))


def _load_real(kind, name):
    from engine import models  # heavy imports only when real weights are wanted
    return models.E5Small() if kind == "text" else models.MSClip()


def load(kind, name):
    if name == "hash":
        return HashText() if kind == "text" else HashImage()
    return _load_real(kind, name)


def load_or_fallback(kind, name):
    """The named encoder, or the stand-in with the reason it could not load (so the engine still starts)."""
    try:
        return load(kind, name), None
    except Exception as e:
        return load(kind, "hash"), f"{name} unavailable ({e.__class__.__name__}: {str(e)[:160]}); using word matching only"
