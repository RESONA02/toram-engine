import { LIGHT_PRESETS } from './state.js';

// =========================================================================
// 3. THREE.JS SCENE, CAMERA & RENDERER
// =========================================================================
export const viewportEl = document.getElementById('viewport');
export const scene = new THREE.Scene();
scene.background = new THREE.Color(LIGHT_PRESETS[0].sky);
scene.fog = new THREE.FogExp2(LIGHT_PRESETS[0].fog, 0.032);

export const camera = new THREE.PerspectiveCamera(33, window.innerWidth / window.innerHeight, 0.08, 185);
export const targetMaxPR = 2;
export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, targetMaxPR));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewportEl.appendChild(renderer.domElement);

export const hemiLight = new THREE.HemisphereLight(LIGHT_PRESETS[0].hemiSky, LIGHT_PRESETS[0].hemiGround, 0.9);
scene.add(hemiLight);

// Single Crisp Real-Time Shadow Caster (Static Arena Frustum = Zero Texel Shimmering/Flicker!)
export const dirLight = new THREE.DirectionalLight(0xfff6e5, 1.0);
dirLight.position.copy(LIGHT_PRESETS[0].dir).multiplyScalar(26);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
dirLight.shadow.camera.near = 4.0;
dirLight.shadow.camera.far = 68;
export const sExt = 18.5;
dirLight.shadow.camera.left = -sExt;
dirLight.shadow.camera.right = sExt;
dirLight.shadow.camera.top = sExt;
dirLight.shadow.camera.bottom = -sExt;
dirLight.shadow.bias = -0.00045;
dirLight.shadow.normalBias = 0.024;
dirLight.shadow.radius = 1.15;
scene.add(dirLight);
scene.add(dirLight.target);

export const clock = new THREE.Clock();
