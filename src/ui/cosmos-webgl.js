const MAX_STARS = 1152;
const INSTANCE_STRIDE = 10; // x, y, radius, r, g, b, intensity, spikes, phase, kind
const CLOUD_OVERSCAN = 1.6;
const CLOUD_STEP_SEC = 1.1;
const CLOUD_SLICES = 64;
const MICRO_SLICES = 24;
const CLOUD_RGB_SCALE = 1.5;
const MICRO_RGB_SCALE = 4.0;
const ATLAS_UPLOAD_STRIPS = 16;

const FULLSCREEN_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const NOISE_GLSL = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    value += amp * noise(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.50;
  }
  return value;
}
`;

// Pass 1A: Exact 5-octave Milky Way FBM pre-lit additive RGB (scaled by 1.5x for precision) + darkRift*riverMask in A
// Dithered before RGBA8 write so gradients stay completely banding-free at half the memory bandwidth of RGBA16F.
const CLOUD_FIELD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec4 uRect;
uniform float uTime;
${NOISE_GLSL}
void main() {
  vec2 cloudUv = uRect.xy + vUv * uRect.zw;
  float riverCurve = sin(cloudUv.x * 1.48 - 0.42) * 0.19 - cloudUv.x * 0.10;
  float distToRiver = abs(cloudUv.y - riverCurve);
  float riverMask = exp(-distToRiver * distToRiver * 5.8);

  vec2 warp = vec2(
    fbm(cloudUv * 2.1 + vec2(3.2, 1.7) + uTime * 0.0035),
    fbm(cloudUv * 2.3 + vec2(8.7, 5.4) - uTime * 0.0028)
  );
  float mist = fbm(cloudUv * 3.1 + warp * 1.45);
  float filaments = fbm(cloudUv * 6.8 - warp * 1.75);
  float darkRift = smoothstep(0.42, 0.72, fbm(cloudUv * 4.2 + warp * 1.25 + vec2(12.3, 4.1)));

  float xMix = smoothstep(-0.76, 0.78, cloudUv.x);
  vec3 warmDust = vec3(0.72, 0.45, 0.19);
  vec3 midDust = vec3(0.17, 0.36, 0.59);
  vec3 lateDust = vec3(0.32, 0.26, 0.50);
  vec3 cloudColor = xMix < 0.52
    ? mix(warmDust, midDust, smoothstep(0.0, 0.56, xMix))
    : mix(midDust, lateDust, smoothstep(0.46, 1.0, xMix));

  float ridge = smoothstep(0.49, 0.84, filaments) * smoothstep(0.34, 0.78, mist);
  float cloudDensity = (mist * 0.72 + ridge * 0.70) * (0.18 + 1.12 * riverMask);
  float riftMask = darkRift * riverMask;
  float sculpted = cloudDensity * (1.0 - 0.72 * riftMask);

  vec3 cloudAdd = cloudColor * (sculpted * 0.48)
    + vec3(0.95, 0.82, 0.58) * (ridge * riverMask * (1.0 - darkRift) * 0.15);

  float d = (hash12(gl_FragCoord.xy + fract(uTime) * 13.0) - 0.5) / 255.0;
  fragColor = vec4(clamp(cloudAdd * 1.5 + d, 0.0, 1.0), clamp(riftMask + d, 0.0, 1.0));
}
`;

