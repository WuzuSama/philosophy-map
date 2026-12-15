const MAX_STARS = 1152;
const INSTANCE_STRIDE = 10; // x, y, radius, r, g, b, intensity, spikes, phase, kind

const COSMOS_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const COSMOS_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform vec2 uCamera;
uniform vec3 uPointer;
uniform float uZoom;
uniform float uTime;
uniform float uNebulaAlpha;
uniform float uNebulaFocus;
uniform float uReveal;
uniform float uSecAlpha;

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

vec3 starLayer(vec2 uv, float density, float parallax, float zoomDepth, float brightness, float seedOffset) {
  float logZ = log(max(1.0, uZoom));
  float scale = 1.0 + logZ * zoomDepth;
  vec2 shift = vec2(uCamera.x, -uCamera.y) * parallax * 0.0014;
  vec2 p = ((uv - 0.5) / scale + 0.5) * density + shift * density + seedOffset;
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  vec2 rnd = hash22(cell);
  float mag = hash12(cell + vec2(71.3, 19.7));

  vec2 offset = (rnd - 0.5) * 0.72;
  float d = length(f - offset);
  float twinkle = 0.85 + 0.15 * sin(uTime * (0.65 + rnd.x * 1.35) + rnd.y * 62.83);
  float threshold = step(0.75, mag);
  float size = mix(0.020, 0.054, pow(mag, 4.0));
  float core = smoothstep(size, 0.0, d) * pow(mag, 3.2);
  float halo = exp(-d * 18.5) * 0.22 * pow(mag, 5.0);

  vec3 tint = rnd.y < 0.28
    ? vec3(1.00, 0.86, 0.66)
    : (rnd.y < 0.56 ? vec3(0.74, 0.88, 1.00) : vec3(0.96, 0.94, 0.89));

  return tint * (core + halo) * threshold * twinkle * brightness;
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 centered = (uv - 0.5) * vec2(aspect, 1.0);

  // 1. Deep velvet obsidian-Prussian base sky
  float radial = length(centered * vec2(0.74, 1.04));
  vec3 abyss = mix(vec3(0.024, 0.042, 0.080), vec3(0.007, 0.011, 0.024), smoothstep(0.0, 1.08, radial));

  // 2. Sculpted cosmic Milky Way river (dramatic sweeping curve, dark Great Rift & warm-to-cool dust)
  float logZ = log(max(1.0, uZoom));
  vec2 cloudUv = centered / (1.0 + logZ * 0.075) + vec2(uCamera.x, -uCamera.y) * 0.00018;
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
  float sculpted = cloudDensity * (1.0 - 0.72 * darkRift * riverMask);

  // Recede ambient Milky Way in Structure mode so the sculpted problem nebulae own negative space
  float ambientCloudStrength = mix(1.0, 0.16 - 0.08 * uNebulaFocus, uNebulaAlpha);
  float zoomQuiet = mix(1.0, 0.44, smoothstep(1.2, 3.4, logZ));

  vec3 color = abyss;
  color += cloudColor * sculpted * 0.48 * ambientCloudStrength * zoomQuiet;
  color += vec3(0.95, 0.82, 0.58) * ridge * riverMask * (1.0 - darkRift) * 0.15 * ambientCloudStrength * zoomQuiet;
  color *= 1.0 - darkRift * riverMask * 0.42 * ambientCloudStrength;

  // 3. Intimate Level 2 microscopic cosmic dust clouds (unfolds softly when entering Work/Section zoom!)
  if (uSecAlpha > 0.01) {
    vec2 microUv = centered * 2.4 + vec2(uCamera.x, -uCamera.y) * 0.0022;
    float mWarp = fbm(microUv * 1.8 + vec2(4.1, 9.2));
    float mDust = fbm(microUv * 3.4 + mWarp * 1.4);
    float mRift = smoothstep(0.44, 0.76, fbm(microUv * 2.9 - mWarp * 1.2));
    float mRadial = exp(-dot(centered, centered) * 1.35);
    vec3 microTint = mix(vec3(0.09, 0.16, 0.28), vec3(0.30, 0.22, 0.13), smoothstep(0.3, 0.8, mDust));
    color += microTint * mDust * (1.0 - 0.62 * mRift) * mRadial * 0.34 * uSecAlpha;
  }

  // 4. Multi-depth 3D parallax starfields + Level 2 ultra-fine micro-stardust + pointer optical lens
  vec2 aspectUv = vec2(uv.x * aspect, uv.y);
  vec3 starsFar = starLayer(aspectUv, 84.0, 0.04, 0.045, 0.54, 11.4);
  vec3 starsMid = starLayer(aspectUv, 45.0, 0.11, 0.10, 0.80, 37.9);
  vec3 starsNear = starLayer(aspectUv, 21.0, 0.22, 0.17, 0.96, 93.1);
  vec3 dustMotes = starLayer(aspectUv, 11.0, 0.36, 0.24, 0.40, 151.7);
  vec3 microStars = uSecAlpha > 0.01
    ? starLayer(aspectUv, 128.0, 0.48, 0.32, 0.62 * uSecAlpha, 219.3)
    : vec3(0.0);

  vec2 ptrDiff = (uv - uPointer.xy) * vec2(aspect, 1.0);
  float ptrLens = exp(-dot(ptrDiff, ptrDiff) * 28.0) * uPointer.z;

  float dustBoost = 0.74 + 0.60 * riverMask * (1.0 - 0.42 * darkRift) + ptrLens * 0.52;
  color += starsFar * dustBoost + starsMid * (1.0 + ptrLens * 0.34)
    + starsNear * (1.0 + ptrLens * 0.28) + dustMotes * (1.0 + ptrLens * 0.60) + microStars;
  color += vec3(0.92, 0.80, 0.56) * ptrLens * 0.030;

  // 5. Observatory optical vignette + micro film dither
  float vignette = 1.0 - smoothstep(0.50, 1.30, radial) * 0.48;
  color *= vignette * uReveal;

  float dither = (hash12(gl_FragCoord.xy + fract(uTime) * 17.0) - 0.5) / 255.0;
  color = max(vec3(0.0), color + dither);

  fragColor = vec4(color, 1.0);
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
  float r = length(p);
  if (r > 1.0) discard;

  float edgeFade = smoothstep(1.0, 0.68, r);

  // Kind 3.0: Intimate Level-2 local planetary aureole / local dust veil
  if (vKind >= 2.5) {
    float veil = exp(-r * r * 3.4) * edgeFade;
    float innerRing = exp(-pow((r - 0.34) * 7.0, 2.0)) * 0.22;
    vec3 col = vColor * (veil * 0.62 + innerRing);
    fragColor = vec4(col * vIntensity, 1.0);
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
    float aura = exp(-r * r * 4.8) * edgeFade;
    float core = exp(-r * 6.5) * 0.38;
    vec3 col = vColor * (aura * 0.78 + core);
    fragColor = vec4(col * vIntensity, 1.0);
    return;
  }

  // Kind 0.0 .. 0.8: Crisp Astronomical Photonic Star Optics (pinpoint incandescent heart + needle Fraunhofer rays!)
  float pulse = 0.95 + 0.05 * sin(uTime * 1.35 + vPhase);
  float core = exp(-r * 21.5) * 1.62;
  float innerGlow = exp(-r * 7.2) * 0.46;
  float corona = (0.030 / (r * r + 0.018) - 0.030 / 1.018) * edgeFade * 0.26;

  float spikesTotal = 0.0;
  float airy = 0.0;

  if (vKind > 0.38 && vKind < 0.62) {
    // 6-ray crystalline star (0°, 60°, 120°)
    float s0 = exp(-abs(p.y) * 74.0) * exp(-abs(p.x) * 3.4);
    vec2 r60 = vec2(p.x * 0.5 - p.y * 0.866025, p.x * 0.866025 + p.y * 0.5);
    vec2 r120 = vec2(-p.x * 0.5 - p.y * 0.866025, p.x * 0.866025 - p.y * 0.5);
    float s60 = exp(-abs(r60.y) * 76.0) * exp(-abs(r60.x) * 3.8);
    float s120 = exp(-abs(r120.y) * 76.0) * exp(-abs(r120.x) * 3.8);
    spikesTotal = (s0 + s60 + s120) * 0.56 * vSpikes;
  } else {
    float spikeH = exp(-abs(p.y) * 70.0) * exp(-abs(p.x) * 3.1);
    float spikeV = exp(-abs(p.x) * 70.0) * exp(-abs(p.y) * 3.1);
    float primary = (spikeH + spikeV) * (vKind > 0.65 ? 0.46 : 0.72) * vSpikes;

    vec2 d45 = vec2(p.x + p.y, p.x - p.y) * 0.70710678;
    float diag = (exp(-abs(d45.x) * 86.0) * exp(-abs(d45.y) * 4.8)
      + exp(-abs(d45.y) * 86.0) * exp(-abs(d45.x) * 4.8));
    float diagWeight = (vKind > 0.15 && vKind < 0.38) ? 0.44 : 0.20 * max(0.0, vSpikes - 0.45);
    spikesTotal = primary + diag * diagWeight * vSpikes;
  }

  if (vKind > 0.65) {
    // Subtle concentric optical Airy diffraction rings
    airy = exp(-pow((r - 0.24) * 30.0, 2.0)) * 0.20 + exp(-pow((r - 0.42) * 28.0, 2.0)) * 0.09;
  } else {
    airy = exp(-pow((r - 0.28) * 30.0, 2.0)) * 0.11 * max(0.0, vSpikes - 0.58);
  }

  vec3 ivoryCore = vec3(1.0, 0.985, 0.95);
  vec3 col = vec3(0.0);
  col += ivoryCore * (core + spikesTotal * 0.74);
  col += vColor * (innerGlow + corona + spikesTotal * 0.48 + airy);

  fragColor = vec4(col * vIntensity * pulse * edgeFade, 1.0);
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

function createNebulaTextures(gl, atlas, onReady) {
  const image = new Image();
  image.decoding = "async";
  let scheduled = false;
  let loadedAt = null;
  let lastMode = "";
  let baseCanvas = null;
  let focusCanvas = null;
  let lastBlend = null;

  function makeTexture() {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  const baseTex = makeTexture();
  const focusTex = makeTexture();
  let baseUploaded = false;
  let hasFocusTex = false;

  function load(priority) {
    if (loadedAt !== null) return;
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
    } else if (!scheduled) {
      scheduled = true;
      const idle = () => { if (!image.src) load("low"); };
      if (window.requestIdleCallback) window.requestIdleCallback(idle, { timeout: 1600 });
      else setTimeout(idle, 400);
    }
  }

  image.onload = () => {
    loadedAt = performance.now();
    onReady();
  };

  function paintCanvas(canvas, weights) {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = atlas.width;
      canvas.height = atlas.height;
    }
    const ctx = canvas.getContext("2d");
    const { tile, columns, sprites, panorama } = atlas;
    ctx.clearRect(0, 0, atlas.width, atlas.height);

    if (!weights && panorama) {
      // Dedicated physics-synthesized 12-band panoramic nebula (pure jewel chroma + jet-black voids!)
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      for (const [i, offset] of panorama.origins.entries()) {
        const sx = (panorama.start + i) % columns * tile;
        const sy = Math.floor((panorama.start + i) / columns) * tile;
        ctx.drawImage(image, sx, sy, tile, tile, offset % atlas.width, Math.floor(offset / atlas.width), tile, tile);
      }
      return canvas;
    }

    ctx.globalCompositeOperation = "screen";
    for (const [id, { start, origins }] of Object.entries(sprites)) {
      if (weights && !weights[id]) continue;
      ctx.globalAlpha = weights ? weights[id] : 0.44;
      for (const [i, offset] of origins.entries()) {
        const sx = (start + i) % columns * tile;
        const sy = Math.floor((start + i) / columns) * tile;
        ctx.drawImage(image, sx, sy, tile, tile, offset % atlas.width, Math.floor(offset / atlas.width), tile, tile);
      }
    }
    return canvas;
  }

  function sync(nebulaBlend) {
    if (loadedAt === null) return { ready: false, fade: 0 };
    if (!baseUploaded) {
      baseCanvas = paintCanvas(baseCanvas, null);
      gl.bindTexture(gl.TEXTURE_2D, baseTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, baseCanvas);
      baseUploaded = true;
    }
    if (nebulaBlend !== lastBlend) {
      lastBlend = nebulaBlend;
      if (nebulaBlend.focus > 0.001) {
        focusCanvas = paintCanvas(focusCanvas, nebulaBlend.weights);
        gl.bindTexture(gl.TEXTURE_2D, focusTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, focusCanvas);
        hasFocusTex = true;
      } else {
        hasFocusTex = false;
      }
    }
    const fade = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 1
      : Math.min(1, (performance.now() - loadedAt) / 420);
    return { ready: true, fade, baseTex, focusTex, hasFocusTex };
  }

  return { prepare, sync };
}

