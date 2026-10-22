import * as THREE from 'three'
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { OVERLAY_LAYER, SCENE_LAYER } from '../layers'

/**
 * 렌더 스타일
 * - print: 목판/동판화 느낌. 흰 종이 위에 면 방향을 따라 흐르는 각인 선, 톤에 따라 굵어지는 선, 먹이 고르지 않은 검은 면
 * - brutal: 점·선·흑백 텍스처 1비트 스타일 (하프톤 도트 → 사선 해칭 → 크로스해칭 → 먹)
 * - riso: 리소그래프 인쇄 느낌. 형광 핑크·블루 두 별색 하프톤이 종이 위에 겹치고(곱하기), 판이 살짝 어긋나며 잉크가 고르지 않게 묻는다
 * - classic: 기존 스타일 (Bayer 도트 + 수평선, 얇은 외곽선, 책은 원본 컬러)
 */
export type RenderStyle = 'classic' | 'brutal' | 'print' | 'riso'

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
  /** true면 brutal/print에서도 책 표지는 컬러 유지 */
  preserveBookColor: boolean
  // print
  lineSpacing: number // 각인 선 간격 (px)
  wobble: number // 선이 흔들리는 정도 (0-1)
  inkTexture: number // 검은 면에 먹이 덜 묻은 흰 반점 정도 (0-1)
  /** 배경을 투명 대신 종이(흰색)로 채운다 */
  paperBackground: boolean
  /** 톤 계산 전 밝기 배율 (다크 모드처럼 조명이 어두울 때 올린다) */
  exposure: number
  // riso
  inkA: [number, number, number] // 첫 번째 별색 (중간톤·면) - 기본 형광 핑크
  inkB: [number, number, number] // 두 번째 별색 (어두운 톤·외곽선) - 기본 블루
  paperColor: [number, number, number]
  misregistration: number // 두 판이 어긋나는 거리 (px)
  halftoneSize: number // 망점 셀 크기 (px)
}

export const DEFAULT_WBMP_PARAMS: WBMPParams = {
  style: 'riso',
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
  lineSpacing: 6,
  wobble: 0.6,
  inkTexture: 0.35,
  paperBackground: true,
  exposure: 1,
  inkA: [1.0, 0.28, 0.69], // Riso Fluorescent Pink (#FF48B0)
  inkB: [0.0, 0.47, 0.75], // Riso Blue (#0078BF)
  paperColor: [0.985, 0.975, 0.955],
  misregistration: 2.5,
  halftoneSize: 5,
}

