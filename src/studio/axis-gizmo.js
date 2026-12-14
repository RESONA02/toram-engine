import { state, studioRefs } from './state.js';
import { perspCamera, orthoCamera, camLerp } from './viewport.js';

// =========================================================
// INTERACTIVE 3D AXIS ORIENTATION GIZMO (Blender / Godot Style)
// =========================================================

const GIZMO_SIZE = 96;
const HALF = GIZMO_SIZE / 2;
const AXIS_LEN = 31;
const POS_RADIUS = 10.5;
const NEG_RADIUS = 8.5;

const AXES = [
  { id: '+X', label: 'X',  dir: new THREE.Vector3( 1,  0,  0), color: '#ff3653', darkBg: 'rgba(92, 24, 36, 0.58)',  positive: true,  theta:  Math.PI / 2, phi: Math.PI / 2 },
  { id: '-X', label: '-X', dir: new THREE.Vector3(-1,  0,  0), color: '#ff3653', darkBg: 'rgba(62, 24, 34, 0.50)',  positive: false, theta: -Math.PI / 2, phi: Math.PI / 2 },
  { id: '+Y', label: 'Y',  dir: new THREE.Vector3( 0,  1,  0), color: '#8adb00', darkBg: 'rgba(54, 78, 22, 0.58)',  positive: true,  theta:  null,        phi: 0.08 },
  { id: '-Y', label: '-Y', dir: new THREE.Vector3( 0, -1,  0), color: '#8adb00', darkBg: 'rgba(46, 62, 22, 0.50)',  positive: false, theta:  null,        phi: Math.PI - 0.08 },
  { id: '+Z', label: 'Z',  dir: new THREE.Vector3( 0,  0,  1), color: '#2c8fff', darkBg: 'rgba(24, 54, 92, 0.58)',  positive: true,  theta:  0,           phi: Math.PI / 2 },
  { id: '-Z', label: '-Z', dir: new THREE.Vector3( 0,  0, -1), color: '#2c8fff', darkBg: 'rgba(24, 42, 70, 0.50)',  positive: false, theta:  Math.PI,     phi: Math.PI / 2 }
];

const _invQuat = new THREE.Quaternion();
const _v = new THREE.Vector3();

let canvas = null;
let ctx = null;
let projected = [];
let hoveredId = null;
let isPointerDown = false;
let isDragging = false;
let downX = 0;
let downY = 0;
let prevX = 0;
let prevY = 0;
let isCanvasHover = false;

function getGizmoCamera() {
  if (state.camView === 'Persp' || state.camView === 'Quad') return perspCamera;
  return orthoCamera;
}

function hitTest(clientX, clientY) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  // Iterate front-to-back (end of depth-sorted array first)
  for (let i = projected.length - 1; i >= 0; i--) {
    const p = projected[i];
    const r = (p.axis.positive ? POS_RADIUS : NEG_RADIUS) + 3;
    const dx = mx - p.sx;
    const dy = my - p.sy;
    if (dx * dx + dy * dy <= r * r) return p.axis;
  }
  return null;
}

function normalizeAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function snapCameraToAxis(axis) {
  if (!axis) return;
  if (state.camView !== 'Persp' && window.TORAM_ENGINE && window.TORAM_ENGINE.setCameraView) {
    window.TORAM_ENGINE.setCameraView('Persp');
  }

  let targetTheta = axis.theta !== null ? axis.theta : studioRefs.camTheta;
  let targetPhi = axis.phi;

  // Clicking the already-aligned positive axis flips cleanly to its opposite pole (Blender/Godot behavior)
  const curPhi = studioRefs.camPhi;
  const curTheta = normalizeAngle(studioRefs.camTheta);
  if (axis.theta === null) {
    if (Math.abs(curPhi - axis.phi) < 0.08) {
      targetPhi = axis.id === '+Y' ? Math.PI - 0.08 : 0.08;
    }
  } else {
    const dT = Math.abs(normalizeAngle(targetTheta - curTheta));
    if (dT < 0.08 && Math.abs(curPhi - targetPhi) < 0.08) {
      targetTheta = normalizeAngle(targetTheta + Math.PI);
    }
  }

  camLerp.theta = targetTheta;
  camLerp.phi = targetPhi;
  camLerp.dist = studioRefs.camDist;
  camLerp.target.copy(camLerp.curTarget);
  camLerp.active = true;
}