function createFallback2D(canvas, atlas, invalidate) {
  const img = new Image();
  let imgReady = false;
  img.onload = () => {
    imgReady = true;
    invalidate();
  };
  img.src = "generated/atlas-nebulae.webp?v=" + atlas.version;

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
      const ctx = canvas.getContext("2d");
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
        const { tile, columns, sprites } = atlas;
        for (const { start, origins } of Object.values(sprites)) {
          for (const [i, offset] of origins.entries()) {
            const sx = (start + i) % columns * tile;
            const sy = Math.floor((start + i) / columns) * tile;
            ctx.drawImage(img, sx, sy, tile, tile, offset % atlas.width, Math.floor(offset / atlas.width), tile, tile);
          }
        }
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
  };
}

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

  let cosmosProg;
  let nebulaProg;
  let starProg;
  try {
    cosmosProg = createProgram(gl, COSMOS_VS, COSMOS_FS);
    nebulaProg = createProgram(gl, NEBULA_VS, NEBULA_FS);
    starProg = createProgram(gl, STAR_VS, STAR_FS);
  } catch (err) {
    console.warn("WebGL2 shader setup fell back to 2D:", err);
    return createFallback2D(canvas, atlas, invalidate);
  }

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

  const uCosmos = {
    res: gl.getUniformLocation(cosmosProg, "uResolution"),
    cam: gl.getUniformLocation(cosmosProg, "uCamera"),
    ptr: gl.getUniformLocation(cosmosProg, "uPointer"),
    zoom: gl.getUniformLocation(cosmosProg, "uZoom"),
    time: gl.getUniformLocation(cosmosProg, "uTime"),
    nebAlpha: gl.getUniformLocation(cosmosProg, "uNebulaAlpha"),
    nebFocus: gl.getUniformLocation(cosmosProg, "uNebulaFocus"),
    reveal: gl.getUniformLocation(cosmosProg, "uReveal"),
    secAlpha: gl.getUniformLocation(cosmosProg, "uSecAlpha"),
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

  const nebulae = createNebulaTextures(gl, atlas, invalidate);
  const startTime = performance.now();
  let smoothPtrX = 0.5;
  let smoothPtrY = 0.5;
  let smoothPtrA = 0;

  function render(snapshot, starData, starCount, { now = performance.now(), reducedMotion = false, introMix = 1, pointer = null } = {}) {
    nebulae.prepare(snapshot.mode);
    const { width, height } = snapshot.size;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const tw = Math.max(1, Math.round(width * ratio));
    const th = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    if (pointer && width > 1 && height > 1) {
      const tx = pointer.x / width;
      const ty = 1 - pointer.y / height;
      smoothPtrX += (tx - smoothPtrX) * 0.16;
      smoothPtrY += (ty - smoothPtrY) * 0.16;
      smoothPtrA += (1 - smoothPtrA) * 0.12;
    } else {
      smoothPtrA *= 0.90;
    }

    gl.viewport(0, 0, tw, th);
    const elapsed = reducedMotion ? 0 : (now - startTime) * 0.001;

    // Pass 1: Deep Procedural Cosmos + Multi-Depth 3D Parallax Starfields + Level-2 Micro Cosmos
    gl.disable(gl.BLEND);
    gl.useProgram(cosmosProg);
    gl.bindVertexArray(emptyVao);
    gl.uniform2f(uCosmos.res, tw, th);
    gl.uniform2f(uCosmos.cam, snapshot.pose.x, snapshot.pose.y);
    gl.uniform3f(uCosmos.ptr, smoothPtrX, smoothPtrY, smoothPtrA);
    gl.uniform1f(uCosmos.zoom, snapshot.pose.zoom);
    gl.uniform1f(uCosmos.time, elapsed);
    gl.uniform1f(uCosmos.nebAlpha, snapshot.nebulaAlpha);
    gl.uniform1f(uCosmos.nebFocus, snapshot.nebulaBlend.focus);
    gl.uniform1f(uCosmos.reveal, introMix);
    gl.uniform1f(uCosmos.secAlpha, snapshot.secAlpha ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2: Volumetric Problem Nebulae (Harmonized Astrophotography Panorama vs Jewel-Chromatic Selection)
    let nebulaAnimating = false;
    if (snapshot.nebulaAlpha > 0.002) {
      const state = nebulae.sync(snapshot.nebulaBlend);
      if (state.ready) {
        if (state.fade < 1) nebulaAnimating = true;
        const opacity = snapshot.nebulaAlpha * state.fade * introMix;
        const worldLeft = width / 2 + (atlas.left - snapshot.pose.x) * snapshot.scale;
        const worldTop = height / 2 + (atlas.top - snapshot.pose.y) * snapshot.scale;
        const worldW = atlas.width * (snapshot.scale / atlas.scale);
        const worldH = atlas.height * (snapshot.scale / atlas.scale);

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(nebulaProg);
        gl.bindVertexArray(emptyVao);
        gl.uniform2f(uNebula.res, width, height);
        gl.uniform4f(uNebula.rect, worldLeft, worldTop, worldW, worldH);
        gl.uniform1i(uNebula.tex, 0);
        gl.uniform1f(uNebula.time, elapsed);

        // Dedicated physics-synthesized 12-band panoramic nebula (pure chroma + jet-black voids!)
        const baseAlpha = (0.88 - 0.80 * snapshot.nebulaBlend.focus) * opacity;
        if (baseAlpha > 0.004) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, state.baseTex);
          gl.uniform1f(uNebula.alpha, baseAlpha);
          gl.uniform1f(uNebula.boost, 0.96);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }

        // Focused illuminated problem bands (e.g. 意识 + 自我) — pure authentic luminous chromatic drama!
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
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, starData.subarray(0, count * INSTANCE_STRIDE));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    }

    gl.bindVertexArray(null);
    return { animating: nebulaAnimating };
  }

  return { isWebGL: true, render };
}

export { MAX_STARS, INSTANCE_STRIDE };
