// The police helicopter's searchlight: a blue-white spot sweeping the ground from
// above, with a faint beam through the rain. The helicopter itself is never drawn.
//
//   const light = new HeliSearchlight(scene);
//   light.update(dt, { heli: {x, y, z}, aim: {x, z}, on: true, flash });
//   light.locked(x, z)   // is (x, z) inside the bright spot?
import * as THREE from 'three';

export class HeliSearchlight {
  constructor(scene, { color = 0xd6e6ff, angle = 0.19 } = {}) {
    this.angle = angle;
    this.spot = new THREE.SpotLight(color, 0, 0, angle, 0.45, 2);
    this.spot.position.set(0, 60, 0);
    scene.add(this.spot, this.spot.target);
    // visible beam: an open cone, brightest near the lamp, fading towards the ground
    const geo = new THREE.CylinderGeometry(0.35, 1, 1, 40, 12, true);
    geo.translate(0, -0.5, 0);             // apex (lamp) at y = 0, base at y = -1
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: 0 }, uTime: { value: 0 } },
      vertexShader: `
        varying float vH; varying vec3 vN; varying vec3 vView; varying vec3 vPos;
        void main() {
          vH = -position.y; vPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal); vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uStrength; uniform float uTime;
        varying float vH; varying vec3 vN; varying vec3 vView; varying vec3 vPos;
        void main() {
          float edge = pow(abs(dot(vN, vView)), 1.6);          // soft sides, denser in the middle
          float along = (1.0 - vH) * 0.85 + 0.15;              // fades towards the ground
          float rain = 0.75 + 0.25 * sin(vPos.y * 90.0 + uTime * 40.0 + vPos.x * 30.0);  // drops glinting in the beam
          gl_FragColor = vec4(uColor * edge * along * rain * uStrength, 1.0);
        }`,
    });
    this.beam = new THREE.Mesh(geo, this.beamMat);
    this.beam.frustumCulled = false;
    scene.add(this.beam);
    this.aim = new THREE.Vector3();
    this._t = 0;
    this.level = 0;           // 0..1 how lit (fades on and off)
  }

  update(dt, { heli, aim, on = true, flash = 0 }) {
    this._t += dt;
    this.level += ((on ? 1 : 0) - this.level) * Math.min(1, dt * 2);
    const lv = this.level;
    this.spot.position.set(heli.x, heli.y, heli.z);
    // the operator's hand: a little wobble
    const wob = 0.9;
    this.aim.set(aim.x + Math.sin(this._t * 1.7) * wob, 0, aim.z + Math.cos(this._t * 1.3) * wob);
    this.spot.target.position.copy(this.aim);
    this.spot.target.updateMatrixWorld();
    const L = Math.hypot(heli.x - this.aim.x, heli.y, heli.z - this.aim.z);
    this.spot.intensity = lv * 4.5e4 * (1 - flash * 0.5);
    this.spot.visible = lv > 0.01;
    // beam mesh from the lamp to the ground spot
    const r = Math.tan(this.angle) * L;
    this.beam.position.set(heli.x, heli.y, heli.z);
    this.beam.scale.set(r, L, r);
    const dir = new THREE.Vector3(this.aim.x - heli.x, -heli.y, this.aim.z - heli.z).normalize();
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    this.beamMat.uniforms.uStrength.value = lv * 0.11;
    this.beamMat.uniforms.uTime.value = this._t;
    this.beam.visible = lv > 0.01;
    this.radius = r;
  }

  /** True if the ground point (x, z) is inside the lit spot. */
  locked(x, z) { return this.level > 0.5 && Math.hypot(x - this.aim.x, z - this.aim.z) < Math.max(4, this.radius * 0.9); }
}