// Pass 1A-micro: Exact time-independent Level-2 microscopic dust pre-lit RGB (scaled by 4.0x for RGBA8 precision)
const MICRO_FIELD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec4 uRect;
${NOISE_GLSL}
void main() {
  vec2 microUv = uRect.xy + vUv * uRect.zw;
  float mWarp = fbm(microUv * 1.8 + vec2(4.1, 9.2));
  float mDust = fbm(microUv * 3.4 + mWarp * 1.4);
  float mRift = smoothstep(0.44, 0.76, fbm(microUv * 2.9 - mWarp * 1.2));
  vec3 microTint = mix(vec3(0.09, 0.16, 0.28), vec3(0.30, 0.22, 0.13), smoothstep(0.3, 0.8, mDust));
  vec3 microAdd = microTint * (mDust * (1.0 - 0.62 * mRift) * 0.34);
  float d = (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  fragColor = vec4(clamp(microAdd * 4.0 + d, 0.0, 1.0), 1.0);
}
`;

// Pass 1B VS: Interpolates centered coords and reprojected cloud/micro UVs in fixed-function hardware
const SKY_BASE_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
uniform vec2 uAspectZoom; // aspect, invCloudZoom
uniform vec2 uCloudShift;
uniform vec2 uMicroShift;
uniform vec4 uCloudRectA;
uniform vec4 uCloudRectB;
uniform vec4 uMicroRect;
out vec2 vUv;
out vec2 vCentered;
out vec2 vUvA;
out vec2 vUvB;
out vec2 vUvM;
void main() {
  vec2 p = POS[gl_VertexID];
  vec2 uv = p * 0.5 + 0.5;
  vec2 centered = (uv - 0.5) * vec2(uAspectZoom.x, 1.0);
  vec2 cloudUv = centered * uAspectZoom.y + uCloudShift;
  vec2 microUv = centered * 2.4 + uMicroShift;
  vUv = uv;
  vCentered = centered;
  vUvA = (cloudUv - uCloudRectA.xy) * uCloudRectA.zw;
  vUvB = (cloudUv - uCloudRectB.xy) * uCloudRectB.zw;
  vUvM = (microUv - uMicroRect.xy) * uMicroRect.zw;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

// Pass 1B FS: Ultra-lightweight full-res composite (zero trig/fbm, pure RGBA8 fetch + abyss/vignette/dither)
const SKY_BASE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vCentered;
in vec2 vUvA;
in vec2 vUvB;
in vec2 vUvM;
out vec4 fragColor;

uniform sampler2D uCloudA;
uniform sampler2D uCloudB;
uniform sampler2D uMicroTex;
uniform vec3 uPointer;
uniform vec2 uAspectVec; // aspect, 1.0
uniform vec4 uGains; // cloudGain, riftGain, microGain, cloudMix
uniform vec2 uPost; // reveal, ditherSeed

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float radial = length(vCentered * vec2(0.74, 1.04));
  vec3 abyss = mix(vec3(0.024, 0.042, 0.080), vec3(0.007, 0.011, 0.024), smoothstep(0.0, 1.08, radial));

  vec4 fa = texture(uCloudA, vUvA);
  vec4 f = uGains.w > 0.0001 ? mix(fa, texture(uCloudB, vUvB), uGains.w) : fa;
  vec3 color = (abyss + f.rgb * uGains.x) * (1.0 - f.a * uGains.y);

  if (uGains.z > 0.0005) {
    float mRadial = exp(-dot(vCentered, vCentered) * 1.35);
    color += texture(uMicroTex, vUvM).rgb * (mRadial * uGains.z);
  }

  if (uPointer.z > 0.0005) {
    vec2 ptrDiff = (vUv - uPointer.xy) * uAspectVec;
    float ptrLens = exp(-dot(ptrDiff, ptrDiff) * 28.0) * uPointer.z;
    color += vec3(0.0276, 0.0240, 0.0168) * ptrLens;
  }

  float vignette = (1.0 - smoothstep(0.50, 1.30, radial) * 0.48) * uPost.x;
  float dither = (hash12(gl_FragCoord.xy + uPost.y) - 0.5) / 255.0;
  fragColor = vec4(max(vec3(0.0), color * vignette + dither), 1.0);
}
`;

// Pass 1C: Pure-GPU instanced procedural background starfield (cell-clamped quads, algebraically identical to starLayer)
const BG_STAR_VS = `#version 300 es
precision highp float;
const vec2 QUAD[6] = vec2[6](
  vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
  vec2(1.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0)
);

uniform ivec2 uGrid;
uniform int uCols;
uniform vec4 uLayer; // invDensity, brightness, seedOffset, scale
uniform vec4 uView; // invAspect, aspect, shiftX, shiftY
uniform vec4 uMod; // isFar, ptrBoost, time, reveal
uniform vec2 uCloudShift;
uniform float uInvCloudZoom;
uniform vec4 uCloudRectA;
uniform vec4 uCloudRectB;
uniform float uCloudMix;
uniform vec2 uPixelPad; // 1.0 physical px in cell-space (x, y)
uniform sampler2D uCloudA;
uniform sampler2D uCloudB;

out vec2 vLocal;
out vec2 vUv;
out vec3 vTint;
out vec4 vStar; // size, coreAmp, haloAmp, baseBoost

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

void main() {
  int id = gl_InstanceID;
  int row = id / uCols;
  int col = id - row * uCols;
  vec2 cell = vec2(float(uGrid.x + col), float(uGrid.y + row));

  float mag = hash12(cell + vec2(71.3, 19.7));
  if (mag < 0.75) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }

  vec2 rnd = hash22(cell);
  vec2 center = cell + 0.5 + (rnd - 0.5) * 0.72;
  float m2 = mag * mag;
  float m4 = m2 * m2;
  float size = mix(0.020, 0.054, m4);
  float coreAmp = pow(mag, 3.2);
  float haloAmp = 0.22 * m4 * mag;
  float twinkle = 0.85 + 0.15 * sin(uMod.z * (0.65 + rnd.x * 1.35) + rnd.y * 62.83);

  float maxGain = haloAmp * uLayer.y * (1.0 + uMod.y + uMod.x * 0.60);
  float rHalo = maxGain > 0.00025 ? -log(0.00025 / maxGain) / 18.5 : 0.0;
  vec2 extent = max(vec2(size) + uPixelPad * 1.5, vec2(rHalo) + uPixelPad);
  vec2 pLo = max(cell, center - extent);
  vec2 pHi = min(cell + 1.0, center + extent);
  vec2 q = QUAD[gl_VertexID];
  vec2 p = mix(pLo, pHi, q);

  vec2 aspectUv = ((p - uLayer.z) * uLayer.x - uView.zw - 0.5) * uLayer.w + 0.5;
  vec2 uv = vec2(aspectUv.x * uView.x, aspectUv.y);

  float baseBoost = 1.0;
  if (uMod.x > 0.5) {
    vec2 cAspectUv = ((center - uLayer.z) * uLayer.x - uView.zw - 0.5) * uLayer.w + 0.5;
    vec2 cCentered = vec2(cAspectUv.x - 0.5 * uView.y, cAspectUv.y - 0.5);
    vec2 cCloudUv = cCentered * uInvCloudZoom + uCloudShift;
    float rc = sin(cCloudUv.x * 1.48 - 0.42) * 0.19 - cCloudUv.x * 0.10;
    float dr = abs(cCloudUv.y - rc);
    float rm = exp(-dr * dr * 5.8);
    float riftMask = texture(uCloudA, (cCloudUv - uCloudRectA.xy) * uCloudRectA.zw).a;
    if (uCloudMix > 0.0001) {
      float riftMaskB = texture(uCloudB, (cCloudUv - uCloudRectB.xy) * uCloudRectB.zw).a;
      riftMask = mix(riftMask, riftMaskB, uCloudMix);
    }
    baseBoost = 0.74 + 0.60 * (rm - 0.42 * riftMask);
  }

  vec3 tint = rnd.y < 0.28
    ? vec3(1.00, 0.86, 0.66)
    : (rnd.y < 0.56 ? vec3(0.74, 0.88, 1.00) : vec3(0.96, 0.94, 0.89));

  vLocal = p - center;
  vUv = uv;
  vTint = tint * (twinkle * uLayer.y * uMod.w);
  vStar = vec4(size, coreAmp, haloAmp, baseBoost);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

const BG_STAR_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec2 vUv;
in vec3 vTint;
in vec4 vStar;
out vec4 fragColor;

uniform vec3 uPointer;
uniform vec2 uOptics; // aspect, ptrBoost

void main() {
  float d = length(vLocal);
  float core = smoothstep(vStar.x, 0.0, d) * vStar.y;
  float halo = exp(-d * 18.5) * vStar.z;
  vec2 centered = (vUv - 0.5) * vec2(uOptics.x, 1.0);
  float radial = length(centered * vec2(0.74, 1.04));
  float vignette = 1.0 - smoothstep(0.50, 1.30, radial) * 0.48;
  float boost = vStar.w;
  if (uPointer.z > 0.0005 && uOptics.y > 0.0) {
    vec2 ptrDiff = (vUv - uPointer.xy) * vec2(uOptics.x, 1.0);
    boost += exp(-dot(ptrDiff, ptrDiff) * 28.0) * uPointer.z * uOptics.y;
  }
  fragColor = vec4(vTint * ((core + halo) * boost * vignette), 1.0);
}
`;

// GPU 1:1 tile unpacker & exact weighted `screen` compositor for problem nebula atlas
const UNPACK_VS = `#version 300 es
precision highp float;
const vec2 QUAD[6] = vec2[6](
  vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
  vec2(1.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0)
);
layout(location = 0) in vec4 aTile; // srcX, srcY, dstX, dstY
layout(location = 1) in float aWeight;

uniform float uTileSize;
uniform vec2 uInvSrcSize;
uniform vec2 uInvDstSize;

out vec2 vSrcUv;
out float vWeight;

void main() {
  vec2 q = QUAD[gl_VertexID];
  vSrcUv = (aTile.xy + q * uTileSize) * uInvSrcSize;
  vWeight = aWeight;
  vec2 ndc = (aTile.zw + q * uTileSize) * uInvDstSize * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, ndc.y, 0.0, 1.0);
}
`;

const UNPACK_FS = `#version 300 es
precision highp float;
in vec2 vSrcUv;
in float vWeight;
out vec4 fragColor;
uniform sampler2D uAtlas;
void main() {
  fragColor = vec4(texture(uAtlas, vSrcUv).rgb * vWeight, 1.0);
}
`;

const NEBULA_VS = `#version 300 es
precision highp float;
const vec2 QUAD[6] = vec2[6](
  vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
  vec2(1.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0)
);
uniform vec2 uResolution;
uniform vec4 uRect;
out vec2 vUv;
void main() {
  vec2 q = QUAD[gl_VertexID];
  vUv = q;
  vec2 px = uRect.xy + q * uRect.zw;
  vec2 ndc = (px / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

const NEBULA_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform float uAlpha;
uniform float uTime;
uniform float uBoost;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec3 tex = texture(uTexture, vUv).rgb;
  float lum = dot(tex, vec3(0.299, 0.587, 0.114));
  if (lum < 0.003) discard;

  // Living cosmic filament micro-shimmer (identical crystal-clear optics for both panorama & selected bands!)
  float drift = noise(vUv * 16.0 + vec2(uTime * 0.018, -uTime * 0.013));
  float fine = noise(vUv * 38.0 - vec2(uTime * 0.010, uTime * 0.016));
  float shimmer = 0.91 + 0.12 * drift + 0.05 * fine;

  vec3 col = pow(max(tex, vec3(0.0)), vec3(0.98)) * shimmer * uBoost;
  vec3 mapped = vec3(1.0) - exp(-col * 1.18);
  float peak = smoothstep(0.62, 0.96, lum);
  mapped += vec3(0.14, 0.11, 0.08) * peak * 0.12;

  fragColor = vec4(mapped * uAlpha, 1.0);
}
`;

const STAR_VS = `#version 300 es
precision highp float;
const vec2 QUAD[6] = vec2[6](
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0),
  vec2(1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0)
);

layout(location = 0) in vec2 aCenter;
layout(location = 1) in float aRadius;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aIntensity;
layout(location = 4) in float aSpikes;
layout(location = 5) in float aPhase;
layout(location = 6) in float aKind;

uniform vec2 uResolution;

out vec2 vLocal;
out vec3 vColor;
out float vIntensity;
out float vSpikes;
out float vPhase;
out float vKind;

void main() {
  vec2 q = QUAD[gl_VertexID];
  vLocal = q;
  vColor = aColor;
  vIntensity = aIntensity;
  vSpikes = aSpikes;
  vPhase = aPhase;
  vKind = aKind;

  vec2 px = aCenter + q * aRadius;
  vec2 ndc = (px / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

const STAR_FS = `#version 300 es
precision highp float;

in vec2 vLocal;
in vec3 vColor;
in float vIntensity;
in float vSpikes;
in float vPhase;
in float vKind;

uniform float uTime;
out vec4 fragColor;

void main() {
  vec2 p = vLocal;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);

  float edgeFade = smoothstep(1.0, 0.68, r);

  // Kind 3.0: Intimate Level-2 local planetary aureole / local dust veil
  if (vKind >= 2.5) {
    float veil = exp(-r2 * 3.4) * edgeFade;
    float ir = (r - 0.34) * 7.0;
    float innerRing = exp(-ir * ir) * 0.22;
    fragColor = vec4(vColor * ((veil * 0.62 + innerRing) * vIntensity), 1.0);
    return;
  }

  // Kind 2.0: Subtle planetary / crystal atmospheric bloom
  if (vKind >= 1.5) {
    float halo = exp(-r * 4.0) * 0.50 * edgeFade;
    float hot = exp(-r * 10.0) * 0.68;
    vec3 col = mix(vColor, vec3(1.0, 0.96, 0.88), hot * 0.68) * (halo + hot);
    fragColor = vec4(col * vIntensity, 1.0);
    return;
  }

  // Kind 1.0: Volumetric nebula convergence corona
  if (vKind >= 0.9) {
    float aura = exp(-r2 * 4.8) * edgeFade;
    float core = exp(-r * 6.5) * 0.38;
    fragColor = vec4(vColor * ((aura * 0.78 + core) * vIntensity), 1.0);
    return;
  }

  // Kind 0.0 .. 0.8: Crisp Astronomical Photonic Star Optics (pinpoint incandescent heart + needle Fraunhofer rays!)
  float pulse = 0.95 + 0.05 * sin(uTime * 1.35 + vPhase);
  float core = exp(-r * 21.5) * 1.62;
  float innerGlow = exp(-r * 7.2) * 0.46;
  float corona = (0.030 / (r2 + 0.018) - 0.030 / 1.018) * edgeFade * 0.26;

  float spikesTotal = 0.0;
  float airy = 0.0;

  if (vSpikes > 0.001) {
    if (vKind > 0.38 && vKind < 0.62) {
      // 6-ray crystalline star (0°, 60°, 120°); exp(-a)*exp(-b) === exp(-(a+b))
      float s0 = exp(-abs(p.y) * 74.0 - abs(p.x) * 3.4);
      vec2 r60 = vec2(p.x * 0.5 - p.y * 0.866025, p.x * 0.866025 + p.y * 0.5);
      vec2 r120 = vec2(-p.x * 0.5 - p.y * 0.866025, p.x * 0.866025 - p.y * 0.5);
      float s60 = exp(-abs(r60.y) * 76.0 - abs(r60.x) * 3.8);
      float s120 = exp(-abs(r120.y) * 76.0 - abs(r120.x) * 3.8);
      spikesTotal = (s0 + s60 + s120) * 0.56 * vSpikes;
    } else {
      float ax = abs(p.x);
      float ay = abs(p.y);
      float spikeH = exp(-ay * 70.0 - ax * 3.1);
      float spikeV = exp(-ax * 70.0 - ay * 3.1);
      float primary = (spikeH + spikeV) * (vKind > 0.65 ? 0.46 : 0.72) * vSpikes;

      float diagWeight = (vKind > 0.15 && vKind < 0.38) ? 0.44 : 0.20 * max(0.0, vSpikes - 0.45);
      if (diagWeight > 0.0005) {
        vec2 d45 = abs(vec2(p.x + p.y, p.x - p.y)) * 0.70710678;
        float diag = exp(-d45.x * 86.0 - d45.y * 4.8) + exp(-d45.y * 86.0 - d45.x * 4.8);
        spikesTotal = primary + diag * diagWeight * vSpikes;
      } else {
        spikesTotal = primary;
      }
    }
  }

  if (vKind > 0.65) {
    float a1 = (r - 0.24) * 30.0;
    float a2 = (r - 0.42) * 28.0;
    airy = exp(-a1 * a1) * 0.20 + exp(-a2 * a2) * 0.09;
  } else if (vSpikes > 0.58) {
    float a1 = (r - 0.28) * 30.0;
    airy = exp(-a1 * a1) * 0.11 * (vSpikes - 0.58);
  }

  vec3 ivoryCore = vec3(1.0, 0.985, 0.95);
  vec3 col = ivoryCore * (core + spikesTotal * 0.74)
    + vColor * (innerGlow + corona + spikesTotal * 0.48 + airy);

  fragColor = vec4(col * (vIntensity * pulse * edgeFade), 1.0);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${log}`);
  }
  return shader;
}

function createProgram(gl, vsSource, fsSource) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Program link error: ${log}`);
  }
  return program;
}

