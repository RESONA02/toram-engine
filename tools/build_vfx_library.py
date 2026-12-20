#!/usr/bin/env python3
"""
Build CC0 VFX Asset Library & Sandbox for Toram VFX Studio.
- Generates 12 mathematically seamless 512x512 tiling VFX noise & brush PNGs
- Channel-packs 4 master RGBA 512x512 textures (R/G/B/A)
- Scans all PNGs in assets/vfx_library/{particles,noise,brushes,packed}/
- Emits assets/vfx_library/index.json and assets/vfx_library/contact_sheet.jpg
"""
import json
import os
from pathlib import Path
import numpy as np
import cv2

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "assets" / "vfx_library"
P_DIR = LIB / "particles"
N_DIR = LIB / "noise"
B_DIR = LIB / "brushes"
K_DIR = LIB / "packed"
for d in (P_DIR, N_DIR, B_DIR, K_DIR):
    d.mkdir(parents=True, exist_ok=True)

SIZE = 512


def periodic_value_noise(size, freq, seed):
    """Exact periodic 2D value noise in [0, 1] — 100% seamless tiling."""
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    ys = (np.arange(size, dtype=np.float32) / size) * freq
    xs = (np.arange(size, dtype=np.float32) / size) * freq
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    yf = ys - yi
    xf = xs - xi
    uy = (yf * yf * (3.0 - 2.0 * yf))[:, None]
    ux = (xf * xf * (3.0 - 2.0 * xf))[None, :]
    y0 = yi % freq
    y1 = (yi + 1) % freq
    x0 = xi % freq
    x1 = (xi + 1) % freq
    a = grid[y0[:, None], x0[None, :]]
    b = grid[y0[:, None], x1[None, :]]
    c = grid[y1[:, None], x0[None, :]]
    d = grid[y1[:, None], x1[None, :]]
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy


