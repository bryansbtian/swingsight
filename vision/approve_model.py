"""Approval is a separate release action after review of the dataset and held-out report."""

import argparse
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--reviewed-data-and-licenses", action="store_true", required=True)
    args = parser.parse_args()
    filename = args.directory / "manifest.json"
    manifest = json.loads(filename.read_text())
    scores = manifest["evaluation"][manifest["featureSet"]]
    if (
        scores["testSessions"] < 3
        or scores["shots"] < 30
        or scores["maeYards"] >= scores["matchedBaseline"]["maeYards"]
        or scores["intervalTestCoverage"] < 0.8
    ):
        raise ValueError(
            "Release gates failed: require >=3 test sessions, >=30 test swings, improvement over baseline, and >=80% held-out interval coverage. These gates do not establish commercial accuracy."
        )
    manifest["approvedForInference"] = True
    filename.write_text(json.dumps(manifest, indent=2, allow_nan=False))
    print("Model approved locally. Deploy the immutable directory explicitly to enable inference.")


if __name__ == "__main__":
    main()
