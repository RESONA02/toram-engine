  // ================= game/10c_scene_shadow_bake.js =================
  // ================= GAME STEP 8A: 1:1 PRE-BAKED SCENE SHADOW & GRASS CLUMP AO MAP =================
  // Exact 1:1 port of toram_morning_hq_grass.html lines 27359-27583:
  //   R = 4-step terrain horizon cast shadows + fixed monsoon cloud canopy pools + real Ancient Tree silhouette shadow
  //   G = Grass-clump contact ground AO synced directly to deterministic grass tufts & 135 drift clusters
  function bakeSceneShadowMap(device, sunDir) {
    const SH_SIZE = (window.__TORAM_RES__ && window.__TORAM_RES__.shadow) ? window.__TORAM_RES__.shadow : 1024;
    const shData = new Uint8Array(SH_SIZE * SH_SIZE * 4);
    const shLightField = new Float32Array(SH_SIZE * SH_SIZE);

    // Normalize sun direction vector (supports [x,y,z] array or {x,y,z} object)
    let sx = 0.56, sy = 0.50, sz = -0.66;
    if (Array.isArray(sunDir) && sunDir.length >= 3) {
      sx = sunDir[0]; sy = sunDir[1]; sz = sunDir[2];
    } else if (sunDir && typeof sunDir === "object") {
      sx = sunDir.x ?? sx; sy = sunDir.y ?? sy; sz = sunDir.z ?? sz;
    } else if (typeof CFG !== "undefined" && CFG.rendering && CFG.rendering.sunDir) {
      sx = CFG.rendering.sunDir[0]; sy = CFG.rendering.sunDir[1]; sz = CFG.rendering.sunDir[2];
    }
    const sunNormLen = Math.hypot(sx, sy, sz) || 1.0;
    const sunNx = sx / sunNormLen;
    const sunNy = sy / sunNormLen;
    const sunNz = sz / sunNormLen;

    const sunLenXZ = Math.hypot(sunNx, sunNz) || 1.0;
    const sunDirX = sunNx / sunLenXZ;
    const sunDirZ = sunNz / sunLenXZ;
    const sunSlopeTan = Math.max(0.18, sunNy / sunLenXZ);

    // 1) Pre-accumulate soft full-meadow contact AO synced directly to the deterministic grass tufts & drift clusters
    const aoField = new Float32Array(SH_SIZE * SH_SIZE);
    aoField.fill(1.0); // clean open bare clearings, shaded AO only under real grass drifts

    if (typeof bareClearingFactor === "function") {
      const MAX_TUFTS = (typeof CFG !== "undefined" && CFG.grass && CFG.grass.maxCount) ? CFG.grass.maxCount : 32768;
      const ACTIVE_TUFTS = (typeof CFG !== "undefined" && CFG.grass && CFG.grass.defaultCount) ? CFG.grass.defaultCount : 24000;
      const rng = createRng(20261217);
      const windAng = Math.atan2(0.36, 1.0);
      const clusters = [];

      for (let c = 0; c < 135; c++) {
        const a = rng() * TAU;
        let dist;
        if (c < 42) dist = 4.2 + Math.pow(rng(), 0.78) * 32.0;
        else if (c < 92) dist = 28.0 + Math.pow(rng(), 0.75) * 58.0;
        else dist = 76.0 + Math.pow(rng(), 0.74) * 194.0;
        const cx = Math.cos(a) * dist, cz = Math.sin(a) * dist;
        if (bareClearingFactor(cx, cz) < 0.25) continue;
        const isLongDrift = rng() < 0.62;
        clusters.push({
          x: cx,
          z: cz,
          rad: dist > 140 ? 7.5 + rng() * 10.5 : (dist > 60 ? 4.8 + rng() * 7.2 : 2.4 + rng() * 3.8),
          heightBias: 0.90 + rng() * 0.44,
          elongX: isLongDrift ? 1.85 + rng() * 1.45 : 0.95 + rng() * 0.65,
          elongZ: isLongDrift ? 0.48 + rng() * 0.34 : 0.72 + rng() * 0.45,
          rot: windAng + (rng() - 0.5) * (isLongDrift ? 0.48 : 1.8),
        });
      }

      const stampTuftAO = (gx, gz, gsy) => {
        // Tight grounded directional shadow tucked neatly right under tuft roots
        const shX = gx - sunDirX * 0.12;
        const shZ = gz - sunDirZ * 0.12;
        const ix = Math.floor(((shX + 175.0) / 350.0) * SH_SIZE);
        const iz = Math.floor(((shZ + 175.0) / 350.0) * SH_SIZE);
        const strength = Math.min(0.26, 0.16 * gsy);
        for (let oz = -1; oz <= 1; oz++) {
          const pz = iz + oz;
          if (pz < 0 || pz >= SH_SIZE) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const px = ix + ox;
            if (px < 0 || px >= SH_SIZE) continue;
            const fall = (ox === 0 && oz === 0) ? 1.0 : ((ox === 0 || oz === 0) ? 0.32 : 0.10);
            const idx = pz * SH_SIZE + px;
            aoField[idx] = Math.max(0.36, aoField[idx] - strength * fall);
          }
        }
      };

      // Replay exact 13_grass_system.js tuft RNG stream up to ACTIVE_TUFTS so every AO stamp aligns 1:1
      let placed = 0;
      const driftTarget = Math.floor(MAX_TUFTS * 0.86);
      let guard = 0;
      while (placed < driftTarget && placed < ACTIVE_TUFTS && guard < driftTarget * 4 && clusters.length > 0) {
        guard++;
        const cl = clusters[Math.floor(rng() * clusters.length)];
        const a = rng() * TAU;
        const falloff = Math.pow(rng(), 1.32);
        const lx = Math.cos(a) * cl.rad * cl.elongX * falloff;
        const lz = Math.sin(a) * cl.rad * cl.elongZ * falloff;
        const cs = Math.cos(cl.rot), sn = Math.sin(cl.rot);
        const x = cl.x + lx * cs - lz * sn;
        const z = cl.z + lx * sn + lz * cs;
        const cf = bareClearingFactor(x, z);
        if (cf < 0.08 || (cf < 0.92 && rng() > cf * cf)) continue;

        const edgeT = Math.min(1.0, falloff * 1.15);
        const s = ((1.04 + rng() * 0.44) * (1.0 - edgeT) + (0.50 + rng() * 0.34) * edgeT) * cl.heightBias * (0.55 + 0.45 * cf);
        // Exact 1:1 RNG cadence matching 13_grass_system.js: rx, ry, rz, sx, sy, sz (6 calls)
        rng(); rng(); rng(); rng();
        const syTuft = s * (0.84 + rng() * 0.48);
        rng();
        stampTuftAO(x, z, syTuft);
        placed++;
      }

      guard = 0;
      while (placed < ACTIVE_TUFTS && guard < MAX_TUFTS * 4) {
        guard++;
        const a = rng() * TAU;
        const r = 3.6 + Math.pow(rng(), 0.72) * 158.0;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const cf = bareClearingFactor(x, z);
        if (cf < 0.15 || rng() > cf) continue;
        const s = (0.48 + rng() * 0.40) * (0.55 + 0.45 * cf);
        // Exact 1:1 RNG cadence matching 13_grass_system.js: rx, ry, rz, sx, sy, sz, cSeed (7 calls)
        rng(); rng(); rng(); rng();
        const syTuft = s * (0.72 + rng() * 0.36);
        rng(); rng();
        stampTuftAO(x, z, syTuft);
        placed++;
      }

      // Smoothly deepen under tall wild grass patch swells too
      for (let c = 0; c < clusters.length; c++) {
        const cl = clusters[c];
        const rad = cl.rad * 0.82;
        const minIx = Math.max(0, Math.floor(((cl.x - rad + 175.0) / 350.0) * SH_SIZE));
        const maxIx = Math.min(SH_SIZE - 1, Math.ceil(((cl.x + rad + 175.0) / 350.0) * SH_SIZE));
        const minIz = Math.max(0, Math.floor(((cl.z - rad + 175.0) / 350.0) * SH_SIZE));
        const maxIz = Math.min(SH_SIZE - 1, Math.ceil(((cl.z + rad + 175.0) / 350.0) * SH_SIZE));
        for (let iz = minIz; iz <= maxIz; iz++) {
          const wz = ((iz + 0.5) / SH_SIZE) * 350.0 - 175.0;
          const dz = wz - cl.z;
          for (let ix = minIx; ix <= maxIx; ix++) {
            const wx = ((ix + 0.5) / SH_SIZE) * 350.0 - 175.0;
            const dx = wx - cl.x;
            const dNorm = Math.hypot(dx, dz) / Math.max(0.5, rad);
            if (dNorm < 1.0) {
              const swell = (1.0 - dNorm * dNorm) * 0.22;
              const idx = iz * SH_SIZE + ix;
              aoField[idx] = Math.max(0.38, aoField[idx] - swell);
            }
          }
        }
      }
    }

    // 2) Bake static terrain cast shadows + fixed monsoon cloud canopy pools ONCE
    for (let iz = 0; iz < SH_SIZE; iz++) {
      const wz = ((iz + 0.5) / SH_SIZE) * 350.0 - 175.0;
      for (let ix = 0; ix < SH_SIZE; ix++) {
        const wx = ((ix + 0.5) / SH_SIZE) * 350.0 - 175.0;
        const h0 = getTerrainHeight(wx, wz);

        // 4-step terrain horizon check toward sun direction -> real soft hillside cast shadows
        let hillOcc = 0.0;
        for (let st = 1; st <= 4; st++) {
          const dist = st * 7.5;
          const hs = getTerrainHeight(wx + sunDirX * dist, wz + sunDirZ * dist);
          const diff = (hs - h0) - dist * sunSlopeTan * 0.55;
          if (diff > 0.0) hillOcc = Math.max(hillOcc, Math.min(1.0, diff * 0.35));
        }

        // Fixed, scenic monsoon cloud-canopy shadow composition (baked once into the world)
        const c1 = Math.sin(wx * 0.031 + Math.sin(wz * 0.023 + 0.7) * 1.45) * 0.5 + 0.5;
        const c2 = Math.sin(wz * 0.038 - wx * 0.021 + 2.1) * 0.5 + 0.5;
        const c3 = Math.sin((wx * 0.015 + wz * 0.018) - 1.2) * 0.5 + 0.5;
        const cloudPool = Math.min(1.0, Math.max(0.0, (c1 * 0.45 + c2 * 0.35 + c3 * 0.20 - 0.20) / 0.65));

        const finalLight = Math.min(1.0, Math.max(0.0, (0.28 + 0.72 * cloudPool) * (1.0 - hillOcc * 0.55)));
        const idx = iz * SH_SIZE + ix;
        shLightField[idx] = finalLight;

        const p4 = idx * 4;
        shData[p4]     = Math.round(finalLight * 255);
        shData[p4 + 1] = Math.round(aoField[idx] * 255);
        shData[p4 + 2] = 255;
        shData[p4 + 3] = 255;
      }
    }

    // 3) Bake the Ancient Tree's real silhouette shadow (trunk + limbs + dappled canopy + root AO)
    // directly into the unified world lightmap — exact 1:1 port of bakeTreeShadowIntoLightmap()
    (function bakeTreeShadowIntoLightmap() {
      const tX = 34, tZ = -64;
      const dX = -sunDirX;
      const dZ = -sunDirZ;
      const slant = 0.72; // soft overcast shadow stretch matching the hillside

      const cSz = 256;
      const span = 46.0;
      const cv = document.createElement("canvas");
      cv.width = cSz; cv.height = cSz;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cSz, cSz);

      function toPx(wx, wy, wz) {
        return [
          cSz * 0.5 + ((wx + dX * wy * slant) / span) * cSz,
          cSz * 0.5 + ((wz + dZ * wy * slant) / span) * cSz,
        ];
      }

      ctx.save();
      ctx.filter = "blur(12px)";
      ctx.lineCap = "round";
      // Soft diffuse overcast trunk shadow (subtle sky-lit shade, never harsh or dark)
      ctx.strokeStyle = "rgba(185, 185, 185, 0.55)";
      ctx.lineWidth = 15;
      const tr0 = toPx(0, 0, 0), tr1 = toPx(3.6, 15.0, 1.25);
      ctx.beginPath(); ctx.moveTo(tr0[0], tr0[1]); ctx.lineTo(tr1[0], tr1[1]); ctx.stroke();

      // Soft diffuse main limb shadow paths matching buildNaturalWindsweptTree()
      const limbPaths = [
        [[0.85, 7.0, 0.28], [-1.4, 9.5, -0.4], [-4.0, 11.4, -1.05], [-6.2, 12.6, -1.35]],
        [[1.45, 9.0, 0.50], [4.2, 10.6, 1.48], [7.1, 11.8, 2.40], [9.8, 12.6, 3.20]],
        [[1.85, 10.6, 0.66], [2.3, 12.6, -2.0], [3.4, 14.4, -3.8]],
        [[2.05, 11.2, 0.72], [3.7, 13.0, 3.2], [5.4, 14.4, 4.9]],
      ];
      ctx.strokeStyle = "rgba(195, 195, 195, 0.45)";
      ctx.lineWidth = 7.5;
      for (let i = 0; i < limbPaths.length; i++) {
        const lp = limbPaths[i];
        const p0 = toPx(lp[0][0], lp[0][1], lp[0][2]);
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]);
        for (let k = 1; k < lp.length; k++) {
          const pk = toPx(lp[k][0], lp[k][1], lp[k][2]);
          ctx.lineTo(pk[0], pk[1]);
        }
        ctx.stroke();
      }

      // Faint airy overcast canopy shade across the 13 crown centers
      const cCenters = [
        [-6.0, 12.9, -1.3, 5.4], [-4.9, 14.5, 1.9, 4.8], [-6.5, 14.4, -3.2, 4.2],
        [9.5, 12.9, 3.1, 5.9], [8.0, 15.0, -0.4, 5.0], [9.6, 14.2, 4.8, 4.6],
        [3.3, 14.6, -3.6, 5.2], [0.4, 15.9, -3.9, 4.4], [5.2, 14.6, 4.6, 5.0],
        [6.6, 17.3, 2.2, 6.1], [0.2, 17.5, -0.2, 5.6], [4.2, 16.9, 1.4, 6.8],
        [3.2, 14.5, 0.9, 5.4],
      ];
      for (let i = 0; i < cCenters.length; i++) {
        const cc = cCenters[i];
        const cp = toPx(cc[0], cc[1], cc[2]);
        const rad = (cc[3] / span) * cSz * 0.74;
        const g = ctx.createRadialGradient(cp[0], cp[1], rad * 0.10, cp[0], cp[1], rad);
        g.addColorStop(0.0, "rgba(170, 170, 170, 0.30)");
        g.addColorStop(0.65, "rgba(215, 215, 215, 0.14)");
        g.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cp[0], cp[1], rad, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // Gentle ambient-occlusion root contact shade (softly anchors trunk into grass without black blotch)
      const bg = ctx.createRadialGradient(cSz * 0.5, cSz * 0.5, 4, cSz * 0.5, cSz * 0.5, 32);
      bg.addColorStop(0.0, "rgba(130, 130, 130, 0.52)");
      bg.addColorStop(0.50, "rgba(188, 188, 188, 0.24)");
      bg.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(cSz * 0.5, cSz * 0.5, 32, 0, Math.PI * 2); ctx.fill();

      const imgD = ctx.getImageData(0, 0, cSz, cSz).data;
      const halfSpan = span * 0.5;
      const minIx = Math.max(0, Math.floor(((tX - halfSpan + 175.0) / 350.0) * SH_SIZE));
      const maxIx = Math.min(SH_SIZE - 1, Math.ceil(((tX + halfSpan + 175.0) / 350.0) * SH_SIZE));
      const minIz = Math.max(0, Math.floor(((tZ - halfSpan + 175.0) / 350.0) * SH_SIZE));
      const maxIz = Math.min(SH_SIZE - 1, Math.ceil(((tZ + halfSpan + 175.0) / 350.0) * SH_SIZE));

      for (let iz = minIz; iz <= maxIz; iz++) {
        const wz = ((iz + 0.5) / SH_SIZE) * 350.0 - 175.0;
        const cz = Math.floor(((wz - (tZ - halfSpan)) / span) * cSz);
        if (cz < 0 || cz >= cSz) continue;
        for (let ix = minIx; ix <= maxIx; ix++) {
          const wx = ((ix + 0.5) / SH_SIZE) * 350.0 - 175.0;
          const cx = Math.floor(((wx - (tX - halfSpan)) / span) * cSz);
          if (cx < 0 || cx >= cSz) continue;
          const mult = imgD[(cz * cSz + cx) * 4] / 255.0;
          const idx = iz * SH_SIZE + ix;
          const newLight = Math.max(0.0, shLightField[idx] * (0.62 + 0.38 * mult));
          shLightField[idx] = newLight;
          shData[idx * 4] = Math.round(newLight * 255);
        }
      }
    })();

    const texture = device.createTexture({
      label: "BakedSceneShadow512",
      size: [SH_SIZE, SH_SIZE, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture },
      shData,
      { bytesPerRow: SH_SIZE * 4, rowsPerImage: SH_SIZE },
      [SH_SIZE, SH_SIZE, 1]
    );

    // Exact 1:1 O(1) lookup matching sampleBakedSceneShadow(wx, wz)
    function sampleShadow(wx, wz) {
      const u = Math.max(0, Math.min(SH_SIZE - 1.001, ((wx + 175.0) / 350.0) * SH_SIZE));
      const v = Math.max(0, Math.min(SH_SIZE - 1.001, ((wz + 175.0) / 350.0) * SH_SIZE));
      const x0 = Math.floor(u), z0 = Math.floor(v);
      const fx = u - x0, fz = v - z0;
      const x1 = Math.min(SH_SIZE - 1, x0 + 1), z1 = Math.min(SH_SIZE - 1, z0 + 1);
      const a = shLightField[z0 * SH_SIZE + x0];
      const b = shLightField[z0 * SH_SIZE + x1];
      const c = shLightField[z1 * SH_SIZE + x0];
      const d = shLightField[z1 * SH_SIZE + x1];
      return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
    }

    return { texture, sampleShadow, size: SH_SIZE };
  }


