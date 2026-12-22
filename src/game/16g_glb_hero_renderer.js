  // ================= game/16g_glb_hero_renderer.js =================
  // Zero-dependency GLB 2.0 binary loader + explicit-layout WebGPU 4-weight skinned hero renderer
  // Integrates `assets/models/planar_puppet_c/planar_puppet_c.glb` (53 deform bones + 1024x1024 AO/Cavity)
  // directly onto toram-engine's R16 animation rig with zero per-frame GC allocations.

  (function initToramGlbHeroModule() {
    const MAX_JOINTS = 64;
    const DEFAULT_GLB_URL = "assets/models/planar_puppet_c/planar_puppet_c.glb";

    // Pre-classified joint role enums (zero per-frame string comparisons or GC)
    const JR_OTHER = 0, JR_HIPS = 1, JR_SPINE = 2, JR_CHEST = 3, JR_NECK = 4, JR_HEAD = 5;
    const JR_SH_L = 6, JR_COR_SH_L = 7, JR_EL_L = 8, JR_TW_L = 9, JR_HA_L = 10;
    const JR_SH_R = 11, JR_COR_SH_R = 12, JR_EL_R = 13, JR_TW_R = 14, JR_HA_R = 15;
    const JR_HIP_L = 16, JR_KNEE_L = 17, JR_COR_KNEE_L = 18, JR_FOOT_L = 19;
    const JR_HIP_R = 20, JR_KNEE_R = 21, JR_COR_KNEE_R = 22, JR_FOOT_R = 23;
    const JR_FINGER = 24, JR_THUMB = 25;

    // Anatomical finger curl / splay LUTs (preallocated, zero-GC)
    const _PHALANX_CURL = new Float32Array([0.52, 0.68, 0.48]);
    const _FINGER_TIGHT = new Float32Array([0.92, 1.00, 1.06, 1.12]); // Index, Middle, Ring, Pinky
    const _FINGER_SPLAY = new Float32Array([-0.15, -0.04, 0.06, 0.16]);
    const _THUMB_PHALANX = new Float32Array([0.72, 1.00, 0.82]);

    function _classifyJoint(name) {
      let role = JR_OTHER, side = 0, fingerIdx = -1, phalanxIdx = 0;
      switch (name) {
        case "mHips": role = JR_HIPS; break;
        case "mSpine": role = JR_SPINE; break;
        case "mChest": role = JR_CHEST; break;
        case "mNeck": role = JR_NECK; break;
        case "mHead": role = JR_HEAD; break;
        case "mShoulderL": role = JR_SH_L; break;
        case "COR_ShoulderCap.L": role = JR_COR_SH_L; break;
        case "mElbowL": role = JR_EL_L; break;
        case "mForearmTwistL": role = JR_TW_L; break;
        case "mHandL": role = JR_HA_L; break;
        case "mShoulderR": role = JR_SH_R; break;
        case "COR_ShoulderCap.R": role = JR_COR_SH_R; break;
        case "mElbowR": role = JR_EL_R; break;
        case "mForearmTwistR": role = JR_TW_R; break;
        case "mHandR": role = JR_HA_R; break;
        case "mHipL": role = JR_HIP_L; break;
        case "mKneeL": role = JR_KNEE_L; break;
        case "COR_KneeCap.L": role = JR_COR_KNEE_L; break;
        case "mFootL": role = JR_FOOT_L; break;
        case "mHipR": role = JR_HIP_R; break;
        case "mKneeR": role = JR_KNEE_R; break;
        case "COR_KneeCap.R": role = JR_COR_KNEE_R; break;
        case "mFootR": role = JR_FOOT_R; break;
        default: {
          if (name.endsWith(".L")) side = 1;
          else if (name.endsWith(".R")) side = -1;
          if (side !== 0) {
            if (name.startsWith("Index_")) { role = JR_FINGER; fingerIdx = 0; }
            else if (name.startsWith("Middle_")) { role = JR_FINGER; fingerIdx = 1; }
            else if (name.startsWith("Ring_")) { role = JR_FINGER; fingerIdx = 2; }
            else if (name.startsWith("Pinky_")) { role = JR_FINGER; fingerIdx = 3; }
            else if (name.startsWith("Thumb_")) { role = JR_THUMB; fingerIdx = 4; }
            if (role === JR_FINGER || role === JR_THUMB) {
              if (name.indexOf("_02.") > 0) phalanxIdx = 1;
              else if (name.indexOf("_03.") > 0) phalanxIdx = 2;
              else phalanxIdx = 0;
            }
          }
          break;
        }
      }
      return { role, side, fingerIdx, phalanxIdx };
    }

    // Preallocated scratch math helpers (zero per-frame GC)
    const _mTmp0 = new Float32Array(16);
    const _mTmp1 = new Float32Array(16);
    const _mRot  = new Float32Array(16);
    const _mRootScaled = new Float32Array(16);
    const _mInvRootRot = new Float32Array(16);
    const _mIkChar = new Float32Array(16);

    function _mat4Identity(out) {
      out[0] = 1; out[1] = 0; out[2] = 0; out[3] = 0;
      out[4] = 0; out[5] = 1; out[6] = 0; out[7] = 0;
      out[8] = 0; out[9] = 0; out[10] = 1; out[11] = 0;
      out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
      return out;
    }

    function _mat4Mul(out, a, b) {
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
      const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
      const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
      const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      for (let c = 0; c < 4; c++) {
        const o = c * 4;
        const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
        out[o]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
        out[o + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
        out[o + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
        out[o + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
      }
      return out;
    }

    function _mat4FromQuatTRS(out, t, q, s) {
      const x = q ? q[0] : 0, y = q ? q[1] : 0, z = q ? q[2] : 0, w = q ? q[3] : 1;
      const sx = s ? s[0] : 1, sy = s ? s[1] : 1, sz = s ? s[2] : 1;
      const x2 = x + x, y2 = y + y, z2 = z + z;
      const xx = x * x2, xy = x * y2, xz = x * z2;
      const yy = y * y2, yz = y * z2, zz = z * z2;
      const wx = w * x2, wy = w * y2, wz = w * z2;
      out[0]  = (1 - (yy + zz)) * sx;
      out[1]  = (xy + wz) * sx;
      out[2]  = (xz - wy) * sx;
      out[3]  = 0;
      out[4]  = (xy - wz) * sy;
      out[5]  = (1 - (xx + zz)) * sy;
      out[6]  = (yz + wx) * sy;
      out[7]  = 0;
      out[8]  = (xz + wy) * sz;
      out[9]  = (yz - wx) * sz;
      out[10] = (1 - (xx + yy)) * sz;
      out[11] = 0;
      out[12] = t ? t[0] : 0;
      out[13] = t ? t[1] : 0;
      out[14] = t ? t[2] : 0;
      out[15] = 1;
      return out;
    }

    // Matches charMatTRS rotation convention (X * Y * Z intrinsic / Z-Y-X column order in 16_hero_character.js)
    function _mat4FromCharEuler(out, px, py, pz, rx, ry, rz) {
      const cx = Math.cos(rx), sxr = Math.sin(rx);
      const cy = Math.cos(ry), syr = Math.sin(ry);
      const cz = Math.cos(rz), szr = Math.sin(rz);
      out[0]  = cy * cz;
      out[1]  = sxr * syr * cz + cx * szr;
      out[2]  = -cx * syr * cz + sxr * szr;
      out[3]  = 0;
      out[4]  = -cy * szr;
      out[5]  = -sxr * syr * szr + cx * cz;
      out[6]  = cx * syr * szr + sxr * cz;
      out[7]  = 0;
      out[8]  = syr;
      out[9]  = -sxr * cy;
      out[10] = cx * cy;
      out[11] = 0;
      out[12] = px;
      out[13] = py;
      out[14] = pz;
      out[15] = 1;
      return out;
    }

    function _readAccessor(gltf, binBytes, accIdx) {
      const acc = gltf.accessors[accIdx];
      const bv = gltf.bufferViews[acc.bufferView];
      const compCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
      const numComp = compCounts[acc.type] || 1;
      const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      const count = acc.count;
      const stride = bv.byteStride || 0;

      let Ctor = Float32Array;
      let bpe = 4;
      if (acc.componentType === 5121) { Ctor = Uint8Array; bpe = 1; }
      else if (acc.componentType === 5123) { Ctor = Uint16Array; bpe = 2; }
      else if (acc.componentType === 5125) { Ctor = Uint32Array; bpe = 4; }
      else if (acc.componentType === 5126) { Ctor = Float32Array; bpe = 4; }

      const elemBytes = numComp * bpe;
      const out = new Ctor(count * numComp);
      if (!stride || stride === elemBytes) {
        const src = new Ctor(binBytes.buffer, binBytes.byteOffset + byteOffset, count * numComp);
        out.set(src);
      } else {
        const dv = new DataView(binBytes.buffer, binBytes.byteOffset);
        for (let i = 0; i < count; i++) {
          const base = byteOffset + i * stride;
          for (let c = 0; c < numComp; c++) {
            const off = base + c * bpe;
            if (bpe === 4 && Ctor === Float32Array) out[i * numComp + c] = dv.getFloat32(off, true);
            else if (bpe === 4) out[i * numComp + c] = dv.getUint32(off, true);
            else if (bpe === 2) out[i * numComp + c] = dv.getUint16(off, true);
            else out[i * numComp + c] = dv.getUint8(off);
          }
        }
      }
      return { data: out, count, numComp, componentType: acc.componentType };
    }

    function parseGlbBinary(arrayBuffer) {
      const dv = new DataView(arrayBuffer);
      if (arrayBuffer.byteLength < 20) throw new Error("GLB too small");
      const magic = dv.getUint32(0, true);
      const version = dv.getUint32(4, true);
      if (magic !== 0x46546c67 || version !== 2) {
        throw new Error("Invalid GLB 2.0 header");
      }

      let offset = 12;
      let gltf = null;
      let binBytes = null;
      const totalLen = dv.getUint32(8, true);
      while (offset + 8 <= totalLen) {
        const chunkLen = dv.getUint32(offset, true);
        const chunkType = dv.getUint32(offset + 4, true);
        const chunkStart = offset + 8;
        if (chunkType === 0x4e4f534a) {
          const jsonStr = new TextDecoder("utf-8").decode(new Uint8Array(arrayBuffer, chunkStart, chunkLen));
          gltf = JSON.parse(jsonStr);
        } else if (chunkType === 0x004e4942) {
          binBytes = new Uint8Array(arrayBuffer, chunkStart, chunkLen);
        }
        offset = chunkStart + chunkLen;
      }
      if (!gltf || !binBytes) throw new Error("Missing JSON or BIN chunk in GLB");

      // Compute rest-pose world positions of every node in the glTF scene
      const nodes = gltf.nodes || [];
      const parentOf = new Int32Array(nodes.length);
      parentOf.fill(-1);
      for (let i = 0; i < nodes.length; i++) {
        const ch = nodes[i].children;
        if (ch) {
          for (let k = 0; k < ch.length; k++) parentOf[ch[k]] = i;
        }
      }
      const restLocal = nodes.map((nd) => {
        const m = new Float32Array(16);
        if (nd.matrix) m.set(nd.matrix);
        else _mat4FromQuatTRS(m, nd.translation, nd.rotation, nd.scale);
        return m;
      });
      const restWorld = nodes.map(() => new Float32Array(16));
      const visited = new Uint8Array(nodes.length);
      function computeRestWorld(idx) {
        if (visited[idx]) return;
        visited[idx] = 1;
        const p = parentOf[idx];
        if (p >= 0) {
          computeRestWorld(p);
          _mat4Mul(restWorld[idx], restWorld[p], restLocal[idx]);
        } else {
          restWorld[idx].set(restLocal[idx]);
        }
      }
      for (let i = 0; i < nodes.length; i++) computeRestWorld(i);

      // Extract skin joint metadata in topological (parent-before-child) order
      const skin = (gltf.skins && gltf.skins[0]) || null;
      const jointNodeIndices = skin ? skin.joints.slice(0, MAX_JOINTS) : [];
      const nodeToJointIdx = new Int32Array(nodes.length);
      nodeToJointIdx.fill(-1);
      for (let j = 0; j < jointNodeIndices.length; j++) {
        nodeToJointIdx[jointNodeIndices[j]] = j;
      }

      const joints = jointNodeIndices.map((ni, j) => {
        const nd = nodes[ni];
        const pNode = parentOf[ni];
        const pJoint = pNode >= 0 ? nodeToJointIdx[pNode] : -1;
        const rw = restWorld[ni];
        const prw = pJoint >= 0 ? restWorld[jointNodeIndices[pJoint]] : null;
        const jName = nd.name || ("joint_" + j);
        const meta = _classifyJoint(jName);
        return {
          jointIdx: j,
          nodeIdx: ni,
          name: jName,
          role: meta.role,
          side: meta.side,
          fingerIdx: meta.fingerIdx,
          phalanxIdx: meta.phalanxIdx,
          parentJoint: pJoint,
          restPos: [rw[12], rw[13], rw[14]],
          relPos: prw
            ? [rw[12] - prw[12], rw[13] - prw[13], rw[14] - prw[14]]
            : [rw[12], rw[13], rw[14]],
        };
      });

      // Topological sort of joint indices so parent is always updated before child
      const topoOrder = [];
      const jVisited = new Uint8Array(joints.length);
      function visitJoint(j) {
        if (jVisited[j]) return;
        const pj = joints[j].parentJoint;
        if (pj >= 0) visitJoint(pj);
        jVisited[j] = 1;
        topoOrder.push(j);
      }
      for (let j = 0; j < joints.length; j++) visitJoint(j);

      // Extract mesh primitives
      const mesh = gltf.meshes && gltf.meshes[0];
      if (!mesh || !mesh.primitives || !mesh.primitives.length) {
        throw new Error("GLB has no mesh primitives");
      }
      const primitives = [];
      let minY = Infinity, maxY = -Infinity;
      for (let pi = 0; pi < mesh.primitives.length; pi++) {
        const prim = mesh.primitives[pi];
        const pos = _readAccessor(gltf, binBytes, prim.attributes.POSITION);
        const norm = prim.attributes.NORMAL !== undefined
          ? _readAccessor(gltf, binBytes, prim.attributes.NORMAL)
          : null;
        const uv = prim.attributes.TEXCOORD_0 !== undefined
          ? _readAccessor(gltf, binBytes, prim.attributes.TEXCOORD_0)
          : null;
        const jnt = prim.attributes.JOINTS_0 !== undefined
          ? _readAccessor(gltf, binBytes, prim.attributes.JOINTS_0)
          : null;
        const wgt = prim.attributes.WEIGHTS_0 !== undefined
          ? _readAccessor(gltf, binBytes, prim.attributes.WEIGHTS_0)
          : null;
        const idx = _readAccessor(gltf, binBytes, prim.indices);

        const vCount = pos.count;
        for (let v = 0; v < vCount; v++) {
          const py = pos.data[v * 3 + 1];
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }

        // Pack into clean typed arrays for WebGPU vertex buffers
        const posNormUv = new Float32Array(vCount * 8);
        const jointsU16 = new Uint16Array(vCount * 4);
        const weightsF32 = new Float32Array(vCount * 4);
        for (let v = 0; v < vCount; v++) {
          const o8 = v * 8;
          posNormUv[o8]     = pos.data[v * 3];
          posNormUv[o8 + 1] = pos.data[v * 3 + 1];
          posNormUv[o8 + 2] = pos.data[v * 3 + 2];
          posNormUv[o8 + 3] = norm ? norm.data[v * 3] : 0;
          posNormUv[o8 + 4] = norm ? norm.data[v * 3 + 1] : 1;
          posNormUv[o8 + 5] = norm ? norm.data[v * 3 + 2] : 0;
          posNormUv[o8 + 6] = uv ? uv.data[v * 2] : 0;
          posNormUv[o8 + 7] = uv ? uv.data[v * 2 + 1] : 0;

          const o4 = v * 4;
          if (jnt) {
            jointsU16[o4]     = jnt.data[o4];
            jointsU16[o4 + 1] = jnt.data[o4 + 1];
            jointsU16[o4 + 2] = jnt.data[o4 + 2];
            jointsU16[o4 + 3] = jnt.data[o4 + 3];
          }
          if (wgt) {
            weightsF32[o4]     = wgt.data[o4];
            weightsF32[o4 + 1] = wgt.data[o4 + 1];
            weightsF32[o4 + 2] = wgt.data[o4 + 2];
            weightsF32[o4 + 3] = wgt.data[o4 + 3];
          } else {
            weightsF32[o4] = 1.0;
          }
        }

        // Normalize indices to Uint32Array for universal WebGPU compatibility
        let indicesU32;
        if (idx.data instanceof Uint32Array) {
          indicesU32 = idx.data;
        } else {
          indicesU32 = new Uint32Array(idx.data.length);
          for (let k = 0; k < idx.data.length; k++) indicesU32[k] = idx.data[k];
        }

        const matDef = (gltf.materials && prim.material !== undefined) ? gltf.materials[prim.material] : null;
        const pbr = (matDef && matDef.pbrMetallicRoughness) || {};
        const bc = pbr.baseColorFactor || [0.65, 0.67, 0.70, 1.0];
        const metallic = Number.isFinite(pbr.metallicFactor) ? pbr.metallicFactor : 0.05;
        const roughness = Number.isFinite(pbr.roughnessFactor) ? pbr.roughnessFactor : 0.55;
        const matName = (matDef && matDef.name) || ("mat_" + pi);

        let occImgIdx = -1;
        if (matDef && matDef.occlusionTexture && gltf.textures) {
          const tex = gltf.textures[matDef.occlusionTexture.index];
          if (tex && tex.source !== undefined) occImgIdx = tex.source;
        }

        primitives.push({
          posNormUv,
          jointsU16,
          weightsF32,
          indicesU32,
          indexCount: indicesU32.length,
          matName,
          baseColor: [bc[0], bc[1], bc[2], bc[3] !== undefined ? bc[3] : 1.0],
          metallic,
          roughness,
          occImgIdx,
        });
      }

      // Extract embedded PNG images (e.g. baked 1024x1024 AO + Edge Cavity map)
      const images = [];
      if (gltf.images && gltf.images.length) {
        for (let ii = 0; ii < gltf.images.length; ii++) {
          const im = gltf.images[ii];
          if (im.bufferView !== undefined) {
            const bv = gltf.bufferViews[im.bufferView];
            const bytes = binBytes.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
            images.push({ bytes, mimeType: im.mimeType || "image/png", name: im.name || ("img_" + ii) });
          } else {
            images.push(null);
          }
        }
      }

      return {
        joints,
        topoOrder,
        primitives,
        images,
        height: Math.max(0.1, maxY - minY),
        minY,
        maxY,
      };
    }

    function createGlbHeroRenderer(device, format, globalBGL, shadowPassBGL, sampleCount) {
      const msaaCount = Math.max(1, sampleCount | 0);

      // Explicit @group(1) layout: storage joint matrices + material uniform + baked AO/cavity texture
      const skinnedBGL = device.createBindGroupLayout({
        label: "SkinnedGlbHeroBGL",
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
          { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        ],
      });

      const shadowJointsBGL = device.createBindGroupLayout({
        label: "SkinnedGlbShadowJointsBGL",
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        ],
      });

      const shaderMod = device.createShaderModule({
        label: "SkinnedGlbHeroWGSL",
        code: WGSL.skinnedGlb,
      });

      const pipeLayout = device.createPipelineLayout({
        label: "SkinnedGlbHeroPipeLayout",
        bindGroupLayouts: [globalBGL, skinnedBGL],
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
          arrayStride: 8,
          stepMode: "vertex",
          attributes: [
            { shaderLocation: 3, offset: 0, format: "uint16x4" },
          ],
        },
        {
          arrayStride: 16,
          stepMode: "vertex",
          attributes: [
            { shaderLocation: 4, offset: 0, format: "float32x4" },
          ],
        },
      ];

      const opaquePipe = device.createRenderPipeline({
        label: "SkinnedGlbHeroOpaquePipe",
        layout: pipeLayout,
        vertex: { module: shaderMod, entryPoint: "vsMain", buffers: vertexBuffers },
        fragment: { module: shaderMod, entryPoint: "fsMain", targets: [{ format }] },
        primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
        depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
        multisample: { count: msaaCount },
      });

      let shadowPipe = null;
      if (shadowPassBGL && WGSL.skinnedGlbShadow) {
        const shMod = device.createShaderModule({
          label: "SkinnedGlbHeroShadowWGSL",
          code: WGSL.skinnedGlbShadow,
        });
        const shPipeLayout = device.createPipelineLayout({
          label: "SkinnedGlbHeroShadowPipeLayout",
          bindGroupLayouts: [shadowPassBGL, shadowJointsBGL],
        });
        const shVertexBuffers = [
          {
            arrayStride: 32,
            stepMode: "vertex",
            attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }],
          },
          {
            arrayStride: 8,
            stepMode: "vertex",
            attributes: [{ shaderLocation: 1, offset: 0, format: "uint16x4" }],
          },
          {
            arrayStride: 16,
            stepMode: "vertex",
            attributes: [{ shaderLocation: 2, offset: 0, format: "float32x4" }],
          },
        ];
        shadowPipe = device.createRenderPipeline({
          label: "SkinnedGlbHeroShadowPipe",
          layout: shPipeLayout,
          vertex: { module: shMod, entryPoint: "vsShadow", buffers: shVertexBuffers },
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

      // Preallocated GPU joint palette buffer (64 * 16 floats = 4096 bytes) + zero-GC views
      const jointPaletteF32 = new Float32Array(MAX_JOINTS * 16);
      const jointPaletteViews = new Array(MAX_JOINTS);
      for (let j = 0; j < MAX_JOINTS; j++) {
        jointPaletteViews[j] = jointPaletteF32.subarray(j * 16, (j + 1) * 16);
        _mat4Identity(jointPaletteViews[j]);
      }
      const jointPaletteBuf = device.createBuffer({
        label: "SkinnedGlbJointPalette",
        size: jointPaletteF32.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(jointPaletteBuf, 0, jointPaletteF32);

      const shadowJointsBG = device.createBindGroup({
        label: "SkinnedGlbShadowJointsBG",
        layout: shadowJointsBGL,
        entries: [{ binding: 0, resource: { buffer: jointPaletteBuf } }],
      });

      // Default 1x1 white fallback AO texture
      const whiteTex = device.createTexture({
        label: "SkinnedGlbFallbackAO",
        size: [1, 1, 1],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      device.queue.writeTexture(
        { texture: whiteTex },
        new Uint8Array([255, 255, 255, 255]),
        { bytesPerRow: 4 },
        [1, 1, 1]
      );
      const whiteTexView = whiteTex.createView();

      // Zero-GC per-joint working character-space matrices + orthonormal hand world matrices
      const charWorldMats = new Array(MAX_JOINTS);
      for (let j = 0; j < MAX_JOINTS; j++) charWorldMats[j] = new Float32Array(16);
      const handRWorldMat = new Float32Array(16);
      const handLWorldMat = new Float32Array(16);
      _mat4Identity(handRWorldMat);
      _mat4Identity(handLWorldMat);

      const state = {
        status: "idle",
        error: null,
        url: DEFAULT_GLB_URL,
        ready: false,
        parsed: null,
        gpuPrims: [],
        aoTextures: [],
        aoMipLevels: 1,
        hipsJointIdx: -1,
        handRJointIdx: -1,
        handLJointIdx: -1,
        restHipsY: 0.784,
        // Zero-GC damped procedural finger grip state
        fingerGripR: 0.08,
        fingerGripL: 0.08,
        fingerOpenL: 0.0,
        fingerCupL: 0.0,
        fingerMode: "idle",
      };

      async function loadFromUrl(url) {
        const targetUrl = url || DEFAULT_GLB_URL;
        state.url = targetUrl;
        state.status = "loading";
        state.error = null;
        try {
          const resp = await fetch(targetUrl);
          if (!resp.ok) throw new Error("HTTP " + resp.status);
          const buf = await resp.arrayBuffer();
          await loadFromArrayBuffer(buf);
          return true;
        } catch (err) {
          state.status = "fallback_r16";
          state.error = String(err && err.message ? err.message : err);
          state.ready = false;
          return false;
        }
      }

      async function loadFromArrayBuffer(arrayBuffer) {
        const parsed = parseGlbBinary(arrayBuffer);

        // Decode embedded 1024x1024 AO + Edge Cavity PNG textures with full mipmap chain (prevents UV seam bleed)
        const decodedViews = [];
        let maxMipLevels = 1;
        for (let i = 0; i < parsed.images.length; i++) {
          const im = parsed.images[i];
          if (!im || typeof createImageBitmap !== "function") {
            decodedViews.push(whiteTexView);
            continue;
          }
          try {
            const blob = new Blob([im.bytes], { type: im.mimeType });
            const bmp = await createImageBitmap(blob);
            let tex = null;
            if (typeof createMipmappedTextureFromCanvas === "function" && typeof document !== "undefined") {
              const tmpCanvas = document.createElement("canvas");
              tmpCanvas.width = bmp.width;
              tmpCanvas.height = bmp.height;
              const ctx2d = tmpCanvas.getContext("2d", { willReadFrequently: true });
              if (ctx2d) {
                ctx2d.drawImage(bmp, 0, 0);
                tex = createMipmappedTextureFromCanvas(device, tmpCanvas, "rgba8unorm", "SkinnedGlbAOTex_" + i);
                maxMipLevels = Math.max(maxMipLevels, Math.floor(Math.log2(Math.max(bmp.width, bmp.height))) + 1);
              }
            }
            if (!tex) {
              tex = device.createTexture({
                label: "SkinnedGlbAOTex_" + i,
                size: [bmp.width, bmp.height, 1],
                format: "rgba8unorm",
                usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
              });
              device.queue.copyExternalImageToTexture({ source: bmp }, { texture: tex }, [bmp.width, bmp.height]);
            }
            if (typeof bmp.close === "function") bmp.close();
            state.aoTextures.push(tex);
            decodedViews.push(tex.createView());
          } catch (_) {
            decodedViews.push(whiteTexView);
          }
        }
        state.aoMipLevels = maxMipLevels;

        // Upload GPU vertex, index, and material buffers for each primitive
        const gpuPrims = [];
        for (let i = 0; i < parsed.primitives.length; i++) {
          const pr = parsed.primitives[i];
          const vboPos = device.createBuffer({
            label: "SkinnedGlbPosNormUv_" + i,
            size: pr.posNormUv.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
          });
          device.queue.writeBuffer(vboPos, 0, pr.posNormUv);

          const vboJoints = device.createBuffer({
            label: "SkinnedGlbJoints_" + i,
            size: pr.jointsU16.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
          });
          device.queue.writeBuffer(vboJoints, 0, pr.jointsU16);

          const vboWeights = device.createBuffer({
            label: "SkinnedGlbWeights_" + i,
            size: pr.weightsF32.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
          });
          device.queue.writeBuffer(vboWeights, 0, pr.weightsF32);

          const ibo = device.createBuffer({
            label: "SkinnedGlbIBO_" + i,
            size: pr.indicesU32.byteLength,
            usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
          });
          device.queue.writeBuffer(ibo, 0, pr.indicesU32);

          const isCopper = pr.matName.indexOf("Copper") >= 0;
          const isCore = pr.matName.indexOf("Core") >= 0;
          const aoStrength = isCopper ? 0.48 : 0.66;
          const rimStrength = isCopper ? 0.30 : 0.24;
          const baseR = isCore ? 0.491 : pr.baseColor[0];
          const baseG = isCore ? 0.503 : pr.baseColor[1];
          const baseB = isCore ? 0.509 : pr.baseColor[2];
          const metal = isCore ? 0.0 : pr.metallic;
          const rough = isCore ? 0.55 : pr.roughness;
          const matBuf = device.createBuffer({
            label: "SkinnedGlbMat_" + i,
            size: 32,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
          });
          const matData = new Float32Array([
            baseR, baseG, baseB, pr.baseColor[3],
            metal, rough, aoStrength, rimStrength,
          ]);
          device.queue.writeBuffer(matBuf, 0, matData);

          const aoView = (pr.occImgIdx >= 0 && decodedViews[pr.occImgIdx]) ? decodedViews[pr.occImgIdx] : whiteTexView;
          const bg = device.createBindGroup({
            label: "SkinnedGlbPrimBG_" + i,
            layout: skinnedBGL,
            entries: [
              { binding: 0, resource: { buffer: jointPaletteBuf } },
              { binding: 1, resource: { buffer: matBuf } },
              { binding: 2, resource: aoView },
            ],
          });

          gpuPrims.push({
            vboPos,
            vboJoints,
            vboWeights,
            ibo,
            indexCount: pr.indexCount,
            bg,
            matName: pr.matName,
          });
        }

        state.parsed = parsed;
        state.gpuPrims = gpuPrims;
        state.hipsJointIdx = parsed.joints.findIndex((j) => j.name === "mHips");
        state.handRJointIdx = parsed.joints.findIndex((j) => j.name === "mHandR");
        state.handLJointIdx = parsed.joints.findIndex((j) => j.name === "mHandL");
        state.restHipsY = state.hipsJointIdx >= 0 ? parsed.joints[state.hipsJointIdx].restPos[1] : 0.784;
        state.ready = true;
        state.status = "ready";
      }

      function _writeOrthonormalWorldHand(outM, rootScaled, charMat) {
        _mat4Mul(_mTmp0, rootScaled, charMat);
        // Normalize basis columns to unit scale so attached weapons keep true 1:1 world scale
        const lx = Math.hypot(_mTmp0[0], _mTmp0[1], _mTmp0[2]) || 1.0;
        const ly = Math.hypot(_mTmp0[4], _mTmp0[5], _mTmp0[6]) || 1.0;
        const lz = Math.hypot(_mTmp0[8], _mTmp0[9], _mTmp0[10]) || 1.0;
        outM[0]  = _mTmp0[0] / lx; outM[1]  = _mTmp0[1] / lx; outM[2]  = _mTmp0[2] / lx; outM[3]  = 0;
        outM[4]  = _mTmp0[4] / ly; outM[5]  = _mTmp0[5] / ly; outM[6]  = _mTmp0[6] / ly; outM[7]  = 0;
        outM[8]  = _mTmp0[8] / lz; outM[9]  = _mTmp0[9] / lz; outM[10] = _mTmp0[10] / lz; outM[11] = 0;
        outM[12] = _mTmp0[12];     outM[13] = _mTmp0[13];     outM[14] = _mTmp0[14];     outM[15] = 1;
      }

      // Zero-GC per-frame retargeting from R16 `curPose` + `rig.mRoot` + `renderHipY` onto all 53 GLB bones
      function updateFromHeroRig(rig, sk, cp, animState, renderHipY) {
        if (!state.ready || !state.parsed || !rig || !cp) return;
        const parsed = state.parsed;
        const joints = parsed.joints;
        const topo = parsed.topoOrder;
        const restHipsY = state.restHipsY || 0.784;
        const r16PelvisY = (sk && Number.isFinite(sk.pelvisY) && sk.pelvisY > 0.2) ? sk.pelvisY : restHipsY;
        const userScale = (typeof window !== "undefined" && Number.isFinite(window.__GLB_PUPPET_SCALE__))
          ? Math.max(0.5, Math.min(2.5, window.__GLB_PUPPET_SCALE__))
          : 1.25;
        const baseScaleRatio = r16PelvisY / restHipsY;
        const scaleRatio = baseScaleRatio * userScale;
        const invScale = 1.0 / Math.max(0.25, baseScaleRatio);

        // Scale rig.mRoot uniformly by scaleRatio so 1.60m puppet aligns 1:1 with R16 ground & sword
        const mRoot = rig.mRoot;
        _mRootScaled[0]  = mRoot[0] * scaleRatio;  _mRootScaled[1]  = mRoot[1] * scaleRatio;  _mRootScaled[2]  = mRoot[2] * scaleRatio;  _mRootScaled[3]  = 0;
        _mRootScaled[4]  = mRoot[4] * scaleRatio;  _mRootScaled[5]  = mRoot[5] * scaleRatio;  _mRootScaled[6]  = mRoot[6] * scaleRatio;  _mRootScaled[7]  = 0;
        _mRootScaled[8]  = mRoot[8] * scaleRatio;  _mRootScaled[9]  = mRoot[9] * scaleRatio;  _mRootScaled[10] = mRoot[10] * scaleRatio; _mRootScaled[11] = 0;
        _mRootScaled[12] = mRoot[12];              _mRootScaled[13] = mRoot[13];              _mRootScaled[14] = mRoot[14];              _mRootScaled[15] = 1;

        // Precompute orthonormal inverse rotation of mRoot for two-hand hilt IK world->char conversion
        const useTwoHandIk = !!(animState && animState.twoHandSingleSword && animState.twoHandLocked && !animState.unarmedMode && rig.mShoulderL && rig.mElbowL && rig.mHandL);
        if (useTwoHandIk) {
          const rxLen = Math.hypot(mRoot[0], mRoot[1], mRoot[2]) || 1.0;
          const ryLen = Math.hypot(mRoot[4], mRoot[5], mRoot[6]) || 1.0;
          const rzLen = Math.hypot(mRoot[8], mRoot[9], mRoot[10]) || 1.0;
          _mInvRootRot[0] = mRoot[0] / rxLen; _mInvRootRot[1] = mRoot[4] / ryLen; _mInvRootRot[2]  = mRoot[8]  / rzLen; _mInvRootRot[3]  = 0;
          _mInvRootRot[4] = mRoot[1] / rxLen; _mInvRootRot[5] = mRoot[5] / ryLen; _mInvRootRot[6]  = mRoot[9]  / rzLen; _mInvRootRot[7]  = 0;
          _mInvRootRot[8] = mRoot[2] / rxLen; _mInvRootRot[9] = mRoot[6] / ryLen; _mInvRootRot[10] = mRoot[10] / rzLen; _mInvRootRot[11] = 0;
          _mInvRootRot[12] = 0;               _mInvRootRot[13] = 0;               _mInvRootRot[14] = 0;                 _mInvRootRot[15] = 1;
        }

        // Respect post-ground-plant & post-floor-collision renderHipY (AGENTS.md anti-sink invariant)
        const effHipY = Number.isFinite(renderHipY) ? renderHipY : (Number.isFinite(cp.hipY) ? cp.hipY : r16PelvisY);
        const hipX = (cp.hipX || 0) * invScale;
        const hipY = effHipY * invScale;
        const hipZ = (cp.hipZ || 0) * invScale;

        // Procedural 53-bone finger grip & Fireball cast hand state machine (zero per-frame GC)
        const hasSword = !!(animState && animState.swordVisible && !animState.unarmedMode);
        const isFireball13 = !!(animState && (animState.isFireball13 || (animState.attacking && animState.attackStage === 13)));
        const isDualWield = !!(hasSword && !animState.twoHandSingleSword && !isFireball13);
        const isTwoHand = !!(hasSword && animState.twoHandSingleSword && animState.twoHandLocked && !isFireball13);
        const inAction = !!(animState && (animState.attacking || animState.dashing));

        let tgtGripR = 0.08;
        let tgtGripL = 0.08;
        let tgtOpenL = 0.0;
        let tgtCupL = 0.0;
        if (isFireball13) {
          const fu = (animState && Number.isFinite(animState.attackProgress)) ? animState.attackProgress : 0.5;
          tgtGripR = hasSword ? 1.0 : 0.55;
          if (fu < 0.56) {
            tgtGripL = 0.16; tgtCupL = 0.85; tgtOpenL = 0.0;
            state.fingerMode = "fireball_charge";
          } else if (fu <= 0.86) {
            tgtGripL = 0.0; tgtCupL = 0.0; tgtOpenL = 1.0;
            state.fingerMode = "fireball_cast";
          } else {
            tgtGripL = hasSword ? 0.35 : 0.10;
            state.fingerMode = "fireball_recover";
          }
        } else if (isTwoHand) {
          tgtGripR = 1.0; tgtGripL = 1.0;
          state.fingerMode = "two_hand_grip";
        } else if (isDualWield) {
          tgtGripR = 1.0; tgtGripL = 1.0;
          state.fingerMode = "dual_wield_grip";
        } else if (hasSword) {
          tgtGripR = 1.0;
          tgtGripL = inAction ? 0.36 : 0.14;
          state.fingerMode = "one_hand_grip";
        } else if (inAction) {
          tgtGripR = 0.65; tgtGripL = 0.65;
          state.fingerMode = "unarmed_fist";
        } else {
          state.fingerMode = "relaxed_idle";
        }

        // Smooth exponential damping per hand (prevents snapping between grip modes)
        const damp = 0.28;
        state.fingerGripR += (tgtGripR - state.fingerGripR) * damp;
        state.fingerGripL += (tgtGripL - state.fingerGripL) * damp;
        state.fingerOpenL += (tgtOpenL - state.fingerOpenL) * damp;
        state.fingerCupL  += (tgtCupL  - state.fingerCupL)  * damp;
        const gR = state.fingerGripR;
        const gL = state.fingerGripL;
        const oL = state.fingerOpenL;
        const cL = state.fingerCupL;

        for (let ti = 0; ti < topo.length; ti++) {
          const jIdx = topo[ti];
          const jDef = joints[jIdx];
          const role = jDef.role;
          const outM = charWorldMats[jIdx];

          let rx = 0, ry = 0, rz = 0;
          if (role === JR_HIPS) {
            rx = (cp.hipRx || 0) + (cp.flipPitch || 0);
            ry = cp.hipRy || 0;
            rz = cp.hipRz || 0;
            _mat4FromCharEuler(outM, hipX, hipY, hipZ, rx, ry, rz);
          } else {
            let ikSrcMat = null;
            switch (role) {
              case JR_SPINE:
                rx = (cp.chRx || 0) * 0.42; ry = (cp.chRy || 0) * 0.42; rz = (cp.chRz || 0) * 0.42; break;
              case JR_CHEST:
                rx = (cp.chRx || 0) * 0.58; ry = (cp.chRy || 0) * 0.58; rz = (cp.chRz || 0) * 0.58; break;
              case JR_NECK:
                rx = cp.nkRx || 0; ry = cp.nkRy || 0; rz = cp.nkRz || 0; break;
              case JR_HEAD:
                rx = cp.hdRx || 0; ry = cp.hdRy || 0; rz = cp.hdRz || 0; break;
              case JR_SH_L:
                if (useTwoHandIk) ikSrcMat = rig.mShoulderL;
                else { rx = cp.aLRx || 0; ry = cp.aLRy || 0; rz = cp.aLRz || 0; }
                break;
              case JR_COR_SH_L:
                if (useTwoHandIk) {
                  // Follow 2-hand IK left shoulder orientation so shoulder cap never lags behind arm
                  ikSrcMat = rig.mShoulderL;
                } else {
                  rx = (cp.aLRx || 0) * 0.5; ry = (cp.aLRy || 0) * 0.5; rz = (cp.aLRz || 0) * 0.5;
                }
                break;
              case JR_EL_L:
                if (useTwoHandIk) ikSrcMat = rig.mElbowL;
                else rx = cp.eLRx || 0;
                break;
              case JR_TW_L:
                ry = useTwoHandIk ? 0.0 : (cp.hLRy || 0) * 0.5; break;
              case JR_HA_L:
                if (useTwoHandIk) ikSrcMat = rig.mHandL;
                else { rx = cp.hLRx || 0; ry = (cp.hLRy || 0) * 0.5; rz = cp.hLRz || 0; }
                break;
              case JR_SH_R:
                rx = cp.aRRx || 0; ry = cp.aRRy || 0; rz = cp.aRRz || 0; break;
              case JR_COR_SH_R:
                rx = (cp.aRRx || 0) * 0.5; ry = (cp.aRRy || 0) * 0.5; rz = (cp.aRRz || 0) * 0.5; break;
              case JR_EL_R:
                rx = cp.eRRx || 0; break;
              case JR_TW_R:
                ry = (cp.hRRy || 0) * 0.5; break;
              case JR_HA_R:
                rx = cp.hRRx || 0; ry = (cp.hRRy || 0) * 0.5; rz = cp.hRRz || 0; break;
              case JR_HIP_L:
                rx = cp.lLRx || 0; rz = cp.lLRz || 0; break;
              case JR_KNEE_L:
                rx = cp.kLRx || 0; break;
              case JR_COR_KNEE_L:
                rx = (cp.kLRx || 0) * 0.5; break;
              case JR_FOOT_L:
                rx = cp.fLRx || 0; rz = cp.fLRz || 0; break;
              case JR_HIP_R:
                rx = cp.lRRx || 0; rz = cp.lRRz || 0; break;
              case JR_KNEE_R:
                rx = cp.kRRx || 0; break;
              case JR_COR_KNEE_R:
                rx = (cp.kRRx || 0) * 0.5; break;
              case JR_FOOT_R:
                rx = cp.fRRx || 0; rz = cp.fRRz || 0; break;
              case JR_FINGER: {
                const pMult = _PHALANX_CURL[jDef.phalanxIdx];
                const fTight = _FINGER_TIGHT[jDef.fingerIdx];
                if (jDef.side < 0) {
                  // Right hand (-X, palm faces +X): +rz curls inward around hilt
                  rz = gR * pMult * fTight;
                } else {
                  // Left hand (+X, palm faces -X): -rz curls inward, +rz opens for Fireball cast
                  const curlL = gL * pMult * fTight + cL * 0.24 * pMult - oL * 0.42 * pMult;
                  rz = -curlL;
                  if (jDef.phalanxIdx === 0 && (oL > 0.005 || cL > 0.005)) {
                    rx = (oL + cL * 0.55) * _FINGER_SPLAY[jDef.fingerIdx];
                  }
                }
                break;
              }
              case JR_THUMB: {
                const tMult = _THUMB_PHALANX[jDef.phalanxIdx];
                if (jDef.side < 0) {
                  // Right thumb wraps inward (+ry, +rz, +rx) across hilt
                  ry = gR * 0.36 * tMult;
                  rz = gR * 0.22 * tMult;
                  rx = gR * 0.20 * tMult;
                } else {
                  // Left thumb wraps inward (-ry, -rz, +rx) or abducts open on Fireball cast
                  const tWrap = gL * tMult;
                  const tOpen = oL * tMult;
                  ry = -tWrap * 0.36 + tOpen * 0.26 - cL * 0.14 * tMult;
                  rz = -tWrap * 0.22 + tOpen * 0.18;
                  rx =  tWrap * 0.20 - tOpen * 0.16;
                }
                break;
              }
              default: break;
            }

            if (ikSrcMat && jDef.parentJoint >= 0) {
              const pM = charWorldMats[jDef.parentJoint];
              const ox = pM[0] * jDef.relPos[0] + pM[4] * jDef.relPos[1] + pM[8]  * jDef.relPos[2] + pM[12];
              const oy = pM[1] * jDef.relPos[0] + pM[5] * jDef.relPos[1] + pM[9]  * jDef.relPos[2] + pM[13];
              const oz = pM[2] * jDef.relPos[0] + pM[6] * jDef.relPos[1] + pM[10] * jDef.relPos[2] + pM[14];
              _mat4Mul(_mIkChar, _mInvRootRot, ikSrcMat);
              outM[0] = _mIkChar[0]; outM[1] = _mIkChar[1]; outM[2]  = _mIkChar[2];  outM[3]  = 0;
              outM[4] = _mIkChar[4]; outM[5] = _mIkChar[5]; outM[6]  = _mIkChar[6];  outM[7]  = 0;
              outM[8] = _mIkChar[8]; outM[9] = _mIkChar[9]; outM[10] = _mIkChar[10]; outM[11] = 0;
              outM[12] = ox;         outM[13] = oy;         outM[14] = oz;           outM[15] = 1;
            } else {
              _mat4FromCharEuler(_mRot, jDef.relPos[0], jDef.relPos[1], jDef.relPos[2], rx, ry, rz);
              if (jDef.parentJoint >= 0) {
                _mat4Mul(outM, charWorldMats[jDef.parentJoint], _mRot);
              } else {
                outM.set(_mRot);
              }
            }
          }

          // Final skinning matrix: WorldRootScaled * charWorld[j] * Translate(-restPos[j]) (zero-GC)
          const rp = jDef.restPos;
          _mat4Identity(_mTmp0);
          _mTmp0[12] = -rp[0];
          _mTmp0[13] = -rp[1];
          _mTmp0[14] = -rp[2];
          _mat4Mul(_mTmp1, outM, _mTmp0);
          _mat4Mul(jointPaletteViews[jIdx], _mRootScaled, _mTmp1);
        }

        if (state.handRJointIdx >= 0) _writeOrthonormalWorldHand(handRWorldMat, _mRootScaled, charWorldMats[state.handRJointIdx]);
        if (state.handLJointIdx >= 0) _writeOrthonormalWorldHand(handLWorldMat, _mRootScaled, charWorldMats[state.handLJointIdx]);

        device.queue.writeBuffer(jointPaletteBuf, 0, jointPaletteF32);
      }

      function drawOpaque(rPass) {
        if (!state.ready || !state.gpuPrims.length) return;
        rPass.setPipeline(opaquePipe);
        for (let i = 0; i < state.gpuPrims.length; i++) {
          const pr = state.gpuPrims[i];
          rPass.setBindGroup(1, pr.bg);
          rPass.setVertexBuffer(0, pr.vboPos);
          rPass.setVertexBuffer(1, pr.vboJoints);
          rPass.setVertexBuffer(2, pr.vboWeights);
          rPass.setIndexBuffer(pr.ibo, "uint32");
          rPass.drawIndexed(pr.indexCount, 1, 0, 0, 0);
        }
      }

      function drawShadow(shadowPass) {
        if (!shadowPipe || !state.ready || !state.gpuPrims.length) return;
        shadowPass.setPipeline(shadowPipe);
        shadowPass.setBindGroup(1, shadowJointsBG);
        for (let i = 0; i < state.gpuPrims.length; i++) {
          const pr = state.gpuPrims[i];
          shadowPass.setVertexBuffer(0, pr.vboPos);
          shadowPass.setVertexBuffer(1, pr.vboJoints);
          shadowPass.setVertexBuffer(2, pr.vboWeights);
          shadowPass.setIndexBuffer(pr.ibo, "uint32");
          shadowPass.drawIndexed(pr.indexCount, 1, 0, 0, 0);
        }
      }

      return {
        loadFromUrl,
        loadFromArrayBuffer,
        updateFromHeroRig,
        drawOpaque,
        drawShadow,
        getHandWorldMat(isRight) {
          if (!state.ready) return null;
          if (isRight) return state.handRJointIdx >= 0 ? handRWorldMat : null;
          return state.handLJointIdx >= 0 ? handLWorldMat : null;
        },
        isReady() { return state.ready; },
        getStatus() {
          return {
            status: state.status,
            ready: state.ready,
            url: state.url,
            error: state.error,
            joints: state.parsed ? state.parsed.joints.length : 0,
            primitives: state.gpuPrims.length,
            aoTextures: state.aoTextures.length,
            aoMipLevels: state.aoMipLevels,
            fingerMode: state.fingerMode,
            fingerGripR: Number(state.fingerGripR.toFixed(3)),
            fingerGripL: Number(state.fingerGripL.toFixed(3)),
            fingerOpenL: Number(state.fingerOpenL.toFixed(3)),
          };
        },
      };
    }

    window.ToramGlbHero = {
      DEFAULT_GLB_URL,
      parseGlbBinary,
      create: createGlbHeroRenderer,
    };
  })();
