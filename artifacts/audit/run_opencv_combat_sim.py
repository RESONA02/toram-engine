import json, math, os
import numpy as np
import cv2

data = json.load(open("/tmp/ds_v3_eval.json"))

def rot_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], dtype=np.float64)

def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], dtype=np.float64)

def rot_z(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], dtype=np.float64)

def mat4(tx, ty, tz, rx, ry, rz):
    M = np.eye(4, dtype=np.float64)
    M[:3, :3] = rot_y(ry) @ rot_x(rx) @ rot_z(rz)
    M[:3, 3] = [tx, ty, tz]
    return M

def fk_full(p):
    mRoot = mat4(p.get("hipX", 0), 0.90 + p.get("hipY", 0) + p.get("leapY", 0), p.get("hipZ", 0),
                 p.get("flip", 0), p.get("spin", 0), 0)
    mHip = mRoot @ mat4(0, 0, 0, p.get("hipRx", 0), p.get("hipRy", 0), 0)
    mCh = mHip @ mat4(0, 0.28, 0, p.get("chRx", 0), p.get("chRy", 0), 0)

    mShR = mCh @ mat4(-0.18, 0.22, 0, p.get("aRRx", 0), p.get("aRRy", 0), p.get("aRRz", 0))
    mElR = mShR @ mat4(0, -0.26, 0, p.get("eRRx", 0), 0, 0)
    mHdR = mElR @ mat4(0, -0.24, 0, 0, 0, 0)
    sp = p.get("swordPitch", 1.57)
    sr = p.get("swordRoll", 0.0)
    mSwR = mHdR @ mat4(0.014, -0.048, 0.030, sp, sr, 0)
    baseR = (mSwR @ np.array([0, 0.14, 0, 1]))[:3]
    tipR = (mSwR @ np.array([0, 1.08, 0, 1]))[:3]

    mShL = mCh @ mat4(0.18, 0.22, 0, p.get("aLRx", 0), p.get("aLRy", 0), p.get("aLRz", 0))
    mElL = mShL @ mat4(0, -0.26, 0, p.get("eLRx", 0), 0, 0)
    mHdL = mElL @ mat4(0, -0.24, 0, 0, 0, 0)
    mSwL = mHdL @ mat4(-0.014, -0.048, 0.030, sp * 0.96, -sr, 0)
    baseL = (mSwL @ np.array([0, 0.14, 0, 1]))[:3]
    tipL = (mSwL @ np.array([0, 1.06, 0, 1]))[:3]

    return {
        "hip": mHip[:3, 3], "ch": mCh[:3, 3],
        "shR": mShR[:3, 3], "elR": mElR[:3, 3], "hdR": mHdR[:3, 3], "baseR": baseR, "tipR": tipR,
        "shL": mShL[:3, 3], "elL": mElL[:3, 3], "hdL": mHdL[:3, 3], "baseL": baseL, "tipL": tipL,
    }

def seg_seg_dist(p1, q1, p2, q2):
    # Exact 3D segment-to-segment minimum distance
    d1 = q1 - p1
    d2 = q2 - p2
    r = p1 - p2
    a = np.dot(d1, d1)
    e = np.dot(d2, d2)
    f = np.dot(d2, r)
    EPS = 1e-9
    if a <= EPS and e <= EPS:
        return float(np.linalg.norm(p1 - p2))
    if a <= EPS:
        s = 0.0
        t = np.clip(f / e, 0.0, 1.0)
    else:
        c = np.dot(d1, r)
        if e <= EPS:
            t = 0.0
            s = np.clip(-c / a, 0.0, 1.0)
        else:
            b = np.dot(d1, d2)
            denom = a * e - b * b
            s = np.clip((b * f - c * e) / denom, 0.0, 1.0) if denom != 0.0 else 0.0
            t = (b * s + f) / e
            if t < 0.0:
                t = 0.0
                s = np.clip(-c / a, 0.0, 1.0)
            elif t > 1.0:
                t = 1.0
                s = np.clip((b - c) / a, 0.0, 1.0)
    c1 = p1 + d1 * s
    c2 = p2 + d2 * t
    return float(np.linalg.norm(c1 - c2))

