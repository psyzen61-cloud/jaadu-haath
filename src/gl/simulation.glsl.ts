/** One pass writes both textures: position.xyz + tone, velocity.xyz + brightness. */
export const MAX_STARS = 8

export const simFragment = /* glsl */ `
precision highp float;
precision highp sampler2D;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;
in vec2 vUv;

uniform sampler2D tPos, tVel, tSeed;
uniform float uTime, uDt, uThemeA, uThemeB, uMorph, uSpin, uChaos, uReset;
uniform vec4 uStars[${MAX_STARS}];   // xyz, mass
uniform vec4 uHole;                  // xyz, strength
uniform vec4 uNova;                  // xyz, age in seconds
uniform float uNovaPower;
uniform vec3 uAxis, uCenter;
uniform float uStretch;              // 0 = rest, 1 = twice as long
uniform vec4 uCursor[2];             // xyz, presence
uniform vec3 uCursorVel[2];
uniform float uBeat;

#define TAU 6.2831853

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gauss(vec2 p) { return (hash(p) + hash(p + 7.1) + hash(p + 13.7) + hash(p + 29.3) - 2.0) * 0.87; }

// ---- Resting shapes. Each returns a position, a palette tone (0..1) and a brightness.

vec3 galaxy(vec4 s, float t, out float tone, out float glow) {
  float g1 = gauss(s.xy), g2 = gauss(s.zw), g3 = gauss(s.yz);
  if (s.w < 0.17) {                                     // warm bulge
    float r = 1.45 * pow(s.x, 1.5) + 0.05;
    vec3 d = normalize(vec3(g1, g2 * 0.62, g3) + 1e-4);
    float a = -t * 0.35 / (0.45 + r);
    d.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * d.xz;
    tone = 0.02 + r * 0.13; glow = 1.0;
    return d * r;
  }
  float r = 0.75 + 7.2 * pow(s.x, 0.82);
  float th;
  if (s.w < 0.36) {                                     // thin haze between the arms
    th = s.y * TAU + t * 0.42 / (0.8 + r * 0.5);
    tone = 0.45 + 0.5 * s.z; glow = 0.34;
  } else {                                              // four logarithmic arms, two of them strong
    float pick = s.y < 0.38 ? 0.0 : s.y < 0.76 ? 2.0 : s.y < 0.88 ? 1.0 : 3.0;
    float spread = g1 * (0.62 / (0.55 + r * 0.32));
    th = pick * TAU * 0.25 - log(r) * 2.35 + spread + t * 0.075;
    // gold inside, cyan on the leading edge, magenta trailing behind
    tone = mix(0.12, 0.52 + spread * 1.25, smoothstep(0.6, 3.2, r));
    glow = 0.62 + 0.5 * exp(-spread * spread * 22.0);
  }
  float y = g2 * (0.10 + 0.38 * exp(-r * 0.75)) + 0.10 * sin(th * 2.0 + t * 0.3) * smoothstep(3.0, 8.0, r);
  glow *= 1.0 - 0.55 * smoothstep(5.0, 8.0, r);
  return vec3(cos(th) * r, y, sin(th) * r);
}

float firePhase(vec4 s, float t) { return fract(s.x + t * (0.13 + 0.17 * s.y)); }
vec3 fire(vec4 s, float t, out float tone, out float glow) {
  float p = firePhase(s, t);
  bool ember = s.w < 0.05;
  float body = 5.6 * pow(p + 0.012, 0.5) * pow(1.0 - p, 1.9) + 0.12;
  float r = ember ? 0.3 + 4.2 * s.z * s.z * (0.25 + p) * (0.7 + 0.3 * sin(t * 1.3 + s.y * 40.0)) : body * pow(s.z, 0.62);
  float lick = 0.86 + 0.22 * sin(s.w * 11.1 * TAU * 3.0 + t * 2.3 + p * 4.0) * smoothstep(0.1, 0.6, p);
  float a = s.w * 111.1 * TAU + p * 2.6 + t * 0.35;
  vec3 h = vec3(cos(a) * r * lick, -3.9 + 8.8 * p * (ember ? 1.15 : lick), sin(a) * r * lick);
  float sway = p * p;
  h.x += sway * (0.7 * sin(t * 1.25 + h.y * 0.85) + 0.28 * sin(t * 2.9 - h.y * 1.7));
  h.z += sway * (0.6 * cos(t * 1.05 + h.y * 0.75));
  tone = ember ? 0.35 : clamp(0.95 * p + 0.42 * s.z - 0.08, 0.0, 1.0);
  glow = smoothstep(0.0, 0.06, p) * (1.0 - smoothstep(0.55, 1.0, p)) * (ember ? 1.7 * (1.0 - p) : 1.0);
  return h;
}

float bubblePhase(vec4 s, float t) { return fract(s.z + t * (0.05 + 0.07 * s.x)); }
vec3 ocean(vec4 s, float t, out float tone, out float glow) {
  float r = 9.4 * sqrt(s.x) + 0.12;
  float th = s.y * TAU + t * 1.15 / (0.8 + r * r * 0.22);
  vec2 q = vec2(cos(th), sin(th)) * r;
  float open = smoothstep(1.2, 5.0, r);
  float w = 0.34 * sin(q.x * 0.72 + t * 1.05) + 0.24 * sin(dot(q, vec2(0.45, 0.95)) * 1.05 - t * 1.3)
          + 0.13 * sin(dot(q, vec2(-0.9, 0.6)) * 2.1 + t * 1.9) + 0.07 * sin(q.y * 3.7 - t * 2.4);
  float spiral = 0.16 * sin(th * 3.0 + r * 2.1 - t * 1.1) * (1.0 - open);
  float y = -0.55 + w * open + spiral - 3.1 * exp(-r * r / 2.9);
  tone = clamp(0.56 - (w * open + spiral) * 0.72, 0.0, 1.0);   // crests bright, troughs deep
  glow = 0.42 + 1.1 * smoothstep(0.18, 0.62, w * open) + 0.9 * exp(-r * 0.8);
  glow *= 1.0 - 0.75 * smoothstep(6.5, 9.4, r);
  if (s.w < 0.07) {                                     // bubbles of light leaving the water
    float p = bubblePhase(s, t);
    y += p * 3.4; q += 0.25 * vec2(sin(t + s.x * 40.0), cos(t * 0.8 + s.y * 40.0));
    tone = 0.95 * s.y; glow = 1.5 * smoothstep(0.0, 0.1, p) * (1.0 - p);
  }
  return vec3(q.x, y, q.y);
}

vec3 shape(float id, vec4 s, float t, out float tone, out float glow) {
  if (id < 0.5) return galaxy(s, t, tone, glow);
  if (id < 1.5) return fire(s, t, tone, glow);
  return ocean(s, t, tone, glow);
}
// Fire and bubbles loop from top to bottom; the jump must be a cut, not a flight.
bool wrapped(float id, vec4 s, float t, float dt) {
  if (id > 0.5 && id < 1.5) return firePhase(s, t) < firePhase(s, t - dt);
  if (id > 1.5 && s.w < 0.07) return bubblePhase(s, t) < bubblePhase(s, t - dt);
  return false;
}

vec3 stretch(vec3 h) {
  float c = cos(uSpin), sn = sin(uSpin);
  h.xz = mat2(c, -sn, sn, c) * h.xz;
  float a = max(uStretch, -0.45);
  float along = dot(h, uAxis);
  vec3 side = h - uAxis * along;
  // Ends lag behind the middle, so the pull reads as tidal tails rather than a plain scale.
  float tw = 0.55 * a * smoothstep(1.0, 8.0, abs(along)) ;
  side = side * cos(tw) + cross(uAxis, side) * sin(tw) * 0.6;
  return uCenter + uAxis * along * (1.0 + a) + side / sqrt(1.0 + max(a, -0.4) * 1.5);
}

vec3 flow(vec3 p, float t) {   // cheap divergence-free drift
  vec3 q = p * 0.62;
  return vec3(sin(q.y * 1.7 + t) + cos(q.z * 1.3 - t * 0.7),
              sin(q.z * 1.5 + t * 0.8) + cos(q.x * 1.9 + t * 0.6),
              sin(q.x * 1.6 - t * 0.9) + cos(q.y * 1.4 + t));
}

void main() {
  vec4 P = texture(tPos, vUv), V = texture(tVel, vUv), s = texture(tSeed, vUv);
  float toneA, glowA, toneB, glowB;
  vec3 h = shape(uThemeA, s, uTime, toneA, glowA);
  float tone = toneA, glow = glowA;
  float m = 0.0;
  if (uMorph > 0.0) {
    vec3 hb = shape(uThemeB, s, uTime, toneB, glowB);
    m = smoothstep(0.0, 1.0, clamp(uMorph * 1.6 - s.z * 0.6, 0.0, 1.0));  // particles leave at different moments
    h = mix(h, hb, m); tone = mix(toneA, toneB, m); glow = mix(glowA, glowB, m);
  }
  h = stretch(h);

  vec3 p = P.xyz, v = V.xyz;
  float lum = V.w;
  if (uReset > 0.5) { oPos = vec4(h * 0.02, tone); oVel = vec4(normalize(h + 1e-4) * (2.0 + 5.0 * s.x), 0.0); return; }

  bool cut = (m < 0.5 && wrapped(uThemeA, s, uTime, uDt)) || (m >= 0.5 && wrapped(uThemeB, s, uTime, uDt));
  if (cut) { oPos = vec4(h, tone); oVel = vec4(0.0, 0.0, 0.0, 0.0); return; }

  float k = 7.0 * (1.0 - 0.985 * uChaos);
  float damp = mix(3.4, 0.75, uChaos);
  vec3 a = vec3(0.0);

  // Black hole: steer into a thin Keplerian disc that slowly falls inward.
  float held = 0.0;
  if (uHole.w > 0.01) {
    vec3 d = p - uHole.xyz;
    float r = length(d) + 1e-3;
    float reach = 1.6 + 5.6 * uHole.w;
    held = uHole.w * (1.0 - smoothstep(reach * 0.35, reach, r)) * (0.55 + 0.45 * s.w);
    vec3 up = normalize(vec3(0.16, 1.0, 0.1));
    vec3 inPlane = d - up * dot(d, up);
    vec3 rad = inPlane / (length(inPlane) + 1e-3);
    float rim = 0.75 + 0.35 * uHole.w;
    float fall = r > rim * 1.25 ? 1.1 + 2.4 / r : 0.22;
    vec3 want = cross(rad, up) * 4.4 / sqrt(r + 0.12) - rad * fall - up * dot(d, up) * 3.2;
    v = mix(v, want, 1.0 - exp(-uDt * 5.5 * held));
    if (r < 0.34 * (0.6 + 0.6 * uHole.w)) {             // swallowed: reborn at home, faded out
      oPos = vec4(h + flow(h, uTime) * 0.2, tone); oVel = vec4(0.0); return;
    }
  }
  k *= 1.0 - 0.97 * clamp(held * 1.35, 0.0, 1.0);

  // Created stars gather nearby particles into small orbits.
  for (int i = 0; i < ${MAX_STARS}; i++) {
    float mass = uStars[i].w;
    if (mass < 0.01) continue;
    vec3 d = p - uStars[i].xyz;
    float r2 = dot(d, d);
    float near = exp(-r2 / (0.5 + 1.5 * mass));
    a -= d * mass * 13.0 / (0.25 + r2 * sqrt(r2 + 0.1));
    a += cross(d, vec3(0.0, 1.0, 0.0)) * mass * 7.0 * near;
    k *= 1.0 - 0.8 * near * min(mass, 1.0);
  }

  // Supernova: a shell that travels outward and carries particles with it.
  if (uNova.w >= 0.0 && uNova.w < 3.0) {
    vec3 d = p - uNova.xyz;
    float r = length(d) + 1e-3;
    float shell = uNova.w * (11.0 - 1.6 * uNova.w);
    float w = 0.55 + uNova.w * 0.5;
    float hit = exp(-pow((r - shell) / w, 2.0));
    vec3 dir = normalize(d / r + (vec3(s.x, s.y, s.z) - 0.5) * 0.9);
    a += dir * hit * uNovaPower * (125.0 * (0.35 + s.w)) / (1.0 + r * 0.22) * exp(-uNova.w * 0.9);
  }

  // A resting hand still stirs the field.
  for (int i = 0; i < 2; i++) {
    vec3 d = p - uCursor[i].xyz;
    float n = uCursor[i].w * exp(-dot(d, d) / 1.7);
    a += uCursorVel[i] * n * 3.4 + cross(d, vec3(0.0, 1.0, 0.0)) * n * 2.2;
  }

  a += flow(p, uTime * 0.7) * (0.35 + 2.0 * uChaos + uBeat * 0.7);
  a += (h - p) * k;
  v += a * uDt;
  v *= exp(-damp * (1.0 - 0.9 * clamp(held, 0.0, 1.0)) * uDt);
  float sp = length(v);
  v *= min(1.0, 26.0 / (sp + 1e-3));
  p += v * uDt;
  lum += (glow - lum) * (1.0 - exp(-uDt * 1.8));     // reborn particles start dark and fade in

  oPos = vec4(p, tone);
  oVel = vec4(v, lum);
}
`

export const fullscreenVertex = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
