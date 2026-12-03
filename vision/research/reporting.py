"""Small helpers for writing experiment tables and consistently styled figures."""

import json
import math

import matplotlib

# Experiments run headless on workers and CI, so never require a display.
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

# Validated reference categorical slots 1 to 3 (blue, orange, aqua) and text tokens for light mode.
SERIES = ["#2a78d6", "#eb6834", "#1baf7a"]
SURFACE = "#fcfcfb"
INK = "#0b0b0b"
INK_SUBTLE = "#52514e"
GRID = "#e4e3df"


def markdown_table(frame, digits=2):
    columns = list(frame.columns)
    lines = ["| " + " | ".join(str(column) for column in columns) + " |"]
    lines.append("| " + " | ".join("---" for _ in columns) + " |")
    for _, row in frame.iterrows():
        cells = []
        for column in columns:
            cells.append(format_cell(row[column], digits))
        lines.append("| " + " | ".join(cells) + " |")
    return "\n".join(lines) + "\n"


def format_cell(value, digits):
    if isinstance(value, float):
        if math.isnan(value):
            return "n/a"
        return f"{value:.{digits}f}"
    return str(value)


def write_table(frame, directory, name, title, note=None):
    directory.mkdir(parents=True, exist_ok=True)
    frame.to_csv(directory / f"{name}.csv", index=False)
    text = f"# {title}\n\n"
    if note:
        text += note.strip() + "\n\n"
    text += markdown_table(frame)
    (directory / f"{name}.md").write_text(text, encoding="utf-8")


def write_json(payload, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, allow_nan=False, default=str), encoding="utf-8")


def figure(width=6.4, height=4.8):
    fig, axis = plt.subplots(figsize=(width, height), dpi=150)
    fig.patch.set_facecolor(SURFACE)
    axis.set_facecolor(SURFACE)
    for side in ["top", "right"]:
        axis.spines[side].set_visible(False)
    for side in ["left", "bottom"]:
        axis.spines[side].set_color(GRID)
    axis.tick_params(colors=INK_SUBTLE, labelsize=9)
    axis.grid(True, color=GRID, linewidth=0.6)
    axis.set_axisbelow(True)
    return fig, axis


def finish(fig, axis, title, xlabel, ylabel, path):
    axis.set_title(title, color=INK, fontsize=11, loc="left", fontweight="medium")
    axis.set_xlabel(xlabel, color=INK_SUBTLE, fontsize=9)
    axis.set_ylabel(ylabel, color=INK_SUBTLE, fontsize=9)
    fig.tight_layout()
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, facecolor=SURFACE)
    plt.close(fig)