def project_chase_cam(pt3, W=256, H=256):
    # 3rd-person chase camera at (0, 2.25, -4.6) looking at (0, 1.05, 0.2)
    cam_pos = np.array([0.0, 2.25, -4.6])
    target = np.array([0.0, 1.05, 0.2])
    fwd = target - cam_pos
    fwd /= np.linalg.norm(fwd)
    right = np.cross(np.array([0.0, 1.0, 0.0]), fwd)
    right /= np.linalg.norm(right)
    up = np.cross(fwd, right)
    rel = pt3 - cam_pos
    cx = np.dot(rel, right)
    cy = np.dot(rel, up)
    cz = max(0.25, np.dot(rel, fwd))
    f = W * 0.92
    u = int(round(W * 0.5 + (cx / cz) * f))
    v = int(round(H * 0.55 - (cy / cz) * f))
    return (u, v)

def render_frame_gray(fk, W=256, H=256):
    img = np.zeros((H, W), dtype=np.uint8)
    # Torso & arms
    for a, b, th, col in [
        ("hip", "ch", 4, 90),
        ("ch", "shR", 3, 110), ("shR", "elR", 3, 130), ("elR", "hdR", 3, 140),
        ("ch", "shL", 3, 110), ("shL", "elL", 3, 130), ("elL", "hdL", 3, 140),
        ("baseR", "tipR", 5, 255), ("baseL", "tipL", 5, 220),
    ]:
        cv2.line(img, project_chase_cam(fk[a], W, H), project_chase_cam(fk[b], W, H), col, th, cv2.LINE_AA)
    return img

# === 1. OPENCV COMPUTER VISION AUDIT FOR ALL 12 MOVES ===
W, H = 256, 256
tiles = []
cv_results = {}

print("=== PART 1: OPENCV VISUAL, OPTICAL-FLOW & 3D CLEARANCE AUDIT (12 MOVES) ===")
print(f"{'Stg':>3} | {'Move':<22} | {'Area(m2)':>8} | {'ArcDeg':>6} | {'Overlap%':>8} | {'MinSep(m)':>9} | {'Flow(S/W)':>9} | {'PeakSpd':>7}")
print("-" * 92)

