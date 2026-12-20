  // ================= game/16d_weapons.js =================
// ============================================================================
// 16d_weapons.js — Single-Source-of-Truth Weapon Geometry Builders
// IIFE, ES6 (no import/export). Exposed on window.ToramWeapons.
// Loads after 16c_hero_body_outfit.js alphabetically via build.py;
// 16c calls window.ToramWeapons lazily inside ensureObsidianCleaverMeshes().
// ============================================================================
(function () {
  'use strict';

  // Obsidian Ultra-Cleaver (1.90 m) — AAA Forged Blade, Bevel Chamfer, Axe-Flared Recessed Fuller, 3D Relief Engravings & Habaki Bolster
  // Standalone ES-free module returning mesh part objects in mSword local space:
  //   +Y = blade length (y = 0.138 bolster base / 0.140 blade root -> y = 1.560 taut curved cleaver crown)
  //   X  = symmetrical width (max half-width 0.248 at razor-pointed axe-wing horns y = 1.435 -> 49.6 cm total)
  //   Z  = thickness (front +Z, back -Z)
  //
  // Each returned part matches the toram_v2 mesh format:
  //   { name, vertices: Float32Array(vCount * 6), indices: Uint16Array, color: [r,g,b], rim, emissive, inkScale }
  // Vertex layout: [x, y, z, nx, ny, nz] per vertex.
  // Winding: strictly outward-facing CCW with exact per-facet normals, 100% watertight manifold (0 open edges).

  function buildObsidianCleaverBladeParts() {
    // ---- Calibrated Forged-Weapon Palette (matching concept art 1000046897.jpg) ----
    var COL_EDGE        = [0.56,  0.62,  0.70 ]; // machined cool satin steel bevels (no blown-out white)
    var COL_BEVEL_RIM   = [0.32,  0.36,  0.43 ]; // 4mm angled chamfer glint strip between bevel & obsidian
    var COL_CORE        = [0.13,  0.15,  0.19 ]; // rich satin-gloss obsidian flats
    var COL_FULLER_WALL = [0.065, 0.078, 0.100]; // bevelled inner fuller walls
    var COL_FULLER      = [0.04,  0.05,  0.07 ]; // deep recessed concave fuller floor
    var COL_ENGRAVING   = [0.46,  0.52,  0.62 ]; // signature forged 3D relief metalwork inlaid inside the groove
    var COL_BOLSTER     = [0.22,  0.25,  0.30 ]; // forged gunmetal steel ricasso bolster / habaki collar

    // ---- Low-level geometry builder (flat-faceted with strict outward CCW winding) ----
    function createPartBuilder(name, color, rim, emissive, inkScale) {
      return {
        name: name,
        color: color,
        rim: rim,
        emissive: emissive,
        inkScale: inkScale,
        verts: [],
        inds: []
      };
    }

    function pushTri(builder, p0, p1, p2, hintDir) {
      var ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
      var bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
      var nx = ay * bz - az * by;
      var ny = az * bx - ax * bz;
      var nz = ax * by - ay * bx;
      var lenSq = nx * nx + ny * ny + nz * nz;
      if (lenSq < 1e-14) return; // skip degenerate zero-area triangles

      // Enforce outward CCW winding against hint vector when provided
      if (hintDir) {
        var dot = nx * hintDir[0] + ny * hintDir[1] + nz * hintDir[2];
        if (dot < 0) {
          var tmp = p1; p1 = p2; p2 = tmp;
          nx = -nx; ny = -ny; nz = -nz;
        }
      }

      var invLen = 1.0 / Math.sqrt(lenSq);
      nx *= invLen; ny *= invLen; nz *= invLen;

      var base = builder.verts.length / 6;
      builder.verts.push(
        p0[0], p0[1], p0[2], nx, ny, nz,
        p1[0], p1[1], p1[2], nx, ny, nz,
        p2[0], p2[1], p2[2], nx, ny, nz
      );
      builder.inds.push(base, base + 1, base + 2);
    }

    function pushQuad(builder, p0, p1, p2, p3, hintDir) {
      pushTri(builder, p0, p1, p2, hintDir);
      pushTri(builder, p0, p2, p3, hintDir);
    }

    function finalizePart(builder) {
      return {
        name: builder.name,
        vertices: new Float32Array(builder.verts),
        indices: new Uint16Array(builder.inds),
        color: builder.color,
        rim: builder.rim,
        emissive: builder.emissive,
        inkScale: builder.inkScale
      };
    }

    // ---- Profile Functions (Iconic Crescent-Flared Axe Horns + Taut Muscular Curved Crown) ----
    var FLARE_Y            = 1.435;
    var FLARE_HW           = 0.248; // Razor-pointed curved hooked axe-wing horns (49.6 cm total width)
    var TIP_Y              = 1.560;
    var CORE_APEX_Y        = 1.508;
    var CHAMFER_W          = 0.004; // Sleek 4mm-wide angled chamfer transition strip
    var INNER_CORE_APEX_Y  = CORE_APEX_Y - CHAMFER_W;     // 1.504 m inner obsidian core arch apex
    var CROWN_H            = TIP_Y - FLARE_Y;             // 0.125 m taut war-cleaver arch rise
    var CORE_CROWN_H       = CORE_APEX_Y - FLARE_Y;       // 0.073 m outer chamfer arch rise
    var INNER_CORE_CROWN_H = INNER_CORE_APEX_Y - FLARE_Y; // 0.069 m inner obsidian core arch rise
    var FLARE_BEVEL_W      = 0.038;

    function evalOuterHW(y) {
      if (y <= 0.14) return 0.074;
      if (y <= 0.215) {
        // Sharp angular ricasso flare out to notched shoulder horn at (0.112, 0.215)
        var u0 = Math.max(0.0, Math.min(1.0, (y - 0.14) / 0.075));
        return 0.074 + 0.038 * u0;
      }
      if (y <= 0.255) {
        // Crisp concave shoulder notch sweeping inward from 0.112 to 0.082
        var u1 = Math.max(0.0, Math.min(1.0, (y - 0.215) / 0.040));
        return 0.082 + 0.030 * Math.pow(Math.max(0.0, 1.0 - u1), 1.65);
      }
      if (y <= 0.94) {
        // Bold, sleek elongated shaft: subtle curve from 0.082 to 0.092
        var u2 = Math.max(0.0, Math.min(1.0, (y - 0.255) / 0.685));
        return 0.082 + 0.010 * Math.pow(u2, 1.35);
      }
      if (y <= FLARE_Y) {
        // Dramatic crescent-like concave sweep flaring smoothly to razor-pointed axe-wing horns (0.248)
        var u3 = Math.max(0.0, Math.min(1.0, (y - 0.94) / (FLARE_Y - 0.94)));
        return 0.092 + (FLARE_HW - 0.092) * Math.pow(u3, 3.2);
      }
      // Taut, silky-smooth curved super-ellipse top axe edge (horizontally tangent at x=0, zero spear point)
      var s = Math.max(0.0, Math.min(1.0, (y - FLARE_Y) / CROWN_H));
      return FLARE_HW * Math.pow(Math.max(0.0, 1.0 - s * s), 0.52);
    }

    function evalSeamHW(y) {
      if (y >= CORE_APEX_Y) return 0.0;
      var outer = evalOuterHW(y);
      var bevelW;
      if (y <= 0.215) {
        var u0 = Math.max(0.0, Math.min(1.0, (y - 0.14) / 0.075));
        bevelW = 0.018 + 0.008 * u0;
      } else if (y <= 0.255) {
        var u1 = Math.max(0.0, Math.min(1.0, (y - 0.215) / 0.040));
        bevelW = 0.026 - 0.006 * u1;
      } else if (y <= 0.94) {
        var u2 = Math.max(0.0, Math.min(1.0, (y - 0.255) / 0.685));
        bevelW = 0.020 + 0.004 * u2;
      } else if (y <= FLARE_Y) {
        var u3 = Math.max(0.0, Math.min(1.0, (y - 0.94) / (FLARE_Y - 0.94)));
        bevelW = 0.024 + (FLARE_BEVEL_W - 0.024) * Math.pow(u3, 1.85);
      } else {
        // Matching taut inner super-ellipse arch framing the satin steel bevel around the curved crown
        var s4 = Math.max(0.0, Math.min(1.0, (y - FLARE_Y) / CORE_CROWN_H));
        return (FLARE_HW - FLARE_BEVEL_W) * Math.pow(Math.max(0.0, 1.0 - s4 * s4), 0.52);
      }
      return Math.max(0.0, outer - bevelW);
    }

    function evalInnerSeamHW(y) {
      if (y >= INNER_CORE_APEX_Y) return 0.0;
      if (y <= FLARE_Y) {
        return Math.max(0.0, evalSeamHW(y) - CHAMFER_W);
      }
      // Concentric taut super-ellipse arch inset by 4mm for the obsidian core edge
      var sIn = Math.max(0.0, Math.min(1.0, (y - FLARE_Y) / INNER_CORE_CROWN_H));
      return (FLARE_HW - FLARE_BEVEL_W - CHAMFER_W) * Math.pow(Math.max(0.0, 1.0 - sIn * sIn), 0.52);
    }

    function evalCoreZ(y) {
      if (y <= 0.255) {
        var u0 = Math.max(0.0, Math.min(1.0, (y - 0.14) / 0.115));
        return 0.020 - 0.0012 * u0;
      }
      if (y <= 0.94) {
        var u1 = Math.max(0.0, Math.min(1.0, (y - 0.255) / 0.685));
        return 0.0188 - 0.0030 * u1;
      }
      if (y <= FLARE_Y) {
        var u2 = Math.max(0.0, Math.min(1.0, (y - 0.94) / (FLARE_Y - 0.94)));
        return 0.0158 - 0.0032 * u2;
      }
      if (y <= CORE_APEX_Y) {
        var u3 = Math.max(0.0, Math.min(1.0, (y - FLARE_Y) / CORE_CROWN_H));
        return 0.0126 - 0.0038 * u3;
      }
      // Above CORE_APEX_Y, taper from chamferZ(CORE_APEX_Y) cleanly to razor edge 0 at TIP_Y
      var tipBaseZ = 0.0088 * 0.82;
      var u4 = Math.max(0.0, Math.min(1.0, (y - CORE_APEX_Y) / (TIP_Y - CORE_APEX_Y)));
      return Math.max(0.0, tipBaseZ * (1.0 - u4));
    }

    function evalChamferZ(y) {
      if (y >= CORE_APEX_Y) return evalCoreZ(y);
      return evalCoreZ(y) * 0.82;
    }

    // Center-line Z across the narrow 4mm crown chamfer cap (y in [INNER_CORE_APEX_Y, CORE_APEX_Y])
    function evalCenterZ(y) {
      if (y <= INNER_CORE_APEX_Y) return evalCoreZ(y);
      if (y >= CORE_APEX_Y) return evalCoreZ(y);
      var t = (y - INNER_CORE_APEX_Y) / (CORE_APEX_Y - INNER_CORE_APEX_Y);
      var z0 = evalCoreZ(INNER_CORE_APEX_Y);
      var z1 = evalChamferZ(CORE_APEX_Y);
      return z0 + (z1 - z0) * t;
    }

    // ---- Extended Axe-Flared Recessed Fuller (y = 0.20 .. 1.482) ----
    var FULLER_START     = 0.200;
    var FULLER_SHAFT_Y0  = 0.255;
    var FULLER_FLARE_Y0  = 0.960;
    var FULLER_FLARE_Y1  = 1.430;
    var FULLER_END       = 1.482;
    var FULLER_MAX_FLARE = 0.108; // 21.6 cm wide symmetrical axe-head fan basin
    var FULLER_RIM_GUARD = 0.018; // guaranteed >= 18 mm solid obsidian rim framing the groove

    function evalFuller(y) {
      if (y <= FULLER_START || y >= FULLER_END) {
        return { outerW: 0.0, innerW: 0.0, floorZ: evalCoreZ(y), centerZ: evalCoreZ(y), active: false };
      }

      var rawOuterW;
      var depthFactor = 1.0;

      if (y < FULLER_SHAFT_Y0) {
        // Crisp forged spear-point entry from 0 -> 0.019
        var uStart = Math.max(0.0, Math.min(1.0, (y - FULLER_START) / (FULLER_SHAFT_Y0 - FULLER_START)));
        var tStart = Math.pow(uStart, 0.85);
        rawOuterW = 0.019 * tStart;
        depthFactor = Math.min(1.0, Math.pow(tStart, 0.72));
      } else if (y <= FULLER_FLARE_Y0) {
        // Clean elongated shaft channel: 0.019 -> 0.024
        var shaftU = Math.max(0.0, Math.min(1.0, (y - FULLER_SHAFT_Y0) / (FULLER_FLARE_Y0 - FULLER_SHAFT_Y0)));
        rawOuterW = 0.019 + 0.005 * shaftU;
      } else if (y <= FULLER_FLARE_Y1) {
        // Concave axe-head fan flare: 0.024 -> 0.108 mirroring the outer blade flare
        var flareU = Math.max(0.0, Math.min(1.0, (y - FULLER_FLARE_Y0) / (FULLER_FLARE_Y1 - FULLER_FLARE_Y0)));
        rawOuterW = 0.024 + (FULLER_MAX_FLARE - 0.024) * Math.pow(flareU, 2.2);
      } else {
        // Smooth curved axe crown arch closing symmetrically from 0.108 -> 0 at y = 1.482
        var s = Math.max(0.0, Math.min(1.0, (y - FULLER_FLARE_Y1) / (FULLER_END - FULLER_FLARE_Y1)));
        var archScale = Math.sqrt(Math.max(0.0, 1.0 - s * s));
        rawOuterW = FULLER_MAX_FLARE * archScale;
        // Keep full basin depth across the engraving crown (y <= 1.462), then taper smoothly to 0 at 1.482
        depthFactor = Math.min(1.0, Math.pow(archScale, 0.35));
      }

      // Clamp strictly inside the obsidian core with a guaranteed >= 18 mm solid rim
      var maxAllowedW = Math.max(0.0, evalInnerSeamHW(y) - FULLER_RIM_GUARD);
      var outerW = Math.min(rawOuterW, maxAllowedW);

      // Crisp bevelled fuller wall: 44% on narrow shaft, capped at 10 mm in the wide axe basin
      var wallW = Math.min(outerW * 0.44, 0.010);
      var innerW = Math.max(0.0, outerW - wallW);

      var cz = evalCoreZ(y);
      var depth = cz * 0.54 * depthFactor;
      var floorZ = Math.max(0.0035, cz - depth);
      var centerZ = Math.max(0.0025, floorZ - 0.0014 * depthFactor);
      return { outerW: outerW, innerW: innerW, floorZ: floorZ, centerZ: centerZ, active: true };
    }

    // Exact recessed fuller floor Z at any (x, y) inside the groove (accounts for subtle concave floor)
    function evalFullerSurfaceZ(x, y) {
      var f = evalFuller(y);
      if (!f.active || f.innerW < 1e-6) return evalCoreZ(y);
      var u = Math.min(1.0, Math.abs(x) / f.innerW);
      return f.centerZ + (f.floorZ - f.centerZ) * u;
    }

    // ---- Dense sorted Y-station list: silky crescent flare + axe fuller arch + 18 crown stations ----
    var yStations = [
      0.140, 0.172, FULLER_START, 0.215,
      0.222, 0.232, 0.244, FULLER_SHAFT_Y0, 0.270,
      0.350, 0.450, 0.550, 0.650, 0.750, 0.850, 0.940, FULLER_FLARE_Y0,
      1.000, 1.045, 1.090, 1.135, 1.180, 1.220, 1.260, 1.300, 1.335,
      1.365, 1.388, 1.406, 1.418, 1.425, FULLER_FLARE_Y1, FLARE_Y,
      FULLER_END, INNER_CORE_APEX_Y, CORE_APEX_Y, TIP_Y
    ];
    // 14 angular-sampled stations along the curved top arch of the axe-flared fuller (1.430 .. 1.482)
    var FULLER_ARCH_STEPS = 14;
    for (var fi = 1; fi < FULLER_ARCH_STEPS; fi++) {
      var thf = (fi / FULLER_ARCH_STEPS) * Math.PI * 0.5;
      yStations.push(+(FULLER_FLARE_Y1 + (FULLER_END - FULLER_FLARE_Y1) * Math.sin(thf)).toFixed(5));
    }
    // 18 angular-sampled stations along inner chamfer/core arch and outer crown arch
    var CROWN_STEPS = 18;
    for (var ai = 1; ai < CROWN_STEPS; ai++) {
      var th = (ai / CROWN_STEPS) * Math.PI * 0.5;
      yStations.push(+(FLARE_Y + CORE_CROWN_H * Math.sin(th)).toFixed(5));
    }
    for (var ao = 1; ao < CROWN_STEPS; ao++) {
      var tho = (ao / CROWN_STEPS) * Math.PI * 0.5;
      var yo = +(FLARE_Y + CROWN_H * Math.sin(tho)).toFixed(5);
      if (yo > CORE_APEX_Y + 0.0002) yStations.push(yo);
    }
    yStations.sort(function (a, b) { return a - b; });

    // Deduplicate very close stations while preserving critical structural landmarks exactly
    var cleanStations = [yStations[0]];
    for (var di = 1; di < yStations.length; di++) {
      var val = yStations[di];
      var isLandmark = (
        val === FULLER_START ||
        val === FULLER_SHAFT_Y0 ||
        val === FULLER_FLARE_Y0 ||
        val === FULLER_FLARE_Y1 ||
        val === FLARE_Y ||
        val === FULLER_END ||
        val === INNER_CORE_APEX_Y ||
        val === CORE_APEX_Y ||
        val === TIP_Y
      );
      var prev = cleanStations[cleanStations.length - 1];
      if (val === prev) continue;
      if (val - prev > 0.0004 || isLandmark) {
        cleanStations.push(val);
      }
    }
    yStations = cleanStations;

    var slices = [];
    for (var i = 0; i < yStations.length; i++) {
      var y = yStations[i];
      slices.push({
        y: y,
        outerHW: evalOuterHW(y),
        seamHW: evalSeamHW(y),
        innerSeamHW: evalInnerSeamHW(y),
        coreZ: evalCoreZ(y),
        chamferZ: evalChamferZ(y),
        centerZ: evalCenterZ(y),
        fuller: evalFuller(y)
      });
    }

    // ---- Mesh Builders ----
    var bEdge       = createPartBuilder("edgeMesh",       COL_EDGE,        0.68, 0.020, 0.30);
    var bBevelRim   = createPartBuilder("bevelRimMesh",   COL_BEVEL_RIM,   0.80, 0.020, 0.00);
    var bCore       = createPartBuilder("coreMesh",       COL_CORE,        0.72, 0.015, 0.26);
    var bFullerWall = createPartBuilder("fullerWallMesh", COL_FULLER_WALL, 0.28, 0.005, 0.08);
    var bFuller     = createPartBuilder("fullerMesh",     COL_FULLER,      0.12, 0.000, 0.04);
    var bEngraving  = createPartBuilder("engravingMesh",  COL_ENGRAVING,   0.78, 0.050, 0.00);
    var bBolster    = createPartBuilder("bolsterMesh",    COL_BOLSTER,     0.62, 0.010, 0.24);

    // ---- Loft all blade slices front (+Z) and back (-Z) ----
    for (var si = 0; si < slices.length - 1; si++) {
      var a = slices[si];
      var b = slices[si + 1];
      var isTipSilver = (a.y >= CORE_APEX_Y);
      var hasFuller = a.fuller.active || b.fuller.active;

      for (var zSign = 1; zSign >= -1; zSign -= 2) {
        var hZ = [0, 0, zSign];

        if (!isTipSilver) {
          // 1. Left & Right Machined Cool Satin Steel Cutting Bevels (edgeMesh)
          var aLO = [-a.outerHW, a.y, 0],            aSO = [-a.seamHW, a.y, zSign * a.chamferZ];
          var bLO = [-b.outerHW, b.y, 0],            bSO = [-b.seamHW, b.y, zSign * b.chamferZ];
          var aRO = [ a.outerHW, a.y, 0],            aSR = [ a.seamHW, a.y, zSign * a.chamferZ];
          var bRO = [ b.outerHW, b.y, 0],            bSR = [ b.seamHW, b.y, zSign * b.chamferZ];

          pushQuad(bEdge, aLO, aSO, bSO, bLO, [-0.6, 0, zSign * 0.8]);
          pushQuad(bEdge, aSR, aRO, bRO, bSR, [ 0.6, 0, zSign * 0.8]);

          // 2. Raised 4mm Inner Bevel Chamfer Strip (bevelRimMesh)
          var aSI_L = [-a.innerSeamHW, a.y, zSign * a.centerZ];
          var bSI_L = [-b.innerSeamHW, b.y, zSign * b.centerZ];
          var aSI_R = [ a.innerSeamHW, a.y, zSign * a.centerZ];
          var bSI_R = [ b.innerSeamHW, b.y, zSign * b.centerZ];

          if (b.seamHW > 1e-6) {
            pushQuad(bBevelRim, aSO, aSI_L, bSI_L, bSO, [-0.55, 0.10, zSign * 0.82]);
            pushQuad(bBevelRim, aSI_R, aSR, bSR, bSI_R, [ 0.55, 0.10, zSign * 0.82]);
          } else {
            // Final chamfer cap triangles meeting crown seam apex (0, CORE_APEX_Y, +-chamferZ)
            var bSeamApex = [0, b.y, zSign * b.chamferZ];
            pushTri(bBevelRim, aSO, aSI_L, bSeamApex, [-0.45, 0.35, zSign * 0.82]);
            pushTri(bBevelRim, aSI_R, aSR, bSeamApex, [ 0.45, 0.35, zSign * 0.82]);
          }

          // 3. Central Satin-Gloss Obsidian Core + Extended Axe-Flared Recessed Fuller
          if (a.innerSeamHW > 1e-6) {
            if (hasFuller) {
              var aFO_L = [-a.fuller.outerW, a.y, zSign * a.coreZ];
              var bFO_L = [-b.fuller.outerW, b.y, zSign * b.coreZ];
              var aFI_L = [-a.fuller.innerW, a.y, zSign * a.fuller.floorZ];
              var bFI_L = [-b.fuller.innerW, b.y, zSign * b.fuller.floorZ];

              var aFC   = [0, a.y, zSign * a.fuller.centerZ];
              var bFC   = [0, b.y, zSign * b.fuller.centerZ];

              var aFI_R = [a.fuller.innerW, a.y, zSign * a.fuller.floorZ];
              var bFI_R = [b.fuller.innerW, b.y, zSign * b.fuller.floorZ];
              var aFO_R = [a.fuller.outerW, a.y, zSign * a.coreZ];
              var bFO_R = [b.fuller.outerW, b.y, zSign * b.coreZ];

              // Left raised flat-milled obsidian cheek
              pushQuad(bCore, aSI_L, aFO_L, bFO_L, bSI_L, hZ);
              // Left bevelled inner fuller wall (faces inward +X and outward zSign)
              pushQuad(bFullerWall, aFO_L, aFI_L, bFI_L, bFO_L, [0.75, 0, zSign * 0.65]);
              // Left half of recessed concave fuller floor
              pushQuad(bFuller, aFI_L, aFC, bFC, bFI_L, [0.22, 0, zSign * 0.97]);
              // Right half of recessed concave fuller floor
              pushQuad(bFuller, aFC, aFI_R, bFI_R, bFC, [-0.22, 0, zSign * 0.97]);
              // Right bevelled inner fuller wall (faces inward -X and outward zSign)
              pushQuad(bFullerWall, aFI_R, aFO_R, bFO_R, bFI_R, [-0.75, 0, zSign * 0.65]);
              // Right raised flat-milled obsidian cheek
              pushQuad(bCore, aFO_R, aSI_R, bSI_R, bFO_R, hZ);
            } else {
              // Un-split flat-milled obsidian core split cleanly on x=0 center line
              // so bottom/top fuller apexes share zero T-junctions (100% watertight)
              if (b.innerSeamHW > 1e-6) {
                var aC = [0, a.y, zSign * a.coreZ];
                var bC = [0, b.y, zSign * b.coreZ];
                pushQuad(bCore, aSI_L, aC, bC, bSI_L, hZ);
                pushQuad(bCore, aC, aSI_R, bSI_R, bC, hZ);
              } else {
                // Final obsidian core chevron triangles meeting inner apex (0, INNER_CORE_APEX_Y, +-coreZ)
                var aCApex = [0, a.y, zSign * a.coreZ];
                var bApexCore = [0, b.y, zSign * b.centerZ];
                pushTri(bCore, aSI_L, aCApex, bApexCore, hZ);
                pushTri(bCore, aCApex, aSI_R, bApexCore, hZ);
              }
            }
          }
        } else {
          // Double-bevelled satin steel crown tip (y = CORE_APEX_Y -> TIP_Y)
          // Smooth curved top cutting edge tapering cleanly to razor tip (0, 1.560, 0)
          var aTipLO = [-a.outerHW, a.y, 0];
          var aTipC  = [0, a.y, zSign * a.coreZ];
          var aTipRO = [a.outerHW, a.y, 0];
          var bTipLO = [-b.outerHW, b.y, 0];
          var bTipC  = [0, b.y, zSign * b.coreZ];
          var bTipRO = [b.outerHW, b.y, 0];

          if (b.outerHW > 1e-6) {
            pushQuad(bEdge, aTipLO, aTipC, bTipC, bTipLO, [-0.45, 0.25, zSign * 0.85]);
            pushQuad(bEdge, aTipC, aTipRO, bTipRO, bTipC, [ 0.45, 0.25, zSign * 0.85]);
          } else {
            // Razor apex triangles meeting (0, 1.560, 0)
            var apexTip = [0, b.y, 0];
            pushTri(bEdge, aTipLO, aTipC, apexTip, [-0.45, 0.45, zSign * 0.77]);
            pushTri(bEdge, aTipC, aTipRO, apexTip, [ 0.45, 0.45, zSign * 0.77]);
          }
        }
      }
    }

    // ---- Signature Forged 3D Relief Engraving Inside the Recessed Groove (engravingMesh) ----
    // Pure grounded forged metalwork (crisp geometric bevel facets) on both +Z and -Z faces.
    // Every motif seats 0.4 mm into the recessed fuller floor (zero float) and extrudes +0.0022 m
    // above the floor, staying safely recessed below the surrounding coreZ obsidian plane.
    var ENGRAVE_HEIGHT = 0.0022;
    var ENGRAVE_EMBED  = 0.0004;

    function evalEngraveBaseZ(x, y) {
      return Math.max(0.0020, evalFullerSurfaceZ(x, y) - ENGRAVE_EMBED);
    }

    function evalEngraveTopZ(x, y, reliefH) {
      var surfZ = evalFullerSurfaceZ(x, y);
      var maxSafeZ = evalCoreZ(y) - 0.0012;
      return Math.min(maxSafeZ, surfZ + reliefH);
    }

    // Helper 1: Bevelled forged 3D relief ribbon along a 2D polyline [[x, y], ...]
    // Produces crisp 45-degree forged side bevels, flat top plateau, and watertight end caps.
    function addReliefRibbon(pts, halfWidths, reliefH, zSign) {
      var n = pts.length;
      if (n < 2) return;

      var frames = [];
      for (var i = 0; i < n; i++) {
        var tx, ty;
        if (i === 0) {
          tx = pts[1][0] - pts[0][0];
          ty = pts[1][1] - pts[0][1];
        } else if (i === n - 1) {
          tx = pts[n - 1][0] - pts[n - 2][0];
          ty = pts[n - 1][1] - pts[n - 2][1];
        } else {
          var t0x = pts[i][0] - pts[i - 1][0], t0y = pts[i][1] - pts[i - 1][1];
          var l0 = Math.sqrt(t0x * t0x + t0y * t0y) || 1.0;
          var t1x = pts[i + 1][0] - pts[i][0], t1y = pts[i + 1][1] - pts[i][1];
          var l1 = Math.sqrt(t1x * t1x + t1y * t1y) || 1.0;
          tx = t0x / l0 + t1x / l1;
          ty = t0y / l0 + t1y / l1;
        }
        var tLen = Math.sqrt(tx * tx + ty * ty) || 1.0;
        tx /= tLen; ty /= tLen;
        var px = -ty, py = tx;

        var cx = pts[i][0], cy = pts[i][1];
        var w = halfWidths[i];
        var wTop = w * 0.42;

        var xBL = cx - px * w,    yBL = cy - py * w;
        var xTL = cx - px * wTop, yTL = cy - py * wTop;
        var xTR = cx + px * wTop, yTR = cy + py * wTop;
        var xBR = cx + px * w,    yBR = cy + py * w;

        var hLocal = (w < 1e-4) ? (reliefH * 0.25) : reliefH;
        frames.push({
          tx: tx, ty: ty, px: px, py: py,
          BL: [xBL, yBL, zSign * evalEngraveBaseZ(xBL, yBL)],
          TL: [xTL, yTL, zSign * evalEngraveTopZ(xTL, yTL, hLocal)],
          TR: [xTR, yTR, zSign * evalEngraveTopZ(xTR, yTR, hLocal)],
          BR: [xBR, yBR, zSign * evalEngraveBaseZ(xBR, yBR)]
        });
      }

      for (var s = 0; s < n - 1; s++) {
        var fA = frames[s];
        var fB = frames[s + 1];
        var mpx = 0.5 * (fA.px + fB.px), mpy = 0.5 * (fA.py + fB.py);
        pushQuad(bEngraving, fA.BL, fA.TL, fB.TL, fB.BL, [-mpx * 0.72, -mpy * 0.72, zSign * 0.70]);
        pushQuad(bEngraving, fA.TL, fA.TR, fB.TR, fB.TL, [0, 0, zSign]);
        pushQuad(bEngraving, fA.TR, fA.BR, fB.BR, fB.TR, [ mpx * 0.72,  mpy * 0.72, zSign * 0.70]);
        pushQuad(bEngraving, fA.BR, fA.BL, fB.BL, fB.BR, [0, 0, -zSign]);
      }

      // Watertight start and end caps
      var f0 = frames[0];
      pushQuad(bEngraving, f0.BL, f0.BR, f0.TR, f0.TL, [-f0.tx, -f0.ty, 0]);
      var fN = frames[n - 1];
      pushQuad(bEngraving, fN.BL, fN.TL, fN.TR, fN.BR, [ fN.tx,  fN.ty, 0]);
    }

    // Helper 2: Sharp 4-faceted forged diamond / pyramid jewel relief
    function addFacetedDiamond(cx, cy, hw, hh, reliefH, zSign) {
      var pBot  = [cx,      cy - hh, zSign * evalEngraveBaseZ(cx,      cy - hh)];
      var pRgt  = [cx + hw, cy,      zSign * evalEngraveBaseZ(cx + hw, cy     )];
      var pTop  = [cx,      cy + hh, zSign * evalEngraveBaseZ(cx,      cy + hh)];
      var pLft  = [cx - hw, cy,      zSign * evalEngraveBaseZ(cx - hw, cy     )];
      var pApex = [cx,      cy,      zSign * evalEngraveTopZ(cx, cy, reliefH)];

      // 4 crisp upward-glinting forged facets
      pushTri(bEngraving, pBot, pRgt, pApex, [ 0.45, -0.35, zSign * 0.82]);
      pushTri(bEngraving, pRgt, pTop, pApex, [ 0.45,  0.35, zSign * 0.82]);
      pushTri(bEngraving, pTop, pLft, pApex, [-0.45,  0.35, zSign * 0.82]);
      pushTri(bEngraving, pLft, pBot, pApex, [-0.45, -0.35, zSign * 0.82]);
      // Watertight backplate seated inside the fuller floor
      pushQuad(bEngraving, pBot, pLft, pTop, pRgt, [0, 0, -zSign]);
    }

    // Helper 3: Closed hollow bevelled diamond frame (outer diamond ring with crisp inner opening)
    function addHollowDiamondFrame(cx, cy, outHW, outHH, inHW, inHH, reliefH, zSign) {
      var out2D = [
        [cx,         cy - outHH],
        [cx + outHW, cy        ],
        [cx,         cy + outHH],
        [cx - outHW, cy        ]
      ];
      var in2D = [
        [cx,        cy - inHH],
        [cx + inHW, cy       ],
        [cx,        cy + inHH],
        [cx - inHW, cy       ]
      ];
      // Top ridge of the diamond frame sits slightly inset from both outer and inner edges for bevelled steel facets
      var topOut2D = [];
      var topIn2D = [];
      for (var k = 0; k < 4; k++) {
        topOut2D.push([
          out2D[k][0] + (in2D[k][0] - out2D[k][0]) * 0.24,
          out2D[k][1] + (in2D[k][1] - out2D[k][1]) * 0.24
        ]);
        topIn2D.push([
          in2D[k][0] + (out2D[k][0] - in2D[k][0]) * 0.24,
          in2D[k][1] + (out2D[k][1] - in2D[k][1]) * 0.24
        ]);
      }

      var oB = [], oT = [], iT = [], iB = [];
      for (var j = 0; j < 4; j++) {
        oB.push([out2D[j][0],    out2D[j][1],    zSign * evalEngraveBaseZ(out2D[j][0],    out2D[j][1])]);
        oT.push([topOut2D[j][0], topOut2D[j][1], zSign * evalEngraveTopZ(topOut2D[j][0],  topOut2D[j][1], reliefH)]);
        iT.push([topIn2D[j][0],  topIn2D[j][1],  zSign * evalEngraveTopZ(topIn2D[j][0],   topIn2D[j][1],  reliefH)]);
        iB.push([in2D[j][0],     in2D[j][1],     zSign * evalEngraveBaseZ(in2D[j][0],     in2D[j][1])]);
      }

      var outHints = [
        [ 0.65, -0.35, zSign * 0.68],
        [ 0.65,  0.35, zSign * 0.68],
        [-0.65,  0.35, zSign * 0.68],
        [-0.65, -0.35, zSign * 0.68]
      ];
      for (var e = 0; e < 4; e++) {
        var en = (e + 1) % 4;
        var oh = outHints[e];
        var ih = [-oh[0], -oh[1], oh[2]];
        // Outer bevel wall
        pushQuad(bEngraving, oB[e], oB[en], oT[en], oT[e], oh);
        // Top forged flat plateau
        pushQuad(bEngraving, oT[e], oT[en], iT[en], iT[e], [0, 0, zSign]);
        // Inner bevel wall facing the hollow jewel opening
        pushQuad(bEngraving, iT[e], iT[en], iB[en], iB[e], ih);
        // Watertight bottom backplate
        pushQuad(bEngraving, iB[e], iB[en], oB[en], oB[e], [0, 0, -zSign]);
      }
    }

    for (var eZ = 1; eZ >= -1; eZ -= 2) {
      // A. Shaft Spine Rib (y = 0.28 .. 1.24, halfW = 0.0028 tapering cleanly at both ends)
      var spinePts = [];
      var spineW   = [];
      var spineYs  = [
        0.280, 0.300, 0.360, 0.440, 0.520, 0.600, 0.680, 0.760,
        0.840, 0.920, 1.000, 1.080, 1.160, 1.200, 1.240
      ];
      for (var sp = 0; sp < spineYs.length; sp++) {
        spinePts.push([0, spineYs[sp]]);
        if (sp === 0 || sp === spineYs.length - 1) {
          spineW.push(0.0004);
        } else {
          spineW.push(0.0028);
        }
      }
      addReliefRibbon(spinePts, spineW, ENGRAVE_HEIGHT, eZ);

      // B. 6 Crisp Symmetrical Diamond & Chevron Nodes Along the Shaft (y = 0.36 .. 1.16)
      var nodeYs = [0.36, 0.52, 0.68, 0.84, 1.00, 1.16];
      for (var ni = 0; ni < nodeYs.length; ni++) {
        var ny = nodeYs[ni];
        var fNode = evalFuller(ny);
        var maxHalfSpan = Math.max(0.0065, fNode.innerW - 0.0022);

        // Central bevelled 3D diamond jewel seated over the spine
        var dHW = Math.min(0.0062, maxHalfSpan * 0.72);
        addFacetedDiamond(0, ny, dHW, 0.018, ENGRAVE_HEIGHT + 0.0002, eZ);

        // Symmetrical forged chevron wings flanking the node (V-shaped notches pointing upward)
        var cSpan = Math.min(0.0086 + ni * 0.0007, maxHalfSpan);
        for (var side = -1; side <= 1; side += 2) {
          var chevPts = [
            [side * 0.0018, ny + 0.019],
            [side * (cSpan * 0.68), ny + 0.004],
            [side * cSpan, ny - 0.011]
          ];
          var chevW = [0.0010, 0.0022, 0.0005];
          addReliefRibbon(chevPts, chevW, ENGRAVE_HEIGHT * 0.92, eZ);
        }
      }

      // C. Upper Axe-Basin Signature Crest (y = 1.24 .. 1.455): Forgewings & Obsidian Diamond Crest
      // C1. Central elongated hollow diamond emblem (y = 1.26 .. 1.44, half-width = 0.024)
      addHollowDiamondFrame(0, 1.350, 0.024, 0.090, 0.0138, 0.056, ENGRAVE_HEIGHT, eZ);

      // C2. Stepped center faceted jewel inside the hollow diamond emblem
      addFacetedDiamond(0, 1.350, 0.0082, 0.032, ENGRAVE_HEIGHT + 0.0003, eZ);

      // C3. Two sweeping curved primary wing-arcs mirroring the axe flare: (+-0.020, 1.32) -> (+-0.088, 1.415)
      //     plus crisp secondary inner forge-feather ribs framing the diamond emblem
      var WING_STEPS = 12;
      for (var wSide = -1; wSide <= 1; wSide += 2) {
        var wingPts = [];
        var wingW   = [];
        for (var wi = 0; wi <= WING_STEPS; wi++) {
          var wt = wi / WING_STEPS;
          var wx = 0.020 + (0.088 - 0.020) * Math.pow(wt, 0.92);
          var wy = 1.320 + (1.415 - 1.320) * Math.pow(wt, 1.35);
          // Clamp strictly inside the recessed fuller floor with margin
          var fW = evalFuller(wy);
          wx = Math.min(wx, Math.max(0.0, fW.innerW - 0.0025));
          wingPts.push([wSide * wx, wy]);
          // Broad forged shoulder mid-wing tapering to sharp spear-tips at both ends
          var wProfile = 0.0006 + 0.0036 * Math.sin(wt * Math.PI);
          wingW.push(wProfile);
        }
        addReliefRibbon(wingPts, wingW, ENGRAVE_HEIGHT, eZ);

        // Secondary inner forge-wing feather arc echoing the primary sweep
        var subPts = [];
        var subW   = [];
        var SUB_STEPS = 8;
        for (var si2 = 0; si2 <= SUB_STEPS; si2++) {
          var st = si2 / SUB_STEPS;
          var sx = 0.024 + (0.064 - 0.024) * Math.pow(st, 0.95);
          var sy = 1.358 + (1.416 - 1.358) * Math.pow(st, 1.25);
          var fS = evalFuller(sy);
          sx = Math.min(sx, Math.max(0.0, fS.innerW - 0.0035));
          subPts.push([wSide * sx, sy]);
          subW.push(0.0005 + 0.0021 * Math.sin(st * Math.PI));
        }
        addReliefRibbon(subPts, subW, ENGRAVE_HEIGHT * 0.90, eZ);
      }

      // C4. Crisp curved top arch fillet line echoing the curved axe crown (y = 1.435 .. 1.462)
      var ARCH_STEPS = 16;
      var archPts = [];
      var archW   = [];
      for (var ai2 = 0; ai2 <= ARCH_STEPS; ai2++) {
        var uArch = ai2 / ARCH_STEPS; // 0 .. 1 from left wing to right wing
        var thArch = (uArch - 0.5) * Math.PI; // -pi/2 .. +pi/2
        var ax = 0.072 * Math.sin(thArch);
        var ay = 1.435 + (1.462 - 1.435) * Math.cos(thArch);
        archPts.push([ax, ay]);
        // Crisp forged crown rib: thickest at center apex (0.0026), tapering cleanly to tips
        archW.push(0.0005 + 0.0021 * Math.sin(uArch * Math.PI));
      }
      addReliefRibbon(archPts, archW, ENGRAVE_HEIGHT * 0.95, eZ);
    }

    // ---- Watertight Bottom Cap of Blade at y = 0.14 (matches chamfer & x=0 center split!) ----
    var baseSlice = slices[0];
    var cY = baseSlice.y;
    var hDown = [0, -1, 0];
    var pBL_O    = [-baseSlice.outerHW,     cY,  0];
    var pBR_O    = [ baseSlice.outerHW,     cY,  0];
    var pBL_SO_F = [-baseSlice.seamHW,      cY,  baseSlice.chamferZ];
    var pBL_SI_F = [-baseSlice.innerSeamHW, cY,  baseSlice.coreZ];
    var pBC_F    = [ 0,                     cY,  baseSlice.coreZ];
    var pBR_SI_F = [ baseSlice.innerSeamHW, cY,  baseSlice.coreZ];
    var pBR_SO_F = [ baseSlice.seamHW,      cY,  baseSlice.chamferZ];
    var pBL_SO_B = [-baseSlice.seamHW,      cY, -baseSlice.chamferZ];
    var pBL_SI_B = [-baseSlice.innerSeamHW, cY, -baseSlice.coreZ];
    var pBC_B    = [ 0,                     cY, -baseSlice.coreZ];
    var pBR_SI_B = [ baseSlice.innerSeamHW, cY, -baseSlice.coreZ];
    var pBR_SO_B = [ baseSlice.seamHW,      cY, -baseSlice.chamferZ];

    pushTri(bEdge,      pBL_O,    pBL_SO_F, pBL_SO_B, hDown);
    pushQuad(bBevelRim, pBL_SO_F, pBL_SI_F, pBL_SI_B, pBL_SO_B, hDown);
    pushQuad(bCore,     pBL_SI_F, pBC_F,    pBC_B,    pBL_SI_B, hDown);
    pushQuad(bCore,     pBC_F,    pBR_SI_F, pBR_SI_B, pBC_B,    hDown);
    pushQuad(bBevelRim, pBR_SI_F, pBR_SO_F, pBR_SO_B, pBR_SI_B, hDown);
    pushTri(bEdge,      pBR_O,    pBR_SO_B, pBR_SO_F, hDown);

    // ---- Forged Steel Ricasso Bolster / Habaki Collar (y = 0.138 .. 0.172) ----
    // Tight chamfered gunmetal hexagonal-section sleeve hugging the blade base cleanly
    // so the blade seats solidly into the hexagonal crossguard hub with zero seam gap.
    var bolsterSpec = [
      { y: 0.138, refY: 0.140, padHW: 0.0024, padFW: 0.0014, padZ: 0.0020 }, // bottom seat chamfer
      { y: 0.142, refY: 0.142, padHW: 0.0046, padFW: 0.0030, padZ: 0.0038 }, // lower collar shoulder
      { y: 0.166, refY: 0.166, padHW: 0.0046, padFW: 0.0030, padZ: 0.0038 }, // upper collar shoulder
      { y: 0.172, refY: 0.172, padHW: 0.0012, padFW: 0.0010, padZ: 0.0012 }  // top chamfer lip hugging blade
    ];

    var bolsterRings = [];
    for (var bi = 0; bi < bolsterSpec.length; bi++) {
      var bs = bolsterSpec[bi];
      var bHW = evalOuterHW(bs.refY) + bs.padHW;
      var bFW = evalSeamHW(bs.refY)  + bs.padFW;
      var bHZ = evalCoreZ(bs.refY)   + bs.padZ;
      // 6-point hexagonal ring ordered CCW around +Y: L -> FL -> FR -> R -> BR -> BL
      bolsterRings.push([
        [-bHW, bs.y,  0  ],
        [-bFW, bs.y,  bHZ],
        [ bFW, bs.y,  bHZ],
        [ bHW, bs.y,  0  ],
        [ bFW, bs.y, -bHZ],
        [-bFW, bs.y, -bHZ]
      ]);
    }

    // Loft all 6 side faces of the bolster sleeve across its 3 vertical bands
    var ringHints = [
      [-0.65, 0,  0.76], // L  -> FL
      [ 0.00, 0,  1.00], // FL -> FR
      [ 0.65, 0,  0.76], // FR -> R
      [ 0.65, 0, -0.76], // R  -> BR
      [ 0.00, 0, -1.00], // BR -> BL
      [-0.65, 0, -0.76]  // BL -> L
    ];
    for (var rBand = 0; rBand < bolsterRings.length - 1; rBand++) {
      var rA = bolsterRings[rBand];
      var rB = bolsterRings[rBand + 1];
      for (var k = 0; k < 6; k++) {
        var kNext = (k + 1) % 6;
        pushQuad(bBolster, rA[k], rA[kNext], rB[kNext], rB[k], ringHints[k]);
      }
    }

    // Watertight Bottom Cap (y = 0.138) & Top Cap (y = 0.172) for bolsterMesh
    var botR = bolsterRings[0];
    pushTri(bBolster,  botR[0], botR[1], botR[5], [0, -1, 0]);
    pushQuad(bBolster, botR[1], botR[2], botR[4], botR[5], [0, -1, 0]);
    pushTri(bBolster,  botR[2], botR[3], botR[4], [0, -1, 0]);

    var topR = bolsterRings[bolsterRings.length - 1];
    pushTri(bBolster,  topR[0], topR[1], topR[5], [0, 1, 0]);
    pushQuad(bBolster, topR[1], topR[2], topR[4], topR[5], [0, 1, 0]);
    pushTri(bBolster,  topR[2], topR[3], topR[4], [0, 1, 0]);

    return [
      finalizePart(bEdge),
      finalizePart(bBevelRim),
      finalizePart(bCore),
      finalizePart(bFullerWall),
      finalizePart(bFuller),
      finalizePart(bEngraving),
      finalizePart(bBolster)
    ];
  }


  function buildObsidianCleaverHiltParts() {
    // ---------------------------------------------------------------------------
    // Internal mesh builder utilities
    // ---------------------------------------------------------------------------
    function hexToRgb(hex) {
      const clean = hex.replace('#', '');
      const n = parseInt(clean, 16);
      return [
        ((n >> 16) & 255) / 255,
        ((n >> 8) & 255) / 255,
        (n & 255) / 255
      ];
    }

    function createBuilder() {
      const verts = [];
      const tris = [];

      function pushVert(x, y, z, nx, ny, nz) {
        verts.push(x, y, z, nx, ny, nz);
      }

      function faceNormal(a, b, c) {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz);
        if (len < 1e-8) return null;
        return [nx / len, ny / len, nz / len];
      }

      // Adds a flat-shaded CCW triangle (a, b, c)
      function addTri(a, b, c) {
        const n = faceNormal(a, b, c);
        if (!n) return;
        const base = verts.length / 6;
        pushVert(a[0], a[1], a[2], n[0], n[1], n[2]);
        pushVert(b[0], b[1], b[2], n[0], n[1], n[2]);
        pushVert(c[0], c[1], c[2], n[0], n[1], n[2]);
        tris.push(base, base + 1, base + 2);
      }

      // Adds a flat-shaded CCW quad (a, b, c, d) using averaged plane normal
      function addQuad(a, b, c, d) {
        const n1 = faceNormal(a, b, c);
        const n2 = faceNormal(a, c, d);
        if (!n1 && !n2) return;
        let nx = (n1 ? n1[0] : 0) + (n2 ? n2[0] : 0);
        let ny = (n1 ? n1[1] : 0) + (n2 ? n2[1] : 0);
        let nz = (n1 ? n1[2] : 0) + (n2 ? n2[2] : 0);
        const len = Math.hypot(nx, ny, nz);
        if (len < 1e-8) return;
        nx /= len; ny /= len; nz /= len;
        const base = verts.length / 6;
        pushVert(a[0], a[1], a[2], nx, ny, nz);
        pushVert(b[0], b[1], b[2], nx, ny, nz);
        pushVert(c[0], c[1], c[2], nx, ny, nz);
        pushVert(d[0], d[1], d[2], nx, ny, nz);
        tris.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }

      // Ensures winding of a triangle points away from reference centroid (ref)
      function addTriOutward(a, b, c, ref) {
        const n = faceNormal(a, b, c);
        if (!n) return;
        const cx = (a[0] + b[0] + c[0]) / 3 - ref[0];
        const cy = (a[1] + b[1] + c[1]) / 3 - ref[1];
        const cz = (a[2] + b[2] + c[2]) / 3 - ref[2];
        if (n[0] * cx + n[1] * cy + n[2] * cz < 0) {
          addTri(a, c, b);
        } else {
          addTri(a, b, c);
        }
      }

      // Lofts a sequence of closed convex profile rings (identical length N).
      // Guarantees consistent outward CCW winding across every ring and cap.
      function addLoft(rings, capStart, capEnd, flipAxisHint) {
        if (rings.length < 2) return;
        const N = rings[0].length;

        // Determine consistent winding orientation once from the middle loft band
        const midR = Math.floor((rings.length - 1) / 2);
        const mr0 = rings[midR];
        const mr1 = rings[midR + 1];
        let mcx = 0, mcy = 0, mcz = 0;
        for (let i = 0; i < N; i++) {
          mcx += mr0[i][0] + mr1[i][0];
          mcy += mr0[i][1] + mr1[i][1];
          mcz += mr0[i][2] + mr1[i][2];
        }
        const mInv = 1 / (2 * N);
        const midCenter = [mcx * mInv, mcy * mInv, mcz * mInv];

        let dotSum = 0;
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          const a = mr0[i], b = mr0[j], c = mr1[j], d = mr1[i];
          const n = faceNormal(a, b, c) || faceNormal(a, c, d);
          if (!n) continue;
          const qcx = (a[0] + b[0] + c[0] + d[0]) * 0.25 - midCenter[0];
          const qcy = (a[1] + b[1] + c[1] + d[1]) * 0.25 - midCenter[1];
          const qcz = (a[2] + b[2] + c[2] + d[2]) * 0.25 - midCenter[2];
          dotSum += n[0] * qcx + n[1] * qcy + n[2] * qcz;
        }
        const flipSides = dotSum < 0;

        for (let r = 0; r < rings.length - 1; r++) {
          const r0 = rings[r];
          const r1 = rings[r + 1];
          for (let i = 0; i < N; i++) {
            const j = (i + 1) % N;
            const a = r0[i], b = r0[j], c = r1[j], d = r1[i];
            if (flipSides) {
              addQuad(a, d, c, b);
            } else {
              addQuad(a, b, c, d);
            }
          }
        }

        if (capStart) {
          const r0 = rings[0];
          let cx = 0, cy = 0, cz = 0;
          for (let i = 0; i < N; i++) { cx += r0[i][0]; cy += r0[i][1]; cz += r0[i][2]; }
          const center = [cx / N, cy / N, cz / N];
          for (let i = 0; i < N; i++) {
            const j = (i + 1) % N;
            // Edge r0[i] -> r0[j] is traversed forward on side quad when !flipSides,
            // so the start cap must traverse it in reverse (center, r0[j], r0[i]) for manifoldness.
            if (flipSides) {
              addTri(center, r0[i], r0[j]);
            } else {
              addTri(center, r0[j], r0[i]);
            }
          }
        }

        if (capEnd) {
          const rLast = rings[rings.length - 1];
          let cx = 0, cy = 0, cz = 0;
          for (let i = 0; i < N; i++) { cx += rLast[i][0]; cy += rLast[i][1]; cz += rLast[i][2]; }
          const center = [cx / N, cy / N, cz / N];
          for (let i = 0; i < N; i++) {
            const j = (i + 1) % N;
            // Edge rLast[i] -> rLast[j] is traversed backward on side quad when !flipSides,
            // so the end cap must traverse it forward (center, rLast[i], rLast[j]) for manifoldness.
            if (flipSides) {
              addTri(center, rLast[j], rLast[i]);
            } else {
              addTri(center, rLast[i], rLast[j]);
            }
          }
        }
        void flipAxisHint;
      }

      function addSmoothLoft(rings, capStart, capEnd) {
        if (rings.length < 2) return;
        const numR = rings.length;
        const N = rings[0].length;
        const base = verts.length / 6;

        const centroids = rings.map(ring => {
          let cx = 0, cy = 0, cz = 0;
          for (let i = 0; i < N; i++) { cx += ring[i][0]; cy += ring[i][1]; cz += ring[i][2]; }
          return [cx / N, cy / N, cz / N];
        });

        for (let r = 0; r < numR; r++) {
          for (let i = 0; i < N; i++) {
            const p = rings[r][i];
            const prev = rings[r][(i - 1 + N) % N];
            const next = rings[r][(i + 1) % N];
            const rPrev = rings[Math.max(0, r - 1)][i];
            const rNext = rings[Math.min(numR - 1, r + 1)][i];

            const tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
            const bx = rNext[0] - rPrev[0], by = rNext[1] - rPrev[1], bz = rNext[2] - rPrev[2];
            let nx = ty * bz - tz * by;
            let ny = tz * bx - tx * bz;
            let nz = tx * by - ty * bx;
            let len = Math.hypot(nx, ny, nz);
            if (len < 1e-8) {
              nx = p[0] - centroids[r][0];
              ny = p[1] - centroids[r][1];
              nz = p[2] - centroids[r][2];
              len = Math.hypot(nx, ny, nz) || 1;
            }
            nx /= len; ny /= len; nz /= len;
            const outx = p[0] - centroids[r][0];
            const outy = p[1] - centroids[r][1];
            const outz = p[2] - centroids[r][2];
            if (nx * outx + ny * outy + nz * outz < 0) {
              nx = -nx; ny = -ny; nz = -nz;
            }
            pushVert(p[0], p[1], p[2], nx, ny, nz);
          }
        }

        // Determine global orientation from mid ring
        const midR = Math.floor((numR - 1) / 2);
        const mc = centroids[midR];
        let dotSum = 0;
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          const p0 = rings[midR][i], p1 = rings[midR][j], p2 = rings[midR + 1][j];
          const n = faceNormal(p0, p1, p2);
          if (!n) continue;
          const mx = (p0[0] + p1[0] + p2[0]) / 3 - mc[0];
          const my = (p0[1] + p1[1] + p2[1]) / 3 - mc[1];
          const mz = (p0[2] + p1[2] + p2[2]) / 3 - mc[2];
          dotSum += n[0] * mx + n[1] * my + n[2] * mz;
        }
        const flipSides = dotSum < 0;

        for (let r = 0; r < numR - 1; r++) {
          for (let i = 0; i < N; i++) {
            const j = (i + 1) % N;
            const i0 = base + r * N + i;
            const i1 = base + r * N + j;
            const i2 = base + (r + 1) * N + j;
            const i3 = base + (r + 1) * N + i;
            if (flipSides) {
              tris.push(i0, i3, i2, i0, i2, i1);
            } else {
              tris.push(i0, i1, i2, i0, i2, i3);
            }
          }
        }

        if (capStart) {
          const r0 = rings[0];
          for (let i = 0; i < N; i++) {
            const j = (i + 1) % N;
            if (flipSides) {
              addTri(centroids[0], r0[i], r0[j]);
            } else {
              addTri(centroids[0], r0[j], r0[i]);
            }
          }
        }
        if (capEnd) {
          const last = numR - 1;
          const rL = rings[last];
          for (let i = 0; i < N; i++) {
            const j = (i + 1) % N;
            if (flipSides) {
              addTri(centroids[last], rL[j], rL[i]);
            } else {
              addTri(centroids[last], rL[i], rL[j]);
            }
          }
        }
      }

      // Helper: creates an octagonal/beveled rectangle profile in the Y-Z plane (along X).
      function guardCrossSection(x, cy, halfY, halfZ, bevelY, bevelZ) {
        return [
          [x, cy + halfY, -bevelZ],
          [x, cy + bevelY, -halfZ],
          [x, cy - bevelY, -halfZ],
          [x, cy - halfY, -bevelZ],
          [x, cy - halfY,  bevelZ],
          [x, cy - bevelY,  halfZ],
          [x, cy + bevelY,  halfZ],
          [x, cy + halfY,  bevelZ]
        ];
      }

      // Helper: builds a closed polygonal ring in the X-Z plane at height y
      function xzRing(y, rx, rz, sides, angleOffset) {
        const ring = [];
        const off = angleOffset || 0;
        for (let i = 0; i < sides; i++) {
          const a = off + (i / sides) * Math.PI * 2;
          ring.push([Math.cos(a) * rx, y, Math.sin(a) * rz]);
        }
        return ring;
      }

      // Helper: builds a closed polygonal ring in the Y-Z plane at x (for side rivets)
      function yzRing(x, cy, cz, ry, rz, sides, angleOffset) {
        const ring = [];
        const off = angleOffset || 0;
        for (let i = 0; i < sides; i++) {
          const a = off + (i / sides) * Math.PI * 2;
          ring.push([x, cy + Math.cos(a) * ry, cz + Math.sin(a) * rz]);
        }
        return ring;
      }

      function finalize(name, hexColor, rim, emissive, inkScale) {
        return {
          name,
          vertices: new Float32Array(verts),
          indices: new Uint16Array(tris),
          color: hexToRgb(hexColor),
          rim,
          emissive,
          inkScale
        };
      }

      return {
        addTri,
        addQuad,
        addTriOutward,
        addLoft,
        addSmoothLoft,
        guardCrossSection,
        xzRing,
        yzRing,
        finalize
      };
    }

    const parts = [];
    const GUARD_Y = 0.130;

    // AAA forged-weapon palette matching concept art & spec
    const COL_GUNMETAL       = '#404650';
    const COL_GUNMETAL_DARK  = '#333842';
    const COL_SATIN_STEEL    = '#5c6573';
    const COL_BEVEL_TRIM     = '#6c7684';
    const COL_LEATHER_CORE   = '#252020';
    const COL_LEATHER_DARK   = '#322b29';
    const COL_LEATHER_LIGHT  = '#3a3230';

    // ---------------------------------------------------------------------------
    // 1. Crisper Forged Gunmetal Crossguard (width = 0.320 m, y = 0.130)
    //    Bolder silhouette, sharper pinched waist, crisp faceted flared tips,
    //    plus subtle beveled trim plates (#6c7684) along top/bottom guard edges.
    // ---------------------------------------------------------------------------
    {
      const guardBody = createBuilder();
      const guardTrim = createBuilder();

      // Profile stations along +X (mirrored for -X):
      // [x, halfY, halfZ, bevelY, bevelZ]
      const armStations = [
        [0.022, 0.0220, 0.0240, 0.0115, 0.0115], // Root seated inside hex boss
        [0.044, 0.0194, 0.0214, 0.0100, 0.0100], // Exiting hex boss shoulder
        [0.064, 0.0138, 0.0168, 0.0070, 0.0078], // Sharp taper into waist
        [0.086, 0.0104, 0.0142, 0.0052, 0.0065], // Crisp pinched waist minimum
        [0.108, 0.0136, 0.0162, 0.0068, 0.0074], // Sweeping outward ramp
        [0.126, 0.0218, 0.0205, 0.0112, 0.0094], // Bold flare shoulder
        [0.140, 0.0278, 0.0218, 0.0142, 0.0090], // Widest faceted shield flare
        [0.151, 0.0192, 0.0154, 0.0098, 0.0064], // Steep faceted tip slope
        [0.160, 0.0052, 0.0054, 0.0024, 0.0025]  // Sharp diamond chisel tip (0.320 m span)
      ];

      for (const sign of [1, -1]) {
        const rings = armStations.map(s =>
          guardBody.guardCrossSection(sign * s[0], GUARD_Y, s[1], s[2], s[3], s[4])
        );
        guardBody.addLoft(rings, true, true);

        // Raised faceted chamfer cap along the flared hammerhead/shield end
        const tipStations = [
          [0.125, 0.0202, 0.0222, 0.0098, 0.0102],
          [0.140, 0.0258, 0.0236, 0.0124, 0.0100],
          [0.150, 0.0168, 0.0170, 0.0080, 0.0072],
          [0.159, 0.0040, 0.0066, 0.0018, 0.0028]
        ];
        const tipRings = tipStations.map(s =>
          guardTrim.guardCrossSection(sign * s[0], GUARD_Y, s[1], s[2], s[3], s[4])
        );
        guardTrim.addLoft(tipRings, true, true);

        // Subtle machined beveled trim plates along top (+Y) and bottom (-Y) edges
        // Following stations 1..6 (from boss exit through waist out to flare peak)
        const edgeIndices = [1, 2, 3, 4, 5, 6];
        for (const ySign of [1, -1]) {
          const plateRings = edgeIndices.map(idx => {
            const [sx, halfY, , , bevelZ] = armStations[idx];
            const x = sign * sx;
            const yInner = GUARD_Y + ySign * (halfY - 0.0018);
            const yMid   = GUARD_Y + ySign * (halfY + 0.0005);
            const yOuter = GUARD_Y + ySign * (halfY + 0.0017);
            const zWide  = bevelZ + 0.0022;
            const zTop   = Math.max(0.0032, bevelZ - 0.0008);
            // 6-vertex beveled bar cross-section in Y-Z plane
            return [
              [x, yOuter, -zTop],
              [x, yMid,   -zWide],
              [x, yInner, -zWide * 0.85],
              [x, yInner,  zWide * 0.85],
              [x, yMid,    zWide],
              [x, yOuter,  zTop]
            ];
          });
          guardTrim.addLoft(plateRings, true, true);
        }
      }

      parts.push(guardBody.finalize('crossguard_arms', COL_GUNMETAL, 0.44, 0.0, 1.0));
      parts.push(guardTrim.finalize('crossguard_bevel_trim', COL_BEVEL_TRIM, 0.62, 0.0, 0.80));
    }

    // ---------------------------------------------------------------------------
    // 2. Sharper Multi-Faceted Hexagonal Hub Medallion & Blade Seat Collar
    //    Outer dark gunmetal hex housing + satin-steel stepped hex cap +
    //    crisp raised central diamond/pyramidal bevel ridge on front & back faces.
    // ---------------------------------------------------------------------------
    {
      const hubBase = createBuilder();
      const hubCap = createBuilder();
      const hubRidge = createBuilder();

      // Pointy-Y hexagon in X-Y plane at depth z
      function hexXY(rx, ry, z) {
        return [
          [0,    GUARD_Y + ry,        z], // +Y point (toward blade)
          [-rx,  GUARD_Y + ry * 0.52, z], // upper-left
          [-rx,  GUARD_Y - ry * 0.52, z], // lower-left
          [0,    GUARD_Y - ry,        z], // -Y point (toward grip)
          [ rx,  GUARD_Y - ry * 0.52, z], // lower-right
          [ rx,  GUARD_Y + ry * 0.52, z]  // upper-right
        ];
      }

      // Main outer hexagonal steel housing (front to back along Z)
      const outerHubRings = [
        hexXY(0.033, 0.037, -0.034),
        hexXY(0.042, 0.046, -0.026),
        hexXY(0.046, 0.050,  0.000),
        hexXY(0.042, 0.046,  0.026),
        hexXY(0.033, 0.037,  0.034)
      ];
      hubBase.addLoft(outerHubRings, true, true);

      // Stepped beveled hexagonal medallion frame + raised central pyramidal diamond ridge
      for (const zSign of [1, -1]) {
        const capRings = [
          hexXY(0.032, 0.036, zSign * 0.032),
          hexXY(0.028, 0.031, zSign * 0.0375),
          hexXY(0.022, 0.025, zSign * 0.0405)
        ];
        hubCap.addLoft(capRings, true, true);

        // Crisp raised central diamond/pyramidal bevel ridge catching studio light
        const ridgeRings = [
          hexXY(0.0235, 0.0265, zSign * 0.0392),
          hexXY(0.0155, 0.0170, zSign * 0.0432),
          hexXY(0.0062, 0.0022, zSign * 0.0468) // Sharp central faceted crest ridge
        ];
        hubRidge.addLoft(ridgeRings, true, true);
      }

      // Chamfered gunmetal blade-seat collar ring (y = 0.142 .. 0.170)
      const seatCollar = createBuilder();
      const collarRings = [
        seatCollar.xzRing(0.142, 0.035, 0.0265, 8, Math.PI / 8),
        seatCollar.xzRing(0.152, 0.040, 0.0255, 8, Math.PI / 8),
        seatCollar.xzRing(0.163, 0.038, 0.0225, 8, Math.PI / 8),
        seatCollar.xzRing(0.170, 0.032, 0.0190, 8, Math.PI / 8)
      ];
      seatCollar.addLoft(collarRings, true, true);

      parts.push(hubBase.finalize('hub_hex_boss', COL_GUNMETAL_DARK, 0.46, 0.0, 1.05));
      parts.push(hubCap.finalize('hub_hex_cap', COL_SATIN_STEEL, 0.56, 0.0, 0.85));
      parts.push(hubRidge.finalize('hub_hex_ridge', COL_BEVEL_TRIM, 0.66, 0.0, 0.70));
      parts.push(seatCollar.finalize('blade_seat_collar', COL_GUNMETAL, 0.48, 0.0, 0.95));
    }

    // ---------------------------------------------------------------------------
    // 3. Refined Two-Handed Leather Grip Wrap + Grip Rivet Seam + Stepped Ferrules
    //    Rich espresso-charcoal (#252020 core, #3a3230 raised straps, inkScale 0.0)
    //    + side welt seam with faceted gunmetal rivets + stepped ferrules at +0.095 & -0.228.
    // ---------------------------------------------------------------------------
    {
      const gripCore = createBuilder();
      const gripYTop = 0.095;
      const gripYBot = -0.228;
      const gripSegs = 20;
      const gripSides = 16;

      function gripRadii(t) {
        // t = 0 (bottom, pommel end) .. 1 (top, guard end)
        const baseRx = 0.0225 + 0.0040 * t + 0.0014 * Math.sin(t * Math.PI);
        const baseRz = 0.0185 + 0.0032 * t + 0.0011 * Math.sin(t * Math.PI);
        return [baseRx, baseRz];
      }

      const coreRings = [];
      for (let s = 0; s <= gripSegs; s++) {
        const t = s / gripSegs;
        const y = gripYBot + t * (gripYTop - gripYBot);
        const [rx, rz] = gripRadii(t);
        coreRings.push(gripCore.xzRing(y, rx, rz, gripSides, 0));
      }
      gripCore.addSmoothLoft(coreRings, true, true);
      parts.push(gripCore.finalize('grip_leather_core', COL_LEATHER_CORE, 0.14, 0.0, 0.95));

      // Tight diamond criss-cross leather wrap straps (inkScale: 0.0 for clean detail)
      const wrapDark = createBuilder();
      const wrapLight = createBuilder();

      const strapYBot = -0.214;
      const strapYTop = 0.084;
      const strapLen = strapYTop - strapYBot;
      const strapTurns = 5.5;
      const numStrands = 2;
      const stepsPerStrand = 56;
      const bandHalfHeight = 0.0072;
      const bandThickness = 0.0029;

      function addHelicalStrap(builder, handedness, phaseOffset) {
        const rings = [];
        for (let i = 0; i <= stepsPerStrand; i++) {
          const u = i / stepsPerStrand;
          const yCenter = strapYBot + u * strapLen;
          const tGlobal = (yCenter - gripYBot) / (gripYTop - gripYBot);
          const [rx, rz] = gripRadii(Math.max(0, Math.min(1, tGlobal)));
          const angle = handedness * u * strapTurns * Math.PI * 2 + phaseOffset;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);

          let nx = cosA / rx;
          let nz = sinA / rz;
          const nLen = Math.hypot(nx, nz) || 1;
          nx /= nLen;
          nz /= nLen;

          const px = cosA * (rx - 0.0004);
          const pz = sinA * (rz - 0.0004);
          const ox = px + nx * bandThickness;
          const oz = pz + nz * bandThickness;

          const endFade = Math.max(0.28, Math.min(1, Math.min(u * 14, (1 - u) * 14)));
          const hOuter = bandHalfHeight * 0.72 * endFade;
          const hInner = bandHalfHeight * 1.05 * endFade;

          rings.push([
            [px, yCenter - hInner, pz],
            [ox, yCenter - hOuter, oz],
            [ox, yCenter + hOuter, oz],
            [px, yCenter + hInner, pz]
          ]);
        }
        builder.addLoft(rings, true, true);
      }

      for (let k = 0; k < numStrands; k++) {
        const phase = (k / numStrands) * Math.PI * 2;
        addHelicalStrap(wrapDark, 1, phase);
        addHelicalStrap(wrapLight, -1, phase + Math.PI * 0.5);
      }

      // Subtle raised espresso leather welt seam along ±X grip sides
      for (const xSign of [1, -1]) {
        const weltRings = [];
        const weltSegs = 16;
        for (let s = 0; s <= weltSegs; s++) {
          const u = s / weltSegs;
          const y = strapYBot + u * strapLen;
          const tGlobal = (y - gripYBot) / (gripYTop - gripYBot);
          const [rx] = gripRadii(Math.max(0, Math.min(1, tGlobal)));
          const xIn  = xSign * (rx - 0.0008);
          const xOut = xSign * (rx + 0.0026);
          weltRings.push([
            [xIn,  y, -0.0030],
            [xOut, y, -0.0018],
            [xOut, y,  0.0018],
            [xIn,  y,  0.0030]
          ]);
        }
        wrapDark.addLoft(weltRings, true, true);
      }

      parts.push(wrapDark.finalize('grip_wrap_dark', COL_LEATHER_DARK, 0.20, 0.0, 0.0));
      parts.push(wrapLight.finalize('grip_wrap_light', COL_LEATHER_LIGHT, 0.24, 0.0, 0.0));

      // Machined faceted grip seam rivets along ±X side welt seams
      const gripRivets = createBuilder();
      const rivetCount = 9;
      const rivetYBot = -0.200;
      const rivetYTop = 0.068;
      for (const xSign of [1, -1]) {
        for (let r = 0; r < rivetCount; r++) {
          const u = r / (rivetCount - 1);
          const y = rivetYBot + u * (rivetYTop - rivetYBot);
          const tGlobal = (y - gripYBot) / (gripYTop - gripYBot);
          const [rx] = gripRadii(Math.max(0, Math.min(1, tGlobal)));
          const xBase = xSign * (rx + 0.0014);
          const xMid  = xSign * (rx + 0.0032);
          const xTip  = xSign * (rx + 0.0040);
          const rRings = [
            gripRivets.yzRing(xBase, y, 0, 0.0026, 0.0026, 6, 0),
            gripRivets.yzRing(xMid,  y, 0, 0.0023, 0.0023, 6, 0),
            gripRivets.yzRing(xTip,  y, 0, 0.0012, 0.0012, 6, 0)
          ];
          gripRivets.addLoft(rRings, true, true);
        }
      }
      parts.push(gripRivets.finalize('grip_rivet_seam', COL_SATIN_STEEL, 0.52, 0.0, 0.0));

      // Crisp stepped gunmetal ferrule collars at top (y = +0.095) and bottom (y = -0.228)
      const ferrules = createBuilder();

      // Top stepped ferrule collar centered around y = +0.095 (y = +0.080 .. +0.109)
      const topFerrule = [
        ferrules.xzRing(0.080, 0.0272, 0.0230, 12, Math.PI / 12),
        ferrules.xzRing(0.083, 0.0312, 0.0265, 12, Math.PI / 12), // Lower crisp step
        ferrules.xzRing(0.089, 0.0312, 0.0265, 12, Math.PI / 12),
        ferrules.xzRing(0.091, 0.0294, 0.0250, 12, Math.PI / 12), // Machined groove step
        ferrules.xzRing(0.095, 0.0294, 0.0250, 12, Math.PI / 12), // Center y = +0.095
        ferrules.xzRing(0.097, 0.0342, 0.0290, 12, Math.PI / 12), // Bold upper flange
        ferrules.xzRing(0.104, 0.0342, 0.0290, 12, Math.PI / 12),
        ferrules.xzRing(0.109, 0.0305, 0.0260, 12, Math.PI / 12)
      ];
      ferrules.addLoft(topFerrule, true, true);

      // Bottom stepped ferrule collar centered around y = -0.228 (y = -0.236 .. -0.212)
      const botFerrule = [
        ferrules.xzRing(-0.236, 0.0295, 0.0252, 12, Math.PI / 12),
        ferrules.xzRing(-0.232, 0.0322, 0.0276, 12, Math.PI / 12), // Wide lower step
        ferrules.xzRing(-0.228, 0.0322, 0.0276, 12, Math.PI / 12), // Center y = -0.228
        ferrules.xzRing(-0.225, 0.0296, 0.0254, 12, Math.PI / 12), // Stepped recess
        ferrules.xzRing(-0.220, 0.0304, 0.0260, 12, Math.PI / 12), // Upper collar lip
        ferrules.xzRing(-0.215, 0.0292, 0.0248, 12, Math.PI / 12),
        ferrules.xzRing(-0.212, 0.0255, 0.0218, 12, Math.PI / 12)
      ];
      ferrules.addLoft(botFerrule, true, true);

      parts.push(ferrules.finalize('grip_ferrule_collars', COL_SATIN_STEEL, 0.56, 0.0, 0.90));
    }

    // ---------------------------------------------------------------------------
    // 4. Crisper Faceted Octagonal Pommel + Machined End Peen Cap (y = -0.358 .. -0.230)
    //    High-contrast dark gunmetal skirt (#333842) -> sharp satin-steel octagonal
    //    facets (#5c6573) -> crisp machined octagonal peen nut/cap (#6c7684) at y = -0.358.
    // ---------------------------------------------------------------------------
    {
      const pommelSkirt = createBuilder();
      const pommelBody = createBuilder();
      const pommelPeen = createBuilder();

      const octOffset = Math.PI / 8;

      // Tier 1: High-contrast dark gunmetal skirt collar (#333842, y = -0.254 .. -0.230)
      const skirtRings = [
        pommelSkirt.xzRing(-0.254, 0.0282, 0.0248, 8, octOffset),
        pommelSkirt.xzRing(-0.246, 0.0345, 0.0302, 8, octOffset),
        pommelSkirt.xzRing(-0.238, 0.0325, 0.0284, 8, octOffset),
        pommelSkirt.xzRing(-0.230, 0.0290, 0.0250, 8, octOffset)
      ];
      pommelSkirt.addLoft(skirtRings, true, true);

      // Tier 2: Crisp satin-steel faceted octagonal diamond belly & crown (#5c6573)
      const bellyRings = [
        pommelBody.xzRing(-0.344, 0.0172, 0.0152, 8, octOffset),
        pommelBody.xzRing(-0.324, 0.0325, 0.0288, 8, octOffset),
        pommelBody.xzRing(-0.298, 0.0445, 0.0392, 8, octOffset), // Sharp lower diamond ridge
        pommelBody.xzRing(-0.283, 0.0445, 0.0392, 8, octOffset), // Crisp faceted equator band
        pommelBody.xzRing(-0.264, 0.0350, 0.0308, 8, octOffset),
        pommelBody.xzRing(-0.252, 0.0272, 0.0240, 8, octOffset)
      ];
      pommelBody.addLoft(bellyRings, true, true);

      // Tier 3: Crisp machined octagonal peen nut/cap ending at y = -0.358 (#6c7684)
      const peenRings = [
        pommelPeen.xzRing(-0.3580, 0.0032, 0.0030, 8, octOffset), // Peen tip apex
        pommelPeen.xzRing(-0.3558, 0.0086, 0.0078, 8, octOffset), // Crisp tip chamfer
        pommelPeen.xzRing(-0.3532, 0.0148, 0.0132, 8, octOffset), // Peen nut lower bevel
        pommelPeen.xzRing(-0.3478, 0.0148, 0.0132, 8, octOffset), // Octagonal peen nut flats
        pommelPeen.xzRing(-0.3464, 0.0128, 0.0114, 8, octOffset), // Stepped washer recess
        pommelPeen.xzRing(-0.3448, 0.0192, 0.0170, 8, octOffset), // Washer collar flange
        pommelPeen.xzRing(-0.3418, 0.0180, 0.0160, 8, octOffset)  // Seated into pommel crown
      ];
      pommelPeen.addLoft(peenRings, true, true);

      parts.push(pommelSkirt.finalize('pommel_skirt_collar', COL_GUNMETAL_DARK, 0.44, 0.0, 0.95));
      parts.push(pommelBody.finalize('pommel_octagonal_belly', COL_SATIN_STEEL, 0.56, 0.0, 1.05));
      parts.push(pommelPeen.finalize('pommel_peen_cap', COL_BEVEL_TRIM, 0.64, 0.0, 0.85));
    }

    return parts;
  }


  /**
   * Obsidian Ultra-Cleaver (1.90 m) — ToramProcGeo Forged Detail Attachments
   *
   * Uses window.ToramProcGeo when available (returns [] safely if absent).
   * Coordinates verified directly against intermediate/sword_parts/hilt_geo.js:
   *   - Crossguard centerline: GUARD_Y = 0.130
   *   - Central hex hub outer housing: hexXY(0.046, 0.050, 0.000) -> max |x| = 0.046
   *   - Crossguard wing station [0.044, halfY=0.0194, halfZ=0.0214, bevelY=0.0100, bevelZ=0.0100]
   *   - Crossguard wing station [0.064, halfY=0.0138, halfZ=0.0168, bevelY=0.0070, bevelZ=0.0078]
   *     -> At x = ±0.058 (t = 0.7): halfY ≈ 0.0155, halfZ ≈ 0.0182, bevelY ≈ 0.0079
   *   - Pommel peen cap bottom tip apex: y = -0.3580 (rx = 0.0032, rz = 0.0030)
   */

  function buildObsidianCleaverProcGeoDetails() {
    const PG =
      typeof window !== 'undefined' && window.ToramProcGeo
        ? window.ToramProcGeo
        : null;
    if (!PG) return [];

    // Exact forged gunmetal palette from hilt_geo.js
    const COL_GUNMETAL = '#404650';
    const GUARD_Y = 0.130;
    const POMMEL_TIP_Y = -0.3580;

    function hexToRgb(hex) {
      const clean = hex.replace('#', '');
      const n = parseInt(clean, 16);
      return [
        ((n >> 16) & 255) / 255,
        ((n >> 8) & 255) / 255,
        (n & 255) / 255
      ];
    }

    // Returns a cloned mesh with a 3D rotation (Rx, then Ry) and translation applied.
    // Supports both 24B (stride 6) and 32B (stride 8) interleaved vertex layouts.
    function transformMesh(mesh, opts) {
      const stride = mesh.hasUV ? 8 : 6;
      const src = mesh.vertices;
      const out = new Float32Array(src.length);

      const rx = opts.rotX || 0;
      const ry = opts.rotY || 0;
      const tx = opts.tx || 0;
      const ty = opts.ty || 0;
      const tz = opts.tz || 0;

      const cx = Math.cos(rx), sx = Math.sin(rx);
      const cy = Math.cos(ry), sy = Math.sin(ry);

      function xformVec(x, y, z) {
        // Rotate X
        const y1 = y * cx - z * sx;
        const z1 = y * sx + z * cx;
        // Rotate Y
        const x2 = x * cy + z1 * sy;
        const z2 = -x * sy + z1 * cy;
        return [x2, y1, z2];
      }

      for (let i = 0; i < src.length; i += stride) {
        const p = xformVec(src[i], src[i + 1], src[i + 2]);
        const n = xformVec(src[i + 3], src[i + 4], src[i + 5]);
        const nLen = Math.hypot(n[0], n[1], n[2]) || 1;

        out[i]     = p[0] + tx;
        out[i + 1] = p[1] + ty;
        out[i + 2] = p[2] + tz;
        out[i + 3] = n[0] / nLen;
        out[i + 4] = n[1] / nLen;
        out[i + 5] = n[2] / nLen;
        if (stride === 8) {
          out[i + 6] = src[i + 6];
          out[i + 7] = src[i + 7];
        }
      }

      return {
        vertices: out,
        indices: new Uint16Array(mesh.indices),
        hasUV: Boolean(mesh.hasUV)
      };
    }

    const gunmetalRgb = hexToRgb(COL_GUNMETAL);
    const parts = [];

    // ---------------------------------------------------------------------------
    // 1. Twin Chamfered Hex Rivets (name: "guard_hex_rivets")
    //    Two crisp forged gunmetal hexagonal studs flanking the central hex hub
    //    on both front (+Z) and back (-Z) faces of the crossguard wings.
    // ---------------------------------------------------------------------------
    {
      const rivetBase = PG.createChamferedHexPrism({
        radius: 0.0052,
        height: 0.0064,
        chamfer: 0.0014
      });

      // Guard face at x = +0.058 has halfZ ≈ 0.0182; seat 0.0020 inside, 0.0044 proud.
      const rivetX = 0.058;
      const rivetZ = 0.0194;

      // Orient stud axis along +Z (from default Y axis) for front (+Z) and back (-Z)
      const frontRight = transformMesh(rivetBase, {
        rotX: Math.PI * 0.5,
        tx: rivetX,
        ty: GUARD_Y,
        tz: rivetZ
      });
      const backRight = transformMesh(rivetBase, {
        rotX: -Math.PI * 0.5,
        tx: rivetX,
        ty: GUARD_Y,
        tz: -rivetZ
      });

      // Mirror +X wing studs to -X while preserving outward CCW winding
      const frontLeft = PG.mirrorX(frontRight);
      const backLeft = PG.mirrorX(backRight);

      const mergedRivets = PG.mergeMeshes([
        frontRight,
        backRight,
        frontLeft,
        backLeft
      ]);

      parts.push({
        name: 'guard_hex_rivets',
        vertices: mergedRivets.vertices,
        indices: mergedRivets.indices,
        color: gunmetalRgb,
        rim: 0.52,
        emissive: 0.04,
        inkScale: 0.0
      });
    }

    // ---------------------------------------------------------------------------
    // 2. Forged Pommel Lanyard Ring & Shackle Loop (name: "pommel_lanyard_ring")
    //    Subtle forged gunmetal shackle collar embedded at the peen tip apex
    //    (y = -0.3580) + compact interlocked lanyard ring hanging below.
    // ---------------------------------------------------------------------------
    {
      // Shackle loop in the Y-Z plane anchored cleanly into the pommel bottom tip
      const shackleRaw = PG.createTorusRing({
        majorRadius: 0.0055,
        minorRadius: 0.0022,
        majorSegs: 16,
        minorSegs: 8
      });
      const shackleLoop = transformMesh(shackleRaw, {
        rotY: Math.PI * 0.5,
        tx: 0.0,
        ty: POMMEL_TIP_Y - 0.0015, // -0.3595 (top reaches -0.3518 inside peen nut)
        tz: 0.0
      });

      // Compact lanyard ring in the X-Y plane passing cleanly through the shackle
      const lanyardRaw = PG.createTorusRing({
        majorRadius: 0.0120,
        minorRadius: 0.0026,
        majorSegs: 20,
        minorSegs: 8
      });
      const lanyardRing = transformMesh(lanyardRaw, {
        tx: 0.0,
        ty: POMMEL_TIP_Y - 0.0155, // -0.3735 (top outer reaches -0.3589 inside shackle)
        tz: 0.0
      });

      const mergedPommelRing = PG.mergeMeshes([shackleLoop, lanyardRing]);

      parts.push({
        name: 'pommel_lanyard_ring',
        vertices: mergedPommelRing.vertices,
        indices: mergedPommelRing.indices,
        color: gunmetalRgb,
        rim: 0.50,
        emissive: 0.03,
        inkScale: 0.35
      });
    }

    return parts;
  }

  function classifyObsidianSwordMatMode(name) {
    const n = String(name || "").toLowerCase();
    if (n.includes("engrav")) return 14.0;
    if (n.includes("edge") || n.includes("bevel")) return 11.0;
    if (n.includes("ferrule") || n.includes("rivet") || n.includes("guard") || n.includes("hub") || n.includes("pommel") || n.includes("bolster") || n.includes("peen") || n.includes("collar") || n.includes("cap")) return 12.0;
    if (n.includes("grip") || n.includes("wrap") || n.includes("leather")) return 13.0;
    return 10.0;
  }

  function batchSwordPartsByMaterial(parts) {
    const PG = typeof window !== "undefined" ? window.ToramProcGeo : null;
    if (!PG || typeof PG.mergeMeshes !== "function") return parts;

    const buckets = new Map();
    const order = [];
    for (let i = 0; i < parts.length; i++) {
      const pt = parts[i];
      const mm = classifyObsidianSwordMatMode(pt.name);
      const col = pt.color || [0.5, 0.5, 0.5];
      const hasInk = (pt.inkScale || 0) > 0.01 ? 1 : 0;
      const emBucket = Math.round((pt.emissive || 0) * 20);
      const key = [
        mm,
        Math.round(col[0] * 50),
        Math.round(col[1] * 50),
        Math.round(col[2] * 50),
        hasInk,
        emBucket
      ].join("|");
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
        order.push(key);
      }
      list.push(pt);
    }

    const out = [];
    const MAX_VERTS = 60000;
    for (let k = 0; k < order.length; k++) {
      const list = buckets.get(order[k]);
      if (list.length === 1) {
        out.push(list[0]);
        continue;
      }
      // Split into Uint16-safe chunks if needed
      let chunk = [];
      let vSum = 0;
      const flush = () => {
        if (chunk.length === 0) return;
        if (chunk.length === 1) {
          out.push(chunk[0]);
        } else {
          const merged = PG.mergeMeshes(chunk.map((c) => ({
            vertices: c.vertices,
            indices: c.indices,
            indexCount: c.indexCount !== undefined ? c.indexCount : c.indices.length,
            hasUV: false,
          })));
          let rimAvg = 0, emAvg = 0, inkAvg = 0;
          for (let j = 0; j < chunk.length; j++) {
            rimAvg += chunk[j].rim || 0;
            emAvg += chunk[j].emissive || 0;
            inkAvg += chunk[j].inkScale || 0;
          }
          out.push({
            name: chunk[0].name + "_batched",
            vertices: merged.vertices,
            indices: merged.indices,
            indexCount: merged.indexCount,
            color: chunk[0].color,
            rim: rimAvg / chunk.length,
            emissive: emAvg / chunk.length,
            inkScale: inkAvg / chunk.length,
          });
        }
        chunk = [];
        vSum = 0;
      };
      for (let i = 0; i < list.length; i++) {
        const vc = (list[i].vertices.length / 6) | 0;
        if (vSum + vc > MAX_VERTS && chunk.length > 0) flush();
        chunk.push(list[i]);
        vSum += vc;
      }
      flush();
    }
    return out;
  }

  function buildObsidianCleaverAllParts(opts) {
    const raw = buildObsidianCleaverBladeParts().concat(
      buildObsidianCleaverHiltParts(),
      buildObsidianCleaverProcGeoDetails()
    );
    if (opts && opts.unbatched) return raw;
    return batchSwordPartsByMaterial(raw);
  }


  // ============================================================================
  // OBSIDIAN FANG COMBAT DAGGER (0.56 m tip / ~0.755 m total length)
  // Standalone procedural builder following toram-weapon-forge-blueprint:
  //   +Y = blade length (0.065 bolster -> 0.560 needle point)
  //   X  = cutting edge width (max half-width 0.036 at choil flare)
  //   Z  = thickness (front +Z, back -Z)
  // ============================================================================
  function buildObsidianDaggerBladeParts() {
    const COL_EDGE   = [0.64, 0.70, 0.78]; // honed satin steel edge bevels
    const COL_CORE   = [0.11, 0.13, 0.18]; // dark obsidian blade spine/flats
    const COL_GROOVE = [0.05, 0.06, 0.09]; // slim recessed fuller groove
    const COL_INLAY  = [0.18, 0.72, 0.70]; // restrained teal edge rune accent
    const COL_COLLAR = [0.30, 0.32, 0.38]; // machined gunmetal habaki collar

    function mkPart(name, color, rim, emissive, inkScale) {
      return { name, color, rim, emissive, inkScale, verts: [], inds: [] };
    }
    function pushTri(b, p0, p1, p2, hint) {
      let ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
      let bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const lenSq = nx * nx + ny * ny + nz * nz;
      if (lenSq < 1e-14) return;
      if (hint && (nx * hint[0] + ny * hint[1] + nz * hint[2]) < 0) {
        const tmp = p1; p1 = p2; p2 = tmp;
        nx = -nx; ny = -ny; nz = -nz;
      }
      const inv = 1.0 / Math.sqrt(lenSq);
      nx *= inv; ny *= inv; nz *= inv;
      const base = b.verts.length / 6;
      b.verts.push(
        p0[0], p0[1], p0[2], nx, ny, nz,
        p1[0], p1[1], p1[2], nx, ny, nz,
        p2[0], p2[1], p2[2], nx, ny, nz
      );
      b.inds.push(base, base + 1, base + 2);
    }
    function pushQuad(b, p0, p1, p2, p3, hint) {
      pushTri(b, p0, p1, p2, hint);
      pushTri(b, p0, p2, p3, hint);
    }
    function fin(b) {
      return {
        name: b.name,
        vertices: new Float32Array(b.verts),
        indices: new Uint16Array(b.inds),
        color: b.color, rim: b.rim, emissive: b.emissive, inkScale: b.inkScale,
      };
    }

    const pEdge   = mkPart("dagger_blade_edge",   COL_EDGE,   0.45, 0.04, 0.35);
    const pCore   = mkPart("dagger_blade_core",   COL_CORE,   0.26, 0.02, 0.48);
    const pGroove = mkPart("dagger_blade_groove", COL_GROOVE, 0.14, 0.00, 0.20);
    const pInlay  = mkPart("dagger_blade_inlay",  COL_INLAY,  0.55, 0.22, 0.12);
    const pCollar = mkPart("dagger_habaki_collar", COL_COLLAR, 0.35, 0.02, 0.45);

    const Y0 = 0.080, Y1 = 0.560;
    const SEGS = 14;
    function hw(u) {
      // Sleek flared ricasso -> tapered curved fang blade -> needle point
      if (u < 0.10) return 0.028 + 0.008 * Math.sin((u / 0.10) * Math.PI);
      const t = (u - 0.10) / 0.90;
      return 0.032 * Math.pow(Math.max(0.0, 1.0 - t), 0.72) * (1.0 - 0.12 * t);
    }
    function curveX(u) {
      // Subtle forward fang sweep
      return 0.010 * Math.pow(u, 1.9);
    }
    function halfThick(u) {
      return 0.0105 * (1.0 - 0.72 * Math.pow(u, 1.35)) + 0.0012;
    }

    for (let i = 0; i < SEGS; i++) {
      const u0 = i / SEGS, u1 = (i + 1) / SEGS;
      const y0 = Y0 + (Y1 - Y0) * u0, y1 = Y0 + (Y1 - Y0) * u1;
      const cx0 = curveX(u0), cx1 = curveX(u1);
      const w0 = hw(u0), w1 = hw(u1);
      const z0 = halfThick(u0), z1 = halfThick(u1);
      const c0 = w0 * 0.58, c1 = w1 * 0.58;
      const g0 = w0 * 0.20, g1 = w1 * 0.20;
      const gz0 = z0 * 0.72, gz1 = z1 * 0.72;

      for (const sgnZ of [1, -1]) {
        const nzHint = [0, 0.08, sgnZ];
        // Left & right satin edge bevels
        pushQuad(pEdge, [cx0 - w0, y0, 0], [cx0 - c0, y0, sgnZ * z0], [cx1 - c1, y1, sgnZ * z1], [cx1 - w1, y1, 0], nzHint);
        pushQuad(pEdge, [cx0 + c0, y0, sgnZ * z0], [cx0 + w0, y0, 0], [cx1 + w1, y1, 0], [cx1 + c1, y1, sgnZ * z1], nzHint);
        // Inner obsidian core flats flanking the groove
        pushQuad(pCore, [cx0 - c0, y0, sgnZ * z0], [cx0 - g0, y0, sgnZ * z0], [cx1 - g1, y1, sgnZ * z1], [cx1 - c1, y1, sgnZ * z1], nzHint);
        pushQuad(pCore, [cx0 + g0, y0, sgnZ * z0], [cx0 + c0, y0, sgnZ * z0], [cx1 + c1, y1, sgnZ * z1], [cx1 + g1, y1, sgnZ * z1], nzHint);
        // Slim recessed blood groove
        if (i < SEGS - 2) {
          pushQuad(pGroove, [cx0 - g0, y0, sgnZ * gz0], [cx0 + g0, y0, sgnZ * gz0], [cx1 + g1, y1, sgnZ * gz1], [cx1 - g1, y1, sgnZ * gz1], nzHint);
          // Side walls inside groove
          pushQuad(pCore, [cx0 - g0, y0, sgnZ * z0], [cx0 - g0, y0, sgnZ * gz0], [cx1 - g1, y1, sgnZ * gz1], [cx1 - g1, y1, sgnZ * z1], [1, 0, sgnZ * 0.4]);
          pushQuad(pCore, [cx0 + g0, y0, sgnZ * gz0], [cx0 + g0, y0, sgnZ * z0], [cx1 + g1, y1, sgnZ * z1], [cx1 + g1, y1, sgnZ * gz1], [-1, 0, sgnZ * 0.4]);
        } else {
          pushQuad(pCore, [cx0 - g0, y0, sgnZ * z0], [cx0 + g0, y0, sgnZ * z0], [cx1 + g1, y1, sgnZ * z1], [cx1 - g1, y1, sgnZ * z1], nzHint);
        }
        // Restrained glowing inlay spine strip along lower 65% of groove
        if (i >= 1 && i <= 8) {
          const ri0 = Math.max(0.0018, g0 * 0.42), ri1 = Math.max(0.0012, g1 * 0.42);
          pushQuad(pInlay, [cx0 - ri0, y0, sgnZ * (gz0 + 0.0008)], [cx0 + ri0, y0, sgnZ * (gz0 + 0.0008)], [cx1 + ri1, y1, sgnZ * (gz1 + 0.0008)], [cx1 - ri1, y1, sgnZ * (gz1 + 0.0008)], nzHint);
        }
      }
    }

    // Watertight habaki bolster collar at blade root (y = 0.052 -> 0.088)
    const bx = 0.031, bz = 0.0145, by0 = 0.052, by1 = 0.088;
    pushQuad(pCollar, [-bx, by0, bz], [bx, by0, bz], [bx, by1, bz], [-bx, by1, bz], [0, 0, 1]);
    pushQuad(pCollar, [bx, by0, -bz], [-bx, by0, -bz], [-bx, by1, -bz], [bx, by1, -bz], [0, 0, -1]);
    pushQuad(pCollar, [bx, by0, bz], [bx, by0, -bz], [bx, by1, -bz], [bx, by1, bz], [1, 0, 0]);
    pushQuad(pCollar, [-bx, by0, -bz], [-bx, by0, bz], [-bx, by1, bz], [-bx, by1, -bz], [-1, 0, 0]);
    pushQuad(pCollar, [-bx, by1, bz], [bx, by1, bz], [bx, by1, -bz], [-bx, by1, -bz], [0, 1, 0]);
    pushQuad(pCollar, [-bx, by0, -bz], [bx, by0, -bz], [bx, by0, bz], [-bx, by0, bz], [0, -1, 0]);

    return [fin(pEdge), fin(pCore), fin(pGroove), fin(pInlay), fin(pCollar)];
  }

  function buildObsidianDaggerHiltParts() {
    const COL_GUARD  = [0.24, 0.27, 0.33]; // forged dark steel crossguard
    const COL_GRIP   = [0.09, 0.09, 0.11]; // matte charcoal leather wrap
    const COL_COPPER = [0.64, 0.42, 0.24]; // restrained copper spacer rings
    const COL_POMMEL = [0.28, 0.32, 0.39]; // needle beak pommel

    function mkPart(name, color, rim, emissive, inkScale) {
      return { name, color, rim, emissive, inkScale, verts: [], inds: [] };
    }
    function pushTri(b, p0, p1, p2, hint) {
      let ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
      let bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const lenSq = nx * nx + ny * ny + nz * nz;
      if (lenSq < 1e-14) return;
      if (hint && (nx * hint[0] + ny * hint[1] + nz * hint[2]) < 0) {
        const tmp = p1; p1 = p2; p2 = tmp;
        nx = -nx; ny = -ny; nz = -nz;
      }
      const inv = 1.0 / Math.sqrt(lenSq);
      nx *= inv; ny *= inv; nz *= inv;
      const base = b.verts.length / 6;
      b.verts.push(
        p0[0], p0[1], p0[2], nx, ny, nz,
        p1[0], p1[1], p1[2], nx, ny, nz,
        p2[0], p2[1], p2[2], nx, ny, nz
      );
      b.inds.push(base, base + 1, base + 2);
    }
    function pushQuad(b, p0, p1, p2, p3, hint) {
      pushTri(b, p0, p1, p2, hint);
      pushTri(b, p0, p2, p3, hint);
    }
    function pushPrism(b, y0, y1, rx0, rz0, rx1, rz1, segs) {
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const h = [(c0 + c1) * 0.5, 0, (s0 + s1) * 0.5];
        pushQuad(b, [c0 * rx0, y0, s0 * rz0], [c1 * rx0, y0, s1 * rz0], [c1 * rx1, y1, s1 * rz1], [c0 * rx1, y1, s0 * rz1], h);
      }
    }
    function fin(b) {
      return {
        name: b.name,
        vertices: new Float32Array(b.verts),
        indices: new Uint16Array(b.inds),
        color: b.color, rim: b.rim, emissive: b.emissive, inkScale: b.inkScale,
      };
    }

    const pGuard  = mkPart("dagger_crossguard", COL_GUARD,  0.38, 0.02, 0.55);
    const pGrip   = mkPart("dagger_grip_wrap",  COL_GRIP,   0.18, 0.00, 0.48);
    const pRing   = mkPart("dagger_hilt_ring",  COL_COPPER, 0.48, 0.05, 0.35);
    const pPommel = mkPart("dagger_pommel_tip", COL_POMMEL, 0.42, 0.03, 0.45);

    // Swept fang crossguard (y = 0.036 .. 0.068, wings flare gently upward toward blade)
    for (const sx of [1, -1]) {
      const xIn = sx * 0.020, xOut = sx * 0.072;
      const yB = 0.036, yT = 0.058, yTip = 0.076, zG = 0.015, zTip = 0.005;
      pushQuad(pGuard, [xIn, yB, zG], [xOut, yTip - 0.010, zTip], [xOut, yTip, zTip], [xIn, yT, zG], [0, 0, 1]);
      pushQuad(pGuard, [xOut, yTip - 0.010, -zTip], [xIn, yB, -zG], [xIn, yT, -zG], [xOut, yTip, -zTip], [0, 0, -1]);
      pushQuad(pGuard, [xIn, yT, zG], [xOut, yTip, zTip], [xOut, yTip, -zTip], [xIn, yT, -zG], [0, 1, 0]);
      pushQuad(pGuard, [xOut, yTip - 0.010, zTip], [xIn, yB, zG], [xIn, yB, -zG], [xOut, yTip - 0.010, -zTip], [0, -1, 0]);
      pushQuad(pGuard, [xOut, yTip - 0.010, zTip], [xOut, yTip - 0.010, -zTip], [xOut, yTip, -zTip], [xOut, yTip, zTip], [sx, 0, 0]);
    }
    // Center guard block
    pushPrism(pGuard, 0.034, 0.060, 0.024, 0.017, 0.026, 0.016, 8);
    // Slim ergonomic grip
    pushPrism(pGrip, -0.145, 0.034, 0.015, 0.013, 0.017, 0.014, 10);
    // Restrained copper grip rings
    pushPrism(pRing, -0.148, -0.136, 0.019, 0.016, 0.019, 0.016, 10);
    pushPrism(pRing, -0.056, -0.044, 0.0185, 0.0155, 0.0185, 0.0155, 10);
    pushPrism(pRing, 0.022, 0.034, 0.0195, 0.0165, 0.0195, 0.0165, 10);
    // Pointed faceted pommel spike
    pushPrism(pPommel, -0.195, -0.148, 0.002, 0.002, 0.021, 0.017, 6);

    return [fin(pGuard), fin(pGrip), fin(pRing), fin(pPommel)];
  }

  function buildObsidianDaggerAllParts(opts) {
    const raw = buildObsidianDaggerBladeParts().concat(buildObsidianDaggerHiltParts());
    if (opts && opts.unbatched) return raw;
    return batchSwordPartsByMaterial(raw);
  }


  // ============================================================================
  // KIRITO DUAL SWORDS: ELUCIDATOR (R, 1.08m) & DARK REPULSER (L, 1.06m)
  // Built directly from Nano Banana 2K CAD Engineering Blueprint
  // ============================================================================
  function buildKnightStraightSword(opts) {
    const isRepulser = opts.variant === "repulser";
    const prefix = isRepulser ? "repulser" : "elucidator";
    const Y_ROOT = 0.140;
    const Y_TIP  = isRepulser ? 1.060 : 1.080;
    const MAX_HW = isRepulser ? 0.034 : 0.036;
    const BASE_Z = isRepulser ? 0.0062 : 0.0065;
    const TIP_Z  = isRepulser ? 0.0028 : 0.0032;

    const COL_EDGE  = isRepulser ? [0.88, 0.97, 0.96] : [0.84, 0.86, 0.89];
    const COL_CORE  = isRepulser ? [0.15, 0.72, 0.70] : [0.10, 0.10, 0.12];
    const COL_GUARD = isRepulser ? [0.35, 0.66, 0.64] : [0.18, 0.19, 0.21];
    const COL_GRIP  = isRepulser ? [0.11, 0.25, 0.24] : [0.07, 0.08, 0.09];
    const EM_CORE   = isRepulser ? 0.26 : 0.02;
    const EM_EDGE   = isRepulser ? 0.18 : 0.04;

    function mk(name, color, rim, emissive, inkScale) {
      return { name, color, rim, emissive, inkScale, verts: [], inds: [] };
    }
    function tri(b, p0, p1, p2, hint) {
      const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
      const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l2 = nx * nx + ny * ny + nz * nz;
      if (l2 < 1e-14) return;
      if (hint && (nx * hint[0] + ny * hint[1] + nz * hint[2]) < 0) {
        const t = p1; p1 = p2; p2 = t;
        nx = -nx; ny = -ny; nz = -nz;
      }
      const inv = 1.0 / Math.sqrt(l2);
      nx *= inv; ny *= inv; nz *= inv;
      const base = b.verts.length / 6;
      b.verts.push(
        p0[0], p0[1], p0[2], nx, ny, nz,
        p1[0], p1[1], p1[2], nx, ny, nz,
        p2[0], p2[1], p2[2], nx, ny, nz
      );
      b.inds.push(base, base + 1, base + 2);
    }
    function quad(b, p0, p1, p2, p3, hint) {
      tri(b, p0, p1, p2, hint);
      tri(b, p0, p2, p3, hint);
    }
    function prism(b, y0, y1, rx0, rz0, rx1, rz1, segs) {
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const h = [(c0 + c1) * 0.5, 0, (s0 + s1) * 0.5];
        quad(b, [c0 * rx0, y0, s0 * rz0], [c1 * rx0, y0, s1 * rz0], [c1 * rx1, y1, s1 * rz1], [c0 * rx1, y1, s0 * rz1], h);
      }
    }
    function fin(b) {
      return {
        name: b.name,
        vertices: new Float32Array(b.verts),
        indices: new Uint16Array(b.inds),
        color: b.color, rim: b.rim, emissive: b.emissive, inkScale: b.inkScale,
      };
    }

    const pEdge  = mk(prefix + "_edge",  COL_EDGE,  isRepulser ? 0.65 : 0.45, EM_EDGE, 0.36);
    const pCore  = mk(prefix + "_core",  COL_CORE,  isRepulser ? 0.58 : 0.24, EM_CORE, 0.52);
    const pGuard = mk(prefix + "_guard", COL_GUARD, 0.42, isRepulser ? 0.14 : 0.02, 0.55);
    const pGrip  = mk(prefix + "_grip",  COL_GRIP,  0.22, 0.00, 0.48);

    // 1) Diamond-section straight blade with crisp tapered spear tip (0.86..1.00)
    const SEGS = 12;
    function hw(u) {
      if (u <= 0.84) return MAX_HW * (1.0 - 0.14 * u);
      const t = (u - 0.84) / 0.16;
      return MAX_HW * 0.8824 * Math.max(0.0, 1.0 - t * t);
    }
    function hz(u) {
      return BASE_Z + (TIP_Z - BASE_Z) * u;
    }
    for (let i = 0; i < SEGS; i++) {
      const u0 = i / SEGS, u1 = (i + 1) / SEGS;
      const y0 = Y_ROOT + (Y_TIP - Y_ROOT) * u0, y1 = Y_ROOT + (Y_TIP - Y_ROOT) * u1;
      const w0 = hw(u0), w1 = hw(u1);
      const c0 = w0 * 0.56, c1 = w1 * 0.56;
      const z0 = hz(u0), z1 = hz(u1);
      for (const sz of [1, -1]) {
        const nz = [0, 0.05, sz];
        // Outer honed steel/crystal edge bevels
        quad(pEdge, [-w0, y0, 0], [-c0, y0, sz * z0], [-c1, y1, sz * z1], [-w1, y1, 0], nz);
        quad(pEdge, [c0, y0, sz * z0], [w0, y0, 0], [w1, y1, 0], [c1, y1, sz * z1], nz);
        // Inner matte obsidian (Elucidator) or crystal aqua (Dark Repulser) diamond core
        quad(pCore, [-c0, y0, sz * z0], [0, y0, sz * z0 * 1.18], [0, y1, sz * z1 * 1.18], [-c1, y1, sz * z1], nz);
        quad(pCore, [0, y0, sz * z0 * 1.18], [c0, y0, sz * z0], [c1, y1, sz * z1], [0, y1, sz * z1 * 1.18], nz);
      }
    }

    // 2) Crossguard silhouette (geometric swept knight guard vs winged crystal guard)
    const gy0 = 0.095, gy1 = 0.145;
    const gSpan = isRepulser ? 0.118 : 0.112;
    const gTipY = isRepulser ? 0.132 : 0.162;
    for (const sx of [1, -1]) {
      const xi = sx * 0.020, xo = sx * gSpan, zG = 0.017, zT = 0.006;
      quad(pGuard, [xi, gy0, zG], [xo, gy0 + 0.014, zT], [xo, gTipY, zT], [xi, gy1, zG], [0, 0, 1]);
      quad(pGuard, [xo, gy0 + 0.014, -zT], [xi, gy0, -zG], [xi, gy1, -zG], [xo, gTipY, -zT], [0, 0, -1]);
      quad(pGuard, [xi, gy1, zG], [xo, gTipY, zT], [xo, gTipY, -zT], [xi, gy1, -zG], [0, 1, 0]);
      quad(pGuard, [xo, gy0 + 0.014, zT], [xi, gy0, zG], [xi, gy0, -zG], [xo, gy0 + 0.014, -zT], [0, -1, 0]);
      quad(pGuard, [xo, gy0 + 0.014, zT], [xo, gy0 + 0.014, -zT], [xo, gTipY, -zT], [xo, gTipY, zT], [sx, 0, 0]);
    }
    prism(pGuard, 0.088, 0.148, 0.032, 0.022, 0.028, 0.019, 6);

    // 3) Ergonomic grip & faceted pommel
    prism(pGrip, -0.145, 0.092, 0.0155, 0.0135, 0.0175, 0.0145, 8);
    prism(pEdge, -0.190, -0.145, 0.004, 0.004, 0.022, 0.018, 6);
    prism(pEdge, 0.082, 0.096, 0.022, 0.018, 0.022, 0.018, 8);

    const raw = [fin(pEdge), fin(pCore), fin(pGuard), fin(pGrip)];
    return opts && opts.unbatched ? raw : batchSwordPartsByMaterial(raw);
  }

  function buildElucidatorAllParts(opts) {
    return buildKnightStraightSword(Object.assign({ variant: "elucidator" }, opts));
  }
  function buildDarkRepulserAllParts(opts) {
    return buildKnightStraightSword(Object.assign({ variant: "repulser" }, opts));
  }

  if (typeof window !== 'undefined') {
    window.ToramWeapons = Object.assign(window.ToramWeapons || {}, {
      buildObsidianCleaverBladeParts,
      buildObsidianCleaverHiltParts,
      buildObsidianCleaverProcGeoDetails,
      classifyObsidianSwordMatMode,
      buildObsidianCleaverAllParts,
      buildObsidianDaggerBladeParts,
      buildObsidianDaggerHiltParts,
      buildObsidianDaggerAllParts,
      buildElucidatorAllParts,
      buildDarkRepulserAllParts,
    });
  }
})();