function makeTexture(gl, filter = gl.LINEAR) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function scheduleIdle(fn, timeout = 1200) {
  if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout });
  else setTimeout(fn, 16);
}

function createNebulaTextures(gl, atlas, unpackProg, onReady) {
  const image = new Image();
  image.decoding = "async";
  const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;

  let loadScheduled = false;
  let warmScheduled = false;
  let decoded = false;
  let loadedAt = null;
  let lastMode = "";
  let useGpuUnpack = false;
  let atlasAllocated = false;
  let atlasStrip = 0;
  let atlasUploaded = false;
  let baseUploaded = false;
  let focusAllocated = false;
  let hasFocusTex = false;
  let lastBlend = null;
  let imgW = 0;
  let imgH = 0;
  let stripCanvas = null;
  let stripCtx = null;

  // Fallback 2D canvases (only allocated if GPU MAX_TEXTURE_SIZE < atlas image or FBO fails)
  let baseCanvas = null;
  let focusCanvas = null;

  const atlasTex = makeTexture(gl, gl.NEAREST);
  const baseTex = makeTexture(gl, gl.LINEAR);
  const focusTex = makeTexture(gl, gl.LINEAR);
  const baseFbo = gl.createFramebuffer();
  const focusFbo = gl.createFramebuffer();

  const uUnpack = {
    atlas: gl.getUniformLocation(unpackProg, "uAtlas"),
    tileSize: gl.getUniformLocation(unpackProg, "uTileSize"),
    invSrc: gl.getUniformLocation(unpackProg, "uInvSrcSize"),
    invDst: gl.getUniformLocation(unpackProg, "uInvDstSize"),
  };

  const TILE_STRIDE = 5; // srcX, srcY, dstX, dstY, weight
  const spriteEntries = Object.entries(atlas.sprites);
  let maxTileCount = atlas.panorama ? atlas.panorama.origins.length : 0;
  let sumSpriteTiles = 0;
  for (const [, spec] of spriteEntries) sumSpriteTiles += spec.origins.length;
  maxTileCount = Math.max(maxTileCount, sumSpriteTiles, 1);

  const tileData = new Float32Array(maxTileCount * TILE_STRIDE);
  const tileVao = gl.createVertexArray();
  const tileBuffer = gl.createBuffer();
  gl.bindVertexArray(tileVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, tileBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, tileData.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, TILE_STRIDE * 4, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, TILE_STRIDE * 4, 16);
  gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);

  function packTiles(list) {
    const { tile, columns, width } = atlas;
    let count = 0;
    for (let s = 0; s < list.length; s++) {
      const { spec, weight } = list[s];
      const { start, origins } = spec;
      for (let i = 0; i < origins.length; i++) {
        const offset = origins[i];
        const idx = start + i;
        const o = count * TILE_STRIDE;
        tileData[o] = (idx % columns) * tile;
        tileData[o + 1] = Math.floor(idx / columns) * tile;
        tileData[o + 2] = offset % width;
        tileData[o + 3] = Math.floor(offset / width);
        tileData[o + 4] = weight;
        count++;
      }
    }
    return count;
  }

  function runGpuUnpack(fbo, tex, allocatedFlag, tileCount, screenBlend) {
    if (!allocatedFlag) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, atlas.width, atlas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return false;
      }
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    }

    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, atlas.width, atlas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (tileCount > 0) {
      if (screenBlend) {
        // Exact algebraic equivalent of Canvas 2D globalCompositeOperation="screen" with globalAlpha=w:
        // dst' = (src * w) * 1 + dst * (1 - src * w) = src*w + dst - src*w*dst
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      } else {
        gl.disable(gl.BLEND);
      }
      gl.useProgram(unpackProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(uUnpack.atlas, 0);
      gl.uniform1f(uUnpack.tileSize, atlas.tile);
      gl.uniform2f(uUnpack.invSrc, 1 / imgW, 1 / imgH);
      gl.uniform2f(uUnpack.invDst, 1 / atlas.width, 1 / atlas.height);
      gl.bindVertexArray(tileVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, tileBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, tileData.subarray(0, tileCount * TILE_STRIDE));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, tileCount);
      gl.bindVertexArray(null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  function paintCanvasFallback(canvas, weights) {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = atlas.width;
      canvas.height = atlas.height;
    }
    const ctx = canvas.getContext("2d");
    const { tile, columns, panorama } = atlas;
    ctx.clearRect(0, 0, atlas.width, atlas.height);

    if (!weights && panorama) {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      for (let i = 0; i < panorama.origins.length; i++) {
        const offset = panorama.origins[i];
        const sx = ((panorama.start + i) % columns) * tile;
        const sy = Math.floor((panorama.start + i) / columns) * tile;
        ctx.drawImage(image, sx, sy, tile, tile, offset % atlas.width, Math.floor(offset / atlas.width), tile, tile);
      }
      return canvas;
    }

    ctx.globalCompositeOperation = "screen";
    for (let s = 0; s < spriteEntries.length; s++) {
      const [id, { start, origins }] = spriteEntries[s];
      const w = weights ? weights[id] : 0.44;
      if (!w) continue;
      ctx.globalAlpha = w;
      for (let i = 0; i < origins.length; i++) {
        const offset = origins[i];
        const sx = ((start + i) % columns) * tile;
        const sy = Math.floor((start + i) / columns) * tile;
        ctx.drawImage(image, sx, sy, tile, tile, offset % atlas.width, Math.floor(offset / atlas.width), tile, tile);
      }
    }
    return canvas;
  }

  function uploadAtlasStep(allAtOnce) {
    if (!decoded || atlasUploaded) return atlasUploaded;
    if (!atlasAllocated) {
      imgW = image.naturalWidth;
      imgH = image.naturalHeight;
      if (imgW <= maxTexSize && imgH <= maxTexSize && atlas.width <= maxTexSize && atlas.height <= maxTexSize) {
        try {
          gl.bindTexture(gl.TEXTURE_2D, atlasTex);
          if (allAtOnce) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
            useGpuUnpack = true;
            atlasAllocated = true;
            atlasUploaded = true;
            return true;
          }
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, imgW, imgH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          useGpuUnpack = true;
          atlasAllocated = true;
          atlasStrip = 0;
          return false;
        } catch {
          useGpuUnpack = false;
          atlasAllocated = true;
          atlasUploaded = true;
          return true;
        }
      }
      useGpuUnpack = false;
      atlasAllocated = true;
      atlasUploaded = true;
      return true;
    }

    if (!useGpuUnpack) {
      atlasUploaded = true;
      return true;
    }

    const startY = Math.floor((atlasStrip * imgH) / ATLAS_UPLOAD_STRIPS);
    const nextStrip = allAtOnce ? ATLAS_UPLOAD_STRIPS : Math.min(ATLAS_UPLOAD_STRIPS, atlasStrip + 1);
    const endY = Math.floor((nextStrip * imgH) / ATLAS_UPLOAD_STRIPS);
    const h = endY - startY;
    if (h > 0) {
      try {
        if (allAtOnce && atlasStrip === 0) {
          gl.bindTexture(gl.TEXTURE_2D, atlasTex);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
        } else {
          if (!stripCanvas) {
            stripCanvas = document.createElement("canvas");
            stripCtx = stripCanvas.getContext("2d");
          }
          if (stripCanvas.width !== imgW || stripCanvas.height !== h) {
            stripCanvas.width = imgW;
            stripCanvas.height = h;
          }
          stripCtx.clearRect(0, 0, imgW, h);
          stripCtx.drawImage(image, 0, startY, imgW, h, 0, 0, imgW, h);
          gl.bindTexture(gl.TEXTURE_2D, atlasTex);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, startY, gl.RGBA, gl.UNSIGNED_BYTE, stripCanvas);
        }
      } catch {
        useGpuUnpack = false;
        atlasUploaded = true;
        stripCanvas = null;
        stripCtx = null;
        return true;
      }
    }
    atlasStrip = nextStrip;
    if (atlasStrip >= ATLAS_UPLOAD_STRIPS) {
      atlasUploaded = true;
      stripCanvas = null;
      stripCtx = null;
    }
    return atlasUploaded;
  }

  function ensureFocusAllocated() {
    if (focusAllocated || !useGpuUnpack) return;
    gl.bindTexture(gl.TEXTURE_2D, focusTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, atlas.width, atlas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, focusFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, focusTex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (ok) focusAllocated = true;
    else useGpuUnpack = false;
  }

  function ensureBaseReady() {
    if (baseUploaded || !decoded) return baseUploaded;
    if (!atlasUploaded) uploadAtlasStep(true);
    if (useGpuUnpack) {
      const list = atlas.panorama
        ? [{ spec: atlas.panorama, weight: 1 }]
        : spriteEntries.map(([, spec]) => ({ spec, weight: 0.44 }));
      const count = packTiles(list);
      const ok = runGpuUnpack(baseFbo, baseTex, false, count, !atlas.panorama);
      if (ok) {
        baseUploaded = true;
        return true;
      }
      useGpuUnpack = false;
    }
    baseCanvas = paintCanvasFallback(baseCanvas, null);
    gl.bindTexture(gl.TEXTURE_2D, baseTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, baseCanvas);
    baseUploaded = true;
    return true;
  }

  function updateFocus(weights) {
    if (useGpuUnpack) {
      const list = [];
      for (let s = 0; s < spriteEntries.length; s++) {
        const [id, spec] = spriteEntries[s];
        const w = weights[id];
        if (w > 0.001) list.push({ spec, weight: w });
      }
      const count = packTiles(list);
      const ok = runGpuUnpack(focusFbo, focusTex, focusAllocated, count, true);
      if (ok) {
        focusAllocated = true;
        hasFocusTex = count > 0;
        return;
      }
      useGpuUnpack = false;
    }
    focusCanvas = paintCanvasFallback(focusCanvas, weights);
    gl.bindTexture(gl.TEXTURE_2D, focusTex);
    if (focusAllocated) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, focusCanvas);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, focusCanvas);
      focusAllocated = true;
    }
    hasFocusTex = true;
  }

  function warmOnIdle() {
    if (warmScheduled || !decoded) return;
    warmScheduled = true;
    const pump = () => {
      if (!decoded) return;
      if (!atlasUploaded) {
        uploadAtlasStep(false);
        scheduleIdle(pump, 1500);
        return;
      }
      if (!baseUploaded) {
        ensureBaseReady();
        if (lastMode === "structure") onReady();
        scheduleIdle(pump, 1500);
        return;
      }
      if (!focusAllocated && useGpuUnpack) {
        ensureFocusAllocated();
      }
    };
    scheduleIdle(pump, 1500);
  }

  function load(priority) {
    if (decoded) return;
    if (priority === "high" || !image.src) image.fetchPriority = priority;
    if (!image.src || (image.complete && !image.naturalWidth)) {
      image.src = "generated/atlas-nebulae.webp?v=" + atlas.version;
    }
  }

  function prepare(mode) {
    if (mode === lastMode) return;
    lastMode = mode;
    if (mode === "structure") {
      load("high");
    } else if (!loadScheduled) {
      loadScheduled = true;
      scheduleIdle(() => { if (!image.src) load("low"); }, 1600);
    }
  }

  image.onload = () => {
    const finish = () => {
      decoded = true;
      loadedAt = performance.now();
      if (lastMode === "structure") {
        onReady();
      } else {
        warmOnIdle();
      }
    };
    if (typeof image.decode === "function") {
      image.decode().then(finish, finish);
    } else {
      finish();
    }
  };

  function sync(nebulaBlend, now, isReducedMotion) {
    if (!decoded || loadedAt === null) return { ready: false, fade: 0 };
    if (!baseUploaded) {
      ensureBaseReady();
      if (!focusAllocated && useGpuUnpack) scheduleIdle(ensureFocusAllocated, 800);
    }
    if (nebulaBlend !== lastBlend) {
      lastBlend = nebulaBlend;
      if (nebulaBlend.focus > 0.001) {
        updateFocus(nebulaBlend.weights);
      } else {
        hasFocusTex = false;
      }
    }
    const fade = isReducedMotion ? 1 : Math.min(1, (now - loadedAt) / 420);
    return { ready: true, fade, baseTex, focusTex, hasFocusTex };
  }

  return { prepare, sync };
}

