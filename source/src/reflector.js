import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

// The stock three.js reflector shader with a soft blur stretched up and down,
// the way polished concrete smears what stands on it. The blur also hides the
// stair-step edges of the half-resolution reflection.
const SoftReflectorShader = {
  name: 'SoftReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    texel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
  },
  vertexShader: Reflector.ReflectorShader.vertexShader,
  fragmentShader: /* glsl */`
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform vec2 texel;
    varying vec4 vUv;
    #include <logdepthbuf_pars_fragment>
    float blendOverlay(float base, float blend) {
      return base < 0.5 ? (2.0 * base * blend) : (1.0 - 2.0 * (1.0 - base) * (1.0 - blend));
    }
    vec3 blendOverlay(vec3 base, vec3 blend) {
      return vec3(blendOverlay(base.r, blend.r), blendOverlay(base.g, blend.g), blendOverlay(base.b, blend.b));
    }
    void main() {
      #include <logdepthbuf_fragment>
      vec2 uv = vUv.xy / vUv.w;
      vec3 sum = texture2D(tDiffuse, uv).rgb;
      float wsum = 1.0;
      for (int i = 1; i < 16; i++) {
        float fi = float(i);
        float r = sqrt(fi / 15.0);
        float a = fi * 2.39996323;
        vec2 o = vec2(cos(a), sin(a)) * r * vec2(2.5, 7.0) * texel;
        float w = 1.0 - 0.55 * r;
        sum += texture2D(tDiffuse, uv + o).rgb * w;
        wsum += w;
      }
      gl_FragColor = vec4(blendOverlay(sum / wsum, color), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

export function floorReflector(geometry, color) {
  const r = new Reflector(geometry, { color, textureWidth: 512, textureHeight: 512, clipBias: 0.003, multisample: 0, shader: SoftReflectorShader });
  r.resize = (w, h) => {
    r.getRenderTarget().setSize(w, h);
    r.material.uniforms.texel.value.set(1 / w, 1 / h);
  };
  return r;
}
