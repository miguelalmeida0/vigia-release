"""Download the engine's model weights into the Hugging Face cache (about 1 GB). Run once:
    python3 engine/fetch_models.py
"""
from huggingface_hub import hf_hub_download, snapshot_download

if __name__ == "__main__":
    print("multilingual-e5-small …", flush=True)
    snapshot_download("intfloat/multilingual-e5-small", allow_patterns=["*.json", "*.txt", "model.safetensors", "sentencepiece.bpe.model"])
    print("Llama3-MS-CLIP-base …", flush=True)
    print(hf_hub_download("ibm-esa-geospatial/Llama3-MS-CLIP-base", "Llama3_MS_CLIP_weights.pt"))
    print("done")
