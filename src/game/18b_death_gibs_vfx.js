  // ================= game/18b_death_gibs_vfx.js =================
  // ================= GAME STEP 8C: PORTED REFERENCE MONSTER DEATH DISMEMBERMENT, BONE SHARDS, CRIMSON SPRAY & GROUND SPLATTER =================
  // Faithful WebGPU instanced port of reference src/vfx/gore-vfx.js (zero per-particle draw calls, dark anime ink outlines)
  function createDeathGibsSystem(engine) {
    const { device, format, globalBGL } = engine.gpu;

    const MAX_GIBS = 640;
    const MAX_DECALS = 48;
    const GIB_FLOATS = 16;   // 64 bytes: posScale(4) + rotAndSh(4) + sizeXYZ(4) + colorAlpha(4)
    const DECAL_FLOATS = 12; // 48 bytes: posScale(4) + yawSeed(4) + colorAlpha(4)

    // Faceted unit cube (24 vertices, 36 indices) with flat face normals for cel-shaded chunks, limbs, bones & drops
    const cubeVerts = new Float32Array([
      // +Z front
      -0.5, -0.5,  0.5,  0,  0,  1,   0.5, -0.5,  0.5,  0,  0,  1,   0.5,  0.5,  0.5,  0,  0,  1,  -0.5,  0.5,  0.5,  0,  0,  1,
      // -Z back
       0.5, -0.5, -0.5,  0,  0, -1,  -0.5, -0.5, -0.5,  0,  0, -1,  -0.5,  0.5, -0.5,  0,  0, -1,   0.5,  0.5, -0.5,  0,  0, -1,
      // +X right
       0.5, -0.5,  0.5,  1,  0,  0,   0.5, -0.5, -0.5,  1,  0,  0,   0.5,  0.5, -0.5,  1,  0,  0,   0.5,  0.5,  0.5,  1,  0,  0,
      // -X left
      -0.5, -0.5, -0.5, -1,  0,  0,  -0.5, -0.5,  0.5, -1,  0,  0,  -0.5,  0.5,  0.5, -1,  0,  0,  -0.5,  0.5, -0.5, -1,  0,  0,
      // +Y top
      -0.5,  0.5,  0.5,  0,  1,  0,   0.5,  0.5,  0.5,  0,  1,  0,   0.5,  0.5, -0.5,  0,  1,  0,  -0.5,  0.5, -0.5,  0,  1,  0,
      // -Y bottom
      -0.5, -0.5, -0.5,  0, -1,  0,   0.5, -0.5, -0.5,  0, -1,  0,   0.5, -0.5,  0.5,  0, -1,  0,  -0.5, -0.5,  0.5,  0, -1,  0,
    ]);
    const cubeIndices = new Uint16Array([
      0, 1, 2, 0, 2, 3,   4, 5, 6, 4, 6, 7,   8, 9, 10, 8, 10, 11,
      12, 13, 14, 12, 14, 15,  16, 17, 18, 16, 18, 19,  20, 21, 22, 20, 22, 23,
    ]);

    const cubeVBO = device.createBuffer({
      label: "DeathGibsCubeVBO",
      size: cubeVerts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(cubeVBO, 0, cubeVerts);

    const cubeIBO = device.createBuffer({
      label: "DeathGibsCubeIBO",
      size: cubeIndices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(cubeIBO, 0, cubeIndices);

    const gibInstData = new Float32Array(MAX_GIBS * GIB_FLOATS);
    const gibInstVBO = device.createBuffer({
      label: "DeathGibsInstVBO",
      size: gibInstData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    // Ground splatter quad (XZ in [-0.5..0.5])
    const decalVerts = new Float32Array([
      -0.5, -0.5,   0.5, -0.5,   0.5,  0.5,
      -0.5, -0.5,   0.5,  0.5,  -0.5,  0.5,
    ]);
    const decalVBO = device.createBuffer({
      label: "DeathDecalQuadVBO",
      size: decalVerts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(decalVBO, 0, decalVerts);

    const decalInstData = new Float32Array(MAX_DECALS * DECAL_FLOATS);
    const decalInstVBO = device.createBuffer({
      label: "DeathDecalInstVBO",
      size: decalInstData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    const pipeLayout = device.createPipelineLayout({
      label: "DeathGibsPipeLayout",
      bindGroupLayouts: [globalBGL],
    });

    let gibPipe = null;
    let gibOutlinePipe = null;
    let decalPipe = null;

    if (WGSL.deathGibs) {
      const mod = device.createShaderModule({
        label: "DeathGibsWGSL",
        code: WGSL.deathGibs,
      });

      const gibBuffers = [
        {
          arrayStride: 24,
          stepMode: "vertex",
          attributes: [
            { shaderLocation: 0, offset: 0,  format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x3" },
          ],
        },
        {
          arrayStride: 64,
          stepMode: "instance",
          attributes: [
            { shaderLocation: 2, offset: 0,  format: "float32x4" },
            { shaderLocation: 3, offset: 16, format: "float32x4" },
            { shaderLocation: 4, offset: 32, format: "float32x4" },
            { shaderLocation: 5, offset: 48, format: "float32x4" },
          ],
        },
      ];

      gibPipe = device.createRenderPipeline({
        label: "DeathGibsFillPipeline",
        layout: pipeLayout,
        vertex: { module: mod, entryPoint: "vsGib", buffers: gibBuffers },
        fragment: {
          module: mod,
          entryPoint: "fsGib",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "back" },
        multisample: { count: engine.gpu.sampleCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
      });

      gibOutlinePipe = device.createRenderPipeline({
        label: "DeathGibsOutlinePipeline",
        layout: pipeLayout,
        vertex: { module: mod, entryPoint: "vsGibOutline", buffers: gibBuffers },
        fragment: {
          module: mod,
          entryPoint: "fsGibOutline",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "front" },
        multisample: { count: engine.gpu.sampleCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
      });

      decalPipe = device.createRenderPipeline({
        label: "DeathDecalPipeline",
        layout: pipeLayout,
        vertex: {
          module: mod,
          entryPoint: "vsDecal",
          buffers: [
            {
              arrayStride: 8,
              stepMode: "vertex",
              attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }],
            },
            {
              arrayStride: 48,
              stepMode: "instance",
              attributes: [
                { shaderLocation: 1, offset: 0,  format: "float32x4" },
                { shaderLocation: 2, offset: 16, format: "float32x4" },
                { shaderLocation: 3, offset: 32, format: "float32x4" },
              ],
            },
          ],
        },
        fragment: {
          module: mod,
          entryPoint: "fsDecal",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        multisample: { count: engine.gpu.sampleCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
      });
    }

    // Zero-GC preallocated pools
    const gibPool = new Array(MAX_GIBS);
    for (let i = 0; i < MAX_GIBS; i++) {
      gibPool[i] = {
        active: false,
        kind: 0, // 0=body chunk (torso/head/limb), 1=bone shard, 2=crimson drop
        age: 0,
        maxLife: 2.8,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        rvx: 0, rvy: 0, rvz: 0,
        sx: 0.2, sy: 0.2, sz: 0.2,
        scale: 1,
        outlineMul: 1,
        r: 1, g: 1, b: 1,
        alpha: 1,
        floorY: 0,
        restY: 0.08,
        gravity: 18.0,
        bounce: 0.38,
        dragBase: 0.08,
        slideTime: 0,
        slideVx: 0, slideVy: 0, slideVz: 0,
        airDrag: 0, landedSplash: false, baseDropR: 0.05,
      };
    }
    let gibCursor = 0;

    const decalPool = new Array(MAX_DECALS);
    for (let i = 0; i < MAX_DECALS; i++) {
      decalPool[i] = {
        active: false,
        age: 0,
        maxLife: 6.5,
        x: 0, y: 0, z: 0,
        yaw: 0,
        seed: 0,
        stretchZ: 0.88,
        maxRadius: 1.2,
        r: 0.36, g: 0.035, b: 0.086,
        baseAlpha: 0.68,
      };
    }
    let decalCursor = 0;

    function allocGib() {
      for (let n = 0; n < MAX_GIBS; n++) {
        const idx = (gibCursor + n) % MAX_GIBS;
        if (!gibPool[idx].active) {
          gibCursor = (idx + 1) % MAX_GIBS;
          return gibPool[idx];
        }
      }
      const g = gibPool[gibCursor];
      gibCursor = (gibCursor + 1) % MAX_GIBS;
      return g;
    }

    function allocDecal() {
      for (let n = 0; n < MAX_DECALS; n++) {
        const idx = (decalCursor + n) % MAX_DECALS;
        if (!decalPool[idx].active) {
          decalCursor = (idx + 1) % MAX_DECALS;
          return decalPool[idx];
        }
      }
      const d = decalPool[decalCursor];
      decalCursor = (decalCursor + 1) % MAX_DECALS;
      return d;
    }

    // Monsoon Eclipse harmonized death palettes (obsidian indigo shards + crimson-amber ember accent)
    const COL_BONE_LIGHT   = [0.84, 0.84, 0.94]; // cooled mist-indigo bone highlight
    const COL_BONE_MID     = [0.56, 0.54, 0.72]; // slate-indigo bone
    const COL_BONE_DARK    = [0.24, 0.19, 0.36]; // obsidian indigo shard
    const COL_OBSIDIAN     = [0.16, 0.12, 0.26]; // deep obsidian indigo shard
    const COL_DROP_HI      = [0.92, 0.22, 0.28]; // crimson-eclipse droplet
    const COL_DROP_DARK    = [0.46, 0.06, 0.18]; // deep plum-crimson shadow
    const COL_EMBER_AMBER  = [0.98, 0.68, 0.16]; // amber ember accent
    const COL_ZOMBIE_SKIN  = [0.34, 0.38, 0.42];
    const COL_ZOMBIE_TUNIC = [0.18, 0.16, 0.28];
    const COL_ZOMBIE_FLESH = [0.46, 0.09, 0.18];
    const COL_BOSS_ARMOR   = [0.14, 0.10, 0.24];
    const COL_BOSS_TRIM    = [0.64, 0.16, 0.26];
    const COL_DECAL_BLOOD  = [0.28, 0.035, 0.11]; // deep crimson-plum eclipse splatter
    const COL_DECAL_BONE   = [0.12, 0.09, 0.20];  // obsidian indigo scorch/shard mark

    function spawnGroundDecal(x, floorY, z, isBone, sc) {
      const d = allocDecal();
      d.active = true;
      d.age = 0;
      d.maxLife = 6.5;
      d.x = x;
      d.y = floorY + 0.028;
      d.z = z;
      d.yaw = Math.random() * Math.PI * 2;
      d.seed = Math.random();
      d.stretchZ = 0.82 + Math.random() * 0.22;
      d.maxRadius = ((isBone ? 1.25 : 1.15) + Math.random() * 0.45) * sc;
      const col = isBone ? COL_DECAL_BONE : COL_DECAL_BLOOD;
      d.r = col[0]; d.g = col[1]; d.b = col[2];
      d.baseAlpha = isBone ? 0.52 : 0.68;
    }

    function spawnCrimsonSpray(x, y, z, floorY, dirX, dirZ, count) {
      // Normalize arterial jet direction
      const dLen = Math.hypot(dirX, dirZ) || 1.0;
      const jx = dirX / dLen;
      const jz = dirZ / dLen;
      const total = Math.round(count * 1.9);
      for (let i = 0; i < total; i++) {
        const g = allocGib();
        const isJetCore = i < Math.floor(total * 0.55); // Pressurized cohesive liquid jet stream
        const isMist = !isJetCore && (i % 3 === 0);     // Fine airborne blood mist droplets
        const isEmber = (i % 7 === 0);
        const isHi = (i % 4 === 0);
        const col = isEmber ? COL_EMBER_AMBER : (isHi ? COL_DROP_HI : COL_DROP_DARK);

        const spreadAngle = (Math.random() - 0.5) * (isJetCore ? 0.58 : 1.75);
        const ca = Math.cos(spreadAngle);
        const sa = Math.sin(spreadAngle);
        const dx = jx * ca - jz * sa;
        const dz = jx * sa + jz * ca;

        const spd = isJetCore
          ? (3.8 + Math.random() * 4.6)
          : (isMist ? (1.4 + Math.random() * 3.8) : (2.2 + Math.random() * 4.2));
        const upSpd = isJetCore
          ? (2.8 + Math.random() * 3.8)
          : (isMist ? (1.8 + Math.random() * 4.2) : (2.0 + Math.random() * 3.4));
        const dropR = isMist
          ? (0.028 + Math.random() * 0.022)
          : (isJetCore ? (0.048 + Math.random() * 0.046) : (0.036 + Math.random() * 0.032));

        g.active = true;
        g.kind = 2;
        g.age = 0;
        g.maxLife = isMist ? (0.48 + Math.random() * 0.30) : (0.78 + Math.random() * 0.45);
        g.x = x + (Math.random() - 0.5) * 0.14;
        g.y = y + (Math.random() - 0.5) * 0.18;
        g.z = z + (Math.random() - 0.5) * 0.14;
        g.vx = dx * spd;
        g.vy = upSpd;
        g.vz = dz * spd;
        g.rx = 0; g.ry = 0; g.rz = 0;
        g.rvx = 0; g.rvy = 0; g.rvz = 0;
        g.baseDropR = dropR;
        g.sx = dropR;
        g.sy = dropR;
        g.sz = dropR * 2.2;
        g.scale = 1.0;
        g.outlineMul = 0.0; // Zero ink outline on liquid blood
        g.r = col[0]; g.g = col[1]; g.b = col[2];
        g.alpha = isMist ? 0.68 : 0.90;
        g.floorY = floorY;
        g.restY = 0.032;
        g.gravity = isMist ? 9.8 : 16.2; // Mist floats slightly longer in breeze
        g.bounce = 0.0;
        g.dragBase = 0.12;
        g.airDrag = isMist ? 2.6 : 0.72; // Water-like aerodynamic drag
        g.landedSplash = false;
        g.slideTime = 0;
      }
    }

    function spawnBoneShards(x, y, z, floorY, count, sc) {
      for (let i = 0; i < count; i++) {
        const g = allocGib();
        const col = (i % 4 === 0) ? COL_OBSIDIAN : (i % 3 === 0 ? COL_BONE_LIGHT : (i % 3 === 1 ? COL_BONE_MID : COL_BONE_DARK));
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.8 + Math.random() * 4.8;
        g.active = true;
        g.kind = 1;
        g.age = 0;
        g.maxLife = 1.25 + Math.random() * 0.55;
        g.x = x + (Math.random() - 0.5) * 0.24 * sc;
        g.y = y + (Math.random() - 0.5) * 0.28 * sc;
        g.z = z + (Math.random() - 0.5) * 0.24 * sc;
        g.vx = Math.cos(ang) * spd;
        g.vy = 2.8 + Math.random() * 4.8;
        g.vz = Math.sin(ang) * spd;
        g.rx = Math.random() * 6.28;
        g.ry = Math.random() * 6.28;
        g.rz = Math.random() * 6.28;
        g.rvx = (Math.random() - 0.5) * 16;
        g.rvy = (Math.random() - 0.5) * 16;
        g.rvz = (Math.random() - 0.5) * 16;
        g.sx = (0.048 + Math.random() * 0.035) * sc;
        g.sy = (0.034 + Math.random() * 0.025) * sc;
        g.sz = (0.14 + Math.random() * 0.14) * sc;
        g.scale = 1.0;
        g.outlineMul = 0.48;
        g.r = col[0]; g.g = col[1]; g.b = col[2];
        g.alpha = 1.0;
        g.floorY = floorY;
        g.restY = 0.038;
        g.gravity = 17.5;
        g.bounce = 0.36;
        g.dragBase = 0.08;
        g.slideTime = 0;
      }
    }

    function spawnBodyChunk(x, y, z, floorY, sx, sy, sz, col, vx, vy, vz, maxLife, restY, slideTime, svx, svy, svz) {
      const g = allocGib();
      g.active = true;
      g.kind = 0;
      g.age = 0;
      g.maxLife = maxLife;
      g.x = x;
      g.y = y;
      g.z = z;
      g.vx = vx;
      g.vy = vy;
      g.vz = vz;
      g.rx = (Math.random() - 0.5) * 0.4;
      g.ry = Math.random() * Math.PI * 2;
      g.rz = (Math.random() - 0.5) * 0.4;
      g.rvx = (Math.random() - 0.5) * 14 + 5.5;
      g.rvy = (Math.random() - 0.5) * 12;
      g.rvz = (Math.random() - 0.5) * 14 - 5.5;
      g.sx = sx;
      g.sy = sy;
      g.sz = sz;
      g.scale = 1.0;
      g.outlineMul = 0.58;
      g.r = col[0]; g.g = col[1]; g.b = col[2];
      g.alpha = 1.0;
      g.floorY = floorY;
      g.restY = restY;
      g.gravity = 18.0;
      g.bounce = 0.38;
      g.dragBase = 0.06;
      g.slideTime = slideTime || 0;
      g.slideVx = svx || 0;
      g.slideVy = svy || 0;
      g.slideVz = svz || 0;
    }

    // Main entry point called on monster kill from 18_combat_vfx.js
    function spawnMonsterDeath(m, fwdX, fwdZ) {
      if (!m) return;
      const sc = m.sc || 1.0;
      const floorY = m.y || 0;
      const cx = m.x;
      const cz = m.z;
      const cy = floorY + 0.85 * sc;
      const rightX = -fwdZ;
      const rightZ = fwdX;
      const isSkeleton = m.type === 0;
      const isBoss = m.type === 2;

      // Ground blood / bone splatter decal
      spawnGroundDecal(cx, floorY, cz, isSkeleton, sc);

      if (isSkeleton) {
        // Skeleton: skull + ribcage upper half + 3 bone limbs + big burst of bone shards
        spawnBodyChunk(
          cx, cy + 0.12 * sc, cz, floorY,
          0.38 * sc, 0.44 * sc, 0.24 * sc, COL_BONE_LIGHT,
          fwdX * 2.2 - rightX * 3.6, 3.4, fwdZ * 2.2 - rightZ * 3.6,
          2.9, 0.20 * sc, 0.07, -rightX * 1.4 + fwdX * 0.8, -0.42, -rightZ * 1.4 + fwdZ * 0.8
        );
        spawnBodyChunk(
          cx, cy + 0.48 * sc, cz, floorY,
          0.26 * sc, 0.28 * sc, 0.26 * sc, COL_BONE_LIGHT,
          fwdX * 2.0 + rightX * 1.8 + (Math.random() - 0.5) * 1.4, 5.2, fwdZ * 2.0 + rightZ * 1.8 + (Math.random() - 0.5) * 1.4,
          2.8, 0.14 * sc, 0
        );
        for (let i = 0; i < 3; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 2.6 + Math.random() * 2.6;
          spawnBodyChunk(
            cx + (Math.random() - 0.5) * 0.24, cy, cz + (Math.random() - 0.5) * 0.24, floorY,
            0.12 * sc, 0.38 * sc, 0.12 * sc, i === 0 ? COL_BONE_MID : COL_BONE_DARK,
            Math.cos(ang) * spd + fwdX * 1.5, 3.2 + Math.random() * 2.5, Math.sin(ang) * spd + fwdZ * 1.5,
            2.6, 0.10 * sc, 0
          );
        }
        spawnBoneShards(cx, cy, cz, floorY, 16, sc);
        spawnCrimsonSpray(cx, cy, cz, floorY, fwdX * 0.6, fwdZ * 0.6, 6);
      } else if (isBoss) {
        // DeathKnight Boss: heavy armored torso + helm + 4 limb chunks + huge bone & crimson burst
        spawnBodyChunk(
          cx, cy + 0.18 * sc, cz, floorY,
          0.50 * sc, 0.56 * sc, 0.34 * sc, COL_BOSS_ARMOR,
          fwdX * 2.4 - rightX * 4.0, 3.8, fwdZ * 2.4 - rightZ * 4.0,
          3.2, 0.24 * sc, 0.08, -rightX * 1.6 + fwdX * 0.9, -0.45, -rightZ * 1.6 + fwdZ * 0.9
        );
        spawnBodyChunk(
          cx, cy + 0.62 * sc, cz, floorY,
          0.32 * sc, 0.34 * sc, 0.32 * sc, COL_BOSS_TRIM,
          fwdX * 1.8 + rightX * 2.4, 5.8, fwdZ * 1.8 + rightZ * 2.4,
          3.0, 0.17 * sc, 0
        );
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + (Math.random() - 0.5) * 0.8;
          const spd = 2.8 + Math.random() * 3.0;
          spawnBodyChunk(
            cx + (Math.random() - 0.5) * 0.3, cy, cz + (Math.random() - 0.5) * 0.3, floorY,
            0.16 * sc, 0.44 * sc, 0.16 * sc, i % 2 === 0 ? COL_BOSS_ARMOR : COL_BOSS_TRIM,
            Math.cos(ang) * spd + fwdX * 1.8, 3.4 + Math.random() * 2.8, Math.sin(ang) * spd + fwdZ * 1.8,
            2.9, 0.12 * sc, 0
          );
        }
        spawnBoneShards(cx, cy, cz, floorY, 16, sc);
        spawnCrimsonSpray(cx, cy, cz, floorY, -rightX * 0.7 + fwdX * 0.5, -rightZ * 0.7 + fwdZ * 0.5, 16);
      } else {
        // Zombie: bisected upper torso (diagonal slide -> tumble) + severed head + 3 limbs + crimson spray & bone shards
        spawnBodyChunk(
          cx, cy + 0.10 * sc, cz, floorY,
          0.42 * sc, 0.46 * sc, 0.28 * sc, COL_ZOMBIE_TUNIC,
          fwdX * 2.2 - rightX * 3.8, 3.4, fwdZ * 2.2 - rightZ * 3.8,
          3.0, 0.22 * sc, 0.07, -rightX * 1.4 + fwdX * 0.8, -0.45, -rightZ * 1.4 + fwdZ * 0.8
        );
        spawnBodyChunk(
          cx, cy + 0.46 * sc, cz, floorY,
          0.27 * sc, 0.28 * sc, 0.27 * sc, COL_ZOMBIE_SKIN,
          fwdX * 1.8 + rightX * 2.0 + (Math.random() - 0.5) * 1.4, 5.1, fwdZ * 1.8 + rightZ * 2.0 + (Math.random() - 0.5) * 1.4,
          2.8, 0.14 * sc, 0
        );
        for (let i = 0; i < 3; i++) {
          const ang = (i / 3) * Math.PI * 2 + Math.random() * 1.0;
          const spd = 2.4 + Math.random() * 2.8;
          const limbCol = i === 0 ? COL_ZOMBIE_SKIN : (i === 1 ? COL_ZOMBIE_FLESH : COL_ZOMBIE_TUNIC);
          spawnBodyChunk(
            cx + (Math.random() - 0.5) * 0.24, cy, cz + (Math.random() - 0.5) * 0.24, floorY,
            0.14 * sc, 0.36 * sc, 0.14 * sc, limbCol,
            Math.cos(ang) * spd + fwdX * 1.4, 3.0 + Math.random() * 2.4, Math.sin(ang) * spd + fwdZ * 1.4,
            2.7, 0.11 * sc, 0
          );
        }
        spawnBoneShards(cx, cy, cz, floorY, 10, sc);
        spawnCrimsonSpray(cx, cy, cz, floorY, -rightX * 0.8 + fwdX * 0.5, -rightZ * 0.8 + fwdZ * 0.5, 14);
      }
    }

    let activeGibCount = 0;
    let activeDecalCount = 0;

    engine.registerUpdate((ctx) => {
      const dt = Math.min(ctx.dt || 0.016, 0.05);

      let gw = 0;
      for (let i = 0; i < MAX_GIBS; i++) {
        const g = gibPool[i];
        if (!g.active) continue;
        g.age += dt;
        const t = g.age / g.maxLife;
        if (t >= 1.0) {
          g.active = false;
          continue;
        }

        if (g.slideTime > 0 && g.age < g.slideTime) {
          // Iconic anime diagonal Kesa-giri slide along cut plane right before tumbling
          g.x += g.slideVx * dt;
          g.y += g.slideVy * dt;
          g.z += g.slideVz * dt;
          g.rz -= 1.8 * dt;
        } else {
          if (g.kind === 2 && g.airDrag > 0 && !g.landedSplash) {
            const drag = Math.exp(-g.airDrag * dt);
            g.vx *= drag;
            g.vz *= drag;
          }
          g.vy -= g.gravity * dt;
          g.x += g.vx * dt;
          g.y += g.vy * dt;
          g.z += g.vz * dt;

          const minY = g.floorY + g.restY;
          if (g.y <= minY) {
            g.y = minY;
            if (g.kind === 2) {
              if (!g.landedSplash) {
                // Realistic fluid ground impact: squash into a flat spreading wet splash bead!
                g.landedSplash = true;
                g.vy = 0;
                g.vx *= 0.22;
                g.vz *= 0.22;
                g.rx = 0;
                g.ry = Math.random() * Math.PI * 2;
                g.rz = 0;
                g.sx = g.baseDropR * 2.75;
                g.sy = g.baseDropR * 0.22;
                g.sz = g.baseDropR * 2.45;
              } else {
                const dampW = Math.exp(-7.5 * dt);
                g.vx *= dampW;
                g.vz *= dampW;
                g.vy = 0;
                g.sx += g.baseDropR * 0.35 * dt;
                g.sz += g.baseDropR * 0.35 * dt;
              }
            } else {
              g.vy = Math.abs(g.vy) > 1.2 ? -g.vy * g.bounce : 0;
              const damp = Math.pow(g.dragBase, dt);
              g.vx *= damp;
              g.vz *= damp;
              g.rvx *= damp;
              g.rvy *= damp;
              g.rvz *= damp;
            }
          } else if (g.kind === 2) {
            // Velocity-aligned water-streak elongation while airborne!
            const hSpd = Math.hypot(g.vx, g.vz);
            const spd = Math.hypot(hSpd, g.vy);
            g.ry = Math.atan2(g.vx, g.vz);
            g.rx = -Math.atan2(g.vy, hSpd || 0.0001);
            g.rz = 0;
            const stretch = Math.min(4.6, 1.15 + spd * 0.42);
            const pinch = Math.max(0.58, 1.0 / Math.sqrt(stretch));
            g.sx = g.baseDropR * pinch;
            g.sy = g.baseDropR * pinch;
            g.sz = g.baseDropR * stretch;
          } else {
            g.rx += g.rvx * dt;
            g.ry += g.rvy * dt;
            g.rz += g.rvz * dt;
          }
        }

        let scOut = g.scale;
        let alphaOut = g.alpha;
        if (g.kind === 2) {
          alphaOut = g.alpha * (1.0 - t * t);
        } else if (t > 0.72) {
          const u = (t - 0.72) / 0.28;
          g.y -= 0.26 * dt;
          scOut = Math.max(0.01, g.scale * (1.0 - u * u));
          if (g.kind === 1) alphaOut = Math.max(0.0, 1.0 - u);
        }

        const o = gw * GIB_FLOATS;
        gibInstData[o + 0]  = g.x;
        gibInstData[o + 1]  = g.y;
        gibInstData[o + 2]  = g.z;
        gibInstData[o + 3]  = scOut;
        gibInstData[o + 4]  = g.rx;
        gibInstData[o + 5]  = g.ry;
        gibInstData[o + 6]  = g.rz;
        gibInstData[o + 7]  = g.kind === 2 ? 1.0 : 0.0;
        gibInstData[o + 8]  = g.sx;
        gibInstData[o + 9]  = g.sy;
        gibInstData[o + 10] = g.sz;
        gibInstData[o + 11] = g.outlineMul;
        gibInstData[o + 12] = g.r;
        gibInstData[o + 13] = g.g;
        gibInstData[o + 14] = g.b;
        gibInstData[o + 15] = alphaOut;
        gw++;
      }
      activeGibCount = gw;
      if (gw > 0) {
        device.queue.writeBuffer(gibInstVBO, 0, gibInstData, 0, gw * GIB_FLOATS);
      }

      let dw = 0;
      for (let i = 0; i < MAX_DECALS; i++) {
        const d = decalPool[i];
        if (!d.active) continue;
        d.age += dt;
        const t = d.age / d.maxLife;
        if (t >= 1.0) {
          d.active = false;
          continue;
        }
        const grow = Math.min(1.0, t * 14.0);
        const invG = 1.0 - grow;
        const radius = 0.2 + (d.maxRadius - 0.2) * (1.0 - invG * invG * invG);
        let alphaOut = d.baseAlpha;
        if (t > 0.65) {
          alphaOut = d.baseAlpha * Math.max(0.0, 1.0 - (t - 0.65) / 0.35);
        }
        const o = dw * DECAL_FLOATS;
        decalInstData[o + 0]  = d.x;
        decalInstData[o + 1]  = d.y;
        decalInstData[o + 2]  = d.z;
        decalInstData[o + 3]  = radius;
        decalInstData[o + 4]  = d.yaw;
        decalInstData[o + 5]  = d.seed;
        decalInstData[o + 6]  = d.stretchZ;
        decalInstData[o + 7]  = 0.0;
        decalInstData[o + 8]  = d.r;
        decalInstData[o + 9]  = d.g;
        decalInstData[o + 10] = d.b;
        decalInstData[o + 11] = alphaOut;
        dw++;
      }
      activeDecalCount = dw;
      if (dw > 0) {
        device.queue.writeBuffer(decalInstVBO, 0, decalInstData, 0, dw * DECAL_FLOATS);
      }
    });

    engine.registerRenderPass("combat:death_gibs", engine.EARLY_Z_LAYERS.NEAR_OPAQUE_3D_MID, (rPass) => {
      if (activeGibCount > 0 && gibPipe && gibOutlinePipe) {
        rPass.setBindGroup(0, engine.gpu.globalBG);
        rPass.setVertexBuffer(0, cubeVBO);
        rPass.setVertexBuffer(1, gibInstVBO);
        rPass.setIndexBuffer(cubeIBO, "uint16");

        // Dark anime ink silhouette outline pass
        rPass.setPipeline(gibOutlinePipe);
        rPass.drawIndexed(cubeIndices.length, activeGibCount, 0, 0, 0);

        // 3-band cel-shaded body parts, bone shards & crimson drops pass
        rPass.setPipeline(gibPipe);
        rPass.drawIndexed(cubeIndices.length, activeGibCount, 0, 0, 0);
      }
    });

    engine.registerRenderPass("combat:death_decals", engine.EARLY_Z_LAYERS.TRANSPARENT_VFX, (rPass) => {
      if (activeDecalCount > 0 && decalPipe) {
        rPass.setBindGroup(0, engine.gpu.globalBG);
        rPass.setPipeline(decalPipe);
        rPass.setVertexBuffer(0, decalVBO);
        rPass.setVertexBuffer(1, decalInstVBO);
        rPass.draw(6, activeDecalCount, 0, 0);
      }
    });

    return {
      spawnMonsterDeath,
      getActiveGibCount: () => activeGibCount,
      getActiveDecalCount: () => activeDecalCount,
    };
  }


