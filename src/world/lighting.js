import { LIGHT_PRESETS } from '../core/state.js';
import { scene, hemiLight, dirLight } from '../core/scene.js';
import { state, charRoot, worldAnimeMats } from '../engine/toram-core.js';
import { shadowCatcherMat, moonMat, moonHaloMat } from './graveyard.js';

// =========================================================================
// LIGHTING PRESET SYNCHRONIZATION ACROSS SCENE & ANIME CEL SHADERS
// =========================================================================
export function syncAllLightUniforms() {
  const lp = LIGHT_PRESETS[state.lightMode];
  scene.background = new THREE.Color(lp.sky);
  scene.fog.color.setHex(lp.fog);
  if (lp.moonColor) {
    moonMat.color.setHex(lp.moonColor);
    moonHaloMat.color.setHex(lp.moonColor);
  }
  hemiLight.color.setHex(lp.hemiSky);
  hemiLight.groundColor.setHex(lp.hemiGround);
  dirLight.position.copy(lp.dir).multiplyScalar(26);
  shadowCatcherMat.opacity = lp.name === 'Night' ? 0.44 : 0.34;

  const updateMat = (m) => {
    if (m && m.isShaderMaterial && m.uniforms && m.uniforms.uLightDir) {
      m.uniforms.uLightDir.value.copy(lp.dir);
      if (m.uniforms.uShadowTint) m.uniforms.uShadowTint.value.copy(lp.shadowTint);
      if (m.uniforms.uRimColor) m.uniforms.uRimColor.value.copy(lp.rim);
    }
  };
  worldAnimeMats.forEach(updateMat);
  charRoot.traverse((node) => {
    if (!node.isMesh) return;
    const list = [];
    if (node.material) list.push(...(Array.isArray(node.material) ? node.material : [node.material]));
    if (node.userData.celMaterial) list.push(...(Array.isArray(node.userData.celMaterial) ? node.userData.celMaterial : [node.userData.celMaterial]));
    list.forEach(updateMat);
  });
}
