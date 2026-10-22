import * as THREE from 'three'
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

/**
 * 렌더 스타일
 * - classic: 기존 스타일 (Bayer 도트 + 수평선, 얇은 외곽선, 책은 원본 컬러)
 * - brutal: 점·선·흑백 텍스처만으로 된 1비트 스타일 (하프톤 도트 → 사선 해칭 → 크로스해칭 → 먹, 굵은 외곽선, 종이 그레인)
 */
export type RenderStyle = 'classic' | 'brutal'

export interface WBMPParams {
  style: RenderStyle
  // classic
  ditherStrength: number // 디더링 강도 (0-1)
  ditherScale: number // 디더링 스케일
  grayLevels: number // 그레이스케일 단계 (2, 4, 8, 16 등)
  intensity: number // 효과 적용 강도 (0-1)
  normalEdgeStrength: number
  depthEdgeStrength: number
  edgeThreshold: number
  // brutal
  patternScale: number // 도트/해칭 간격 (px)
  outlineWidth: number // 외곽선 두께 (px)
  grain: number // 종이 그레인 세기 (0-1)
  contrast: number // 톤 대비 (1 = 그대로)
  /** true면 brutal에서도 책 표지는 컬러 유지 */
  preserveBookColor: boolean
}

export const DEFAULT_WBMP_PARAMS: WBMPParams = {
  style: 'brutal',
  ditherStrength: 0.8,
  ditherScale: 4,
  grayLevels: 2,
  intensity: 1,
  normalEdgeStrength: 0.2,
  depthEdgeStrength: 1,
  edgeThreshold: 0.1,
  patternScale: 7,
  outlineWidth: 2,
  grain: 0.06,
  contrast: 1.1,
  preserveBookColor: false,
}

const STYLE_INDEX: Record<RenderStyle, number> = { classic: 0, brutal: 1 }

function createTarget(width: number, height: number, format: THREE.PixelFormat = THREE.RGBAFormat): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(width, height, {
    format,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
    stencilBuffer: false,
  })
  return target
}

/**
 * 씬을 컬러/노멀/책 마스크로 렌더링한 뒤 1비트 스타일로 합성하는 후처리 패스.
 * 내부 렌더 타겟은 CSS 픽셀 해상도로 유지해 화면 밀도와 관계없이 도트 크기가 같다.
 */
export class RenderWBMPPass extends Pass {
  private fsQuad: FullScreenQuad
  private material: THREE.ShaderMaterial
  private params: WBMPParams
  private rgbTarget: THREE.WebGLRenderTarget
  private normalTarget: THREE.WebGLRenderTarget
  private maskTarget: THREE.WebGLRenderTarget // 책 객체 마스크
  private normalMaterial = new THREE.MeshNormalMaterial()
  private maskWhiteMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff })
  private maskBlackMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 })
  private resolution: THREE.Vector2

  constructor(
    resolution: THREE.Vector2,
    private scene: THREE.Scene,
    private camera: THREE.Camera,
    params: Partial<WBMPParams> = {},
  ) {
    super()
    this.resolution = resolution.clone()
    this.params = { ...DEFAULT_WBMP_PARAMS, ...params }

    const { x, y } = this.resolution
    this.rgbTarget = createTarget(x, y)
    this.rgbTarget.depthTexture = new THREE.DepthTexture(x, y)
    this.rgbTarget.depthTexture.format = THREE.DepthFormat
    this.rgbTarget.depthTexture.type = THREE.UnsignedShortType
    this.normalTarget = createTarget(x, y, THREE.RGBFormat)
    this.maskTarget = createTarget(x, y)

    this.material = createMaterial(this.resolution)
    this.fsQuad = new FullScreenQuad(this.material)
  }

  /** EffectComposer가 디바이스 픽셀 단위로 호출한다. */
  setSize(width: number, height: number) {
    const pixelRatio = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1
    const w = Math.max(1, Math.round(width / pixelRatio))
    const h = Math.max(1, Math.round(height / pixelRatio))
    if (w === this.resolution.x && h === this.resolution.y) return

    this.resolution.set(w, h)
    this.rgbTarget.setSize(w, h)
    this.normalTarget.setSize(w, h)
    this.maskTarget.setSize(w, h)
    this.material.uniforms.resolution.value.set(w, h, 1 / w, 1 / h)
  }

  updateParams(params: Partial<WBMPParams>) {
    Object.assign(this.params, params)
  }

  getParams(): WBMPParams {
    return { ...this.params }
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
    // 1) 컬러 + 깊이
    renderer.setRenderTarget(this.rgbTarget)
    renderer.render(this.scene, this.camera)

    // 2) 노멀
    const previousOverride = this.scene.overrideMaterial
    this.scene.overrideMaterial = this.normalMaterial
    renderer.setRenderTarget(this.normalTarget)
    renderer.render(this.scene, this.camera)
    this.scene.overrideMaterial = previousOverride

    // 3) 책 마스크
    renderer.setRenderTarget(this.maskTarget)
    renderer.clear()
    this.renderMask(renderer)

    // 4) 합성
    const u = this.material.uniforms
    const p = this.params
    u.tDiffuse.value = this.rgbTarget.texture
    u.tNormal.value = this.normalTarget.texture
    u.tDepth.value = this.rgbTarget.depthTexture
    u.tMask.value = this.maskTarget.texture
    u.uStyle.value = STYLE_INDEX[p.style]
    u.ditherStrength.value = p.ditherStrength
    u.ditherScale.value = p.ditherScale
    u.grayLevels.value = p.grayLevels
    u.intensity.value = p.intensity
    u.normalEdgeStrength.value = p.normalEdgeStrength
    u.depthEdgeStrength.value = p.depthEdgeStrength
    u.edgeThreshold.value = p.edgeThreshold
    u.patternScale.value = p.patternScale
    u.outlineWidth.value = p.outlineWidth
    u.grain.value = p.grain
    u.contrast.value = p.contrast
    u.preserveBookColor.value = p.preserveBookColor

    if (this.renderToScreen) {
      renderer.setRenderTarget(null)
    } else {
      renderer.setRenderTarget(writeBuffer)
      if (this.clear) renderer.clear()
    }
    this.fsQuad.render(renderer)
  }

  /** 책 메시만 흰색으로 그린 마스크. 책이 없으면 clear 결과(검정) 그대로 둔다. */
  private renderMask(renderer: THREE.WebGLRenderer) {
    let hasBook = false
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh && object.userData.isBook) hasBook = true
    })
    if (!hasBook) return

    const originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      originals.set(object, object.material)
      object.material = object.userData.isBook ? this.maskWhiteMaterial : this.maskBlackMaterial
    })
    renderer.render(this.scene, this.camera)
    originals.forEach((material, mesh) => (mesh.material = material))
  }

  dispose() {
    this.rgbTarget.depthTexture?.dispose()
    this.rgbTarget.dispose()
    this.normalTarget.dispose()
    this.maskTarget.dispose()
    this.normalMaterial.dispose()
    this.maskWhiteMaterial.dispose()
    this.maskBlackMaterial.dispose()
    this.material.dispose()
    this.fsQuad.dispose()
  }
}

