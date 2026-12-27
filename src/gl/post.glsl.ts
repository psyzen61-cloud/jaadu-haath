/** Faint coloured gas, drawn small and stretched up, so its cost is close to nothing. */
export const nebulaFragment = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 o;
uniform mat4 uInvViewProj; uniform vec3 uEye; uniform float uTime;
uniform vec3 uC0, uC1, uC2;
float h(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * n(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
void main() {
  vec4 w = uInvViewProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 d = normalize(w.xyz / w.w - uEye) * 2.2 + 20.0;
  float warp = fbm(d * 1.4 + uTime * 0.008);
  float a = smoothstep(0.46, 0.86, fbm(d * 1.1 + warp * 1.5));
  float b = smoothstep(0.48, 0.90, fbm(d * 1.7 - warp * 1.2 + 5.0));
  o = vec4(uC2 * a * 0.040 + uC1 * b * 0.030 + uC0 * a * b * 0.03, 1.0);
}
`

export const trailFragment = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D tNow, tPast; uniform float uKeep;
void main() {
  vec3 now = min(texture(tNow, vUv).rgb, vec3(40.0));
  vec3 past = max(texture(tPast, vUv).rgb * uKeep - 0.0012, 0.0);
  o = vec4(max(now, past), 1.0);
}
`

export const downFragment = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst;
vec3 s(float x, float y) { return texture(tSrc, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = s(0., 0.) * 0.125;
  c += (s(-2., 2.) + s(2., 2.) + s(-2., -2.) + s(2., -2.)) * 0.03125;
  c += (s(0., 2.) + s(-2., 0.) + s(2., 0.) + s(0., -2.)) * 0.0625;
  c += (s(-1., 1.) + s(1., 1.) + s(-1., -1.) + s(1., -1.)) * 0.125;
  if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.03, 0.55, l) / (1.0 + l * 0.12); }
  o = vec4(c, 1.0);
}
`
export const upFragment = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D tSrc, tBase; uniform vec2 uTexel; uniform float uSpread;
vec3 s(float x, float y) { return texture(tSrc, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = s(0., 0.) * 4.0 + (s(-1., 0.) + s(1., 0.) + s(0., 1.) + s(0., -1.)) * 2.0 + s(-1., 1.) + s(1., 1.) + s(-1., -1.) + s(1., -1.);
  o = vec4(texture(tBase, vUv).rgb + c / 16.0 * uSpread, 1.0);
}
`

export const compositeFragment = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D tScene, tBloom, tNebula;
uniform float uAspect, uBloom, uExposure, uTime, uFlash;
uniform vec4 uHoleScreen;   // uv.xy, shadow radius (in screen heights), strength
uniform vec4 uWave;         // uv.xy, ring radius, strength
uniform vec3 uC0, uC1, uC2;
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void main() {
  vec2 fit = vec2(uAspect, 1.0);
  vec2 uv = vUv;

  // Shock front bends the picture as it passes.
  vec2 wd = (uv - uWave.xy) * fit; float wr = length(wd) + 1e-4;
  float front = (wr - uWave.z) / 0.07;
  float bend = uWave.w * front * exp(-front * front);
  uv -= wd / wr / fit * bend * 0.075;

  // Gravitational lens around the black hole.
  vec2 d = (uv - uHoleScreen.xy) * fit; float r = length(d) + 1e-5;
  float R = uHoleScreen.z, on = uHoleScreen.w;
  float ein = R * 1.5;
  float pull = min(ein * ein / (r * r), 3.0) * on * (1.0 - smoothstep(R * 1.5, R * 9.0, r));
  vec2 lens = uHoleScreen.xy + d * (1.0 - pull) / fit;
  uv = R > 0.0 ? lens : uv;

  vec2 off = (vUv - 0.5) * (0.0012 + abs(bend) * 0.010 + uFlash * 0.005);
  vec3 c = vec3(texture(tScene, uv + off).r, texture(tScene, uv).g, texture(tScene, uv - off).b);
  vec3 b = vec3(texture(tBloom, uv + off * 2.0).r, texture(tBloom, uv).g, texture(tBloom, uv - off * 2.0).b);
  c += b * uBloom + texture(tNebula, uv).rgb;

  if (R > 0.0) {
    // The inner disc glows in the theme's hot colour instead of burning out to white.
    float inner = on * exp(-pow(max(r - R * 1.1, 0.0) / (R * 1.7), 2.0));
    float heat = max(c.r, max(c.g, c.b));
    c = mix(c, uC0 * uC0 * heat / (1.0 + heat * 0.45) * 1.15, inner * 0.88);
    float shadow = (1.0 - smoothstep(R * 0.96, R * 1.05, r)) * on;
    c *= 1.0 - shadow;
    float side = 0.62 + 0.38 * dot(d / r, normalize(vec2(-0.9, 0.35)));   // the approaching side is brighter
    float ring = exp(-pow((r - R * 1.09) / (R * 0.055), 2.0)) + 0.22 * exp(-max(r - R * 1.09, 0.0) / (R * 0.45)) * step(R * 1.09, r);
    c += (uC0 * 0.9 + 0.25) * ring * side * 1.7 * on;
  }

  c += (uC0 * 0.75 + 0.25) * uFlash * 0.85 * exp(-wr * 2.6);
  c += mix(uC1, uC2, 0.5) * abs(bend) * 0.12;

  float v = dot((vUv - 0.5) * vec2(min(uAspect, 1.4), 1.0), (vUv - 0.5) * vec2(min(uAspect, 1.4), 1.0));
  c *= 1.0 - 0.75 * smoothstep(0.12, 0.85, v);
  c *= uExposure;
  c = max(mix(vec3(dot(c, vec3(0.25, 0.6, 0.15))), c, 1.28), 0.0);   // neon, not pastel
  float peak = max(c.r, max(c.g, c.b));
  c += max(peak - 1.6, 0.0) * 0.10;                       // only true highlights burn to white
  c = 1.0 - exp(-c);
  c = pow(c, vec3(1.0 / 2.2));
  o = vec4(c + (grain(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 160.0, 1.0);
}
`