def periodic_fbm(size, base_freq, octaves, seed, ridged=False):
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    freq = base_freq
    for i in range(octaves):
        n = periodic_value_noise(size, freq, seed + i * 31)
        if ridged:
            n = 1.0 - np.abs(n * 2.0 - 1.0)
            n = n * n
        acc += n * amp
        norm += amp
        freq = min(size // 2, freq * 2)
        amp *= 0.5
    acc /= max(norm, 1e-6)
    return normalize01(acc)


def periodic_worley(size, cells, seed, cracks=False):
    rng = np.random.default_rng(seed)
    pts_x = rng.random((cells, cells), dtype=np.float32)
    pts_y = rng.random((cells, cells), dtype=np.float32)
    ys = (np.arange(size, dtype=np.float32) / size) * cells
    xs = (np.arange(size, dtype=np.float32) / size) * cells
    xx, yy = np.meshgrid(xs, ys)
    ix = np.floor(xx).astype(np.int32)
    iy = np.floor(yy).astype(np.int32)
    d1 = np.full((size, size), 1e9, dtype=np.float32)
    d2 = np.full((size, size), 1e9, dtype=np.float32)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            cx = (ix + ox) % cells
            cy = (iy + oy) % cells
            px = ix + ox + pts_x[cy, cx]
            py = iy + oy + pts_y[cy, cx]
            dist = np.sqrt((xx - px) ** 2 + (yy - py) ** 2)
            mask = dist < d1
            d2 = np.where(mask, d1, np.minimum(d2, dist))
            d1 = np.where(mask, dist, d1)
    if cracks:
        edge = np.clip(1.0 - (d2 - d1) * 5.2, 0.0, 1.0)
        return normalize01(edge ** 1.6)
    return normalize01(1.0 - np.clip(d1, 0.0, 1.2))


def normalize01(arr):
    mn = float(arr.min())
    mx = float(arr.max())
    if mx - mn < 1e-6:
        return np.zeros_like(arr, dtype=np.float32)
    return np.clip((arr - mn) / (mx - mn), 0.0, 1.0)


def save_gray(path, arr):
    u8 = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
    cv2.imwrite(str(path), u8)


def generate_noises_and_brushes():
    generated = {}
    # 8 seamless 512x512 VFX noise textures
    fbm_clouds = periodic_fbm(SIZE, 4, 5, 101)
    ridged_plasma = periodic_fbm(SIZE, 4, 5, 202, ridged=True)
    worley_cells = periodic_worley(SIZE, 8, 303, cracks=False)
    worley_cracks = periodic_worley(SIZE, 7, 404, cracks=True)
    turbulence_fine = periodic_fbm(SIZE, 8, 5, 505, ridged=True)
    perlin_soft = periodic_fbm(SIZE, 3, 4, 606)

    # Swirl vortex (seamless radial + periodic angular noise)
    ys, xs = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32) / SIZE
    dx, dy = xs - 0.5, ys - 0.5
    r = np.sqrt(dx * dx + dy * dy) * 2.0
    ang = np.arctan2(dy, dx)
    swirl_raw = np.sin(ang * 5.0 + r * 14.0 + (fbm_clouds - 0.5) * 4.5) * 0.5 + 0.5
    swirl_vortex = normalize01((swirl_raw ** 1.5) * np.clip(1.0 - np.abs(r - 0.55) * 1.4, 0.0, 1.0))

    # Energy streaks (seamless horizontal flow)
    ys_l = np.linspace(0, 1, SIZE, endpoint=False, dtype=np.float32)[:, None]
    xs_l = np.linspace(0, 1, SIZE, endpoint=False, dtype=np.float32)[None, :]
    streak_base = periodic_fbm(SIZE, 4, 4, 707)
    streak_hi = periodic_value_noise(SIZE, 32, 808)
    energy_streaks = normalize01(
        (np.sin((ys_l + (streak_base - 0.5) * 0.14) * np.pi * 16.0) * 0.5 + 0.5) ** 2.2
        * (0.45 + 0.55 * streak_hi)
    )

    noises = {
        "fbm_clouds_512.png": fbm_clouds,
        "ridged_plasma_512.png": ridged_plasma,
        "worley_cells_512.png": worley_cells,
        "worley_cracks_512.png": worley_cracks,
        "swirl_vortex_512.png": swirl_vortex,
        "turbulence_fine_512.png": turbulence_fine,
        "energy_streaks_512.png": energy_streaks,
        "perlin_soft_512.png": perlin_soft,
    }
    for name, arr in noises.items():
        save_gray(N_DIR / name, arr)
        generated[name] = arr

    # 4 artist-grade procedural 512x512 slash brushes
    u = xs_l
    v = ys_l
    tip_env = np.clip(np.sin(u * np.pi), 0.0, 1.0) ** 0.85
    # 1) Anime Sharp Crescent Ribbon
    core = np.exp(-((v - 0.62 + 0.05 * np.sin(u * np.pi)) / (0.095 * (0.25 + 0.75 * tip_env))) ** 2)
    outer_rim = np.exp(-((v - 0.76 + 0.03 * np.sin(u * np.pi)) / (0.022 * (0.3 + 0.7 * tip_env))) ** 2)
    slash_anime_sharp = normalize01(np.clip(core * 0.85 + outer_rim * 0.95, 0.0, 1.0) * tip_env)

    # 2) Sumi-e Dry Ink Brush
    bristles = np.clip(np.sin((v + (fbm_clouds - 0.5) * 0.08) * np.pi * 22.0) * 0.5 + 0.5, 0.0, 1.0)
    dry_env = np.exp(-((v - 0.54) / 0.24) ** 2) * tip_env
    slash_sumie_dry = normalize01((bristles * 0.65 + ridged_plasma * 0.55) * dry_env)

    # 3) Double-Edge Twin Ribbon
    r1 = np.exp(-((v - 0.70) / (0.055 * (0.25 + 0.75 * tip_env))) ** 2)
    r2 = np.exp(-((v - 0.36) / (0.038 * (0.25 + 0.75 * tip_env))) ** 2)
    slash_double_edge = normalize01((r1 + r2 * 0.72) * (0.65 + 0.35 * turbulence_fine) * tip_env)

    # 4) Ink Splatter Arc
    rng = np.random.default_rng(909)
    splat = np.zeros((SIZE, SIZE), dtype=np.float32)
    for _ in range(140):
        cx = int(rng.uniform(0.08, 0.92) * SIZE)
        cy = int(np.clip(rng.normal(0.55, 0.16), 0.05, 0.95) * SIZE)
        rad_x = int(rng.uniform(3, 18))
        rad_y = int(rng.uniform(1, 5))
        cv2.ellipse(splat, (cx, cy), (rad_x, rad_y), rng.uniform(-12, 12), 0, 360, float(rng.uniform(0.45, 1.0)), -1)
    ink_splatter_arc = normalize01(cv2.GaussianBlur(splat, (5, 5), 0.8) * tip_env)

    brushes = {
        "slash_anime_sharp_512.png": slash_anime_sharp,
        "slash_sumie_dry_512.png": slash_sumie_dry,
        "slash_double_edge_512.png": slash_double_edge,
        "ink_splatter_arc_512.png": ink_splatter_arc,
    }
    for name, arr in brushes.items():
        save_gray(B_DIR / name, arr)
        generated[name] = arr

    # 4 Channel-Packed 512x512 RGBA Master Textures (BGRA order for OpenCV)
    def save_rgba_pack(filename, r, g, b, a):
        rgba = np.stack([
            np.clip(b * 255, 0, 255),
            np.clip(g * 255, 0, 255),
            np.clip(r * 255, 0, 255),
            np.clip(a * 255, 0, 255),
        ], axis=-1).astype(np.uint8)
        cv2.imwrite(str(K_DIR / filename), rgba)

    save_rgba_pack("pack_slash_master.png",   slash_sumie_dry, worley_cracks, turbulence_fine, slash_anime_sharp)
    save_rgba_pack("pack_storm_master.png",   energy_streaks,  fbm_clouds,    swirl_vortex,    perlin_soft)
    save_rgba_pack("pack_fire_master.png",    ridged_plasma,   fbm_clouds,    worley_cells,    perlin_soft)
    save_rgba_pack("pack_arcane_master.png",  worley_cracks,   worley_cells,  swirl_vortex,    perlin_soft)