export function initAxisGizmo() {
  canvas = document.getElementById('axisGizmoCanvas');
  if (!canvas) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = GIZMO_SIZE * dpr;
  canvas.height = GIZMO_SIZE * dpr;
  canvas.style.width = `${GIZMO_SIZE}px`;
  canvas.style.height = `${GIZMO_SIZE}px`;
  ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  canvas.addEventListener('pointerenter', () => { isCanvasHover = true; });
  canvas.addEventListener('pointerleave', () => {
    isCanvasHover = false;
    if (!isDragging) {
      hoveredId = null;
      canvas.style.cursor = 'grab';
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    isPointerDown = true;
    isDragging = false;
    downX = e.clientX;
    downY = e.clientY;
    prevX = e.clientX;
    prevY = e.clientY;
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (isPointerDown) {
      e.stopPropagation();
      const totalDist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (!isDragging && totalDist > 4) {
        isDragging = true;
        if (state.camView !== 'Persp' && window.TORAM_ENGINE && window.TORAM_ENGINE.setCameraView) {
          window.TORAM_ENGINE.setCameraView('Persp');
        }
        camLerp.active = false;
        canvas.style.cursor = 'grabbing';
      }
      if (isDragging) {
        const dx = e.clientX - prevX;
        const dy = e.clientY - prevY;
        prevX = e.clientX;
        prevY = e.clientY;
        studioRefs.camTheta -= dx * 0.012;
        studioRefs.camPhi = Math.max(0.08, Math.min(Math.PI - 0.08, studioRefs.camPhi - dy * 0.010));
      }
      return;
    }

    const hit = hitTest(e.clientX, e.clientY);
    hoveredId = hit ? hit.id : null;
    canvas.style.cursor = hit ? 'pointer' : 'grab';
  });

  const endPointer = (e) => {
    if (!isPointerDown) return;
    e.stopPropagation();
    const wasDragging = isDragging;
    isPointerDown = false;
    isDragging = false;
    if (canvas.releasePointerCapture) {
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    }
    if (!wasDragging) {
      const hit = hitTest(e.clientX, e.clientY);
      if (hit) snapCameraToAxis(hit);
    }
    const hitAfter = hitTest(e.clientX, e.clientY);
    hoveredId = hitAfter ? hitAfter.id : null;
    canvas.style.cursor = hitAfter ? 'pointer' : 'grab';
  };

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
}

export function updateAxisGizmo() {
  if (!ctx || !canvas) return;
  const cam = getGizmoCamera();
  if (!cam) return;

  cam.updateMatrixWorld();
  _invQuat.copy(cam.quaternion).invert();

  projected = AXES.map((axis) => {
    _v.copy(axis.dir).applyQuaternion(_invQuat);
    return {
      axis,
      vx: _v.x,
      vy: _v.y,
      vz: _v.z,
      sx: HALF + _v.x * AXIS_LEN,
      sy: HALF - _v.y * AXIS_LEN
    };
  });

  // Sort back-to-front by view-space Z (higher vz = closer to viewer)
  projected.sort((a, b) => a.vz - b.vz);

  ctx.clearRect(0, 0, GIZMO_SIZE, GIZMO_SIZE);

  // Subtle circular studio backdrop when hovered or dragging
  if (isCanvasHover || isDragging) {
    ctx.beginPath();
    ctx.arc(HALF, HALF, HALF - 3, 0, Math.PI * 2);
    ctx.fillStyle = isDragging ? 'rgba(26, 30, 37, 0.56)' : 'rgba(26, 30, 37, 0.36)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(116, 134, 158, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Draw depth-sorted stems & axis balls
  for (let i = 0; i < projected.length; i++) {
    const p = projected[i];
    const { axis, sx, sy, vz } = p;
    const isHov = hoveredId === axis.id;
    const depthAlpha = vz < -0.15 ? 0.55 : 1.0;

    // Positive axes draw crisp connecting stems from center to circle edge
    if (axis.positive) {
      const dx = sx - HALF;
      const dy = sy - HALF;
      const len = Math.hypot(dx, dy);
      if (len > 2) {
        const endRatio = Math.max(0, (len - POS_RADIUS + 1) / len);
        ctx.save();
        ctx.globalAlpha = depthAlpha;
        ctx.beginPath();
        ctx.moveTo(HALF, HALF);
        ctx.lineTo(HALF + dx * endRatio, HALF + dy * endRatio);
        ctx.strokeStyle = axis.color;
        ctx.lineWidth = isHov ? 3 : 2.3;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw axis circle
    const baseR = axis.positive ? POS_RADIUS : NEG_RADIUS;
    const r = isHov ? baseR + 1.4 : baseR;

    ctx.save();
    ctx.globalAlpha = isHov ? 1.0 : depthAlpha;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);

    if (axis.positive) {
      ctx.fillStyle = axis.color;
      ctx.fill();
      if (isHov) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.fillStyle = '#0e1116';
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(axis.label, sx, sy + 0.5);
    } else {
      ctx.fillStyle = isHov ? axis.color : axis.darkBg;
      ctx.fill();
      ctx.strokeStyle = isHov ? '#ffffff' : axis.color;
      ctx.lineWidth = isHov ? 1.8 : 1.7;
      ctx.stroke();
      if (isHov) {
        ctx.fillStyle = '#0e1116';
        ctx.font = '700 9.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(axis.label, sx, sy + 0.5);
      }
    }
    ctx.restore();
  }
}
