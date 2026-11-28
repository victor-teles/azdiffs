#!/usr/bin/env python3
"""Builds the demo videos from the frames that record.ts wrote.

  python3 .factory/marketing/demo/compose.py

Reads out/frames/<scene>/ and out/endcard.png. Writes demo.mp4, demo.gif,
demo-conflicts.mp4 and demo-conflicts.gif to .github/assets/. Needs ffmpeg.
"""
import json
import subprocess
from pathlib import Path

KIT = Path(__file__).resolve().parent
OUT = KIT / "out"
ASSETS = KIT.parents[2] / ".github" / "assets"
FPS = 30
FADE = 0.35  # seconds of cross-fade between scenes
ENDCARD = 3.2  # seconds the end card stays


def run(*args: str) -> None:
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def scene(name: str) -> tuple[Path, float]:
    """One scene's frames, each shown until the next one arrives, as a constant-rate clip."""
    folder = OUT / "frames" / name
    data = json.loads((folder / "frames.json").read_text())
    frames, end = data["frames"], data["end"]
    lines = []
    for index, frame in enumerate(frames):
        until = frames[index + 1]["time"] if index + 1 < len(frames) else end
        lines += [f"file '{folder / frame['file']}'", f"duration {max(until - frame['time'], 0.001):.4f}"]
    lines.append(f"file '{folder / frames[-1]['file']}'")
    listing = OUT / f"{name}.txt"
    listing.write_text("\n".join(lines) + "\n")
    clip = OUT / f"{name}.mp4"
    run("-f", "concat", "-safe", "0", "-i", str(listing), "-vf", f"fps={FPS},scale=in_range=pc:out_range=tv,format=yuv420p",
        "-color_range", "tv", "-c:v", "libx264", "-crf", "14", "-preset", "slow", str(clip))
    return clip, end - frames[0]["time"]


def endcard() -> tuple[Path, float]:
    clip = OUT / "endcard.mp4"
    run("-loop", "1", "-t", str(ENDCARD), "-i", str(OUT / "endcard.png"),
        "-vf", f"fps={FPS},scale=in_range=pc:out_range=tv,format=yuv420p", "-color_range", "tv",
        "-c:v", "libx264", "-crf", "14", str(clip))
    return clip, ENDCARD


def join(parts: list[tuple[Path, float]], target: Path) -> float:
    """Cross-fades the clips in order into one MP4 that plays everywhere."""
    inputs, filters, label, total = [], [], "[0:v]", parts[0][1]
    for index, (clip, _) in enumerate(parts):
        inputs += ["-i", str(clip)]
    for index in range(1, len(parts)):
        out = f"[v{index}]"
        filters.append(f"{label}[{index}:v]xfade=transition=fade:duration={FADE}:offset={total - FADE:.3f}{out}")
        total += parts[index][1] - FADE
        label = out
    run(*inputs, "-filter_complex", ";".join(filters), "-map", label, "-c:v", "libx264", "-crf", "20",
        "-preset", "slow", "-pix_fmt", "yuv420p", "-color_range", "tv", "-movflags", "+faststart", "-an", str(target))
    return total


def gif(source: Path, target: Path, width: int = 960, fps: int = 12) -> None:
    run("-i", str(source), "-filter_complex",
        f"fps={fps},scale={width}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];"
        "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
        str(target))


ASSETS.mkdir(parents=True, exist_ok=True)
end = endcard()
for name, scenes in {"demo": ["terminal", "review"], "demo-conflicts": ["conflicts"]}.items():
    seconds = join([scene(s) for s in scenes] + [end], ASSETS / f"{name}.mp4")
    gif(ASSETS / f"{name}.mp4", ASSETS / f"{name}.gif")
    sizes = ", ".join(f"{(ASSETS / f'{name}.{ext}').stat().st_size / 1e6:.1f} MB {ext}" for ext in ("mp4", "gif"))
    print(f"{name}: {seconds:.1f} s, {sizes}")