function createMaterial(resolution: THREE.Vector2): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      tNormal: { value: null },
      tDepth: { value: null },
      tMask: { value: null },
      resolution: { value: new THREE.Vector4(resolution.x, resolution.y, 1 / resolution.x, 1 / resolution.y) },
      uStyle: { value: 1 },
      ditherStrength: { value: 0 },
      ditherScale: { value: 4 },
      grayLevels: { value: 2 },
      intensity: { value: 1 },
      normalEdgeStrength: { value: 0 },
      depthEdgeStrength: { value: 0 },
      edgeThreshold: { value: 0.1 },
      patternScale: { value: 6 },
      outlineWidth: { value: 2 },
      grain: { value: 0 },
      contrast: { value: 1 },
      preserveBookColor: { value: false },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tNormal;
      uniform sampler2D tDepth;
      uniform sampler2D tMask;
      uniform vec4 resolution; // (w, h, 1/w, 1/h) - CSS 픽셀
      uniform int uStyle;
      uniform float ditherStrength;
      uniform float ditherScale;
      uniform float grayLevels;
      uniform float intensity;
      uniform float normalEdgeStrength;
      uniform float depthEdgeStrength;
      uniform float edgeThreshold;
      uniform float patternScale;
      uniform float outlineWidth;
      uniform float grain;
      uniform float contrast;
      uniform bool preserveBookColor;
      varying vec2 vUv;

      float toGray(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      vec3 sampleNormal(vec2 offsetPx) { return texture2D(tNormal, vUv + offsetPx * resolution.zw).rgb * 2.0 - 1.0; }
      float sampleDepth(vec2 offsetPx) { return texture2D(tDepth, vUv + offsetPx * resolution.zw).r; }

      // =====================================================================
      // classic: 기존 스타일 그대로
      // =====================================================================

      float bayer4(vec2 coord) {
        int x = int(mod(coord.x / ditherScale, 4.0));
        int y = int(mod(coord.y / ditherScale, 4.0));
        int i = y * 4 + x;
        float m[16] = float[](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
        return m[i] / 16.0;
      }

      float classicDither(float gray, vec2 coord) {
        if (gray <= 0.3) return 0.0; // 어두운 영역: 검정
        if (gray > 0.65) return clamp(gray + (bayer4(coord) - 0.5) * ditherStrength, 0.0, 1.0); // 밝은 영역: 도트
        // 중간 영역: 수평선 (선 두께 고정)
        float scale = ditherScale * 1.5;
        float line = step(0.2 / (scale / ditherScale), fract(coord.y / scale));
        return step((gray - 0.3) / 0.35, line);
      }

      float quantize(float gray) {
        if (grayLevels <= 1.0) return gray;
        float s = 1.0 / (grayLevels - 1.0);
        return floor(gray / s + 0.5) * s;
      }

      vec2 classicEdges() {
        vec3 n0 = sampleNormal(vec2(0.0));
        float d0 = sampleDepth(vec2(0.0));
        float depthSum = 0.0;
        float normalSum = 0.0;
        for (int x = -1; x <= 1; x++) {
          for (int y = -1; y <= 1; y++) {
            if (x == 0 && y == 0) continue;
            vec2 o = vec2(float(x), float(y));
            depthSum += clamp(sampleDepth(o) - d0, 0.0, 1.0);
            normalSum += 1.0 - abs(dot(n0, sampleNormal(o * 0.3)));
          }
        }
        float depthEdge = smoothstep(0.002, 0.006, depthSum) * depthEdgeStrength;
        float normalEdge = smoothstep(0.08, 0.12, normalSum) * normalEdgeStrength;
        return vec2(
          smoothstep(edgeThreshold - 0.05, edgeThreshold + 0.05, depthEdge),
          smoothstep(edgeThreshold - 0.05, edgeThreshold + 0.05, normalEdge)
        );
      }

      vec4 classicStyle(vec4 texel, bool isBook) {
        vec2 e = classicEdges();
        float isEdge = max(e.x, e.y);
        if (isBook) return vec4(isEdge > 0.5 ? vec3(0.0) : texel.rgb, texel.a);

        float gray = toGray(texel.rgb);
        float outGray;
        if (isEdge > 0.5) {
          outGray = mix(mix(gray, 0.0, e.x), 0.0, e.y);
        } else {
          outGray = quantize(classicDither(gray, gl_FragCoord.xy));
        }
        return vec4(mix(texel.rgb, vec3(outGray), intensity), texel.a);
      }

      // =====================================================================
      // brutal: 점 / 선 / 흑백 텍스처
      // =====================================================================

      // 45도 회전 격자의 원형 하프톤 도트. ink(0-1)가 클수록 점이 커진다.
      float halftoneDots(vec2 p, float ink) {
        float s = patternScale;
        vec2 r = mat2(0.7071, -0.7071, 0.7071, 0.7071) * p;
        vec2 cell = fract(r / s) - 0.5;
        float radius = sqrt(ink) * 0.62; // 셀 반지름 대비
        return step(length(cell), radius);
      }

      // 사선 해칭. dir = 1 또는 -1, ink가 클수록 선이 굵어진다 (최소 1px).
      float hatch(vec2 p, float ink, float dir) {
        float period = patternScale;
        float width = max(ink, 1.0 / period);
        return step(1.0 - width, fract((p.x + dir * p.y) / period));
      }

      // 톤(ink = 1 - 밝기)을 단계별 패턴으로: 종이 → 도트 → 사선 → 크로스해칭 → 먹
      float brutalInk(float ink, vec2 p) {
        if (ink < 0.04) return 0.0;
        if (ink < 0.40) return halftoneDots(p, mix(0.04, 0.42, (ink - 0.04) / 0.36));
        if (ink < 0.65) return hatch(p, mix(0.15, 0.4, (ink - 0.40) / 0.25), 1.0);
        if (ink < 0.88) {
          float t = mix(0.15, 0.35, (ink - 0.65) / 0.23);
          return max(hatch(p, t, 1.0), hatch(p, t, -1.0));
        }
        return 1.0;
      }

      // 굵은 외곽선: outlineWidth 반경에서 깊이 불연속 / 노멀 꺾임 감지
      float brutalOutline() {
        vec3 n0 = sampleNormal(vec2(0.0));
        float d0 = sampleDepth(vec2(0.0));
        float depthEdge = 0.0;
        float normalEdge = 0.0;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398;
          vec2 o = vec2(cos(a), sin(a)) * outlineWidth;
          depthEdge = max(depthEdge, sampleDepth(o) - d0);
          normalEdge = max(normalEdge, 1.0 - dot(n0, sampleNormal(o * 0.5)));
        }
        float isDepthEdge = step(0.00025 / max(depthEdgeStrength, 0.001), depthEdge);
        float isNormalEdge = step(0.35, normalEdge);
        return max(isDepthEdge, isNormalEdge);
      }

      vec4 brutalStyle(vec4 texel, bool isBook) {
        if (texel.a < 0.01) return texel; // 배경은 투명 유지
        float outline = brutalOutline();
        if (isBook && preserveBookColor) return vec4(outline > 0.5 ? vec3(0.0) : texel.rgb, texel.a);

        vec2 p = floor(vUv * resolution.xy); // CSS 픽셀 격자에 고정 (도트가 뭉개지지 않게)
        float gray = clamp((toGray(texel.rgb) - 0.5) * contrast + 0.5, 0.0, 1.0);
        // 종이 그레인: 픽셀 단위 노이즈로 톤 경계를 거칠게
        gray += (hash(p) - 0.5) * grain;

        float ink = max(brutalInk(pow(clamp(1.0 - gray, 0.0, 1.0), 0.8), p), outline);
        return vec4(vec3(1.0 - ink), texel.a);
      }

      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        bool isBook = texture2D(tMask, vUv).r > 0.5;
        gl_FragColor = uStyle == 1 ? brutalStyle(texel, isBook) : classicStyle(texel, isBook);
      }
    `,
  })
}