function createFallback2D(canvas, atlas, invalidate) {
  const img = new Image();
  let imgReady = false;
  let cachedPanorama = null;
  const ctx = canvas.getContext("2d");

  img.onload = () => {
    imgReady = true;
    invalidate();
  };
  img.src = "generated/atlas-nebulae.webp?v=" + atlas.version;

  function getPanoramaCanvas() {
    if (cachedPanorama) return cachedPanorama;
    const off = document.createElement("canvas");
    off.width = atlas.width;
    off.height = atlas.height;
    const octx = off.getContext("2d");
    const { tile, columns, sprites, panorama } = atlas;
    if (panorama) {
      for (let i = 0; i < panorama.origins.length; i++) {
        const offset = panorama.origins[i];
        const sx = ((panorama.start + i) % columns) * tile;
        const sy = Math.floor((panorama.start + i) / columns) * tile;
        octx.drawImage(img, sx, sy, tile, tile, offset % atlas.width, Math.floor(offset / atlas.width), tile, tile);
      }
    } else {
      octx.globalCompositeOperation = "screen";
      for (const { start, origins } of Object.values(sprites)) {
        for (let i = 0; i < origins.length; i++) {
          const offset = origins[i];
          const sx = ((start + i) % columns) * tile;
          const sy = Math.floor((start + i) / columns) * tile;
          octx.drawImage(img, sx, sy, tile, tile, offset % atlas.width, Math.floor(offset / atlas.width), tile, tile);
        }
      }
    }
    cachedPanorama = off;
    return off;
  }

  return {
    isWebGL: false,
    render(snapshot, starData, starCount) {
      const { width, height } = snapshot.size;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      const tw = Math.round(width * ratio);
      const th = Math.round(height * ratio);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const grad = ctx.createRadialGradient(width * 0.48, height * 0.48, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
      grad.addColorStop(0, "#0b1426");
      grad.addColorStop(0.55, "#050a14");
      grad.addColorStop(1, "#02040a");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      if (imgReady && snapshot.nebulaAlpha > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = snapshot.nebulaAlpha * 0.62;
        ctx.translate(width / 2 + (atlas.left - snapshot.pose.x) * snapshot.scale, height / 2 + (atlas.top - snapshot.pose.y) * snapshot.scale);
        ctx.scale(snapshot.scale / atlas.scale, snapshot.scale / atlas.scale);
        ctx.drawImage(getPanoramaCanvas(), 0, 0);
        ctx.restore();
      }

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < starCount; i++) {
        const o = i * INSTANCE_STRIDE;
        const x = starData[o];
        const y = starData[o + 1];
        const rad = starData[o + 2];
        const r = Math.round(starData[o + 3] * 255);
        const g = Math.round(starData[o + 4] * 255);
        const b = Math.round(starData[o + 5] * 255);
        const intensity = starData[o + 6];
        const rg = ctx.createRadialGradient(x, y, 0, x, y, rad);
        rg.addColorStop(0, `rgba(255, 250, 240, ${Math.min(1, intensity).toFixed(3)})`);
        rg.addColorStop(0.24, `rgba(${r}, ${g}, ${b}, ${(intensity * 0.45).toFixed(3)})`);
        rg.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = rg;
        ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      ctx.restore();
      return { animating: false };
    },
    renderAmbient() {
      return { animating: false };
    },
  };
}

function makeFieldRect(centerX, centerY, spanX, spanY) {
  return {
    minX: centerX - spanX * 0.5,
    minY: centerY - spanY * 0.5,
    spanX,
    spanY,
    invSpanX: 1 / spanX,
    invSpanY: 1 / spanY,
  };
}

function containsView(rect, minX, minY, maxX, maxY, padFrac = 0) {
  const px = rect.spanX * padFrac;
  const py = rect.spanY * padFrac;
  return minX >= rect.minX + px
    && maxX <= rect.minX + rect.spanX - px
    && minY >= rect.minY + py
    && maxY <= rect.minY + rect.spanY - py;
}

const STAR_LAYERS = [
  { density: 84.0, parallax: 0.04, zoomDepth: 0.045, brightness: 0.54, seedOffset: 11.4, isFar: 1, ptrBoost: 0.52 },
  { density: 45.0, parallax: 0.11, zoomDepth: 0.10, brightness: 0.80, seedOffset: 37.9, isFar: 0, ptrBoost: 0.34 },
  { density: 21.0, parallax: 0.22, zoomDepth: 0.17, brightness: 0.96, seedOffset: 93.1, isFar: 0, ptrBoost: 0.28 },
  { density: 11.0, parallax: 0.36, zoomDepth: 0.24, brightness: 0.40, seedOffset: 151.7, isFar: 0, ptrBoost: 0.60 },
];
const MICRO_STAR_LAYER = { density: 128.0, parallax: 0.48, zoomDepth: 0.32, brightness: 0.62, seedOffset: 219.3, isFar: 0, ptrBoost: 0.0 };

export function createCosmosWebGL(canvas, atlas, invalidate) {
  let gl = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: "high-performance",
    });
  } catch {
    gl = null;
  }

  if (!gl) return createFallback2D(canvas, atlas, invalidate);

  let cloudFieldProg;
  let microFieldProg;
  let skyBaseProg;
  let bgStarProg;
  let unpackProg;
  let nebulaProg;
  let starProg;
  try {
    cloudFieldProg = createProgram(gl, FULLSCREEN_VS, CLOUD_FIELD_FS);
    microFieldProg = createProgram(gl, FULLSCREEN_VS, MICRO_FIELD_FS);
    skyBaseProg = createProgram(gl, SKY_BASE_VS, SKY_BASE_FS);
    bgStarProg = createProgram(gl, BG_STAR_VS, BG_STAR_FS);
    unpackProg = createProgram(gl, UNPACK_VS, UNPACK_FS);
    nebulaProg = createProgram(gl, NEBULA_VS, NEBULA_FS);
    starProg = createProgram(gl, STAR_VS, STAR_FS);
  } catch (err) {
    console.warn("WebGL2 shader setup fell back to 2D:", err);
    return createFallback2D(canvas, atlas, invalidate);
  }

  // Use dithered, range-expanded RGBA8 for cloud & micro-dust fields (half the memory bandwidth of RGBA16F on iGPUs)
  const cloudFmt = { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
  const microFmt = cloudFmt;

  const emptyVao = gl.createVertexArray();
  const starVao = gl.createVertexArray();
  const starBuffer = gl.createBuffer();

  gl.bindVertexArray(starVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, MAX_STARS * INSTANCE_STRIDE * 4, gl.DYNAMIC_DRAW);

  const strideBytes = INSTANCE_STRIDE * 4;
  const attrs = [
    [0, 2, 0],
    [1, 1, 8],
    [2, 3, 12],
    [3, 1, 24],
    [4, 1, 28],
    [5, 1, 32],
    [6, 1, 36],
  ];
  for (const [loc, size, offset] of attrs) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, strideBytes, offset);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);

  const uCloudField = {
    rect: gl.getUniformLocation(cloudFieldProg, "uRect"),
    time: gl.getUniformLocation(cloudFieldProg, "uTime"),
  };
  const uMicroField = {
    rect: gl.getUniformLocation(microFieldProg, "uRect"),
  };
  const uSkyBase = {
    aspectZoom: gl.getUniformLocation(skyBaseProg, "uAspectZoom"),
    cloudShift: gl.getUniformLocation(skyBaseProg, "uCloudShift"),
    microShift: gl.getUniformLocation(skyBaseProg, "uMicroShift"),
    cloudRectA: gl.getUniformLocation(skyBaseProg, "uCloudRectA"),
    cloudRectB: gl.getUniformLocation(skyBaseProg, "uCloudRectB"),
    microRect: gl.getUniformLocation(skyBaseProg, "uMicroRect"),
    cloudA: gl.getUniformLocation(skyBaseProg, "uCloudA"),
    cloudB: gl.getUniformLocation(skyBaseProg, "uCloudB"),
    microTex: gl.getUniformLocation(skyBaseProg, "uMicroTex"),
    ptr: gl.getUniformLocation(skyBaseProg, "uPointer"),
    aspectVec: gl.getUniformLocation(skyBaseProg, "uAspectVec"),
    gains: gl.getUniformLocation(skyBaseProg, "uGains"),
    post: gl.getUniformLocation(skyBaseProg, "uPost"),
  };
  const uBgStar = {
    grid: gl.getUniformLocation(bgStarProg, "uGrid"),
    cols: gl.getUniformLocation(bgStarProg, "uCols"),
    layer: gl.getUniformLocation(bgStarProg, "uLayer"),
    view: gl.getUniformLocation(bgStarProg, "uView"),
    mod: gl.getUniformLocation(bgStarProg, "uMod"),
    cloudShift: gl.getUniformLocation(bgStarProg, "uCloudShift"),
    invCloudZoom: gl.getUniformLocation(bgStarProg, "uInvCloudZoom"),
    cloudRectA: gl.getUniformLocation(bgStarProg, "uCloudRectA"),
    cloudRectB: gl.getUniformLocation(bgStarProg, "uCloudRectB"),
    cloudMix: gl.getUniformLocation(bgStarProg, "uCloudMix"),
    pixelPad: gl.getUniformLocation(bgStarProg, "uPixelPad"),
    cloudA: gl.getUniformLocation(bgStarProg, "uCloudA"),
    cloudB: gl.getUniformLocation(bgStarProg, "uCloudB"),
    ptr: gl.getUniformLocation(bgStarProg, "uPointer"),
    optics: gl.getUniformLocation(bgStarProg, "uOptics"),
  };
  const uNebula = {
    res: gl.getUniformLocation(nebulaProg, "uResolution"),
    rect: gl.getUniformLocation(nebulaProg, "uRect"),
    tex: gl.getUniformLocation(nebulaProg, "uTexture"),
    alpha: gl.getUniformLocation(nebulaProg, "uAlpha"),
    time: gl.getUniformLocation(nebulaProg, "uTime"),
    boost: gl.getUniformLocation(nebulaProg, "uBoost"),
  };
  const uStar = {
    res: gl.getUniformLocation(starProg, "uResolution"),
    time: gl.getUniformLocation(starProg, "uTime"),
  };

  function createSlot() {
    const tex = makeTexture(gl, gl.LINEAR);
    const fbo = gl.createFramebuffer();
    return { tex, fbo, rect: null, time: 0, ready: false, slice: 0, baking: false };
  }

  let slotA = createSlot();
  let slotB = createSlot();
  let slotNext = createSlot();
  let cloudW = 0;
  let cloudH = 0;

  let microSlot = null;
  let microW = 0;
  let microH = 0;

  function allocateSlot(slot, w, h, fmt) {
    gl.bindTexture(gl.TEXTURE_2D, slot.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internal, w, h, 0, fmt.format, fmt.type, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, slot.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, slot.tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    slot.ready = false;
    slot.baking = false;
    slot.slice = 0;
  }

  function ensureCloudTargets(tw, th) {
    const scale = Math.min(1, 1440 / Math.max(1, tw));
    const nextW = Math.max(512, Math.round(tw * Math.min(0.62, scale)));
    const nextH = Math.max(288, Math.round((th / Math.max(1, tw)) * nextW));
    if (nextW === cloudW && nextH === cloudH) return;
    cloudW = nextW;
    cloudH = nextH;
    allocateSlot(slotA, cloudW, cloudH, cloudFmt);
    allocateSlot(slotB, cloudW, cloudH, cloudFmt);
    allocateSlot(slotNext, cloudW, cloudH, cloudFmt);
  }

  function bakeCloudSlices(slot, sliceCount) {
    const startY = Math.floor((slot.slice * cloudH) / CLOUD_SLICES);
    const nextSlice = Math.min(CLOUD_SLICES, slot.slice + sliceCount);
    const endY = Math.floor((nextSlice * cloudH) / CLOUD_SLICES);
    const h = endY - startY;
    if (h > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, slot.fbo);
      gl.viewport(0, 0, cloudW, cloudH);
      gl.disable(gl.BLEND);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, startY, cloudW, h);
      gl.useProgram(cloudFieldProg);
      gl.bindVertexArray(emptyVao);
      gl.uniform4f(uCloudField.rect, slot.rect.minX, slot.rect.minY, slot.rect.spanX, slot.rect.spanY);
      gl.uniform1f(uCloudField.time, slot.time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    slot.slice = nextSlice;
    if (slot.slice >= CLOUD_SLICES) {
      slot.ready = true;
      slot.baking = false;
    }
  }

  function startCloudBake(slot, rect, time, immediate = false) {
    slot.rect = rect;
    slot.time = time;
    slot.slice = 0;
    slot.ready = false;
    slot.baking = true;
    if (immediate) bakeCloudSlices(slot, CLOUD_SLICES);
  }

  function syncCloudFields(tw, th, aspect, camX, camY, invCloudZoom, elapsed, reducedMotion) {
    ensureCloudTargets(tw, th);
    const shiftX = camX * 0.00018;
    const shiftY = -camY * 0.00018;
    const viewSpanX = aspect * invCloudZoom;
    const viewSpanY = invCloudZoom;
    const vMinX = shiftX - viewSpanX * 0.5;
    const vMaxX = shiftX + viewSpanX * 0.5;
    const vMinY = shiftY - viewSpanY * 0.5;
    const vMaxY = shiftY + viewSpanY * 0.5;
    const targetRect = () => makeFieldRect(shiftX, shiftY, viewSpanX * CLOUD_OVERSCAN, viewSpanY * CLOUD_OVERSCAN);

    const needA = !slotA.ready || !containsView(slotA.rect, vMinX, vMinY, vMaxX, vMaxY, 0.005)
      || (reducedMotion && Math.abs(slotA.time - elapsed) > 0.001);
    if (needA) {
      const r = targetRect();
      startCloudBake(slotA, r, elapsed, true);
      slotB.ready = false;
      slotB.baking = false;
      slotNext.ready = false;
      slotNext.baking = false;
      if (!reducedMotion) {
        startCloudBake(slotB, r, elapsed + CLOUD_STEP_SEC, false);
        bakeCloudSlices(slotB, 1);
      }
      return { shiftX, shiftY, mix: 0 };
    }

    if (reducedMotion) {
      return { shiftX, shiftY, mix: 0 };
    }

    // If camera zoomed far outside or panned out of slotB, invalidate slotB cleanly
    if (slotB.ready && !containsView(slotB.rect, vMinX, vMinY, vMaxX, vMaxY, 0.005)) {
      slotB.ready = false;
      slotB.baking = false;
    }

    // First-run ramp: bake slotB strictly 1 slice/frame so GPU budget never spikes or enters a low-FPS feedback loop
    if (!slotB.ready) {
      if (!slotB.baking) {
        startCloudBake(slotB, targetRect(), slotA.time + CLOUD_STEP_SEC, false);
      }
      bakeCloudSlices(slotB, 1);
      if (slotB.ready && elapsed >= slotB.time) {
        slotB.time = elapsed + 0.25;
      }
      if (!slotB.ready) return { shiftX, shiftY, mix: 0 };
    }

    // Advance slot window once elapsed reaches slotB.time and slotNext is ready
    if (elapsed >= slotB.time && slotNext.ready && containsView(slotNext.rect, vMinX, vMinY, vMaxX, vMaxY, 0.005)) {
      const recycled = slotA;
      slotA = slotB;
      slotB = slotNext;
      if (slotB.time <= elapsed) slotB.time = elapsed + 0.25;
      slotNext = recycled;
      slotNext.ready = false;
      slotNext.baking = false;
    }

    // Progressively bake slotNext strictly 1 slice/frame (~18k px, < 0.3ms on iGPU)
    if (!slotNext.ready) {
      if (!slotNext.baking) {
        const nextTime = Math.max(slotB.time, elapsed) + CLOUD_STEP_SEC;
        startCloudBake(slotNext, targetRect(), nextTime, false);
      }
      bakeCloudSlices(slotNext, 1);
    }

    const spanT = Math.max(1e-4, slotB.time - slotA.time);
    const mix = Math.max(0, Math.min(1, (elapsed - slotA.time) / spanT));
    return { shiftX, shiftY, mix };
  }

  function bakeMicroSlices(sliceCount) {
    const startY = Math.floor((microSlot.slice * microH) / MICRO_SLICES);
    const nextSlice = Math.min(MICRO_SLICES, microSlot.slice + sliceCount);
    const endY = Math.floor((nextSlice * microH) / MICRO_SLICES);
    const h = endY - startY;
    if (h > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, microSlot.fbo);
      gl.viewport(0, 0, microW, microH);
      gl.disable(gl.BLEND);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, startY, microW, h);
      gl.useProgram(microFieldProg);
      gl.bindVertexArray(emptyVao);
      gl.uniform4f(uMicroField.rect, microSlot.rect.minX, microSlot.rect.minY, microSlot.rect.spanX, microSlot.rect.spanY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    microSlot.slice = nextSlice;
    if (microSlot.slice >= MICRO_SLICES) {
      microSlot.ready = true;
      microSlot.baking = false;
    }
  }

  function syncMicroField(tw, th, aspect, camX, camY, zoom, secAlpha) {
    const shiftX = camX * 0.0022;
    const shiftY = -camY * 0.0022;
    if (secAlpha <= 0.01 && zoom < 14) {
      return { ready: false, shiftX, shiftY };
    }
    if (!microSlot) microSlot = createSlot();
    const nextW = Math.max(448, Math.min(1280, Math.round(tw * 0.55)));
    const nextH = Math.max(256, Math.round((th / Math.max(1, tw)) * nextW));
    if (nextW !== microW || nextH !== microH) {
      microW = nextW;
      microH = nextH;
      allocateSlot(microSlot, microW, microH, microFmt);
    }
    const viewSpanX = aspect * 2.4;
    const viewSpanY = 2.4;
    const vMinX = shiftX - viewSpanX * 0.5;
    const vMaxX = shiftX + viewSpanX * 0.5;
    const vMinY = shiftY - viewSpanY * 0.5;
    const vMaxY = shiftY + viewSpanY * 0.5;

    const valid = microSlot.rect && containsView(microSlot.rect, vMinX, vMinY, vMaxX, vMaxY, 0.01);
    if (!valid) {
      microSlot.rect = makeFieldRect(shiftX, shiftY, viewSpanX * CLOUD_OVERSCAN, viewSpanY * CLOUD_OVERSCAN);
      microSlot.ready = false;
      microSlot.baking = true;
      microSlot.slice = 0;
    }
    if (!microSlot.ready) {
      if (secAlpha > 0.01) {
        // Complete immediately on first visible Level-2 frame so there is zero pop-in
        bakeMicroSlices(MICRO_SLICES - microSlot.slice);
      } else {
        // Pre-warm gently while zooming through 14x..18x before secAlpha activates
        bakeMicroSlices(1);
      }
    }
    return { ready: microSlot.ready, shiftX, shiftY };
  }

  function drawStarLayerInstanced(layer, tw, th, aspect, invAspect, camX, camY, logZ, brightnessScale, elapsed, introMix) {
    const brightness = layer.brightness * brightnessScale;
    if (brightness <= 0.001) return;
    const scale = 1.0 + logZ * layer.zoomDepth;
    const invScale = 1.0 / scale;
    const density = layer.density;
    const shiftX = camX * layer.parallax * 0.0014;
    const shiftY = -camY * layer.parallax * 0.0014;
    const pMinX = (-0.5 * invScale + 0.5 + shiftX) * density + layer.seedOffset;
    const pMaxX = ((aspect - 0.5) * invScale + 0.5 + shiftX) * density + layer.seedOffset;
    const pMinY = (-0.5 * invScale + 0.5 + shiftY) * density + layer.seedOffset;
    const pMaxY = (0.5 * invScale + 0.5 + shiftY) * density + layer.seedOffset;

    const minCol = Math.floor(pMinX);
    const maxCol = Math.floor(pMaxX);
    const minRow = Math.floor(pMinY);
    const maxRow = Math.floor(pMaxY);
    const cols = maxCol - minCol + 1;
    const rows = maxRow - minRow + 1;
    const total = cols * rows;
    if (total <= 0) return;

    const padX = (aspect * invScale * density) / tw;
    const padY = (invScale * density) / th;
    gl.uniform2i(uBgStar.grid, minCol, minRow);
    gl.uniform1i(uBgStar.cols, cols);
    gl.uniform4f(uBgStar.layer, 1 / density, brightness, layer.seedOffset, scale);
    gl.uniform4f(uBgStar.view, invAspect, aspect, shiftX, shiftY);
    gl.uniform4f(uBgStar.mod, layer.isFar, layer.ptrBoost, elapsed, introMix);
    gl.uniform2f(uBgStar.pixelPad, padX, padY);
    gl.uniform2f(uBgStar.optics, aspect, layer.ptrBoost);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, total);
  }

  const nebulae = createNebulaTextures(gl, atlas, unpackProg, invalidate);
  const startTime = performance.now();
  let smoothPtrX = 0.5;
  let smoothPtrY = 0.5;
  let smoothPtrA = 0;
  let lastPtrTime = startTime;
  let lastRenderSnap = null;
  let lastStarCount = 0;
  let lastIntroMix = 1;
  let lastPointer = null;

  function renderFrame(snapshot, starData, starCount, uploadStars, { now = performance.now(), reducedMotion = false, introMix = 1, pointer = null } = {}) {
    nebulae.prepare(snapshot.mode);
    const { width, height } = snapshot.size;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const tw = Math.max(1, Math.round(width * ratio));
    const th = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    // Refresh-rate-normalized pointer optical lens easing (matches original 0.16/0.12/0.90 at 60 Hz)
    const dt60 = Math.min(3, Math.max(0.05, ((now - lastPtrTime) / 1000) * 60));
    lastPtrTime = now;
    let pointerSettling = false;
    if (pointer && width > 1 && height > 1) {
      const tx = pointer.x / width;
      const ty = 1 - pointer.y / height;
      const posK = 1 - Math.pow(0.84, dt60);
      const alphaK = 1 - Math.pow(0.88, dt60);
      const dx = tx - smoothPtrX;
      const dy = ty - smoothPtrY;
      smoothPtrX += dx * posK;
      smoothPtrY += dy * posK;
      smoothPtrA += (1 - smoothPtrA) * alphaK;
      if (Math.abs(dx) > 0.0008 || Math.abs(dy) > 0.0008 || smoothPtrA < 0.995) pointerSettling = true;
    } else if (smoothPtrA > 0.0005) {
      smoothPtrA *= Math.pow(0.90, dt60);
      pointerSettling = smoothPtrA > 0.0008;
      if (!pointerSettling) smoothPtrA = 0;
    }

    const elapsed = reducedMotion ? 0 : (now - startTime) * 0.001;
    const aspect = tw / Math.max(1, th);
    const invAspect = 1 / aspect;
    const camX = snapshot.pose.x;
    const camY = snapshot.pose.y;
    const zoom = snapshot.pose.zoom;
    const logZ = Math.log(Math.max(1.0, zoom));
    const invCloudZoom = 1.0 / (1.0 + logZ * 0.075);
    const secAlpha = snapshot.secAlpha ?? 0;

    // Pass 1A: Progressive 5-octave Milky Way FBM field cache + lazy Level-2 micro-dust cache
    const cloud = syncCloudFields(tw, th, aspect, camX, camY, invCloudZoom, elapsed, reducedMotion);
    const micro = syncMicroField(tw, th, aspect, camX, camY, zoom, secAlpha);

    const nebAlpha = snapshot.nebulaAlpha;
    const nebFocus = snapshot.nebulaBlend.focus;
    const ambientCloudStrength = 1.0 + ((0.16 - 0.08 * nebFocus) - 1.0) * nebAlpha;
    const zt = Math.max(0, Math.min(1, (logZ - 1.2) / (3.4 - 1.2)));
    const zoomQuiet = 1.0 + (0.44 - 1.0) * (zt * zt * (3 - 2 * zt));
    const ditherSeed = (elapsed - Math.floor(elapsed)) * 17.0;

    const cloudGain = (ambientCloudStrength * zoomQuiet) / CLOUD_RGB_SCALE;
    const riftGain = 0.42 * ambientCloudStrength;
    const microGain = (secAlpha > 0.01 && micro.ready) ? secAlpha / MICRO_RGB_SCALE : 0;

    // Pass 1B: Ultra-lightweight full-res composite (VS-interpolated UVs, RGBA8 fetch, abyss/vignette/dither)
    gl.viewport(0, 0, tw, th);
    gl.disable(gl.BLEND);
    gl.useProgram(skyBaseProg);
    gl.bindVertexArray(emptyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, slotA.tex);
    gl.uniform1i(uSkyBase.cloudA, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, slotB.ready ? slotB.tex : slotA.tex);
    gl.uniform1i(uSkyBase.cloudB, 1);
    const rectA = slotA.rect;
    const rectB = slotB.ready ? slotB.rect : rectA;
    gl.uniform2f(uSkyBase.aspectZoom, aspect, invCloudZoom);
    gl.uniform2f(uSkyBase.cloudShift, cloud.shiftX, cloud.shiftY);
    gl.uniform2f(uSkyBase.microShift, micro.shiftX, micro.shiftY);
    gl.uniform4f(uSkyBase.cloudRectA, rectA.minX, rectA.minY, rectA.invSpanX, rectA.invSpanY);
    gl.uniform4f(uSkyBase.cloudRectB, rectB.minX, rectB.minY, rectB.invSpanX, rectB.invSpanY);
    if (microGain > 0) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, microSlot.tex);
      gl.uniform1i(uSkyBase.microTex, 2);
      gl.uniform4f(uSkyBase.microRect, microSlot.rect.minX, microSlot.rect.minY, microSlot.rect.invSpanX, microSlot.rect.invSpanY);
    } else {
      gl.uniform1i(uSkyBase.microTex, 0);
      gl.uniform4f(uSkyBase.microRect, 0, 0, 1, 1);
    }
    gl.uniform3f(uSkyBase.ptr, smoothPtrX, smoothPtrY, smoothPtrA);
    gl.uniform2f(uSkyBase.aspectVec, aspect, 1.0);
    gl.uniform4f(uSkyBase.gains, cloudGain, riftGain, microGain, cloud.mix);
    gl.uniform2f(uSkyBase.post, introMix, ditherSeed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 1C: Pure-GPU instanced multi-depth 3D parallax starfields + Level-2 micro-stardust
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(bgStarProg);
    gl.bindVertexArray(emptyVao);
    gl.uniform1i(uBgStar.cloudA, 0);
    gl.uniform1i(uBgStar.cloudB, 1);
    gl.uniform2f(uBgStar.cloudShift, cloud.shiftX, cloud.shiftY);
    gl.uniform1f(uBgStar.invCloudZoom, invCloudZoom);
    gl.uniform4f(uBgStar.cloudRectA, rectA.minX, rectA.minY, rectA.invSpanX, rectA.invSpanY);
    gl.uniform4f(uBgStar.cloudRectB, rectB.minX, rectB.minY, rectB.invSpanX, rectB.invSpanY);
    gl.uniform1f(uBgStar.cloudMix, cloud.mix);
    gl.uniform3f(uBgStar.ptr, smoothPtrX, smoothPtrY, smoothPtrA);
    for (let i = 0; i < STAR_LAYERS.length; i++) {
      drawStarLayerInstanced(STAR_LAYERS[i], tw, th, aspect, invAspect, camX, camY, logZ, 1, elapsed, introMix);
    }
    if (secAlpha > 0.01) {
      drawStarLayerInstanced(MICRO_STAR_LAYER, tw, th, aspect, invAspect, camX, camY, logZ, secAlpha, elapsed, introMix);
    }

    // Pass 2: Volumetric Problem Nebulae (Harmonized Astrophotography Panorama vs Jewel-Chromatic Selection)
    let nebulaAnimating = false;
    if (nebAlpha > 0.002) {
      const state = nebulae.sync(snapshot.nebulaBlend, now, reducedMotion);
      if (state.ready) {
        if (state.fade < 1) nebulaAnimating = true;
        const opacity = nebAlpha * state.fade * introMix;
        const worldLeft = width / 2 + (atlas.left - camX) * snapshot.scale;
        const worldTop = height / 2 + (atlas.top - camY) * snapshot.scale;
        const worldW = atlas.width * (snapshot.scale / atlas.scale);
        const worldH = atlas.height * (snapshot.scale / atlas.scale);

        gl.viewport(0, 0, tw, th);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(nebulaProg);
        gl.bindVertexArray(emptyVao);
        gl.uniform2f(uNebula.res, width, height);
        gl.uniform4f(uNebula.rect, worldLeft, worldTop, worldW, worldH);
        gl.uniform1i(uNebula.tex, 0);
        gl.uniform1f(uNebula.time, elapsed);

        const baseAlpha = (0.88 - 0.80 * nebFocus) * opacity;
        if (baseAlpha > 0.004) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, state.baseTex);
          gl.uniform1f(uNebula.alpha, baseAlpha);
          gl.uniform1f(uNebula.boost, 0.96);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }

        if (state.hasFocusTex) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, state.focusTex);
          gl.uniform1f(uNebula.alpha, 0.96 * opacity);
          gl.uniform1f(uNebula.boost, 1.14);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
      }
    }

    // Pass 3: Instanced Physically-Inspired Optical Stars, Diffraction Archetypes, Nebula Coronas & Planetary Aureoles
    const count = Math.min(MAX_STARS, starCount);
    if (count > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(starProg);
      gl.bindVertexArray(starVao);
      gl.uniform2f(uStar.res, width, height);
      gl.uniform1f(uStar.time, elapsed);
      if (uploadStars && starData) {
        gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, starData.subarray(0, count * INSTANCE_STRIDE));
      }
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    }

    gl.bindVertexArray(null);
    return { animating: nebulaAnimating, pointerSettling };
  }

  function render(snapshot, starData, starCount, options = {}) {
    lastRenderSnap = snapshot;
    lastStarCount = starCount;
    lastIntroMix = options.introMix ?? 1;
    lastPointer = options.pointer ?? null;
    return renderFrame(snapshot, starData, starCount, true, options);
  }

  function renderAmbient(now, { reducedMotion = false, pointer = lastPointer } = {}) {
    if (!lastRenderSnap) return { animating: false, pointerSettling: false };
    lastPointer = pointer;
    return renderFrame(lastRenderSnap, null, lastStarCount, false, {
      now,
      reducedMotion,
      introMix: lastIntroMix,
      pointer,
    });
  }

  return { isWebGL: true, render, renderAmbient };
}

export { MAX_STARS, INSTANCE_STRIDE };
