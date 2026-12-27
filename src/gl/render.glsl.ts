import { MAX_STARS } from './simulation.glsl.ts'

const palette = /* glsl */ `
uniform vec3 uC0, uC1, uC2;
vec3 ramp(float t) { return t < 0.5 ? mix(uC0, uC1, smoothstep(0.08, 0.5, t)) : mix(uC1, uC2, smoothstep(0.5, 0.88, t)); }
`

export const particleVertex = /* glsl */ `
precision highp float;
uniform sampler2D tPos, tVel, tSeed;
uniform float uPx, uGain, uTime, uBeat, uNovaHeat;
uniform vec4 uStars[${MAX_STARS}];
uniform vec4 uHole;
${palette}
in vec2 ref;
out vec3 vColor;
out float vSoft;
void main() {
  vec4 P = texture(tPos, ref), V = texture(tVel, ref), s = texture(tSeed, ref);
  float glow = V.w;
  float speed = length(V.xyz);
  float h = fract(s.x * 91.7 + s.y * 37.3);
  bool dust = h > 0.982;                                 // a few big soft puffs read as gas
  float size = dust ? 0.62 + s.z * 0.55 : 0.020 + 0.030 * pow(s.z, 5.0) + 0.05 * pow(h, 60.0);

  vec3 c = ramp(clamp(P.w + (s.z - 0.5) * 0.16, 0.0, 1.0));
  float heat = smoothstep(2.5, 13.0, speed);
  c = mix(c, uC0 * 1.25 + 0.18, heat * 0.3);
  float lum = glow * (0.5 + 0.5 * h) * (0.8 + 0.2 * sin(uTime * (1.0 + 3.0 * s.w) + s.x * 60.0));
  lum *= 1.0 + heat * 1.5 + uBeat * 0.55 + uNovaHeat * 0.7;

  if (uHole.w > 0.01) {                                  // inner disc runs hot
    float r = distance(P.xyz, uHole.xyz);
    float n = uHole.w * exp(-pow(max(r - 0.55, 0.0) / 0.9, 2.0));
    c = mix(c, mix(uC1, uC0, 1.0 - smoothstep(0.7, 1.7, r)), n * 0.8);
    lum *= 1.0 - n * 0.35;
  }
  for (int i = 0; i < ${MAX_STARS}; i++) {
    vec3 d = P.xyz - uStars[i].xyz;
    lum += uStars[i].w * 0.8 * exp(-dot(d, d) * 2.2);
  }

  vec4 mv = modelViewMatrix * vec4(P.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = size * uPx / max(-mv.z, 0.5);
  float shown = clamp(px, 1.6, dust ? 90.0 : 14.0);
  lum *= min(1.0, (px * px) / (shown * shown) + 0.12);
  lum *= dust ? 0.011 : 0.62;
  vColor = c * lum * uGain;
  vSoft = dust ? 1.0 : 0.0;
  gl_PointSize = shown;
}
`
export const particleFragment = /* glsl */ `
precision highp float;
in vec3 vColor;
in float vSoft;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float a = mix(exp(-r2 * 2.6), 1.0 - r2, vSoft);
  o = vec4(vColor * a * (1.0 - r2 * r2), 1.0);
}
`

export const starVertex = /* glsl */ `
uniform vec4 uStars[${MAX_STARS}];
uniform float uPx, uTime;
in float slot;
out float vMass, vPhase;
void main() {
  vec4 s = uStars[int(slot)];
  vMass = s.w; vPhase = uTime * 0.9 + slot * 2.1;
  vec4 mv = modelViewMatrix * vec4(s.xyz, 1.0);
  gl_Position = s.w > 0.01 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = min((0.9 + 2.1 * sqrt(max(s.w, 0.0))) * uPx / max(-mv.z, 0.5), 512.0);
}
`
export const starFragment = /* glsl */ `
precision highp float;
${palette}
in float vMass, vPhase;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float fade = (1.0 - r) * (1.0 - r);
  float core = exp(-r * r * 260.0) * 9.0 + exp(-r * 13.0) * 1.6;
  float beam = exp(-abs(q.y) * 85.0) * exp(-abs(q.x) * 4.2) + exp(-abs(q.x) * 85.0) * exp(-abs(q.y) * 5.6);
  vec2 d = mat2(0.7071, -0.7071, 0.7071, 0.7071) * q;
  beam += 0.32 * (exp(-abs(d.y) * 95.0) * exp(-abs(d.x) * 9.0) + exp(-abs(d.x) * 95.0) * exp(-abs(d.y) * 9.0));
  float ring = exp(-pow((r - 0.34 - 0.02 * sin(vPhase * 2.0)) * 34.0, 2.0)) * 0.10;
  float puff = 0.92 + 0.08 * sin(vPhase * 3.0);
  vec3 c = vec3(1.0) * core + mix(uC0, uC1, smoothstep(0.02, 0.5, r)) * (beam * 1.7 + exp(-r * 5.0) * 0.55) + uC2 * ring;
  o = vec4(c * fade * puff * min(vMass, 1.4), 1.0);
}
`

export const skyVertex = /* glsl */ `
in float mag;
uniform float uTime, uDpr;
out float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (1.0 + 1.7 * mag) * uDpr;
  vA = (0.05 + 0.5 * mag * mag) * (0.75 + 0.25 * sin(uTime * (0.5 + mag * 2.0) + position.x));
}
`
export const skyFragment = /* glsl */ `
precision highp float;
in float vA; out vec4 o;
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; o = vec4(vec3(0.82, 0.9, 1.0) * vA * exp(-dot(q, q) * 2.0), 1.0); }
`

/** The tracked hand, drawn as a constellation. Positions are already in clip space. */
export const handVertex = /* glsl */ `
in vec4 joint;           // x, y, size, alpha
uniform float uDpr;
out float vA; out float vT;
void main() { gl_Position = vec4(joint.xy, 0.0, 1.0); gl_PointSize = joint.z * uDpr; vA = joint.w; vT = joint.z; }
`
export const handFragment = /* glsl */ `
precision highp float;
${palette}
uniform float uLine;
in float vA; in float vT; out vec4 o;
void main() {
  if (uLine > 0.5) { o = vec4(uC1 * vA * 0.30, 1.0); return; }
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  o = vec4((mix(uC1, uC0, smoothstep(10.0, 16.0, vT)) * exp(-r2 * 4.0) + exp(-r2 * 26.0)) * vA * (1.0 - r2), 1.0);
}
`
