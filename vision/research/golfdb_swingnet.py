"""Evaluate the published SwingNet weights (McNally et al., 2019) on GolfDB split 1.

The reference EventDetector always loads separate ImageNet MobileNetV2 weights at construction,
which inference does not need, so this module rebuilds the same layer layout around the
reference MobileNetV2 definition and loads only the released SwingNet checkpoint.
"""

import argparse
import importlib.util

import cv2
import numpy as np
import pandas as pd
import torch
from torch import nn

from .common import EXPERIMENTS, EXTERNAL, GOLFDB_VIDEOS, SWINGNET_WEIGHTS
from .golfdb_events import decode_argmax, decode_ordered, load_annotations, summarize
from .reporting import write_table


def reference_mobilenet():
    path = EXTERNAL / "golfdb" / "MobileNetV2.py"
    spec = importlib.util.spec_from_file_location("golfdb_mobilenet_v2", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.MobileNetV2


class SwingNet(nn.Module):
    def __init__(self):
        super().__init__()
        network = reference_mobilenet()(width_mult=1.0)
        self.cnn = nn.Sequential(*list(network.children())[0][:19])
        self.rnn = nn.LSTM(1280, 256, 1, batch_first=True, bidirectional=True)
        self.lin = nn.Linear(512, 9)

    def forward(self, images):
        batch, steps, channels, height, width = images.size()
        features = self.cnn(images.view(batch * steps, channels, height, width)).mean(3).mean(2)
        output, _ = self.rnn(features.view(batch, steps, -1))
        return self.lin(output).view(batch * steps, 9)


def read_clip(clip_id):
    capture = cv2.VideoCapture(str(GOLFDB_VIDEOS / f"{clip_id}.mp4"))
    images = []
    while True:
        ok, frame = capture.read()
        if not ok:
            break
        images.append(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    capture.release()
    tensor = torch.from_numpy(np.asarray(images).transpose(0, 3, 1, 2)).float().div(255.0)
    mean = torch.tensor([0.485, 0.456, 0.406])[None, :, None, None]
    std = torch.tensor([0.229, 0.224, 0.225])[None, :, None, None]
    return (tensor - mean) / std


def probabilities(model, images, sequence_length=64):
    # Mirrors the reference evaluation, which runs long clips in independent 64-frame windows.
    outputs = []
    with torch.no_grad():
        for start in range(0, len(images), sequence_length):
            logits = model(images[start : start + sequence_length][None])
            outputs.append(torch.softmax(logits, dim=1).numpy())
    return np.concatenate(outputs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--threads", type=int, default=8)
    args = parser.parse_args()
    torch.set_num_threads(args.threads)
    model = SwingNet()
    checkpoint = torch.load(SWINGNET_WEIGHTS, map_location="cpu", weights_only=True)
    model.load_state_dict(checkpoint["model_state_dict"])
    model.eval()
    annotations = load_annotations()
    split = annotations[annotations["split"] == 1]
    argmax_records, ordered_records = [], []
    for count, row in enumerate(split.itertuples(), start=1):
        result = probabilities(model, read_clip(row.id))
        argmax_records.append({"id": row.id, "events": row.clipEvents, "predicted": decode_argmax(result)})
        ordered_records.append({"id": row.id, "events": row.clipEvents, "predicted": decode_ordered(result)})
        if count % 50 == 0:
            print(f"{count}/{len(split)} clips", flush=True)
    rows = [
        summarize("SwingNet Published Weights Argmax (Split 1 Val)", argmax_records),
        summarize("SwingNet Published Weights Ordered (Split 1 Val)", ordered_records),
    ]
    write_table(
        pd.DataFrame(rows),
        EXPERIMENTS / "swing_phase",
        "swingnet_split1",
        "SwingNet Reference On GolfDB Split 1",
        "Published checkpoint swingnet_1800.pth.tar (README reports PCE 0.715 with argmax decoding).",
    )
    for row in rows:
        print(row["Detector"], round(row["PCE"], 4), round(row["Mean Abs Frame Error"], 2))


if __name__ == "__main__":
    main()