for s_int in range(1, 13):
    s = str(s_int)
    mv = data[s]["mv"]
    samps = data[s]["samples"]
    fks = [fk_full(x["p"]) for x in samps]
    us = [x["u"] for x in samps]
    dt = mv["dur"] / (len(samps) - 1)

    # Top-down world raster (5.0m x 5.0m -> 250x250 px, 1 px = 0.02m, 1 px^2 = 0.0004 m^2)
    TD = 250
    td_mask = np.zeros((TD, TD), dtype=np.uint8)
    def to_td(pt):
        return (int(round(TD * 0.5 + pt[0] / 0.02)), int(round(TD * 0.5 - pt[2] / 0.02)))

    # Chase-cam masks for R and L active strike ribbons
    maskR = np.zeros((H, W), dtype=np.uint8)
    maskL = np.zeros((H, W), dtype=np.uint8)

    min_sep_3d = 99.0
    ang_min_r, ang_max_r = 999.0, -999.0
    spd_max = 0.0

    # Optical flow accumulation per phase
    flow_windup, flow_strike, flow_follow = [], [], []
    prev_gray = render_frame_gray(fks[0], W, H)

    for i in range(1, len(fks)):
        u = us[i]
        cur_gray = render_frame_gray(fks[i], W, H)
        flow = cv2.calcOpticalFlowFarneback(prev_gray, cur_gray, None, 0.5, 2, 11, 2, 5, 1.1, 0)
        mag = np.sqrt(flow[..., 0] ** 2 + flow[..., 1] ** 2)
        mean_top_flow = float(np.mean(np.sort(mag.ravel())[-300:]))
        if u <= mv["windupEnd"]:
            flow_windup.append(mean_top_flow)
        elif u <= mv["strikeEnd"]:
            flow_strike.append(mean_top_flow)
        elif u <= mv["followEnd"]:
            flow_follow.append(mean_top_flow)
        prev_gray = cur_gray

        # Speed
        sr_v = np.linalg.norm(fks[i]["tipR"] - fks[i-1]["tipR"]) / dt
        sl_v = np.linalg.norm(fks[i]["tipL"] - fks[i-1]["tipL"]) / dt
        spd_max = max(spd_max, float(sr_v), float(sl_v))

        # Active trail window
        if mv["trailStartU"] <= u <= mv["trailEndU"]:
            # 3D blade-to-blade separation
            d3 = seg_seg_dist(fks[i]["baseR"], fks[i]["tipR"], fks[i]["baseL"], fks[i]["tipL"])
            if d3 < min_sep_3d:
                min_sep_3d = d3

            # Top-down sweep quads
            polyR_td = np.array([to_td(fks[i-1]["baseR"]), to_td(fks[i-1]["tipR"]),
                                 to_td(fks[i]["tipR"]), to_td(fks[i]["baseR"])], dtype=np.int32)
            polyL_td = np.array([to_td(fks[i-1]["baseL"]), to_td(fks[i-1]["tipL"]),
                                 to_td(fks[i]["tipL"]), to_td(fks[i]["baseL"])], dtype=np.int32)
            cv2.fillConvexPoly(td_mask, polyR_td, 255)
            cv2.fillConvexPoly(td_mask, polyL_td, 255)

            # Chase-cam sweep quads
            polyR_cc = np.array([project_chase_cam(fks[i-1]["baseR"], W, H), project_chase_cam(fks[i-1]["tipR"], W, H),
                                 project_chase_cam(fks[i]["tipR"], W, H), project_chase_cam(fks[i]["baseR"], W, H)], dtype=np.int32)
            polyL_cc = np.array([project_chase_cam(fks[i-1]["baseL"], W, H), project_chase_cam(fks[i-1]["tipL"], W, H),
                                 project_chase_cam(fks[i]["tipL"], W, H), project_chase_cam(fks[i]["baseL"], W, H)], dtype=np.int32)
            cv2.fillConvexPoly(maskR, polyR_cc, 255)
            cv2.fillConvexPoly(maskL, polyL_cc, 255)

            # Angular coverage top-down
            a_r = math.degrees(math.atan2(fks[i]["tipR"][0], fks[i]["tipR"][2]))
            ang_min_r = min(ang_min_r, a_r)
            ang_max_r = max(ang_max_r, a_r)

    # OpenCV Contour & Area on top-down world sweep
    td_contours, _ = cv2.findContours(td_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    sweep_area_m2 = sum(cv2.contourArea(c) for c in td_contours) * (0.02 * 0.02)
    arc_deg = 360.0 if mv["ikMode"] == "spin_root" else min(360.0, max(0.0, ang_max_r - ang_min_r))

    # Chase-cam R/L visual overlap via cv2.bitwise_and
    inter = cv2.bitwise_and(maskR, maskL)
    union = cv2.bitwise_or(maskR, maskL)
    overlap_pct = (100.0 * np.count_nonzero(inter) / max(1, np.count_nonzero(union)))

    # Optical Flow rhythm contrast ratio (Strike / Windup)
    avg_w = float(np.mean(flow_windup)) if flow_windup else 0.01
    avg_s = float(np.mean(flow_strike)) if flow_strike else 0.01
    avg_f = float(np.mean(flow_follow)) if flow_follow else 0.01
    flow_ratio = avg_s / max(0.05, avg_w)

    cv_results[s_int] = {
        "name": mv["name"], "area_m2": sweep_area_m2, "arc_deg": arc_deg,
        "overlap_pct": overlap_pct, "min_sep_3d": min_sep_3d,
        "flow_w": avg_w, "flow_s": avg_s, "flow_f": avg_f, "flow_ratio": flow_ratio,
        "spd_max": spd_max
    }
    print(f"{s_int:3d} | {mv['name']:<22} | {sweep_area_m2:8.2f} | {arc_deg:6.0f} | {overlap_pct:7.1f}% | {min_sep_3d:9.3f} | {flow_ratio:8.2f}x | {spd_max:6.1f}")

    # Build visual diagnostic tile (BGR) showing R trail (silver-blue), L trail (aqua), overlap (copper-red), contours + peak skeleton
    tile = np.full((H, W, 3), (24, 24, 28), dtype=np.uint8)
    tile[maskR > 0] = (140, 125, 115)  # BGR warm-silver
    tile[maskL > 0] = (175, 165, 45)   # BGR aqua-teal
    tile[inter > 0] = (75, 115, 205)   # BGR copper overlap highlight

    # Draw OpenCV contours of combined silhouette
    c_all, _ = cv2.findContours(union, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(tile, c_all, -1, (235, 240, 248), 1, cv2.LINE_AA)

    # Draw skeleton at first hit frame
    hit_u = mv["hits"][0]["u"]
    hi = min(len(fks) - 1, int(round(hit_u * (len(fks) - 1))))
    fk_h = fks[hi]
    for a, b, col in [
        ("hip", "ch", (200, 200, 210)),
        ("ch", "shR", (200, 200, 210)), ("shR", "elR", (220, 225, 235)), ("elR", "hdR", (220, 225, 235)),
        ("ch", "shL", (200, 200, 210)), ("shL", "elL", (180, 235, 235)), ("elL", "hdL", (180, 235, 235)),
        ("baseR", "tipR", (255, 245, 235)), ("baseL", "tipL", (240, 245, 50)),
    ]:
        cv2.line(tile, project_chase_cam(fk_h[a], W, H), project_chase_cam(fk_h[b], W, H), col, 2, cv2.LINE_AA)

    # HUD overlay text on tile
    cv2.rectangle(tile, (0, 0), (W, 34), (16, 16, 20), -1)
    cv2.putText(tile, f"#{s_int} {mv['name']}", (6, 14), cv2.FONT_HERSHEY_SIMPLEX, 0.40, (235, 240, 248), 1, cv2.LINE_AA)
    cv2.putText(tile, f"Area:{sweep_area_m2:.1f}m2 Ovlp:{overlap_pct:.0f}% S/W:{flow_ratio:.1f}x", (6, 29), cv2.FONT_HERSHEY_SIMPLEX, 0.34, (156, 226, 208), 1, cv2.LINE_AA)
    sep_col = (100, 120, 245) if min_sep_3d < 0.20 else (160, 225, 190)
    cv2.putText(tile, f"3D MinSep:{min_sep_3d:.2f}m  Reach:{max(h['range'] for h in mv['hits']):.2f}m", (6, H - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.34, sep_col, 1, cv2.LINE_AA)
    cv2.rectangle(tile, (0, 0), (W - 1, H - 1), (55, 60, 70), 1)
    tiles.append(tile)

# Stitch 3x4 OpenCV contact sheet
rows = [np.hstack(tiles[r*4:(r+1)*4]) for r in range(3)]
grid = np.vstack(rows)
header = np.full((42, grid.shape[1], 3), (18, 18, 22), dtype=np.uint8)
cv2.putText(header, "OpenCV 4.11 Chase-Cam Silhouette, Contour, Overlap & Optical Flow Audit — Dual Swords v3 (12 Moves)", (14, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.56, (235, 240, 248), 1, cv2.LINE_AA)
cv2.putText(header, "Silver = Elucidator (R) | Aqua = Dark Repulser (L) | Copper = Chase-Cam Overlap | S/W = Strike/Windup Optical Flow Contrast", (14, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (165, 178, 192), 1, cv2.LINE_AA)
sheet = np.vstack([header, grid])
os.makedirs("artifacts/audit", exist_ok=True)
out_cv = "artifacts/audit/dual_swords_v3_opencv_audit.png"
cv2.imwrite(out_cv, sheet)
print(f"\nSaved OpenCV diagnostic sheet: {out_cv} ({sheet.shape[1]}x{sheet.shape[0]})")

# === 2. 60 FPS COMBAT ENCOUNTER SIMULATION (CONE vs SWEPT DUAL-BLADE) ===
def simulate_route(route_name, stages):
    # 5-monster pack relative to player starting at (0,0,0) facing +Z
    def init_pack():
        return [
            {"id": "Front",   "x":  0.0, "z": 1.9, "vx": 0.0, "vz": 0.0, "y": 0.0, "vy": 0.0, "hp": 1000},
            {"id": "FlankL",  "x": -1.9, "z": 1.4, "vx": 0.0, "vz": 0.0, "y": 0.0, "vy": 0.0, "hp": 1000},
            {"id": "FlankR",  "x":  1.9, "z": 1.4, "vx": 0.0, "vz": 0.0, "y": 0.0, "vy": 0.0, "hp": 1000},
            {"id": "Mid",     "x":  0.3, "z": 3.2, "vx": 0.0, "vz": 0.0, "y": 0.0, "vy": 0.0, "hp": 1000},
            {"id": "Far",     "x": -0.4, "z": 4.2, "vx": 0.0, "vz": 0.0, "y": 0.0, "vy": 0.0, "hp": 1000},
        ]
    pack = init_pack()
    px, pz = 0.0, 0.0
    total_time = 0.0
    total_dmg = 0.0
    total_hits = 0
    front_drops = 0
    swept_hits = 0
    dt = 1.0 / 60.0

    for idx_st, st in enumerate(stages):
        mv = data[str(st)]["mv"]
        samps = data[str(st)]["samples"]
        start_u = mv["chainStartT"] if (idx_st > 0 and stages[idx_st - 1] in mv["chainFrom"]) else 0.0
        end_u = mv["followEnd"] if (idx_st < len(stages) - 1) else 1.0
        dur = mv["dur"]
        u = start_u
        fired = set()
        prev_step_u = start_u
        swept_hit_this_move = set()

        while u < end_u:
            du = dt / dur
            u_next = min(end_u, u + du)
            total_time += dt
            # Player forward step root motion
            if mv["stepStart"] <= u_next <= mv["stepEnd"]:
                s_span = max(1e-4, mv["stepEnd"] - mv["stepStart"])
                frac = (u_next - max(prev_step_u, mv["stepStart"])) / s_span
                if frac > 0:
                    pz += mv["stepDist"] * frac
            prev_step_u = u_next

            # Monster physics (knockback drag & gravity)
            for m in pack:
                m["x"] += m["vx"] * dt
                m["z"] += m["vz"] * dt
                m["vx"] *= math.exp(-7.5 * dt)
                m["vz"] *= math.exp(-7.5 * dt)
                if m["y"] > 0 or m["vy"] > 0:
                    m["y"] += m["vy"] * dt
                    m["vy"] -= 18.0 * dt
                    if m["y"] < 0:
                        m["y"] = 0.0; m["vy"] = 0.0

            # Cone Hit Dispatch (current engine logic)
            for hi, h in enumerate(mv["hits"]):
                if hi not in fired and u_next >= h["u"]:
                    fired.add(hi)
                    front_hit = False
                    for mi, m in enumerate(pack):
                        dx, dz = m["x"] - px, m["z"] - pz
                        dist = math.hypot(dx, dz)
                        dot = (dz / dist) if dist > 1e-4 else 1.0
                        if dist <= h["range"] and dot >= h["minDot"]:
                            dmg = h["dmgMin"] + h["dmgSpan"] * 0.5
                            total_dmg += dmg
                            total_hits += 1
                            if mi == 0: front_hit = True
                            nx, nz = (dx / dist, dz / dist) if dist > 1e-4 else (0.0, 1.0)
                            m["vx"] += nx * h["knock"]
                            m["vz"] += nz * h["knock"]
                            if h["launchVy"] > 0:
                                m["vy"] = max(m["vy"], h["launchVy"])
                    if not front_hit:
                        front_drops += 1

            # Swept Dual-Blade Capsule Hitbox Check (P1 simulation)
            if mv["windupEnd"] <= u_next <= mv["strikeEnd"]:
                si = min(len(samps) - 1, int(round(u_next * (len(samps) - 1))))
                fkp = fk_full(samps[si]["p"])
                off = np.array([px, 0.0, pz])
                bR, tR = fkp["baseR"] + off, fkp["tipR"] + off
                bL, tL = fkp["baseL"] + off, fkp["tipL"] + off
                for mi, m in enumerate(pack):
                    if mi in swept_hit_this_move: continue
                    mp = np.array([m["x"], m["y"] + 0.90, m["z"]])
                    dR = seg_seg_dist(bR, tR, mp, mp)
                    dL = seg_seg_dist(bL, tL, mp, mp)
                    if min(dR, dL) <= 0.65:
                        swept_hit_this_move.add(mi)
                        swept_hits += 1
            u = u_next

    dps = total_dmg / max(0.01, total_time)
    print(f"{route_name:<30} | Time:{total_time:4.2f}s | ConeHits:{total_hits:2d} | SweptHits:{swept_hits:2d} | Dmg:{total_dmg:6.0f} | DPS:{dps:5.0f} | FrontDrops:{front_drops}")

print("\n=== PART 2: 60 FPS 5-MONSTER PACK COMBAT SIMULATION ===")
simulate_route("8-Hit Light Spine (1..8)", [1, 2, 3, 4, 5, 6, 7, 8])
simulate_route("Delay A Juggle (1-2-3-11-10)", [1, 2, 3, 11, 10])
simulate_route("Delay B Breaker (1-5-12-9)", [1, 2, 3, 4, 5, 12, 9])
simulate_route("Dash-In Finish (7-8-9)", [7, 8, 9])
