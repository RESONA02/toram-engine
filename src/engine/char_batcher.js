  // ================= engine/char_batcher.js =================
  // ================= ENGINE: INSTANCED ANIME CHARACTER BATCHER =================
  // Reusable high-craft instanced character geometry engine (Hero, Monsters, NPCs).
  // Primitives (all watertight, CCW outward winding, 4-byte padded Uint16 indices):
  //   - Unit Beveled Box     ([-0.5, +0.5]^3, 3-segment smooth chamfer)
  //   - Unit UV Sphere       (12x8, radius 0.5)
  //   - Unit Capped Cylinder (12-segment, Y in [-0.5, +0.5], radius 0.5, beveled rims)
  //   - Unit Torus Ring      (20x8 in XY plane, major R=0.43, tube r=0.07, outer diameter 1.0)
  //   - Unit Hair Strand     (sculpted 6-sided tapered anime blade, Y in [-0.5, +0.5], gentle Z arch)
  //   - Unit Translucent Disc (16-segment watertight thin disc in XY plane, radius 0.5)
  // 100% backward compatible with js/game/17_monsters_and_lod.js and js/game/16_hero_character.js.

  function createCharBatcher(
    device,
    format,
    globalBGL,
    maxBoxes,
    maxSpheres,
    maxCylinders,
    maxTori,
    maxHairStrands,
    shadowPassBGL,
    sampleCount
  ) {
    const msaaCount = (typeof sampleCount === "number" && sampleCount > 0)
      ? sampleCount
      : ((typeof gpu !== "undefined" && gpu && gpu.sampleCount) || 4);
    const capBoxes       = Math.max(16, maxBoxes | 0);
    const capSpheres     = Math.max(16, maxSpheres | 0);
    const capCylinders   = Math.max(16, (maxCylinders === undefined ? 160 : maxCylinders) | 0);
    const capTori        = Math.max(16, (maxTori === undefined ? 64 : maxTori) | 0);
    const capHairStrands = Math.max(16, (maxHairStrands === undefined ? 160 : maxHairStrands) | 0);
    const capTBoxes      = Math.max(32, Math.ceil(capBoxes * 0.25));
    const capTSpheres    = Math.max(32, Math.ceil(capSpheres * 0.25));
    const capTCylinders  = Math.max(16, Math.ceil(capCylinders * 0.25));
    const capTDiscs      = Math.max(16, 32);

    // Pack 24B (pos3+norm3) vertices into 32B (pos3+norm3+boxUV2) using exact mesh AABB
    // so both unit primitives and world-scale tapered custom blocks map [0,1]^2 cleanly.
    function packVertsWithBoxUV(verts24) {
      const count = (verts24.length / 6) | 0;
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < count; i++) {
        const o = i * 6;
        const x = verts24[o], y = verts24[o + 1], z = verts24[o + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const invX = 1.0 / Math.max(1e-5, maxX - minX);
      const invY = 1.0 / Math.max(1e-5, maxY - minY);
      const invZ = 1.0 / Math.max(1e-5, maxZ - minZ);
      const out = new Float32Array(count * 8);
      for (let i = 0; i < count; i++) {
        const s = i * 6;
        const d = i * 8;
        const x = verts24[s], y = verts24[s + 1], z = verts24[s + 2];
        const nx = verts24[s + 3], ny = verts24[s + 4], nz = verts24[s + 5];
        const tx = (x - minX) * invX;
        const ty = (y - minY) * invY;
        const tz = (z - minZ) * invZ;
        const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
        let u, v;
        if (az >= ax && az >= ay) {
          u = nz >= 0 ? tx : (1.0 - tx);
          v = 1.0 - ty;
        } else if (ax >= ay && ax >= az) {
          u = nx >= 0 ? (1.0 - tz) : tz;
          v = 1.0 - ty;
        } else {
          u = tx;
          v = ny >= 0 ? tz : (1.0 - tz);
        }
        out[d] = x; out[d + 1] = y; out[d + 2] = z;
        out[d + 3] = nx; out[d + 4] = ny; out[d + 5] = nz;
        out[d + 6] = u; out[d + 7] = v;
      }
      return out;
    }

    function uploadMeshBuffers(label, mesh) {
      const packed = mesh.hasUV ? mesh.verts : packVertsWithBoxUV(mesh.verts);
      const vbo = device.createBuffer({
        label: label + "VBO",
        size: packed.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(vbo, 0, packed);
      const ibo = device.createBuffer({
        label: label + "IBO",
        size: mesh.indices.byteLength,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(ibo, 0, mesh.indices);
      return { vbo, ibo, indexCount: mesh.indexCount };
    }

    // 1) Watertight 3-Segment Beveled / Chamfered Unit Block (exact [-0.5, 0.5]^3 bounds)
    function buildUnitBox() {
      const h = 0.5;
      const r = 0.088;
      const c = h - r;
      const segs = 3;

      const coords = [];
      for (let k = segs; k >= 0; k--) {
        const t = Math.tan((k / segs) * (Math.PI * 0.25));
        coords.push(-(c + r * t));
      }
      for (let k = 0; k <= segs; k++) {
        const t = Math.tan((k / segs) * (Math.PI * 0.25));
        coords.push(c + r * t);
      }
      const gridN = coords.length;

      const faces = [
        { rx:  1, ry: 0, rz:  0, ux: 0, uy: 1, uz:  0, nx:  0, ny:  0, nz:  1 },
        { rx: -1, ry: 0, rz:  0, ux: 0, uy: 1, uz:  0, nx:  0, ny:  0, nz: -1 },
        { rx:  0, ry: 0, rz: -1, ux: 0, uy: 1, uz:  0, nx:  1, ny:  0, nz:  0 },
        { rx:  0, ry: 0, rz:  1, ux: 0, uy: 1, uz:  0, nx: -1, ny:  0, nz:  0 },
        { rx:  1, ry: 0, rz:  0, ux: 0, uy: 0, uz: -1, nx:  0, ny:  1, nz:  0 },
        { rx:  1, ry: 0, rz:  0, ux: 0, uy: 0, uz:  1, nx:  0, ny: -1, nz:  0 },
      ];

      const verts = [];
      const indices = [];

      for (let f = 0; f < faces.length; f++) {
        const fc = faces[f];
        const baseVert = verts.length / 6;

        for (let j = 0; j < gridN; j++) {
          const v = coords[j];
          for (let i = 0; i < gridN; i++) {
            const u = coords[i];
            const qx = fc.nx * h + fc.rx * u + fc.ux * v;
            const qy = fc.ny * h + fc.ry * u + fc.uy * v;
            const qz = fc.nz * h + fc.rz * u + fc.uz * v;

            const cxp = qx < -c ? -c : (qx > c ? c : qx);
            const cyp = qy < -c ? -c : (qy > c ? c : qy);
            const czp = qz < -c ? -c : (qz > c ? c : qz);

            let dx = qx - cxp;
            let dy = qy - cyp;
            let dz = qz - czp;
            const len = Math.hypot(dx, dy, dz);
            if (len > 1e-6) {
              dx /= len;
              dy /= len;
              dz /= len;
            } else {
              dx = fc.nx;
              dy = fc.ny;
              dz = fc.nz;
            }

            verts.push(cxp + dx * r, cyp + dy * r, czp + dz * r, dx, dy, dz);
          }
        }

        for (let j = 0; j < gridN - 1; j++) {
          for (let i = 0; i < gridN - 1; i++) {
            const v00 = baseVert + j * gridN + i;
            const v10 = v00 + 1;
            const v01 = v00 + gridN;
            const v11 = v01 + 1;
            indices.push(v00, v10, v11, v00, v11, v01);
          }
        }
      }

      const indexCount = indices.length;
      if (indices.length % 2 !== 0) indices.push(0);
      return { verts: new Float32Array(verts), indices: new Uint16Array(indices), indexCount };
    }

    // 2) Unit UV Sphere (12x8, r = 0.5)
    function buildUnitSphere() {
      const wSeg = 12, hSeg = 8, radius = 0.5;
      const verts = [];
      for (let iy = 0; iy <= hSeg; iy++) {
        const phi = (iy / hSeg) * Math.PI;
        const sinP = Math.sin(phi), cosP = Math.cos(phi);
        for (let ix = 0; ix <= wSeg; ix++) {
          const theta = (ix / wSeg) * TAU;
          const nx = -Math.cos(theta) * sinP;
          const ny = cosP;
          const nz = Math.sin(theta) * sinP;
          verts.push(nx * radius, ny * radius, nz * radius, nx, ny, nz);
        }
      }
      const indices = [];
      for (let iy = 0; iy < hSeg; iy++) {
        for (let ix = 0; ix < wSeg; ix++) {
          const a = iy * (wSeg + 1) + ix;
          const b = a + 1;
          const c = (iy + 1) * (wSeg + 1) + ix;
          const d = c + 1;
          if (iy !== 0) indices.push(a, c, b);
          if (iy !== hSeg - 1) indices.push(b, c, d);
        }
      }
      const indexCount = indices.length;
      if (indices.length % 2 !== 0) indices.push(0);
      return { verts: new Float32Array(verts), indices: new Uint16Array(indices), indexCount };
    }

    // 3) Smooth 12-Segment Watertight Capped Unit Cylinder (Y in [-0.5, +0.5], radius 0.5 in XZ)
    // Uses micro-beveled cap rims so cel-shading stays crisp and inverted-hull outlines never crack.
    function buildUnitCylinder() {
      const seg = 12;
      const R = 0.5;
      const b = 0.032;
      const s45 = Math.SQRT1_2;
      const bOff = b * (1.0 - s45);

      // Profile rings from bottom pole (-0.5) to top pole (+0.5): [radius, y, nRadial, nY]
      const rings = [
        [0.0,       -0.5,          0.0, -1.0],
        [R - b,     -0.5,          0.0, -1.0],
        [R - bOff,  -0.5 + bOff,   s45, -s45],
        [R,         -0.5 + b,      1.0,  0.0],
        [R,          0.5 - b,      1.0,  0.0],
        [R - bOff,   0.5 - bOff,   s45,  s45],
        [R - b,      0.5,          0.0,  1.0],
        [0.0,        0.5,          0.0,  1.0],
      ];

      const verts = [];
      const stride = seg + 1;
      for (let ir = 0; ir < rings.length; ir++) {
        const rad = rings[ir][0];
        const y = rings[ir][1];
        const nr = rings[ir][2];
        const ny = rings[ir][3];
        for (let ix = 0; ix <= seg; ix++) {
          const theta = (ix / seg) * TAU;
          const ct = Math.cos(theta);
          const st = -Math.sin(theta);
          verts.push(rad * ct, y, rad * st, nr * ct, ny, nr * st);
        }
      }

      const indices = [];
      for (let ir = 0; ir < rings.length - 1; ir++) {
        for (let ix = 0; ix < seg; ix++) {
          const a = ir * stride + ix;
          const bIdx = a + 1;
          const c = (ir + 1) * stride + ix;
          const d = c + 1;
          if (ir !== 0) indices.push(a, bIdx, d);
          if (ir !== rings.length - 2) indices.push(a, d, c);
        }
      }

      const indexCount = indices.length;
      if (indices.length % 2 !== 0) indices.push(0);
      return { verts: new Float32Array(verts), indices: new Uint16Array(indices), indexCount };
    }

    // 4) Smooth 20x8 Watertight Unit Torus Ring in XY plane (major R = 0.43, tube r = 0.07, outer diameter = 1.0)
    function buildUnitTorus() {
      const uSeg = 20;
      const vSeg = 8;
      const majorR = 0.43;
      const tubeR = 0.07;
      const stride = uSeg + 1;
      const verts = [];

      for (let iv = 0; iv <= vSeg; iv++) {
        const v = (iv / vSeg) * TAU;
        const cv = Math.cos(v);
        const sv = Math.sin(v);
        const ringR = majorR + tubeR * cv;
        const pz = tubeR * sv;
        for (let iu = 0; iu <= uSeg; iu++) {
          const u = (iu / uSeg) * TAU;
          const cu = Math.cos(u);
          const su = Math.sin(u);
          verts.push(ringR * cu, ringR * su, pz, cu * cv, su * cv, sv);
        }
      }

      const indices = [];
      for (let iv = 0; iv < vSeg; iv++) {
        for (let iu = 0; iu < uSeg; iu++) {
          const a = iv * stride + iu;
          const b = a + 1;
          const c = (iv + 1) * stride + iu;
          const d = c + 1;
          indices.push(a, b, d, a, d, c);
        }
      }

      const indexCount = indices.length;
      if (indices.length % 2 !== 0) indices.push(0);
      return { verts: new Float32Array(verts), indices: new Uint16Array(indices), indexCount };
    }

    // 5) Sculpted Watertight Tapered Anime Hair Blade / Ribbon
    // Width = 1.0 at y = +0.5 tapering smoothly to a crisp pointed tip at y = -0.5,
    // gentle natural arch along +Z, 6-sided sculpted diamond/hex cross-section,
    // localPos.y strictly spanning [-0.5, +0.5] for 1:1 anime_character.wgsl hair gradient.
    function buildHairStrand() {
      const rows = 8;
      // 6-point sculpted diamond/hex cross-section in CCW order viewed from +Y
      const profile = [
        [ 1.00,  0.00],
        [ 0.46, -0.92],
        [-0.46, -0.92],
        [-1.00,  0.00],
        [-0.46,  0.92],
        [ 0.46,  0.92],
      ];
      const cols = profile.length;

      // Vertices: [0] = bottom pointed tip (y = -0.5),
      // [1 .. rows*cols] = intermediate rings (iy = 1..rows),
      // [1 + rows*cols] = top root cap center (y = +0.5)
      const totalVerts = 2 + rows * cols;
      const pos = new Float32Array(totalVerts * 3);
      const nrm = new Float32Array(totalVerts * 3);

      // Tip apex at y = -0.5
      pos[0] = 0.0; pos[1] = -0.5; pos[2] = 0.0;

      for (let iy = 1; iy <= rows; iy++) {
        const t = iy / rows; // (0, 1]
        const y = -0.5 + t;
        const hw = 0.5 * Math.pow(t, 0.68);
        const hz = 0.5 * Math.pow(t, 0.78);
        const archZ = Math.sin(t * Math.PI) * 0.14;

        for (let ix = 0; ix < cols; ix++) {
          const vi = 1 + (iy - 1) * cols + ix;
          pos[vi * 3]     = profile[ix][0] * hw;
          pos[vi * 3 + 1] = y;
          pos[vi * 3 + 2] = archZ + profile[ix][1] * hz;
        }
      }

      // Top root cap center at y = +0.5
      const topIdx = 1 + rows * cols;
      pos[topIdx * 3] = 0.0; pos[topIdx * 3 + 1] = 0.5; pos[topIdx * 3 + 2] = 0.0;

      const indices = [];

      // Tip fan: tip(0) -> ring 1 (CCW outward: (0, next, curr))
      for (let ix = 0; ix < cols; ix++) {
        const curr = 1 + ix;
        const next = 1 + ((ix + 1) % cols);
        indices.push(0, next, curr);
      }

      // Blade side quads between rings iy and iy + 1 (CCW outward)
      for (let iy = 0; iy < rows - 1; iy++) {
        const r0 = 1 + iy * cols;
        const r1 = 1 + (iy + 1) * cols;
        for (let ix = 0; ix < cols; ix++) {
          const ix1 = (ix + 1) % cols;
          const a = r0 + ix;
          const b = r0 + ix1;
          const c = r1 + ix;
          const d = r1 + ix1;
          indices.push(a, b, d, a, d, c);
        }
      }

      // Top root cap fan (CCW outward pointing +Y)
      const topRing = 1 + (rows - 1) * cols;
      for (let ix = 0; ix < cols; ix++) {
        const curr = topRing + ix;
        const next = topRing + ((ix + 1) % cols);
        indices.push(curr, next, topIdx);
      }

      // Accumulate area-weighted smooth vertex normals from all triangles
      for (let i = 0; i < indices.length; i += 3) {
        const i0 = indices[i] * 3;
        const i1 = indices[i + 1] * 3;
        const i2 = indices[i + 2] * 3;
        const e1x = pos[i1] - pos[i0], e1y = pos[i1 + 1] - pos[i0 + 1], e1z = pos[i1 + 2] - pos[i0 + 2];
        const e2x = pos[i2] - pos[i0], e2y = pos[i2 + 1] - pos[i0 + 1], e2z = pos[i2 + 2] - pos[i0 + 2];
        const fx = e1y * e2z - e1z * e2y;
        const fy = e1z * e2x - e1x * e2z;
        const fz = e1x * e2y - e1y * e2x;
        nrm[i0] += fx; nrm[i0 + 1] += fy; nrm[i0 + 2] += fz;
        nrm[i1] += fx; nrm[i1 + 1] += fy; nrm[i1 + 2] += fz;
        nrm[i2] += fx; nrm[i2 + 1] += fy; nrm[i2 + 2] += fz;
      }

      const verts = new Float32Array(totalVerts * 6);
      for (let v = 0; v < totalVerts; v++) {
        const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
        const len = Math.hypot(nx, ny, nz) || 1.0;
        verts[v * 6]     = pos[v * 3];
        verts[v * 6 + 1] = pos[v * 3 + 1];
        verts[v * 6 + 2] = pos[v * 3 + 2];
        verts[v * 6 + 3] = nx / len;
        verts[v * 6 + 4] = ny / len;
        verts[v * 6 + 5] = nz / len;
      }

      const indexCount = indices.length;
      if (indices.length % 2 !== 0) indices.push(0);
      return { verts, indices: new Uint16Array(indices), indexCount };
    }

    // 6) Smooth 16-Segment Watertight Unit Disc in XY plane (radius 0.5, thin Z in [-0.04, +0.04])
    // Ideal for RoundGlasses translucent lenses and flat circular badges.
    function buildUnitDisc() {
      const seg = 16;
      const R = 0.5;
      const hz = 0.04;
      const stride = seg + 1;
      // Profile rings from back (-Z) to front (+Z): [radius, z, nRadial, nZ]
      const rings = [
        [0.0, -hz, 0.0, -1.0],
        [R,   -hz, 0.0, -1.0],
        [R,    hz, 0.0,  1.0],
        [0.0,  hz, 0.0,  1.0],
      ];
      const verts = [];
      for (let ir = 0; ir < rings.length; ir++) {
        const rad = rings[ir][0];
        const z = rings[ir][1];
        const nr = rings[ir][2];
        const nz = rings[ir][3];
        for (let ix = 0; ix <= seg; ix++) {
          const theta = (ix / seg) * TAU;
          const ct = Math.cos(theta);
          const st = Math.sin(theta);
          verts.push(rad * ct, rad * st, z, nr * ct, nr * st, nz);
        }
      }
      const indices = [];
      for (let ir = 0; ir < rings.length - 1; ir++) {
        for (let ix = 0; ix < seg; ix++) {
          const a = ir * stride + ix;
          const b = a + 1;
          const c = (ir + 1) * stride + ix;
          const d = c + 1;
          // At +Z front cap (ir === 2), (c=center, a, b) is CCW when viewed from +Z -> (a, b, d)
          // Verify: (ct, st) increasing theta goes CCW in XY, so dp/dtheta x dp/dz = (-st, ct, 0) x (0, 0, 1) = (ct, st, 0) outward!
          if (ir !== 0) indices.push(a, b, d);
          if (ir !== rings.length - 2) indices.push(a, d, c);
        }
      }
      const indexCount = indices.length;
      if (indices.length % 2 !== 0) indices.push(0);
      return { verts: new Float32Array(verts), indices: new Uint16Array(indices), indexCount };
    }

    const boxMesh      = uploadMeshBuffers("CharUnitBox", buildUnitBox());
    const sphereMesh   = uploadMeshBuffers("CharUnitSphere", buildUnitSphere());
    const cylMesh      = uploadMeshBuffers("CharUnitCylinder", buildUnitCylinder());
    const torusMesh    = uploadMeshBuffers("CharUnitTorus", buildUnitTorus());
    const hairMesh     = uploadMeshBuffers("CharHairStrand", buildHairStrand());
    const discMesh     = uploadMeshBuffers("CharUnitDisc", buildUnitDisc());

    // Explicit PipelineLayout & 3 Pipelines (opaque, inverted-hull ink, translucent)
    const shaderMod = device.createShaderModule({
      label: "AnimeCharacterWGSL",
      code: WGSL.animeCharacter,
    });
    // Procedural Outfit Texture2DArray (@group(1) @binding(0), 5 layers: shirt, sleeve, beltPants, trouser, boot)
    const outfitBGL = device.createBindGroupLayout({
      label: "AnimeCharOutfitBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d-array" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d-array" } },
      ],
    });

    function createDefaultOutfitTex() {
      const tex = device.createTexture({
        label: "DefaultOutfitTexArray",
        size: [1, 1, 5],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      const white = new Uint8Array([255, 255, 255, 255]);
      for (let layer = 0; layer < 5; layer++) {
        device.queue.writeTexture(
          { texture: tex, origin: [0, 0, layer] },
          white,
          { bytesPerRow: 4, rowsPerImage: 1 },
          [1, 1, 1]
        );
      }
      return tex;
    }

    function downsampleNormalRGBA(src, w, h) {
      const nw = Math.max(1, w >> 1);
      const nh = Math.max(1, h >> 1);
      const dst = new Uint8Array(nw * nh * 4);
      const inv255 = 2 / 255;
      for (let y = 0; y < nh; y++) {
        const sy0 = y * 2;
        const sy1 = Math.min(h - 1, sy0 + 1);
        for (let x = 0; x < nw; x++) {
          const sx0 = x * 2;
          const sx1 = Math.min(w - 1, sx0 + 1);
          let nx = 0, ny = 0, nz = 0;
          const i00 = (sy0 * w + sx0) * 4;
          const i10 = (sy0 * w + sx1) * 4;
          const i01 = (sy1 * w + sx0) * 4;
          const i11 = (sy1 * w + sx1) * 4;
          nx = (src[i00] + src[i10] + src[i01] + src[i11]) * 0.25 * inv255 - 1;
          ny = (src[i00 + 1] + src[i10 + 1] + src[i01 + 1] + src[i11 + 1]) * 0.25 * inv255 - 1;
          nz = (src[i00 + 2] + src[i10 + 2] + src[i01 + 2] + src[i11 + 2]) * 0.25 * inv255 - 1;
          const len = Math.hypot(nx, ny, nz);
          if (len > 1e-6) {
            const invLen = 1 / len;
            nx *= invLen;
            ny *= invLen;
            nz *= invLen;
          } else {
            nx = 0;
            ny = 0;
            nz = 1;
          }
          const o = (y * nw + x) * 4;
          dst[o] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
          dst[o + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
          dst[o + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
          dst[o + 3] = 255;
        }
      }
      return dst;
    }

    function createDefaultWeaponNormalTex() {
      const pg = typeof window !== "undefined" ? window.ToramProcGeo : null;
      if (pg && typeof pg.generateWeaponNormalMaps === "function") {
        const size = 128;
        const mipCount = Math.floor(Math.log2(size)) + 1;
        const maps = pg.generateWeaponNormalMaps(size);
        const layers = [maps.damascus, maps.whetstone, maps.hammered];
        const tex = device.createTexture({
          label: "WeaponNormalTexArray",
          size: [size, size, 3],
          mipLevelCount: mipCount,
          format: "rgba8unorm",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        });
        for (let i = 0; i < 3; i++) {
          const data = layers[i] && layers[i].data ? layers[i].data : null;
          if (data) {
            let curData = data;
            let cw = size;
            let ch = size;
            for (let mip = 0; mip < mipCount; mip++) {
              device.queue.writeTexture(
                { texture: tex, mipLevel: mip, origin: [0, 0, i] },
                curData,
                { bytesPerRow: cw * 4, rowsPerImage: ch },
                [cw, ch, 1]
              );
              if (mip + 1 < mipCount) {
                curData = downsampleNormalRGBA(curData, cw, ch);
                cw = Math.max(1, cw >> 1);
                ch = Math.max(1, ch >> 1);
              }
            }
          }
        }
        return tex;
      }
      const tex = device.createTexture({
        label: "DefaultWeaponNormalTexArray",
        size: [1, 1, 3],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      const flatN = new Uint8Array([128, 128, 255, 255]);
      for (let i = 0; i < 3; i++) {
        device.queue.writeTexture(
          { texture: tex, origin: [0, 0, i] },
          flatN,
          { bytesPerRow: 4, rowsPerImage: 1 },
          [1, 1, 1]
        );
      }
      return tex;
    }

    let outfitTex = createDefaultOutfitTex();
    let weaponNormalTex = createDefaultWeaponNormalTex();
    function rebuildCharTexBG(label) {
      return device.createBindGroup({
        label: label || "AnimeCharOutfitBG",
        layout: outfitBGL,
        entries: [
          { binding: 0, resource: outfitTex.createView({ dimension: "2d-array" }) },
          { binding: 1, resource: weaponNormalTex.createView({ dimension: "2d-array" }) },
        ],
      });
    }
    let outfitBG = rebuildCharTexBG("AnimeCharOutfitBG");

    // Hot-swap real external Blender PNG/ImageBitmap normal maps into any weapon layer (0=damascus, 1=whetstone, 2=hammered)
    function setWeaponNormalLayerImage(layerIdx, imageSource) {
      if (!imageSource || layerIdx < 0 || layerIdx > 2) return;
      const w = Math.max(1, imageSource.width | 0);
      const h = Math.max(1, imageSource.height | 0);
      if (w !== weaponNormalTex.width || h !== weaponNormalTex.height) {
        const newTex = device.createTexture({
          label: "HybridWeaponNormalTexArray",
          size: [w, h, 3],
          format: "rgba8unorm",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        });
        const oldTex = weaponNormalTex;
        weaponNormalTex = newTex;
        outfitBG = rebuildCharTexBG("HybridCharTexBG");
        if (oldTex && typeof oldTex.destroy === "function") {
          try { oldTex.destroy(); } catch (_) {}
        }
      }
      device.queue.copyExternalImageToTexture(
        { source: imageSource },
        { texture: weaponNormalTex, origin: [0, 0, layerIdx] },
        [w, h, 1]
      );
    }

    function setOutfitTextures(canvases) {
      if (!Array.isArray(canvases) || canvases.length < 5) return;
      const w = Math.max(1, canvases[0].width | 0);
      const h = Math.max(1, canvases[0].height | 0);
      const newTex = device.createTexture({
        label: "HeroR16OutfitTexArray",
        size: [w, h, 5],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      for (let layer = 0; layer < 5; layer++) {
        if (canvases[layer]) {
          device.queue.copyExternalImageToTexture(
            { source: canvases[layer] },
            { texture: newTex, origin: [0, 0, layer] },
            [w, h, 1]
          );
        }
      }
      const oldTex = outfitTex;
      outfitTex = newTex;
      outfitBG = rebuildCharTexBG("HeroR16OutfitBG");
      if (oldTex && typeof oldTex.destroy === "function") {
        try { oldTex.destroy(); } catch (_) {}
      }
    }

    const pipeLayout = device.createPipelineLayout({
      label: "AnimeCharPipeLayout",
      bindGroupLayouts: [globalBGL, outfitBGL],
    });

    const vertexBuffers = [
      {
        arrayStride: 32,
        stepMode: "vertex",
        attributes: [
          { shaderLocation: 0, offset: 0,  format: "float32x3" },
          { shaderLocation: 1, offset: 12, format: "float32x3" },
          { shaderLocation: 2, offset: 24, format: "float32x2" },
        ],
      },
      {
        arrayStride: 96,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 3, offset: 0,  format: "float32x4" },
          { shaderLocation: 4, offset: 16, format: "float32x4" },
          { shaderLocation: 5, offset: 32, format: "float32x4" },
          { shaderLocation: 6, offset: 48, format: "float32x4" },
          { shaderLocation: 7, offset: 64, format: "float32x4" },
          { shaderLocation: 8, offset: 80, format: "float32x4" },
        ],
      },
    ];

    const opaquePipe = device.createRenderPipeline({
      label: "AnimeCharOpaquePipe",
      layout: pipeLayout,
      vertex: { module: shaderMod, entryPoint: "vsMain", buffers: vertexBuffers },
      fragment: { module: shaderMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
      multisample: { count: msaaCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    let zPrePassPipe = null;
    let opaquePipeZPre = null;
    function enableZPrePass() {
      if (zPrePassPipe) return;
      const zPrePipeLayout = device.createPipelineLayout({
        label: "AnimeCharZPrePipeLayout",
        bindGroupLayouts: [globalBGL],
      });
      zPrePassPipe = device.createRenderPipeline({
        label: "AnimeCharZPrePassPipe",
        layout: zPrePipeLayout,
        vertex: { module: shaderMod, entryPoint: "vsMain", buffers: vertexBuffers },
        primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
        multisample: { count: msaaCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
      });
      opaquePipeZPre = device.createRenderPipeline({
        label: "AnimeCharOpaqueZPrePipe",
        layout: pipeLayout,
        vertex: { module: shaderMod, entryPoint: "vsMain", buffers: vertexBuffers },
        fragment: { module: shaderMod, entryPoint: "fsMain", targets: [{ format }] },
        primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
        multisample: { count: msaaCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
      });
    }

    const inkPipe = device.createRenderPipeline({
      label: "AnimeCharInkPipe",
      layout: pipeLayout,
      vertex: { module: shaderMod, entryPoint: "vsInk", buffers: vertexBuffers },
      fragment: { module: shaderMod, entryPoint: "fsInk", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "front", frontFace: "ccw" },
      multisample: { count: msaaCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    const translucentPipe = device.createRenderPipeline({
      label: "AnimeCharTranslucentPipe",
      layout: pipeLayout,
      vertex: { module: shaderMod, entryPoint: "vsMain", buffers: vertexBuffers },
      fragment: {
        module: shaderMod,
        entryPoint: "fsTranslucent",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
      multisample: { count: msaaCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    });

    // Depth-only Directional Shadow Caster Pipeline (explicit shadowPassBGL, no dirShadowMap bound)
    let shadowPipe = null;
    function initShadowPipeline(bgl) {
      if (shadowPipe || !bgl || typeof WGSL === "undefined" || !WGSL.dirShadowCaster) return;
      const shadowMod = device.createShaderModule({
        label: "CharDirShadowWGSL",
        code: WGSL.dirShadowCaster,
      });
      const shadowPipeLayout = device.createPipelineLayout({
        label: "CharDirShadowPipeLayout",
        bindGroupLayouts: [bgl],
      });
      const shadowVertexBuffers = [
        {
          arrayStride: 32,
          stepMode: "vertex",
          attributes: [
            { shaderLocation: 0, offset: 0, format: "float32x3" },
          ],
        },
        {
          arrayStride: 96,
          stepMode: "instance",
          attributes: [
            { shaderLocation: 3, offset: 0,  format: "float32x4" },
            { shaderLocation: 4, offset: 16, format: "float32x4" },
            { shaderLocation: 5, offset: 32, format: "float32x4" },
            { shaderLocation: 6, offset: 48, format: "float32x4" },
          ],
        },
      ];
      shadowPipe = device.createRenderPipeline({
        label: "CharDirShadowPipe",
        layout: shadowPipeLayout,
        vertex: { module: shadowMod, entryPoint: "vsCharShadow", buffers: shadowVertexBuffers },
        primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
        depthStencil: {
          format: "depth32float",
          depthWriteEnabled: true,
          depthCompare: "less",
          depthBias: 2,
          depthBiasSlopeScale: 2.0,
        },
      });
    }
    if (shadowPassBGL) initShadowPipeline(shadowPassBGL);

    // Zero-GC Instance Staging & GPU Buffers (24 floats = 96B per instance)
    function allocInstancePool(label, cap) {
      const data = new Float32Array(cap * 24);
      const buf = device.createBuffer({
        label,
        size: data.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      return { cap, data, buf, count: 0 };
    }

    const boxPool    = allocInstancePool("CharBoxInstBuf", capBoxes);
    const spherePool = allocInstancePool("CharSphereInstBuf", capSpheres);
    const cylPool    = allocInstancePool("CharCylInstBuf", capCylinders);
    const torusPool  = allocInstancePool("CharTorusInstBuf", capTori);
    const hairPool   = allocInstancePool("CharHairInstBuf", capHairStrands);
    const tBoxPool   = allocInstancePool("CharTransBoxInstBuf", capTBoxes);
    const tSpherePool = allocInstancePool("CharTransSphereInstBuf", capTSpheres);
    const tCylPool   = allocInstancePool("CharTransCylInstBuf", capTCylinders);
    const tDiscPool  = allocInstancePool("CharTransDiscInstBuf", capTDiscs);
    let csmPools = null;
    function enableCascadeShadowPools() {
      if (csmPools) return;
      csmPools = {
        c0Box:    allocInstancePool("CharCsm0BoxBuf", capBoxes),
        c1Box:    allocInstancePool("CharCsm1BoxBuf", capBoxes),
        c0Sphere: allocInstancePool("CharCsm0SphereBuf", capSpheres),
        c1Sphere: allocInstancePool("CharCsm1SphereBuf", capSpheres),
        mask: 3,
      };
    }
    function setShadowMask(mask) { if (csmPools) csmPools.mask = mask | 0; }
    const customMeshes = [];
    // Unified GPU instance buffer for ALL custom meshes (replaces 50+ per-mesh writeBuffer & setVertexBuffer(1) calls with 1!)
    let customUnifiedCap = 512;
    let customUnifiedData = new Float32Array(customUnifiedCap * 24);
    let customUnifiedBuf = device.createBuffer({
      label: "CharCustomUnifiedInstBuf",
      size: customUnifiedData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    let customTotalInstances = 0;

    function ensureCustomUnifiedCap(needed) {
      if (needed <= customUnifiedCap) return;
      while (customUnifiedCap < needed) customUnifiedCap *= 2;
      const oldBuf = customUnifiedBuf;
      customUnifiedData = new Float32Array(customUnifiedCap * 24);
      customUnifiedBuf = device.createBuffer({
        label: "CharCustomUnifiedInstBuf",
        size: customUnifiedData.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      if (oldBuf && typeof oldBuf.destroy === "function") {
        try { oldBuf.destroy(); } catch (_) {}
      }
    }

    function writeInstance(pool, m16, r, g, b, a, rim, emissive, inkScale, matMode) {
      if (pool.count >= pool.cap) return;
      const arr = pool.data;
      const o = (pool.count++) * 24;
      for (let i = 0; i < 16; i++) arr[o + i] = m16[i];
      arr[o + 16] = r;
      arr[o + 17] = g;
      arr[o + 18] = b;
      arr[o + 19] = a;
      arr[o + 20] = rim;
      arr[o + 21] = emissive;
      arr[o + 22] = inkScale;
      arr[o + 23] = matMode;
    }

    function reset() {
      boxPool.count = 0;
      spherePool.count = 0;
      cylPool.count = 0;
      torusPool.count = 0;
      hairPool.count = 0;
      tBoxPool.count = 0;
      tSpherePool.count = 0;
      tCylPool.count = 0;
      tDiscPool.count = 0;
      if (csmPools) {
        csmPools.c0Box.count = 0; csmPools.c1Box.count = 0;
        csmPools.c0Sphere.count = 0; csmPools.c1Sphere.count = 0;
        csmPools.mask = 3;
      }
      for (let i = 0; i < customMeshes.length; i++) {
        customMeshes[i].pool.count = 0;
        customMeshes[i].pool.hasInk = false;
      }
      customTotalInstances = 0;
    }

    // Legacy / backward-compatible opaque signatures (lodAlpha is 5th arg)
    function pushBox(m16, r, g, b, lodAlpha, rim, emissive, inkScale, topGrad) {
      const a = lodAlpha === undefined ? 1.0 : lodAlpha;
      const rm = rim === undefined ? 0.25 : rim;
      const em = emissive === undefined ? 0.0 : emissive;
      const ik = inkScale === undefined ? 1.0 : inkScale;
      const tg = topGrad === undefined ? 0.0 : topGrad;
      writeInstance(boxPool, m16, r, g, b, a, rm, em, ik, tg);
      if (csmPools) {
        if (csmPools.mask & 1) writeInstance(csmPools.c0Box, m16, r, g, b, a, rm, em, ik, tg);
        if (csmPools.mask & 2) writeInstance(csmPools.c1Box, m16, r, g, b, a, rm, em, ik, tg);
      }
    }

    function pushSphere(m16, r, g, b, lodAlpha, rim, emissive, inkScale, topGrad) {
      const a = lodAlpha === undefined ? 1.0 : lodAlpha;
      const rm = rim === undefined ? 0.25 : rim;
      const em = emissive === undefined ? 0.0 : emissive;
      const ik = inkScale === undefined ? 1.0 : inkScale;
      const tg = topGrad === undefined ? 0.0 : topGrad;
      writeInstance(spherePool, m16, r, g, b, a, rm, em, ik, tg);
      if (csmPools) {
        if (csmPools.mask & 1) writeInstance(csmPools.c0Sphere, m16, r, g, b, a, rm, em, ik, tg);
        if (csmPools.mask & 2) writeInstance(csmPools.c1Sphere, m16, r, g, b, a, rm, em, ik, tg);
      }
    }

    // High-craft opaque primitives: (mat, r, g, b, rim, em, inkScale, matMode, alpha)
    function pushCylinder(mat, r, g, b, rim, em, inkScale, matMode, alpha) {
      writeInstance(
        cylPool, mat, r, g, b,
        alpha === undefined ? 1.0 : alpha,
        rim === undefined ? 0.28 : rim,
        em === undefined ? 0.0 : em,
        inkScale === undefined ? 1.0 : inkScale,
        matMode === undefined ? 0.0 : matMode
      );
    }

    function pushTorus(mat, r, g, b, rim, em, inkScale, matMode, alpha) {
      writeInstance(
        torusPool, mat, r, g, b,
        alpha === undefined ? 1.0 : alpha,
        rim === undefined ? 0.28 : rim,
        em === undefined ? 0.0 : em,
        inkScale === undefined ? 1.0 : inkScale,
        matMode === undefined ? 0.0 : matMode
      );
    }

    function pushHairStrand(mat, r, g, b, rim, em, inkScale, matMode, alpha) {
      writeInstance(
        hairPool, mat, r, g, b,
        alpha === undefined ? 1.0 : alpha,
        rim === undefined ? 0.28 : rim,
        em === undefined ? 0.0 : em,
        inkScale === undefined ? 1.0 : inkScale,
        matMode === undefined ? 1.0 : matMode
      );
    }

    // Custom static mesh slots (interleaved pos3+norm3 stride 24B, 96B instance layout)
    function registerCustomMesh(meshData, maxInstances = 16) {
      const verts = meshData.vertices instanceof Float32Array
        ? meshData.vertices
        : new Float32Array(meshData.vertices);
      const rawIndices = meshData.indices;
      const realIndexCount = rawIndices.length;
      let paddedIndices;
      if (realIndexCount % 2 !== 0) {
        paddedIndices = new Uint16Array(realIndexCount + 1);
        paddedIndices.set(rawIndices);
        paddedIndices[realIndexCount] = 0;
      } else {
        paddedIndices = rawIndices instanceof Uint16Array
          ? rawIndices
          : new Uint16Array(rawIndices);
      }

      const meshId = customMeshes.length;
      const mesh = uploadMeshBuffers("CharCustomMesh" + meshId, {
        verts,
        indices: paddedIndices,
        indexCount: realIndexCount,
      });
      const cap = Math.max(1, (maxInstances === undefined ? 16 : maxInstances) | 0);
      // CPU staging only; packed into customUnifiedBuf in 1 single writeBuffer() per frame
      const pool = { cap, data: new Float32Array(cap * 24), buf: null, count: 0, hasInk: false };
      customMeshes.push({ mesh, pool, firstInstance: 0 });
      return meshId;
    }

    function pushCustomMesh(meshId, mat, r, g, b, rim, em, inkScale, matMode, alpha = 1.0) {
      const slot = customMeshes[meshId];
      if (!slot) return;
      const ink = inkScale === undefined ? 1.0 : inkScale;
      if (ink > 0.001) slot.pool.hasInk = true;
      writeInstance(
        slot.pool, mat, r, g, b,
        alpha === undefined ? 1.0 : alpha,
        rim === undefined ? 0.28 : rim,
        em === undefined ? 0.0 : em,
        ink,
        matMode === undefined ? 0.0 : matMode
      );
    }

    // Translucent primitives: (m16, r, g, b, alpha, rim, emissive)
    function pushTranslucentBox(m16, r, g, b, alpha, rim, emissive) {
      writeInstance(
        tBoxPool, m16, r, g, b,
        alpha === undefined ? 0.5 : alpha,
        rim === undefined ? 0.22 : rim,
        emissive === undefined ? 0.0 : emissive,
        0.0, 0.0
      );
    }

    function pushTranslucentSphere(m16, r, g, b, alpha, rim, emissive) {
      writeInstance(
        tSpherePool, m16, r, g, b,
        alpha === undefined ? 0.5 : alpha,
        rim === undefined ? 0.22 : rim,
        emissive === undefined ? 0.0 : emissive,
        0.0, 0.0
      );
    }

    function pushTranslucentCylinder(m16, r, g, b, alpha, rim, emissive) {
      writeInstance(
        tCylPool, m16, r, g, b,
        alpha === undefined ? 0.5 : alpha,
        rim === undefined ? 0.22 : rim,
        emissive === undefined ? 0.0 : emissive,
        0.0, 0.0
      );
    }

    function pushTranslucentDisc(m16, r, g, b, alpha, rim, emissive) {
      writeInstance(
        tDiscPool, m16, r, g, b,
        alpha === undefined ? 0.35 : alpha,
        rim === undefined ? 0.28 : rim,
        emissive === undefined ? 0.0 : emissive,
        0.0, 0.0
      );
    }

    function uploadPool(pool) {
      if (pool.count > 0) {
        device.queue.writeBuffer(pool.buf, 0, pool.data, 0, pool.count * 24);
      }
    }

    function upload() {
      uploadPool(boxPool);
      uploadPool(spherePool);
      uploadPool(cylPool);
      uploadPool(torusPool);
      uploadPool(hairPool);
      uploadPool(tBoxPool);
      uploadPool(tSpherePool);
      uploadPool(tCylPool);
      uploadPool(tDiscPool);
      if (csmPools) {
        uploadPool(csmPools.c0Box);
        uploadPool(csmPools.c1Box);
        uploadPool(csmPools.c0Sphere);
        uploadPool(csmPools.c1Sphere);
      }
      let needed = 0;
      for (let i = 0; i < customMeshes.length; i++) {
        needed += customMeshes[i].pool.count;
      }
      customTotalInstances = needed;
      if (needed > 0) {
        ensureCustomUnifiedCap(needed);
        let cursor = 0;
        for (let i = 0; i < customMeshes.length; i++) {
          const cm = customMeshes[i];
          const cnt = cm.pool.count;
          if (cnt <= 0) continue;
          cm.firstInstance = cursor;
          customUnifiedData.set(cm.pool.data.subarray(0, cnt * 24), cursor * 24);
          cursor += cnt;
        }
        device.queue.writeBuffer(customUnifiedBuf, 0, customUnifiedData, 0, needed * 24);
      }
    }

    function drawMeshPool(rPass, mesh, pool) {
      if (pool.count <= 0) return;
      rPass.setVertexBuffer(0, mesh.vbo);
      rPass.setVertexBuffer(1, pool.buf);
      rPass.setIndexBuffer(mesh.ibo, "uint16");
      rPass.drawIndexed(mesh.indexCount, pool.count, 0, 0, 0);
    }

    function drawCustomMeshesUnified(rPass, inkOnly) {
      if (customTotalInstances <= 0) return;
      rPass.setVertexBuffer(1, customUnifiedBuf);
      for (let i = 0; i < customMeshes.length; i++) {
        const cm = customMeshes[i];
        if (cm.pool.count <= 0) continue;
        if (inkOnly && !cm.pool.hasInk) continue;
        rPass.setVertexBuffer(0, cm.mesh.vbo);
        rPass.setIndexBuffer(cm.mesh.ibo, "uint16");
        rPass.drawIndexed(cm.mesh.indexCount, cm.pool.count, 0, 0, cm.firstInstance);
      }
    }

    function drawOpaque(rPass) {
      const total = boxPool.count + spherePool.count + cylPool.count + torusPool.count + hairPool.count + customTotalInstances;
      if (total === 0) return;

      rPass.setBindGroup(1, outfitBG);
      rPass.setPipeline(opaquePipeZPre || opaquePipe);
      drawMeshPool(rPass, boxMesh, boxPool);
      drawMeshPool(rPass, sphereMesh, spherePool);
      drawMeshPool(rPass, cylMesh, cylPool);
      drawMeshPool(rPass, torusMesh, torusPool);
      drawMeshPool(rPass, hairMesh, hairPool);
      drawCustomMeshesUnified(rPass, false);

      rPass.setPipeline(inkPipe);
      drawMeshPool(rPass, boxMesh, boxPool);
      drawMeshPool(rPass, sphereMesh, spherePool);
      drawMeshPool(rPass, cylMesh, cylPool);
      drawMeshPool(rPass, torusMesh, torusPool);
      drawMeshPool(rPass, hairMesh, hairPool);
      drawCustomMeshesUnified(rPass, true);
    }

    function drawTranslucent(rPass) {
      const total = tBoxPool.count + tSpherePool.count + tCylPool.count + tDiscPool.count;
      if (total === 0) return;

      rPass.setBindGroup(1, outfitBG);
      rPass.setPipeline(translucentPipe);
      drawMeshPool(rPass, boxMesh, tBoxPool);
      drawMeshPool(rPass, sphereMesh, tSpherePool);
      drawMeshPool(rPass, cylMesh, tCylPool);
      drawMeshPool(rPass, discMesh, tDiscPool);
    }

    function drawZPrePass(zPass) {
      if (!zPrePassPipe) return;
      const total = boxPool.count + spherePool.count + cylPool.count + torusPool.count + hairPool.count + customTotalInstances;
      if (total === 0) return;
      zPass.setPipeline(zPrePassPipe);
      drawMeshPool(zPass, boxMesh, boxPool);
      drawMeshPool(zPass, sphereMesh, spherePool);
      drawMeshPool(zPass, cylMesh, cylPool);
      drawMeshPool(zPass, torusMesh, torusPool);
      drawMeshPool(zPass, hairMesh, hairPool);
      drawCustomMeshesUnified(zPass, false);
    }

    function drawShadow(shadowPass, cascadeIndex) {
      if (!shadowPipe) return;
      if (csmPools && (cascadeIndex === 0 || cascadeIndex === 1)) {
        const bp = cascadeIndex === 0 ? csmPools.c0Box : csmPools.c1Box;
        const sp = cascadeIndex === 0 ? csmPools.c0Sphere : csmPools.c1Sphere;
        if (bp.count + sp.count === 0) return;
        shadowPass.setPipeline(shadowPipe);
        drawMeshPool(shadowPass, boxMesh, bp);
        drawMeshPool(shadowPass, sphereMesh, sp);
        return;
      }
      const total = boxPool.count + spherePool.count + cylPool.count + torusPool.count + hairPool.count + customTotalInstances;
      if (total === 0) return;
      shadowPass.setPipeline(shadowPipe);
      drawMeshPool(shadowPass, boxMesh, boxPool);
      drawMeshPool(shadowPass, sphereMesh, spherePool);
      drawMeshPool(shadowPass, cylMesh, cylPool);
      drawMeshPool(shadowPass, torusMesh, torusPool);
      drawMeshPool(shadowPass, hairMesh, hairPool);
      drawCustomMeshesUnified(shadowPass, false);
    }

    return {
      reset,
      pushBox,
      pushSphere,
      pushCylinder,
      pushTorus,
      pushHairStrand,
      registerCustomMesh,
      pushCustomMesh,
      setOutfitTextures,
      setWeaponNormalLayerImage,
      pushTranslucentBox,
      pushTranslucentSphere,
      pushTranslucentCylinder,
      pushTranslucentDisc,
      upload,
      initShadowPipeline,
      enableZPrePass,
      enableCascadeShadowPools,
      setShadowMask,
      drawZPrePass,
      drawOpaque,
      drawTranslucent,
      drawShadow,
      getBoxCount: () => boxPool.count,
      getSphereCount: () => spherePool.count,
      getCylinderCount: () => cylPool.count,
      getTorusCount: () => torusPool.count,
      getHairStrandCount: () => hairPool.count,
      getTranslucentBoxCount: () => tBoxPool.count,
      getTranslucentSphereCount: () => tSpherePool.count,
      getTranslucentCylinderCount: () => tCylPool.count,
      getTranslucentDiscCount: () => tDiscPool.count,
      getCustomMeshCount: (meshId) => (customMeshes[meshId] ? customMeshes[meshId].pool.count : 0),
    };
  }

  // ================= ENGINE: FACE DECAL RENDERER =================
  // Textured alpha-blended face overlay renderer (eyes, brows, blush, mouth)
  // Supports flat unit quads and gently curved face-conforming quads with depthBias anti-Z-fighting.
  function createFaceDecalRenderer(device, format, globalBGL, sampleCount) {
    const msaaCount = (typeof sampleCount === "number" && sampleCount > 0)
      ? sampleCount
      : ((typeof gpu !== "undefined" && gpu && gpu.sampleCount) || 4);
    const MAX_INST_PER_KEY = 8;
    const INST_FLOATS = 20; // mat4x4 (16) + tintAlpha (4) = 80 bytes

    function uploadDecalMesh(label, verts, indices, indexCount) {
      const vbo = device.createBuffer({
        label: label + "VBO",
        size: verts.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(vbo, 0, verts);
      const ibo = device.createBuffer({
        label: label + "IBO",
        size: indices.byteLength,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(ibo, 0, indices);
      return { vbo, ibo, indexCount };
    }

    // Flat unit quad: XY in [-0.5..+0.5], Z = 0, normal = (0, 0, 1),
    // UV in [0..1] with v = 0 at top (y = +0.5) and v = 1 at bottom (y = -0.5) matching Canvas2D.
    function buildFlatDecalMesh() {
      const verts = new Float32Array([
        -0.5, -0.5, 0.0,  0.0, 0.0, 1.0,  0.0, 1.0,
         0.5, -0.5, 0.0,  0.0, 0.0, 1.0,  1.0, 1.0,
         0.5,  0.5, 0.0,  0.0, 0.0, 1.0,  1.0, 0.0,
        -0.5,  0.5, 0.0,  0.0, 0.0, 1.0,  0.0, 0.0,
      ]);
      const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
      return uploadDecalMesh("FaceDecalFlatQuad", verts, indices, 6);
    }

    // Gently curved face-conforming quad mesh wrapping along X with cylinder radius curveRadiusX.
    // Center apex at (0, 0, 0) facing +Z, edges curve back smoothly in -Z; v = 0 at top, v = 1 at bottom.
    function buildCurvedDecalMesh(curveRadiusX = 1.15, segX = 12, segY = 8) {
      const R = Math.max(0.55, curveRadiusX);
      const stride = segX + 1;
      const verts = [];

      for (let j = 0; j <= segY; j++) {
        const v = j / segY;
        const y = 0.5 - v;
        for (let i = 0; i <= segX; i++) {
          const u = i / segX;
          const s = u - 0.5;
          const theta = s / R;
          const st = Math.sin(theta);
          const ct = Math.cos(theta);
          const x = R * st;
          const z = R * (ct - 1.0);
          verts.push(x, y, z, st, 0.0, ct, u, v);
        }
      }

      const indices = [];
      for (let j = 0; j < segY; j++) {
        for (let i = 0; i < segX; i++) {
          const v00 = j * stride + i;
          const v10 = v00 + 1;
          const v01 = v00 + stride;
          const v11 = v01 + 1;
          indices.push(v00, v01, v11, v00, v11, v10);
        }
      }

      const indexCount = indices.length;
      if (indices.length % 2 !== 0) indices.push(0);
      return uploadDecalMesh(
        "FaceDecalCurvedQuad",
        new Float32Array(verts),
        new Uint16Array(indices),
        indexCount
      );
    }

    const flatMesh   = buildFlatDecalMesh();
    const curvedMesh = buildCurvedDecalMesh(1.15, 12, 8);

    const decalBGL = device.createBindGroupLayout({
      label: "FaceDecalTexBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float" },
        },
      ],
    });

    const pipeLayout = device.createPipelineLayout({
      label: "FaceDecalPipeLayout",
      bindGroupLayouts: [globalBGL, decalBGL],
    });

    const shaderMod = device.createShaderModule({
      label: "FaceDecalWGSL",
      code: WGSL.faceDecal,
    });

    const decalVertexBuffers = [
      {
        arrayStride: 32,
        stepMode: "vertex",
        attributes: [
          { shaderLocation: 0, offset: 0,  format: "float32x3" },
          { shaderLocation: 1, offset: 12, format: "float32x3" },
          { shaderLocation: 2, offset: 24, format: "float32x2" },
        ],
      },
      {
        arrayStride: 80,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 3, offset: 0,  format: "float32x4" },
          { shaderLocation: 4, offset: 16, format: "float32x4" },
          { shaderLocation: 5, offset: 32, format: "float32x4" },
          { shaderLocation: 6, offset: 48, format: "float32x4" },
          { shaderLocation: 7, offset: 64, format: "float32x4" },
        ],
      },
    ];

    const decalPipe = device.createRenderPipeline({
      label: "FaceDecalRenderPipe",
      layout: pipeLayout,
      vertex: { module: shaderMod, entryPoint: "vsMain", buffers: decalVertexBuffers },
      fragment: {
        module: shaderMod,
        entryPoint: "fsMain",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
      multisample: { count: msaaCount },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: false,
        depthCompare: "less-equal",
        depthBias: -2,
        depthBiasSlopeScale: -1.0,
      },
    });

    const entriesByKey = new Map();
    const pushOrder = [];

    function createTextureAndBG(key, canvas) {
      const w = Math.max(1, canvas.width | 0);
      const h = Math.max(1, canvas.height | 0);
      const texture = device.createTexture({
        label: "FaceDecalTex_" + key,
        size: [w, h, 1],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      device.queue.copyExternalImageToTexture(
        { source: canvas },
        { texture },
        [w, h]
      );
      const bindGroup = device.createBindGroup({
        label: "FaceDecalBG_" + key,
        layout: decalBGL,
        entries: [{ binding: 0, resource: texture.createView() }],
      });
      return { texture, bindGroup, width: w, height: h };
    }

    function registerTexture(key, canvas, curved = false) {
      const existing = entriesByKey.get(key);
      const res = createTextureAndBG(key, canvas);
      if (existing) {
        if (existing.texture) existing.texture.destroy();
        existing.texture = res.texture;
        existing.bindGroup = res.bindGroup;
        existing.width = res.width;
        existing.height = res.height;
        existing.curved = !!curved;
        return existing;
      }

      const instData = new Float32Array(MAX_INST_PER_KEY * INST_FLOATS);
      const instBuf = device.createBuffer({
        label: "FaceDecalInstBuf_" + key,
        size: instData.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      const entry = {
        key,
        texture: res.texture,
        bindGroup: res.bindGroup,
        width: res.width,
        height: res.height,
        curved: !!curved,
        cap: MAX_INST_PER_KEY,
        instData,
        instBuf,
        count: 0,
      };
      entriesByKey.set(key, entry);
      return entry;
    }

    function updateTexture(key, canvas) {
      const entry = entriesByKey.get(key);
      if (!entry) return false;
      const w = Math.max(1, canvas.width | 0);
      const h = Math.max(1, canvas.height | 0);
      if (w !== entry.width || h !== entry.height) {
        if (entry.texture) entry.texture.destroy();
        const res = createTextureAndBG(key, canvas);
        entry.texture = res.texture;
        entry.bindGroup = res.bindGroup;
        entry.width = res.width;
        entry.height = res.height;
      } else {
        device.queue.copyExternalImageToTexture(
          { source: canvas },
          { texture: entry.texture },
          [w, h]
        );
      }
      return true;
    }

    function reset() {
      for (let i = 0; i < pushOrder.length; i++) {
        pushOrder[i].count = 0;
      }
      pushOrder.length = 0;
    }

    function pushDecal(key, mat16, r = 1, g = 1, b = 1, alpha = 1) {
      const entry = entriesByKey.get(key);
      if (!entry || entry.count >= entry.cap) return;
      if (entry.count === 0) pushOrder.push(entry);
      const arr = entry.instData;
      const o = (entry.count++) * INST_FLOATS;
      for (let i = 0; i < 16; i++) arr[o + i] = mat16[i];
      arr[o + 16] = r;
      arr[o + 17] = g;
      arr[o + 18] = b;
      arr[o + 19] = alpha;
    }

    function upload() {
      for (let i = 0; i < pushOrder.length; i++) {
        const entry = pushOrder[i];
        if (entry.count > 0) {
          device.queue.writeBuffer(entry.instBuf, 0, entry.instData, 0, entry.count * INST_FLOATS);
        }
      }
    }

    function draw(rPass) {
      if (pushOrder.length === 0) return;
      rPass.setPipeline(decalPipe);
      for (let i = 0; i < pushOrder.length; i++) {
        const entry = pushOrder[i];
        if (entry.count <= 0) continue;
        const mesh = entry.curved ? curvedMesh : flatMesh;
        rPass.setBindGroup(1, entry.bindGroup);
        rPass.setVertexBuffer(0, mesh.vbo);
        rPass.setVertexBuffer(1, entry.instBuf);
        rPass.setIndexBuffer(mesh.ibo, "uint16");
        rPass.drawIndexed(mesh.indexCount, entry.count, 0, 0, 0);
      }
    }

    return {
      registerTexture,
      updateTexture,
      reset,
      pushDecal,
      upload,
      draw,
    };
  }


