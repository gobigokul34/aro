"""
Optional one-time helper to export and INT8-quantize a Hugging Face English Accent
Classification model (covering Indian, US, UK, Australian, East/SE Asian, Canadian, etc.)
to ONNX for 100% free browser Wasm execution via @huggingface/transformers.

Usage:
  pip install optimum[onnxruntime] transformers torch
  python scripts/export_accent_onnx.py --model dima806/english_accents_classification --out ./accent-onnx

Or for 16 accents (Indian, US, England, Australia, Hong Kong, Singapore, Philippines, Canada, ...):
  python scripts/export_accent_onnx.py --model Jzuluaga/accent-id-commonaccent_xlsr-en-english --out ./accent-onnx

Then upload `./accent-onnx` to your free Hugging Face model repo and set:
  VITE_ACCENT_MODEL_ID=<your-hf-username>/ora-accent-classifier-onnx
"""

import argparse
import os
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description="Export & quantize an English accent classifier to ONNX")
    parser.add_argument(
        "--model",
        default="dima806/english_accents_classification",
        help="Hugging Face audio-classification model ID",
    )
    parser.add_argument(
        "--out",
        default="./accent-onnx",
        help="Output folder for ONNX files",
    )
    parser.add_argument(
        "--quantize",
        action="store_true",
        default=True,
        help="Quantize weights to INT8 (~4x smaller for fast browser Wasm download)",
    )
    args = parser.parse_args()

    os.makedirs(args.out, exist_ok=True)
    export_cmd = [
        sys.executable,
        "-m",
        "optimum.exporters.onnx",
        "--model",
        args.model,
        "--task",
        "audio-classification",
        args.out,
    ]
    print("Running:", " ".join(export_cmd))
    subprocess.check_call(export_cmd)

    if args.quantize:
        from onnxruntime.quantization import QuantType, quantize_dynamic

        src_onnx = os.path.join(args.out, "model.onnx")
        dst_onnx = os.path.join(args.out, "model_quantized.onnx")
        if os.path.exists(src_onnx):
            print(f"Quantizing {src_onnx} -> {dst_onnx} (INT8)...")
            quantize_dynamic(src_onnx, dst_onnx, weight_type=QuantType.QInt8)
            print("Done! Upload folder to Hugging Face Hub and set VITE_ACCENT_MODEL_ID.")


if __name__ == "__main__":
    main()
