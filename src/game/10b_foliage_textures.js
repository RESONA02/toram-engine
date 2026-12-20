  // ================= game/10b_foliage_textures.js =================
  // ================= GAME STEP 2: 6-FRAME PROCEDURAL FAR TUFT CARD TEXTURE =================
  function buildFarTuftCardTexture(device) {
    const sz = 256;
    const FRAMES = 6;
    const cv = document.createElement("canvas");
    cv.width = sz * FRAMES; // 1536
    cv.height = sz;         // 256
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.clearRect(0, 0, cv.width, cv.height);

    // Exact 1:1 13 blades verbatim from toram_morning_hq_grass.html
    const blades = [
      { bx: 0.40, lean: -0.31, h: 0.56, w: 0.048, r0: 150, r1: 215, seed: 42  },
      { bx: 0.60, lean:  0.31, h: 0.54, w: 0.048, r0: 152, r1: 218, seed: 184 },
      { bx: 0.45, lean: -0.24, h: 0.78, w: 0.050, r0: 162, r1: 230, seed: 96  },
      { bx: 0.55, lean:  0.25, h: 0.76, w: 0.050, r0: 164, r1: 232, seed: 214 },
      { bx: 0.37, lean: -0.22, h: 0.44, w: 0.044, r0: 148, r1: 212, seed: 130 },
      { bx: 0.63, lean:  0.22, h: 0.43, w: 0.044, r0: 148, r1: 212, seed: 68  },
      { bx: 0.47, lean: -0.15, h: 0.90, w: 0.052, r0: 170, r1: 242, seed: 152 },
      { bx: 0.53, lean:  0.15, h: 0.88, w: 0.052, r0: 172, r1: 244, seed: 238 },
      { bx: 0.48, lean: -0.08, h: 0.95, w: 0.048, r0: 178, r1: 252, seed: 118 },
      { bx: 0.52, lean:  0.08, h: 0.92, w: 0.048, r0: 176, r1: 250, seed: 82  },
      { bx: 0.50, lean: -0.01, h: 0.84, w: 0.054, r0: 184, r1: 255, seed: 164 },
      { bx: 0.43, lean: -0.10, h: 0.62, w: 0.046, r0: 168, r1: 236, seed: 204 },
      { bx: 0.57, lean:  0.11, h: 0.60, w: 0.046, r0: 168, r1: 236, seed: 58  },
    ];

    for (let f = 0; f < FRAMES; f++) {
      const offX = f * sz;
      const phase = (f / FRAMES) * TAU;
      ctx.save();
      ctx.beginPath();
      ctx.rect(offX, 0, sz, sz);
      ctx.clip();

      for (let i = 0; i < blades.length; i++) {
        const b = blades[i];
        const sway = Math.sin(phase + b.seed * 0.025) * (0.045 + b.h * 0.045);
        const curLean = b.lean + sway;
        const x0 = offX + b.bx * sz;
        const y0 = sz;
        const tipX = offX + (b.bx + curLean) * sz;
        const tipY = (1.0 - b.h + Math.abs(sway) * 0.16) * sz;
        const ctrlX = offX + (b.bx + curLean * 0.34 - sway * 0.25) * sz;
        const ctrlY = (1.0 - b.h * 0.54) * sz;
        const hw = b.w * sz * 0.5;

        const grad = ctx.createLinearGradient(x0, y0, tipX, tipY);
        grad.addColorStop(0.0, `rgb(${b.r0},${b.seed},128)`);
        grad.addColorStop(1.0, `rgb(${b.r1},${b.seed},128)`);
        ctx.fillStyle = grad;

        ctx.beginPath();
        ctx.moveTo(x0 - hw, y0);
        ctx.quadraticCurveTo(ctrlX - hw * 0.36, ctrlY, tipX, tipY);
        ctx.quadraticCurveTo(ctrlX + hw * 0.36, ctrlY, x0 + hw, y0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    return createMipmappedTextureFromCanvas(device, cv, "rgba8unorm", "FarTuftCardTex6Frame");
  }