def infer_tags(cat, stem):
    low = stem.lower()
    tags = [cat]
    for kw in ("smoke", "spark", "magic", "flame", "fire", "twirl", "swirl", "star", "flare", "circle", "scorch", "trace", "slash", "muzzle", "light", "window", "dirt", "symbol", "noise", "blue", "worley", "fbm", "ridged", "crack", "cell", "ink", "sumie", "anime", "pack", "storm", "arcane"):
        if kw in low:
            tags.append(kw)
    if cat == "noise":
        tags.append("tiling")
    return sorted(set(tags))


def scan_and_index():
    entries = []
    specs = [
        ("particles", P_DIR, "CC0", "Kenney Particle Pack"),
        ("noise",     N_DIR, "CC0", "Calinou / Procedural Seamless"),
        ("brushes",   B_DIR, "CC0", "Procedural Sumi-e / Anime"),
        ("packed",    K_DIR, "CC0", "Channel-Packed RGBA Master"),
    ]
    for cat, folder, lic, src in specs:
        for fp in sorted(folder.glob("*.png")):
            img = cv2.imread(str(fp), cv2.IMREAD_UNCHANGED)
            if img is None:
                continue
            h, w = img.shape[:2]
            if img.ndim == 3 and img.shape[2] >= 3:
                gray = cv2.cvtColor(img[:, :, :3], cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
                if img.shape[2] == 4:
                    alpha = img[:, :, 3].astype(np.float32) / 255.0
                    # Use alpha channel energy if RGB is flat white (e.g. Kenney sprites)
                    luma = gray * alpha if gray.std() > 0.02 else alpha
                else:
                    luma = gray
            else:
                luma = img.astype(np.float32) / 255.0
            rel = fp.relative_to(ROOT).as_posix()
            stem = fp.stem
            file_src = "Calinou Free Blue Noise" if "blue_noise" in stem else src
            entries.append({
                "id": f"{cat}/{stem}",
                "path": rel,
                "category": cat,
                "tags": infer_tags(cat, stem),
                "width": int(w),
                "height": int(h),
                "meanLuma": round(float(luma.mean()), 4),
                "contrast": round(float(luma.std()), 4),
                "license": lic,
                "source": file_src,
            })

    index = {
        "version": 1,
        "total": len(entries),
        "counts": {c: sum(1 for e in entries if e["category"] == c) for c in ("particles", "noise", "brushes", "packed")},
        "assets": entries,
    }
    (LIB / "index.json").write_text(json.dumps(index, indent=2), encoding="utf-8")
    return entries, index


def make_contact_sheet(entries):
    # Pick up to 48 representative items across all 4 categories
    chosen = []
    for cat, limit in (("packed", 4), ("brushes", 4), ("noise", 12), ("particles", 28)):
        subset = [e for e in entries if e["category"] == cat][:limit]
        chosen.extend(subset)
    if not chosen:
        return
    cols = 8
    rows = (len(chosen) + cols - 1) // cols
    tw, th = 140, 140
    sheet = np.full((rows * th, cols * tw, 3), 24, dtype=np.uint8)
    for i, e in enumerate(chosen):
        r, c = divmod(i, cols)
        fp = ROOT / e["path"]
        img = cv2.imread(str(fp), cv2.IMREAD_UNCHANGED)
        if img is None:
            continue
        if img.ndim == 2:
            rgb = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
        elif img.shape[2] == 4:
            a = (img[:, :, 3:4].astype(np.float32) / 255.0)
            rgb = (img[:, :, :3].astype(np.float32) * a + 20.0 * (1.0 - a)).astype(np.uint8)
        else:
            rgb = img[:, :, :3]
        thumb = cv2.resize(rgb, (tw - 10, th - 26), interpolation=cv2.INTER_AREA)
        y0, x0 = r * th + 4, c * tw + 5
        sheet[y0:y0 + th - 26, x0:x0 + tw - 10] = thumb
        cv2.rectangle(sheet, (x0, y0), (x0 + tw - 10, y0 + th - 26), (55, 55, 64), 1)
        label = e["id"].split("/")[-1][:18]
        cv2.putText(sheet, label, (x0 + 2, r * th + th - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.34, (200, 205, 215), 1, cv2.LINE_AA)
    cv2.imwrite(str(LIB / "contact_sheet.jpg"), sheet, [cv2.IMWRITE_JPEG_QUALITY, 90])


if __name__ == "__main__":
    generate_noises_and_brushes()
    entries, index = scan_and_index()
    make_contact_sheet(entries)
    print(json.dumps({"ok": True, "total": index["total"], "counts": index["counts"]}))