const STYLE_INDEX: Record<RenderStyle, number> = { classic: 0, brutal: 1, print: 2, riso: 3 }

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
  // 드래그 중인 가구 전용 (OVERLAY_LAYER) 컬러/깊이, 노멀
  private overlayTarget: THREE.WebGLRenderTarget
  private overlayNormalTarget: THREE.WebGLRenderTarget
  private overlayActive = false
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
    this.overlayTarget = createTarget(x, y)
    this.overlayTarget.depthTexture = new THREE.DepthTexture(x, y)
    this.overlayTarget.depthTexture.format = THREE.DepthFormat
    this.overlayTarget.depthTexture.type = THREE.UnsignedShortType
    this.overlayNormalTarget = createTarget(x, y, THREE.RGBFormat)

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
    this.overlayTarget.setSize(w, h)
    this.overlayNormalTarget.setSize(w, h)
    this.material.uniforms.resolution.value.set(w, h, 1 / w, 1 / h)
  }

  updateParams(params: Partial<WBMPParams>) {
    Object.assign(this.params, params)
  }

  /** 드래그 중인 가구(OVERLAY_LAYER)가 있는지. 있을 때만 추가 렌더링을 한다. */
  setOverlayActive(active: boolean) {
    this.overlayActive = active
  }

  getParams(): WBMPParams {
    return { ...this.params }
  }

  /** 컬러+깊이, 노멀을 현재 카메라 레이어로 렌더링 */
  private renderLayer(renderer: THREE.WebGLRenderer, colorTarget: THREE.WebGLRenderTarget, normalTarget: THREE.WebGLRenderTarget) {
    renderer.setRenderTarget(colorTarget)
    renderer.render(this.scene, this.camera)

    const previousOverride = this.scene.overrideMaterial
    this.scene.overrideMaterial = this.normalMaterial
    renderer.setRenderTarget(normalTarget)
    renderer.render(this.scene, this.camera)
    this.scene.overrideMaterial = previousOverride
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
    // 1-2) 씬 레이어: 컬러 + 깊이, 노멀
    this.camera.layers.set(SCENE_LAYER)
    this.renderLayer(renderer, this.rgbTarget, this.normalTarget)

    // 드래그 중인 가구는 따로 렌더링해 위에 합성 (자기 깊이/노멀을 유지)
    if (this.overlayActive) {
      this.camera.layers.set(OVERLAY_LAYER)
      this.renderLayer(renderer, this.overlayTarget, this.overlayNormalTarget)
      this.camera.layers.set(SCENE_LAYER)
    }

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
    u.tOverlay.value = this.overlayTarget.texture
    u.tOverlayNormal.value = this.overlayNormalTarget.texture
    u.tOverlayDepth.value = this.overlayTarget.depthTexture
    u.hasOverlay.value = this.overlayActive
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
    u.lineSpacing.value = p.lineSpacing
    u.wobble.value = p.wobble
    u.inkTexture.value = p.inkTexture
    u.paperBackground.value = p.paperBackground
    u.exposure.value = p.exposure
    u.inkA.value.set(...p.inkA)
    u.inkB.value.set(...p.inkB)
    u.paperColor.value.set(...p.paperColor)
    u.misregistration.value = p.misregistration
    u.halftoneSize.value = p.halftoneSize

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
    this.overlayTarget.depthTexture?.dispose()
    this.overlayTarget.dispose()
    this.overlayNormalTarget.dispose()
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
      tOverlay: { value: null },
      tOverlayNormal: { value: null },
      tOverlayDepth: { value: null },
      hasOverlay: { value: false },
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
      lineSpacing: { value: 5 },
      wobble: { value: 0.6 },
      inkTexture: { value: 0.35 },
      paperBackground: { value: true },
      exposure: { value: 1 },
      inkA: { value: new THREE.Vector3() },
      inkB: { value: new THREE.Vector3() },
      paperColor: { value: new THREE.Vector3(1, 1, 1) },
      misregistration: { value: 2.5 },
      halftoneSize: { value: 5 },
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
      uniform sampler2D tOverlay;       // 드래그 중인 가구 컬러 (알파 = 덮는 영역)
      uniform sampler2D tOverlayNormal;
      uniform sampler2D tOverlayDepth;
      uniform bool hasOverlay;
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
      uniform float lineSpacing;
      uniform float wobble;
      uniform float inkTexture;
      uniform bool paperBackground;
      uniform float exposure;
      uniform vec3 inkA;
      uniform vec3 inkB;
      uniform vec3 paperColor;
      uniform float misregistration;
      uniform float halftoneSize;
      varying vec2 vUv;

      float toGray(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      // 두 레이어 합성: 드래그 중인 가구가 덮는 픽셀은 그 가구의 컬러/깊이/노멀을 쓴다
      bool inOverlay(vec2 uv) { return hasOverlay && texture2D(tOverlay, uv).a > 0.01; }
      vec4 sampleColorAt(vec2 uv) { return inOverlay(uv) ? texture2D(tOverlay, uv) : texture2D(tDiffuse, uv); }
      vec3 sampleNormal(vec2 offsetPx) {
        vec2 uv = vUv + offsetPx * resolution.zw;
        return (inOverlay(uv) ? texture2D(tOverlayNormal, uv).rgb : texture2D(tNormal, uv).rgb) * 2.0 - 1.0;
      }
      float sampleDepth(vec2 offsetPx) {
        vec2 uv = vUv + offsetPx * resolution.zw;
        return inOverlay(uv) ? texture2D(tOverlayDepth, uv).r : texture2D(tDepth, uv).r;
      }
      // 두 레이어의 경계선은 드래그 중인 가구 쪽에만 한 줄 그린다 (평소 실루엣과 같은 굵기)
      float overlayBoundary(vec2 offsetPx) {
        if (!hasOverlay) return 0.0;
        return inOverlay(vUv) && !inOverlay(vUv + offsetPx * resolution.zw) ? 1.0 : 0.0;
      }
      // 장면 픽셀에서 드래그 중인 가구 쪽 이웃은 비교하지 않는다 (경계선이 바깥으로 두 겹 생기지 않게)
      bool skipNeighbor(vec2 offsetPx) {
        return hasOverlay && !inOverlay(vUv) && inOverlay(vUv + offsetPx * resolution.zw);
      }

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
            if (skipNeighbor(o)) continue;
            depthSum += clamp(sampleDepth(o) - d0, 0.0, 1.0) + overlayBoundary(o);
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
          if (skipNeighbor(o)) continue;
          depthEdge = max(depthEdge, max(sampleDepth(o) - d0, overlayBoundary(o)));
          // 노멀 선은 한쪽에만: 절반 방향만 보고, 이웃이 더 앞에 있으면(= 내가 뒤쪽 면) 건너뛴다
          if (i < 4) {
            vec2 on = o * 0.5;
            if (sampleDepth(on) >= d0 - 0.00004) normalEdge = max(normalEdge, 1.0 - dot(n0, sampleNormal(on)));
          }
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


      // =====================================================================
      // print: 목판 / 동판화
      // =====================================================================

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }

      // 면의 방향(뷰 공간 노멀)에 따라 각인 방향을 고른다. 같은 면은 같은 결을 갖는다.
      vec2 strokeDirection(vec3 n) {
        float a = atan(n.y, n.x);
        a = floor(a / 0.7854 + 0.5) * 0.7854; // 45도 단위로 스냅
        a += 1.5708 + 0.35;                    // 노멀에 수직 + 살짝 기울임
        return vec2(cos(a), sin(a));
      }

      // 칼로 판 선: 중심선에서의 거리로 굵기를 정한다. width(0-1)가 클수록 굵음.
      float engravedLine(vec2 p, vec2 dir, float width, float spacing) {
        float wave = (valueNoise(p * 0.035) - 0.5) * wobble * spacing * 1.6
                   + (valueNoise(p * 0.18) - 0.5) * wobble * 0.8;
        float v = (dot(p, vec2(-dir.y, dir.x)) + wave) / spacing;
        float d = abs(fract(v) - 0.5) * 2.0; // 0 = 선 중심, 1 = 선 사이
        // 선 굵기 자체도 조금씩 떨리게 (칼자국)
        float jitter = (valueNoise(p * 0.12 + 17.0) - 0.5) * 0.12;
        return step(d, width + jitter);
      }

      float printInk(float tone, vec2 p, vec3 n) {
        vec2 dir = strokeDirection(n);
        if (tone < 0.05) return 0.0;                        // 종이 (하이라이트)
        if (tone < 0.62) {                                  // 선 굵기로 톤 표현
          float w = smoothstep(0.05, 0.62, tone);
          float ink = engravedLine(p, dir, mix(0.22, 0.72, w), lineSpacing);
          // 어두운 쪽은 교차선 추가
          if (tone > 0.4) ink = max(ink, engravedLine(p, vec2(dir.y, -dir.x), mix(0.15, 0.4, (tone - 0.4) / 0.22), lineSpacing * 1.2));
          return ink;
        }
        // 검은 면: 흰 각인 선을 가늘게 남기고, 먹이 덜 묻은 반점
        float carve = engravedLine(p, dir, mix(0.2, 0.0, smoothstep(0.62, 0.9, tone)), lineSpacing * 1.5);
        float speck = step(1.0 - inkTexture * 0.25, valueNoise(p * 0.9 + 3.0)) * step(0.6, hash(p));
        return 1.0 - max(carve, speck);
      }

      // 굵기가 들쭉날쭉한 외곽선 (판을 깎은 자국)
      float printOutline(vec2 p) {
        float w = outlineWidth * mix(0.7, 1.5, valueNoise(p * 0.08));
        vec3 n0 = sampleNormal(vec2(0.0));
        float d0 = sampleDepth(vec2(0.0));
        float depthEdge = 0.0;
        float normalEdge = 0.0;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398;
          vec2 o = vec2(cos(a), sin(a)) * w;
          if (skipNeighbor(o)) continue;
          depthEdge = max(depthEdge, max(sampleDepth(o) - d0, overlayBoundary(o)));
          // 노멀 선은 한쪽에만: 절반 방향만 보고, 이웃이 더 앞에 있으면(= 내가 뒤쪽 면) 건너뛴다
          if (i < 4) {
            vec2 on = o * 0.5;
            if (sampleDepth(on) >= d0 - 0.00004) normalEdge = max(normalEdge, 1.0 - dot(n0, sampleNormal(on)));
          }
        }
        return max(step(0.00025 / max(depthEdgeStrength, 0.001), depthEdge), step(0.35, normalEdge));
      }

      vec4 printStyle(vec4 texel, bool isBook) {
        vec2 p = floor(vUv * resolution.xy);
        vec4 paper = paperBackground ? vec4(1.0) : vec4(1.0, 1.0, 1.0, 0.0);
        if (texel.a < 0.01) return paper; // 배경: 흰 종이

        float outline = printOutline(p);
        if (isBook && preserveBookColor) return vec4(outline > 0.5 ? vec3(0.0) : texel.rgb, 1.0);

        vec3 n = normalize(sampleNormal(vec2(0.0)));
        // 판화는 대비를 더 세게, 중간톤을 어둡게 (먹 덩어리가 생기도록)
        float gray = clamp((min(toGray(texel.rgb) * exposure, 1.0) - 0.55) * contrast * 1.5 + 0.5, 0.0, 1.0);
        float tone = pow(1.0 - gray, 0.7);
        float ink = max(printInk(tone, p, n), outline);
        return vec4(vec3(1.0 - ink), 1.0);
      }

      // =====================================================================
      // riso: 리소그래프 (두 별색 하프톤 겹침)
      // =====================================================================

      // 각도 angle로 돌린 격자의 원형 망점. 잉크 양(0-1)이 클수록 점이 커지다 서로 붙는다.
      float risoDot(vec2 p, float ink, float angle) {
        if (ink < 0.02) return 0.0; // 잉크가 없는 곳에 거칠기 때문에 점이 찍히지 않도록
        float c = cos(angle), s = sin(angle);
        vec2 r = mat2(c, -s, s, c) * p / halftoneSize;
        vec2 cell = fract(r) - 0.5;
        // 망점 가장자리를 그레인으로 거칠게
        float rough = (hash(floor(p)) - 0.5) * 0.12;
        return step(length(cell) + rough, sqrt(clamp(ink, 0.0, 1.0)) * 0.72);
      }

      // 드럼 잉크 농도 얼룩: 넓게 번진 진하고 옅은 부분 + 잉크가 빠진 작은 반점
      float inkCoverage(vec2 p, float seed) {
        float blotch = mix(0.78, 1.0, valueNoise(p * 0.012 + seed));
        float dropout = step(0.93, valueNoise(p * 0.6 + seed * 7.0)) * step(0.5, hash(p + seed));
        return blotch * (1.0 - dropout);
      }

      // 화면 위치 uv에서 두 판에 들어갈 잉크 양 (A: 면/중간톤, B: 어두운 톤)
      vec2 risoSeparation(vec2 uv) {
        vec4 t = sampleColorAt(uv);
        if (t.a < 0.01) return vec2(0.0);
        vec3 c = t.rgb;
        float lum = clamp((toGray(c) - 0.55) * contrast * 1.4 + 0.55, 0.0, 1.0);
        float dark = 1.0 - lum;
        float warm = clamp(c.r - c.b, 0.0, 1.0);
        float cool = clamp(c.b - c.r, 0.0, 1.0);
        float a = clamp(dark * 0.85 + 0.08 + warm * 0.6 - cool * 0.3, 0.0, 1.0); // 핑크: 거의 모든 면에 옅게
        float b = clamp(smoothstep(0.35, 0.95, dark) + cool * 0.5, 0.0, 1.0);      // 블루: 그늘과 차가운 색
        return vec2(a, b);
      }

      vec4 risoStyle(vec4 texel, bool isBook) {
        vec2 p = floor(vUv * resolution.xy);
        float outline = printOutline(p);
        if (isBook && preserveBookColor && texel.a > 0.01) return vec4(outline > 0.5 ? inkB : texel.rgb, 1.0);

        // 판 어긋남: 핑크 판을 살짝 밀어서 찍는다
        vec2 shift = vec2(misregistration, -misregistration * 0.6) * resolution.zw;
        float a = risoSeparation(vUv + shift).x;
        float b = risoSeparation(vUv).y;

        float coverA = risoDot(p + vec2(misregistration, -misregistration * 0.6), a, 0.2618) * inkCoverage(p, 1.0); // 15도
        float coverB = max(risoDot(p, b, 1.309), outline) * inkCoverage(p, 5.0);                                     // 75도

        // 종이 위에 잉크를 곱하기로 겹침 (겹친 곳은 진한 보라)
        vec3 color = paperColor;
        color *= mix(vec3(1.0), inkA, coverA);
        color *= mix(vec3(1.0), inkB, coverB);
        // 종이 결
        color *= 1.0 - (hash(p * 0.5 + 11.0) - 0.5) * 0.04;
        return vec4(color, paperBackground ? 1.0 : max(texel.a, max(coverA, coverB)));
      }

      void main() {
        vec4 texel = sampleColorAt(vUv);
        bool isBook = texture2D(tMask, vUv).r > 0.5;
        if (uStyle == 3) gl_FragColor = risoStyle(texel, isBook);
        else if (uStyle == 2) gl_FragColor = printStyle(texel, isBook);
        else if (uStyle == 1) gl_FragColor = brutalStyle(texel, isBook);
        else gl_FragColor = classicStyle(texel, isBook);
      }
    `,
  })
}
