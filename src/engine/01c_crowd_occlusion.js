  // ================= engine/01c_crowd_occlusion.js =================
  // ================= ENGINE: 1D SCREEN-SPACE HORIZON CROWD OCCLUSION =================
  // Zero-allocation 1D screen-space horizon Y-buffer in NDC space updated front-to-back
  // with conservative inner-core stamping and outer-bound testing.

  const TAG_CROWD_OCCLUDED = engineTags.registerTag('CROWD_OCCLUDED');
  const TAG_CROWD_SOFT_LOD = engineTags.registerTag('CROWD_SOFT_LOD');

  const CROWD_VISIBLE  = 0;
  const CROWD_SOFT_LOD = 1;
  const CROWD_OCCLUDED = 2;

  const _CROWD_MIN_COLUMNS       = 32;
  const _CROWD_MAX_COLUMNS       = 1024;
  const _CROWD_NEAR_W_EPS        = 0.05;
  const _CROWD_RIGHT_LEN_EPS     = 1e-5;
  const _CROWD_HORIZON_RESET_Y   = -2.0;

  const _CROWD_CORE_RADIUS_SCALE = 0.62;
  const _CROWD_CORE_HEIGHT_SCALE = 0.78;
  const _CROWD_TEST_RADIUS_SCALE = 1.05;
  const _CROWD_TEST_HEIGHT_SCALE = 1.05;

  function createCrowdOcclusionSystem(columns = 256) {
    const rawCols = typeof columns === 'number' && columns === columns ? (columns | 0) : 256;
    const safeCols = Math.max(_CROWD_MIN_COLUMNS, Math.min(_CROWD_MAX_COLUMNS, rawCols));

    const _horizonY = new Float32Array(safeCols);
    const _vp = new Float32Array(16);

    let _camRightX = 1.0;
    let _camRightZ = 0.0;
    let _enabled = true;
    let _hasFrame = false;

    let _vis = 0;
    let _soft = 0;
    let _occ = 0;

    // Scratch scalar outputs for zero-allocation projection
    let _projX = 0.0;
    let _projY = 0.0;

    const _stats = {
      enabled: true,
      visible: 0,
      softLod: 0,
      occluded: 0,
      columns: safeCols,
    };

    function _project(px, py, pz) {
      const w = _vp[3] * px + _vp[7] * py + _vp[11] * pz + _vp[15];
      if (w <= _CROWD_NEAR_W_EPS) {
        return false;
      }
      const invW = 1.0 / w;
      _projX = (_vp[0] * px + _vp[4] * py + _vp[8] * pz + _vp[12]) * invW;
      _projY = (_vp[1] * px + _vp[5] * py + _vp[9] * pz + _vp[13]) * invW;
      return true;
    }

    function beginFrame(vpMat16, viewMat16) {
      _vis = 0;
      _soft = 0;
      _occ = 0;
      _hasFrame = false;

      if (!_enabled || !vpMat16 || !viewMat16 || vpMat16.length < 16 || viewMat16.length < 16) {
        return;
      }

      _horizonY.fill(_CROWD_HORIZON_RESET_Y);

      for (let i = 0; i < 16; i++) {
        _vp[i] = vpMat16[i];
      }

      // Horizontal camera right vector from view matrix row 0 ([0, 4, 8]) -> XZ = (viewMat16[0], viewMat16[8])
      const rx = viewMat16[0];
      const rz = viewMat16[8];
      const rLen = Math.hypot(rx, rz);
      if (rLen >= _CROWD_RIGHT_LEN_EPS) {
        const invLen = 1.0 / rLen;
        _camRightX = rx * invLen;
        _camRightZ = rz * invLen;
      } else {
        _camRightX = 1.0;
        _camRightZ = 0.0;
      }

      _hasFrame = true;
    }

    function stamp(x, z, radius, height) {
      if (!_enabled || !_hasFrame) {
        return;
      }

      const coreR = radius * _CROWD_CORE_RADIUS_SCALE;
      const coreH = height * _CROWD_CORE_HEIGHT_SCALE;
      const offX = _camRightX * coreR;
      const offZ = _camRightZ * coreR;

      if (!_project(x - offX, coreH, z - offZ)) {
        return;
      }
      const leftX = _projX;
      const leftY = _projY;

      if (!_project(x + offX, coreH, z + offZ)) {
        return;
      }
      const rightX = _projX;
      const rightY = _projY;

      const minNdcX = leftX < rightX ? leftX : rightX;
      const maxNdcX = leftX > rightX ? leftX : rightX;

      const rawMin = Math.floor((minNdcX * 0.5 + 0.5) * safeCols);
      const rawMax = Math.floor((maxNdcX * 0.5 + 0.5) * safeCols);
      if (rawMax < 0 || rawMin >= safeCols) {
        return;
      }

      const c0 = rawMin < 0 ? 0 : rawMin;
      const c1 = rawMax >= safeCols ? safeCols - 1 : rawMax;
      const coreTopY = leftY < rightY ? leftY : rightY;

      for (let c = c0; c <= c1; c++) {
        if (coreTopY > _horizonY[c]) {
          _horizonY[c] = coreTopY;
        }
      }
    }

    function testAndStamp(x, z, radius, height, allowHardCull = true) {
      if (!_enabled || !_hasFrame) {
        _vis++;
        return CROWD_VISIBLE;
      }

      const testR = radius * _CROWD_TEST_RADIUS_SCALE;
      const testH = height * _CROWD_TEST_HEIGHT_SCALE;
      const offX = _camRightX * testR;
      const offZ = _camRightZ * testR;

      if (!_project(x - offX, testH, z - offZ)) {
        _vis++;
        return CROWD_VISIBLE;
      }
      const leftX = _projX;
      const leftY = _projY;

      if (!_project(x + offX, testH, z + offZ)) {
        _vis++;
        return CROWD_VISIBLE;
      }
      const rightX = _projX;
      const rightY = _projY;

      const minNdcX = leftX < rightX ? leftX : rightX;
      const maxNdcX = leftX > rightX ? leftX : rightX;

      const rawMin = Math.floor((minNdcX * 0.5 + 0.5) * safeCols);
      const rawMax = Math.floor((maxNdcX * 0.5 + 0.5) * safeCols);
      if (rawMax < 0 || rawMin >= safeCols) {
        _vis++;
        return CROWD_VISIBLE;
      }

      const c0 = rawMin < 0 ? 0 : rawMin;
      const c1 = rawMax >= safeCols ? safeCols - 1 : rawMax;
      const totalCols = c1 - c0 + 1;
      if (totalCols <= 0) {
        _vis++;
        return CROWD_VISIBLE;
      }

      const testTopY = leftY > rightY ? leftY : rightY;
      let coveredCols = 0;
      for (let c = c0; c <= c1; c++) {
        if (_horizonY[c] >= testTopY) {
          coveredCols++;
        }
      }

      if (coveredCols === totalCols && allowHardCull) {
        _occ++;
        return CROWD_OCCLUDED;
      }

      if (coveredCols * 100 >= totalCols * 55) {
        _soft++;
        stamp(x, z, radius, height);
        return CROWD_SOFT_LOD;
      }

      _vis++;
      stamp(x, z, radius, height);
      return CROWD_VISIBLE;
    }

    function setEnabled(b) {
      _enabled = Boolean(b);
    }

    function isEnabled() {
      return _enabled;
    }

    function getColumnCount() {
      return safeCols;
    }

    function getStats(out) {
      const target = out || _stats;
      target.enabled = _enabled;
      target.visible = _vis;
      target.softLod = _soft;
      target.occluded = _occ;
      target.columns = safeCols;
      return target;
    }

    function dispose() {
      _horizonY.fill(_CROWD_HORIZON_RESET_Y);
      _vp.fill(0);
      _hasFrame = false;
      _vis = 0;
      _soft = 0;
      _occ = 0;
    }

    return {
      beginFrame,
      stamp,
      testAndStamp,
      setEnabled,
      isEnabled,
      getColumnCount,
      getStats,
      dispose,
    };
  }


