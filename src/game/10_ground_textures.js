  // ================= game/10_ground_textures.js =================
  // 1:1 CPU procedural ground textures (Desktop 1024x1024 / Mobile 512x512, matching _buildDetailedDirt1024 & _buildDetailedGrass1024)
  function buildGroundProceduralTextures(device) {
    const size = IS_MOBILE ? 512 : 1024;
    const sc = size / 1024;

    function drawWrapped(fn, x, y, pad) {
      const xs = [x], ys = [y];
      if (x < pad) xs.push(x + size);
      if (x > size - pad) xs.push(x - size);
      if (y < pad) ys.push(y + size);
      if (y > size - pad) ys.push(y - size);
      for (let i = 0; i < xs.length; i++) {
        for (let j = 0; j < ys.length; j++) fn(xs[i], ys[j]);
      }
    }

    // 1) Seamless 512x512 Detailed Pebbled Dirt Albedo + Heightmap Normal (user-requested 512x512 dirt texture)
    const dirtCanvases = (() => {
      const size = (window.__TORAM_RES__ && window.__TORAM_RES__.dirt) ? window.__TORAM_RES__.dirt : 512;
      const sc = size / 1024;
      const drawWrapped = (fn, x, y, pad) => {
        const xs = [x], ys = [y];
        if (x < pad) xs.push(x + size);
        if (x > size - pad) xs.push(x - size);
        if (y < pad) ys.push(y + size);
        if (y > size - pad) ys.push(y - size);
        for (let i = 0; i < xs.length; i++) {
          for (let j = 0; j < ys.length; j++) fn(xs[i], ys[j]);
        }
      };
      const rng = createRng(0x9b44d1);
      const c = document.createElement("canvas");
      c.width = size; c.height = size;
      const ctx = c.getContext("2d", { willReadFrequently: true });

      const h = document.createElement("canvas");
      h.width = size; h.height = size;
      const hCtx = h.getContext("2d", { willReadFrequently: true });

      // Exact warm packed soil base
      ctx.fillStyle = "#73614a";
      ctx.fillRect(0, 0, size, size);
      hCtx.fillStyle = "#808080";
      hCtx.fillRect(0, 0, size, size);

      // Exact soft earth mottling patches
      const patchCols = ["#5c4c39", "#6b5a44", "#826e54", "#8d785d", "#544636"];
      const patchCount = 140;
      for (let i = 0; i < patchCount; i++) {
        const x = rng() * size, y = rng() * size;
        const r = (28 + rng() * 88) * sc;
        const col = patchCols[(rng() * patchCols.length) | 0];
        const hVal = 90 + ((rng() * 75) | 0);
        drawWrapped((px, py) => {
          const g = ctx.createRadialGradient(px, py, 0, px, py, r);
          g.addColorStop(0, col + "66");
          g.addColorStop(1, col + "00");
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
          const hg = hCtx.createRadialGradient(px, py, 0, px, py, r);
          hg.addColorStop(0, `rgba(${hVal},${hVal},${hVal},0.32)`);
          hg.addColorStop(1, "rgba(128,128,128,0)");
          hCtx.fillStyle = hg;
          hCtx.beginPath(); hCtx.arc(px, py, r, 0, Math.PI * 2); hCtx.fill();
        }, x, y, r + 4 * sc);
      }

      // Fine sand & grit grain (area-scaled on mobile)
      const gritCount = 7000;
      const gritSizeScale = 0.65;
      for (let i = 0; i < gritCount; i++) {
        const x = rng() * size, y = rng() * size;
        const s = (1.0 + rng() * 2.1) * gritSizeScale;
        const dark = rng() < 0.52;
        ctx.fillStyle = dark ? "rgba(54,42,30,0.42)" : "rgba(168,148,120,0.36)";
        ctx.fillRect(x, y, s, s);
        const hv = dark ? 92 : 168;
        hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
        hCtx.fillRect(x, y, s, s);
      }

      // Multi-tone rounded pebbles with dark AO crevice rings + heightmap
      const pebCols = ["#8b8376", "#a1988a", "#70685d", "#b0a797", "#61584c"];
      const pebCount = 750;
      const bigCutoff = 75;
      for (let i = 0; i < pebCount; i++) {
        const x = rng() * size, y = rng() * size;
        const isBig = i < bigCutoff;
        const rx = (isBig ? (8.5 + rng() * 11.0) : (2.2 + rng() * 6.4)) * sc;
        const ry = rx * (0.62 + rng() * 0.35);
        const rot = rng() * Math.PI;
        const col = pebCols[(rng() * pebCols.length) | 0];
        drawWrapped((px, py) => {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(rot);
          ctx.fillStyle = "rgba(42,33,24,0.55)";
          ctx.beginPath(); ctx.ellipse(0.6 * sc, 0.9 * sc, rx + 1.3 * sc, ry + 1.3 * sc, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(235,226,205,0.28)";
          ctx.beginPath(); ctx.ellipse(-rx * 0.2, -ry * 0.22, rx * 0.45, ry * 0.35, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();

          hCtx.save();
          hCtx.translate(px, py);
          hCtx.rotate(rot);
          hCtx.fillStyle = "#383838";
          hCtx.beginPath(); hCtx.ellipse(0, 0, rx + 1.2 * sc, ry + 1.2 * sc, 0, 0, Math.PI * 2); hCtx.fill();
          hCtx.fillStyle = "#e8e8e8";
          hCtx.beginPath(); hCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); hCtx.fill();
          hCtx.restore();
        }, x, y, rx + 4 * sc);
      }

      // Generate normal map canvas from heightmap (exact strength 1.35)
      const nCanvas = document.createElement("canvas");
      nCanvas.width = size; nCanvas.height = size;
      const nCtx = nCanvas.getContext("2d", { willReadFrequently: true });
      const srcImg = hCtx.getImageData(0, 0, size, size).data;
      const dstImg = nCtx.createImageData(size, size);
      const dst = dstImg.data;
      const str = 1.35 / 255.0;
      const at = (ix, iy) => srcImg[(((iy + size) % size) * size + ((ix + size) % size)) * 4];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = (at(x + 1, y) - at(x - 1, y)) * str;
          const dy = (at(x, y + 1) - at(x, y - 1)) * str;
          const len = Math.hypot(-dx, -dy, 1.0) || 1.0;
          const idx = (y * size + x) * 4;
          dst[idx]     = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
          dst[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
          dst[idx + 2] = Math.round(((1.0 / len) * 0.5 + 0.5) * 255);
          dst[idx + 3] = 255;
        }
      }
      nCtx.putImageData(dstImg, 0, 0);
      return { albedo: c, normal: nCanvas };
    })();

    // 2) Seamless 1024x1024 Crisp Grass Turf (18,000 layered curved blades + clover specks) + 3x3 Sobel Normal (exact 1:1 _buildDetailedGrass1024)
    const grassCanvases = (() => {
      const size = (window.__TORAM_RES__ && window.__TORAM_RES__.grass) ? window.__TORAM_RES__.grass : (IS_MOBILE ? 512 : 1024);
      const sc = size / 1024;
      const drawWrapped = (fn, x, y, pad) => {
        const xs = [x], ys = [y];
        if (x < pad) xs.push(x + size);
        if (x > size - pad) xs.push(x - size);
        if (y < pad) ys.push(y + size);
        if (y > size - pad) ys.push(y - size);
        for (let i = 0; i < xs.length; i++) {
          for (let j = 0; j < ys.length; j++) fn(xs[i], ys[j]);
        }
      };
      const rng = createRng(0x51a7f3);
      const c = document.createElement("canvas");
      c.width = size; c.height = size;
      const ctx = c.getContext("2d", { willReadFrequently: true });

      ctx.fillStyle = "#3b6127";
      ctx.fillRect(0, 0, size, size);
      const patchCols = ["#335622", "#446e2b", "#4d7a32", "#2f5020", "#547f36"];
      const gPatchCount = IS_MOBILE ? 100 : 160;
      for (let i = 0; i < gPatchCount; i++) {
        const x = rng() * size, y = rng() * size, r = (45 + rng() * 115) * sc;
        const col = patchCols[(rng() * patchCols.length) | 0];
        drawWrapped((px, py) => {
          const g = ctx.createRadialGradient(px, py, 0, px, py, r);
          g.addColorStop(0, col + "55"); g.addColorStop(1, col + "00");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
        }, x, y, r + 4 * sc);
      }

      const bladePalettes = [
        ["#213b16", "#2a4a1b", "#31541f"],
        ["#365c23", "#426e2a", "#4d7d30"],
        ["#528232", "#64963b", "#76a645"],
        ["#7fa94b", "#91b856"],
      ];
      ctx.lineCap = "round";
      const bladeScale = IS_MOBILE ? 0.5 : 1.0;
      for (let layer = 0; layer < 4; layer++) {
        const baseCount = layer === 0 ? 4500 : layer === 1 ? 6000 : layer === 2 ? 5000 : 2500;
        const count = Math.round(baseCount * bladeScale);
        const pal = bladePalettes[layer];
        for (let i = 0; i < count; i++) {
          const x = rng() * size, y = rng() * size;
          const len = (10 + rng() * (layer === 3 ? 16 : 22)) * sc;
          const ang = -Math.PI * 0.5 + (rng() - 0.5) * 2.6;
          const bend = (rng() - 0.5) * 8 * sc;
          const lw = Math.max(1.0, (1.4 + rng() * (layer < 2 ? 2.4 : 1.6)) * sc);
          const dx = Math.cos(ang) * len, dy = Math.sin(ang) * len;
          ctx.strokeStyle = pal[(rng() * pal.length) | 0];
          ctx.lineWidth = lw;
          drawWrapped((px, py) => {
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.quadraticCurveTo(px + dx * 0.5 + bend, py + dy * 0.5, px + dx, py + dy);
            ctx.stroke();
          }, x, y, len + 10 * sc);
        }
      }

      // Exact 1:1 clover & tiny meadow specks from _buildDetailedGrass1024
      const speckCount = IS_MOBILE ? 220 : 420;
      for (let i = 0; i < speckCount; i++) {
        const x = rng() * size, y = rng() * size;
        const isFlower = rng() < 0.16;
        const r = Math.max(1.0, (isFlower ? 1.6 + rng() * 1.4 : 1.5 + rng() * 2.0) * sc);
        ctx.fillStyle = isFlower ? (rng() < 0.5 ? "#f5f1d4" : "#ffe89e") : "#6ea043";
        drawWrapped((px, py) => {
          ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
        }, x, y, 6 * sc);
      }

      const imgD = ctx.getImageData(0, 0, size, size).data;
      const hMap = new Float32Array(size * size);
      for (let i = 0; i < size * size; i++) {
        const p4 = i * 4;
        hMap[i] = (imgD[p4] * 0.28 + imgD[p4 + 1] * 0.59 + imgD[p4 + 2] * 0.13) / 255.0;
      }
      const nc = document.createElement("canvas");
      nc.width = size; nc.height = size;
      const nctx = nc.getContext("2d", { willReadFrequently: true });
      const nImg = nctx.createImageData(size, size);
      const nd = nImg.data;
      const gStrength = 1.85;
      for (let y = 0; y < size; y++) {
        const ym = (y - 1 + size) % size;
        const yp = (y + 1) % size;
        for (let x = 0; x < size; x++) {
          const xm = (x - 1 + size) % size;
          const xp = (x + 1) % size;
          const tl = hMap[ym * size + xm], tc = hMap[ym * size + x], tr = hMap[ym * size + xp];
          const ml = hMap[y * size + xm],                            mr = hMap[y * size + xp];
          const bl = hMap[yp * size + xm], bc = hMap[yp * size + x], br = hMap[yp * size + xp];
          const dx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
          const dy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);
          const nx = -dx * gStrength, ny = -dy * gStrength, nz = 1.0;
          const invL = 1.0 / Math.hypot(nx, ny, nz);
          const o4 = (y * size + x) * 4;
          nd[o4]     = Math.round((nx * invL * 0.5 + 0.5) * 255);
          nd[o4 + 1] = Math.round((ny * invL * 0.5 + 0.5) * 255);
          nd[o4 + 2] = Math.round((nz * invL * 0.5 + 0.5) * 255);
          nd[o4 + 3] = 255;
        }
      }
      nctx.putImageData(nImg, 0, 0);
      return { albedo: c, normal: nc };
    })();

    // Neutral 1x1 placeholder scene shadow texture (replaced by bakeSceneShadowMap)
    const sceneShadowTex = device.createTexture({
      label: "SceneShadowPlaceholder",
      size: [1, 1, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture: sceneShadowTex },
      new Uint8Array([217, 255, 255, 255]),
      { bytesPerRow: 4 },
      [1, 1, 1]
    );

    // IMPORTANT: Use "rgba8unorm" (raw sRGB bytes, matching Three.js ShaderMaterial sampling without double-gamma decode)
    return {
      dirtAlbedo:  createMipmappedTextureFromCanvas(device, dirtCanvases.albedo,  "rgba8unorm", "DirtAlbedo512"),
      dirtNormal:  createMipmappedTextureFromCanvas(device, dirtCanvases.normal,  "rgba8unorm", "DirtNormal512"),
      grassAlbedo: createMipmappedTextureFromCanvas(device, grassCanvases.albedo, "rgba8unorm", `GrassAlbedo${size}`),
      grassNormal: createMipmappedTextureFromCanvas(device, grassCanvases.normal, "rgba8unorm", `GrassNormal${size}`),
      sceneShadow: sceneShadowTex,
    };
  }


