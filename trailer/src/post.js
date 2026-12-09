// Film pipeline: each output frame is the average of several sub-frames spread
// over a 180° shutter (natural motion blur) with sub-pixel jitter (anti-aliasing),
// then graded: midnight-blue shadows, restrained environment saturation with the
// police red/blue kept, soft vignette, fine film grain, 2:1 letterbox, titles.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';

const QUAD_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class FilmPost {
  constructor(renderer, scene, camera, W, H, { letterbox = 2.0 } = {}) {
    this.renderer = renderer; this.W = W; this.H = H; this.camera = camera;
    const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType }));
    composer.renderToScreen = false;
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main() { vec4 c = texture2D(tDiffuse, vUv);
          if (!(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b)) c = vec4(0.0);
          gl_FragColor = vec4(min(c.rgb, vec3(48.0)), 1.0); }`,
    }));
    this.bokeh = new BokehPass(scene, camera, { focus: 3, aperture: 0.01, maxblur: 0.01 });
    this.bokeh.enabled = false;
    composer.addPass(this.bokeh);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.6, 0.4, 5.0);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    composer.setSize(W, H);
    this.composer = composer;

    this.accum = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
    this.quadScene = new THREE.Scene(); this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.quadScene.add(this.quad);
    this.accMat = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uW: { value: 1 } }, vertexShader: QUAD_VERT,
      fragmentShader: 'uniform sampler2D tSrc; uniform float uW; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tSrc, vUv).rgb * uW, 1.0); }',
      blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
    });

    this.textCanvas = document.createElement('canvas'); this.textCanvas.width = W; this.textCanvas.height = H;
    this.textTex = new THREE.CanvasTexture(this.textCanvas); this.textTex.colorSpace = THREE.NoColorSpace;
    this.textTex.premultiplyAlpha = true; this.textTex.minFilter = THREE.LinearFilter; this.textTex.generateMipmaps = false;
    const visH = (W / letterbox) / H;
    this.gradeMat = new THREE.ShaderMaterial({
      uniforms: {
        tAcc: { value: this.accum.texture }, tText: { value: this.textTex }, uText: { value: 0 },
        uExposure: { value: 1 }, uPic: { value: 1 }, uWhite: { value: 0 }, uSat: { value: 0.78 }, uSeed: { value: 0 },
        uBars: { value: (1 - visH) / 2 }, uRes: { value: new THREE.Vector2(W, H) }, uVig: { value: 0.32 }, uBlack: { value: 0.012 },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */`
        uniform sampler2D tAcc, tText; uniform float uText, uPic, uExposure, uWhite, uSat, uSeed, uBars, uVig, uBlack; uniform vec2 uRes;
        varying vec2 vUv;
        float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
        void main() {
          vec3 c = texture2D(tAcc, vUv).rgb * uPic;
          // grade (display-referred): cool lift in the shadows, gentle filmic contrast
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
          // keep the strongly coloured police reds / blues, desaturate the rest
          float hueRB = max(c.r - max(c.g, c.b), c.b - max(c.r, c.g));
          float sat = mix(uSat, 1.12, smoothstep(0.08, 0.35, hueRB) * smoothstep(0.05, 0.25, chroma));
          c = mix(vec3(l), c, sat);
          c = c * vec3(0.97, 1.0, 1.05);                             // cold steel
          c += vec3(0.004, 0.009, 0.02) * (1.0 - smoothstep(0.0, 0.25, l));   // midnight-blue shadows
          c = max(c - uBlack * 0.5, 0.0) / (1.0 - uBlack * 0.5);
          c = c * c * (3.0 - 2.0 * c) * 0.25 + c * 0.75;              // a little S-curve
          // warm, restrained highlights (sodium lamps, exhaust heat)
          c += vec3(0.02, 0.008, 0.0) * smoothstep(0.6, 1.0, l);
          // vignette
          vec2 q = vUv - 0.5; q.x *= uRes.x / uRes.y;
          c *= 1.0 - uVig * smoothstep(0.35, 1.05, length(q));
          // titles over the picture
          vec4 tx = texture2D(tText, vUv);
          c = c * (1.0 - tx.a * uText) + tx.rgb * uText;
          c = c * uExposure + vec3(uWhite);
          // film grain (stronger in the mids), then dither
          float g = hash(vUv * uRes + uSeed * 91.7) - 0.5;
          c += g * 0.032 * (0.35 + 0.65 * smoothstep(0.0, 0.25, l) * (1.0 - smoothstep(0.6, 1.0, l)));
          c += (hash(vUv * uRes + uSeed * 13.1 + 7.0) - 0.5) / 255.0;
          // letterbox
          if (vUv.y < uBars || vUv.y > 1.0 - uBars) c = vec3(0.0);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
  }

  setDof(dof) {
    if (!dof) { this.bokeh.enabled = false; return; }
    this.bokeh.enabled = true;
    const u = this.bokeh.uniforms;
    u.focus.value = dof.focus; u.aperture.value = dof.a; u.maxblur.value = dof.m;
  }

  beginFrame() {
    const r = this.renderer;
    r.setRenderTarget(this.accum); r.setClearColor(0x000000, 1); r.clear(true, false, false); r.setRenderTarget(null);
  }
  addSubframe(weight) {
    this.composer.render();
    const r = this.renderer;
    this.accMat.uniforms.tSrc.value = this.composer.readBuffer.texture;
    this.accMat.uniforms.uW.value = weight;
    this.quad.material = this.accMat;
    r.setRenderTarget(this.accum); r.autoClear = false; r.render(this.quadScene, this.quadCam); r.autoClear = true; r.setRenderTarget(null);
  }
  finish({ exposure = 1, pic = 1, white = 0, sat = 0.78, seed = 0, text = 0, black = 0.012 } = {}) {
    const u = this.gradeMat.uniforms;
    u.uExposure.value = exposure; u.uPic.value = pic; u.uWhite.value = white; u.uSat.value = sat; u.uSeed.value = seed; u.uText.value = text; u.uBlack.value = black;
    if (text > 0) this.textTex.needsUpdate = true;
    this.quad.material = this.gradeMat;
    const r = this.renderer; r.setRenderTarget(null); r.render(this.quadScene, this.quadCam);
  }
}
