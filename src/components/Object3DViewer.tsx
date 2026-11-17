import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Layers,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
} from 'lucide-react';
import type { PatternPiece, Piece3DMaterialFinish, UniversalPatternBundle } from '../types/pattern';

interface Object3DViewerProps {
  pattern: UniversalPatternBundle;
  selectedPieceKey: string | null;
  onSelectPiece: (pieceKey: string | null) => void;
  focusTriggerNonce?: number;
}

interface PieceInstanceEntry {
  mesh: THREE.Mesh;
  seamLine?: THREE.Line;
  basePos: THREE.Vector3;
  explodeVec: THREE.Vector3;
  baseScale: THREE.Vector3;
  pieceKey: string;
}

// Module-level scratch vectors to avoid per-frame allocations
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _box = new THREE.Box3();
const _sphere = new THREE.Sphere();

function detectSoftwareWebGL(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer);
  } catch {
    return false;
  }
}

function createTextileTexture(
  baseHex: string,
  finish: Piece3DMaterialFinish | undefined,
  maxAnisotropy: number
): { texture: THREE.CanvasTexture; roughness: number; metalness: number; sheen: number } {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex || '#B8849C';
  ctx.fillRect(0, 0, 256, 256);

  const imgData = ctx.getImageData(0, 0, 256, 256);
  const data = imgData.data;

  const isTwill = finish === 'denim-twill';
  const isPlush = finish === 'minky-plush';
  const isSatin = finish === 'satin-silk';
  const isKnit = finish === 'rib-knit';
  const grainAmp = isSatin ? 4 : isPlush ? 16 : 9;

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const idx = (y * 256 + x) * 4;
      let delta = 0;
      if (isTwill) {
        delta = (((x + y) % 6 < 3 ? 1 : -1) * grainAmp);
      } else if (isKnit) {
        delta = (Math.sin(x * 0.45) * grainAmp * 0.85);
      } else if (isPlush) {
        delta = (Math.sin(x * 0.31) * Math.cos(y * 0.29) * grainAmp + (Math.random() - 0.5) * 10);
      } else {
        delta = (((x % 4 === 0) !== (y % 4 === 0) ? 1 : -1) * grainAmp * 0.65);
      }
      data[idx] = Math.max(0, Math.min(255, data[idx] + delta));
      data[idx + 1] = Math.max(0, Math.min(255, data[idx + 1] + delta));
      data[idx + 2] = Math.max(0, Math.min(255, data[idx + 2] + delta));
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));

  let roughness = 0.78;
  let metalness = 0.02;
  let sheen = 0.35;

  if (finish === 'satin-silk') {
    roughness = 0.32;
    sheen = 0.85;
  } else if (finish === 'minky-plush') {
    roughness = 0.88;
    sheen = 0.65;
  } else if (finish === 'leather-trim') {
    roughness = 0.44;
    metalness = 0.06;
    sheen = 0.25;
  } else if (finish === 'felt-matte') {
    roughness = 0.94;
    sheen = 0.15;
  } else if (finish === 'denim-twill' || finish === 'canvas-waxed') {
    roughness = 0.82;
    sheen = 0.2;
  }

  return { texture, roughness, metalness, sheen };
}

function createPedestalShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
  grad.addColorStop(0, 'rgba(62, 34, 52, 0.28)');
  grad.addColorStop(0.55, 'rgba(110, 74, 94, 0.12)');
  grad.addColorStop(1, 'rgba(253, 251, 252, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Converts a 2D pattern piece outline (verticesMm) into a sculpted 3D mesh geometry
 * with cloth thickness, stuffed puffing (for plush/cushions/limbs), and cylindrical/spherical curvature.
 */
function buildSculptedPieceGeometry(piece: PatternPiece, globalScaleFactor: number): {
  geometry: THREE.BufferGeometry;
  seamLineGeometry: THREE.BufferGeometry;
} {
  const spec3D = piece.assembly3D;
  const pts = piece.verticesMm && piece.verticesMm.length >= 3
    ? piece.verticesMm
    : [
        { x: 0, y: 0 },
        { x: piece.widthMm, y: 0 },
        { x: piece.widthMm, y: piece.heightMm },
        { x: 0, y: piece.heightMm },
      ];

  const cx = piece.widthMm / 2;
  const cy = piece.heightMm / 2;
  const halfW = Math.max(10, piece.widthMm / 2) * globalScaleFactor;
  const halfH = Math.max(10, piece.heightMm / 2) * globalScaleFactor;

  const shape = new THREE.Shape();
  const seamPts: THREE.Vector3[] = [];

  pts.forEach((pt, i) => {
    // Flip Y so top of pattern is +Y in 3D
    const sx = (pt.x - cx) * globalScaleFactor;
    const sy = -(pt.y - cy) * globalScaleFactor;
    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
    seamPts.push(new THREE.Vector3(sx, sy, 0));
  });
  shape.closePath();
  if (seamPts.length > 0) seamPts.push(seamPts[0].clone());

  const thicknessMm = spec3D?.thicknessMm ?? 4;
  const depthWorld = Math.max(0.008, Math.min(0.24, thicknessMm * 0.0022));
  const isStuffed =
    thicknessMm >= 14 ||
    spec3D?.formType === 'stuffed-cushion' ||
    spec3D?.formType === 'tapered-limb' ||
    spec3D?.formType === 'dome-gore';

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: depthWorld,
    bevelEnabled: isStuffed,
    bevelThickness: isStuffed ? depthWorld * 0.55 : 0.002,
    bevelSize: isStuffed ? Math.min(halfW, halfH) * 0.14 : 0.002,
    bevelSegments: isStuffed ? 3 : 1,
    curveSegments: 14,
  });

  // Center depth around z = 0
  geometry.translate(0, 0, -depthWorld / 2);

  const bendRad = THREE.MathUtils.degToRad(spec3D?.bendAngleDeg ?? 35);
  const posAttr = geometry.attributes.position;
  const formType = spec3D?.formType ?? 'curved-panel';

  const deformPoint = (x: number, y: number, z: number): [number, number, number] => {
    const nx = halfW > 0.001 ? Math.max(-1, Math.min(1, x / halfW)) : 0;
    const ny = halfH > 0.001 ? Math.max(-1, Math.min(1, y / halfH)) : 0;

    // Stuffed organic puffing from center toward edges
    let outZ = z;
    if (isStuffed) {
      const radial = Math.min(1, Math.hypot(nx, ny));
      const domePuff = Math.cos(radial * Math.PI * 0.5) * depthWorld * 0.85;
      outZ += Math.sign(z || 1) * domePuff;
    }

    // Apply form-specific curvature
    if (formType === 'dome-gore') {
      // Curve both horizontally & vertically into a spherical segment
      const theta = nx * (bendRad * 0.5);
      const phi = ny * (Math.abs(bendRad) * 0.42);
      const rX = Math.abs(bendRad) > 0.1 ? halfW / Math.max(0.25, Math.abs(bendRad * 0.5)) : 1.0;
      const curX = Math.sin(theta) * (rX + outZ);
      const curZ = (Math.cos(theta) - 1) * rX + Math.cos(phi) * 0.04 + outZ;
      const curY = y + (Math.cos(ny * 1.1) - 0.5) * 0.02;
      return [curX, curY, curZ];
    }

    if (formType === 'pleated-skirt-panel') {
      const theta = nx * (bendRad * 0.5);
      const r = Math.abs(bendRad) > 0.08 ? halfW / Math.abs(bendRad * 0.5) : 1.0;
      const flare = (1 - ny) * 0.09;
      const pleatRipple = Math.sin(nx * Math.PI * 5) * 0.014 * (1 - ny * 0.5);
      const curX = Math.sin(theta) * (r + flare + outZ + pleatRipple);
      const curZ = (Math.cos(theta) - 1) * r + outZ + flare * 0.6 + pleatRipple;
      return [curX, y, curZ];
    }

    if (formType === 'tapered-limb') {
      // Slightly curl limb gracefully along its Y length while curving cross-section around X
      const lengthCurl = (1 - ny) * 0.35;
      const crossR = halfW / Math.max(0.4, Math.abs(bendRad * 0.5));
      const theta = nx * (bendRad * 0.48);
      const curX = Math.sin(theta) * (crossR + outZ);
      const curZ = (Math.cos(theta) - 1) * crossR + outZ + Math.sin(lengthCurl) * 0.16;
      return [curX, y, curZ];
    }

    if (Math.abs(bendRad) > 0.05) {
      // Standard cylindrical wrap (tubes, curved front/back panels, straps, gussets)
      const halfArc = bendRad * 0.5;
      const r = halfW / Math.max(0.2, Math.abs(halfArc));
      const theta = nx * halfArc;
      const curX = Math.sin(theta) * (r + outZ);
      const curZ = Math.sign(bendRad) * (Math.cos(theta) - 1) * r + outZ;
      return [curX, y, curZ];
    }

    return [x, y, outZ];
  };

  for (let i = 0; i < posAttr.count; i++) {
    const [dx, dy, dz] = deformPoint(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    posAttr.setXYZ(i, dx, dy, dz);
  }
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();

  // Build matching deformed seam overlay loop lifted 2mm above outer face
  const deformedSeam = seamPts.map((p) => {
    const [dx, dy, dz] = deformPoint(p.x, p.y, depthWorld * 0.55 + 0.003);
    return new THREE.Vector3(dx, dy, dz);
  });
  const seamLineGeometry = new THREE.BufferGeometry().setFromPoints(deformedSeam);

  return { geometry, seamLineGeometry };
}

export const Object3DViewer: React.FC<Object3DViewerProps> = ({
  pattern,
  selectedPieceKey,
  onSelectPiece,
  focusTriggerNonce = 0,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [showSeamLines, setShowSeamLines] = useState(true);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [hoveredPieceName, setHoveredPieceName] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Refs synced to animation loop
  const explodeRef = useRef(0);
  const autoRotateRef = useRef(false);
  const showSeamRef = useRef(true);
  const selectedKeyRef = useRef<string | null>(selectedPieceKey);
  const onSelectRef = useRef(onSelectPiece);
  const requestRenderRef = useRef<() => void>(() => {});
  const focusTriggerRef = useRef<() => void>(() => {});
  const resetViewRef = useRef<() => void>(() => {});

  useEffect(() => {
    explodeRef.current = explodeFactor;
    requestRenderRef.current();
  }, [explodeFactor]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    requestRenderRef.current();
  }, [autoRotate]);

  useEffect(() => {
    showSeamRef.current = showSeamLines;
    requestRenderRef.current();
  }, [showSeamLines]);

  useEffect(() => {
    onSelectRef.current = onSelectPiece;
  }, [onSelectPiece]);

  useEffect(() => {
    selectedKeyRef.current = selectedPieceKey;
    focusTriggerRef.current();
    requestRenderRef.current();
  }, [selectedPieceKey, focusTriggerNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl =
        probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
      if (!probeGl) {
        setWebglError('Interactive 3D view is unavailable in this browser context.');
        return;
      }
      const software = detectSoftwareWebGL(probeGl);
      probeGl.getExtension('WEBGL_lose_context')?.loseContext();

      renderer = new THREE.WebGLRenderer({
        antialias: !software,
        alpha: false,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, software ? 1 : 2));
      renderer.setSize(container.clientWidth || 640, container.clientHeight || 480);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.shadowMap.enabled = !software;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#FAF6F8');
      scene.fog = new THREE.Fog('#FAF6F8', 6, 16);

      // Procedural PMREM studio environment so silk, plush, twill, and mauve trim catch soft reflections
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.72;
      roomEnv.dispose();
      pmrem.dispose();

      // 3-point warm key + cool fill + mauve rim light rig
      const hemi = new THREE.HemisphereLight('#FFF9FC', '#CBB8C3', 0.78);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight('#FFF5F0', 1.45);
      keyLight.position.set(2.8, 4.2, 3.4);
      if (!software) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.bias = -0.0004;
      }
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight('#DFB5CB', 0.95);
      rimLight.position.set(-2.6, 2.2, -2.8);
      scene.add(rimLight);

      // Atelier Pedestal Disc + Contact Shadow
      const pedestalGroup = new THREE.Group();
      const shadowTex = createPedestalShadowTexture();
      const shadowPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(2.1, 2.1),
        new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
      );
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = 0.003;
      pedestalGroup.add(shadowPlane);

      const discGeo = new THREE.CylinderGeometry(1.12, 1.16, 0.035, 64);
      const discMat = new THREE.MeshStandardMaterial({
        color: '#F5ECF1',
        roughness: 0.75,
        metalness: 0.04,
      });
      const discMesh = new THREE.Mesh(discGeo, discMat);
      discMesh.position.y = -0.0175;
      discMesh.receiveShadow = !software;
      pedestalGroup.add(discMesh);

      const ringGeo = new THREE.RingGeometry(1.06, 1.075, 64);
      const ringMat = new THREE.MeshBasicMaterial({ color: '#D8BECB', side: THREE.DoubleSide });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.002;
      pedestalGroup.add(ringMesh);
      scene.add(pedestalGroup);

      // Compute uniform scale so largest pattern piece sits nicely in the ~1.4m showcase space
      const maxPieceDimMm = Math.max(
        180,
        ...pattern.pieces.map((p) => Math.max(p.widthMm || 120, p.heightMm || 120))
      );
      const globalScaleFactor = 0.78 / maxPieceDimMm;

      const modelGroup = new THREE.Group();
      const pieceInstances: PieceInstanceEntry[] = [];
      const interactiveMeshes: THREE.Mesh[] = [];
      const disposableGeos: THREE.BufferGeometry[] = [discGeo, ringGeo, shadowPlane.geometry];
      const disposableMats: THREE.Material[] = [discMat, ringMat, shadowPlane.material as THREE.Material];
      const disposableTextures: THREE.Texture[] = [envRT.texture, shadowTex];

      const maxAniso = renderer.capabilities.getMaxAnisotropy();

      pattern.pieces.forEach((piece) => {
        const spec3D = piece.assembly3D;
        const { geometry, seamLineGeometry } = buildSculptedPieceGeometry(piece, globalScaleFactor);
        disposableGeos.push(geometry, seamLineGeometry);

        const texInfo = createTextileTexture(
          spec3D?.colorHex || '#B8849C',
          spec3D?.materialFinish,
          maxAniso
        );
        disposableTextures.push(texInfo.texture);

        const mat = new THREE.MeshPhysicalMaterial({
          map: texInfo.texture,
          roughness: texInfo.roughness,
          metalness: texInfo.metalness,
          sheen: texInfo.sheen,
          sheenColor: new THREE.Color('#F3DDE8'),
          emissive: new THREE.Color('#000000'),
          emissiveIntensity: 0,
          side: THREE.DoubleSide,
        });
        disposableMats.push(mat);

        const seamMat = new THREE.LineBasicMaterial({
          color: '#5B2B42',
          transparent: true,
          opacity: 0.55,
        });
        disposableMats.push(seamMat);

        const radCount = Math.max(1, spec3D?.radialInstances || 1);
        const radRadius = spec3D?.radialRadius || 0;
        const radTilt = THREE.MathUtils.degToRad(spec3D?.radialTiltDeg || 0);
        const mirrorDup = Boolean(spec3D?.mirrorDuplicate && radCount === 1);

        const spawnVariant = (
          posOffset: THREE.Vector3,
          rotEuler: THREE.Euler,
          explodeVec: THREE.Vector3
        ) => {
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.castShadow = !software;
          mesh.receiveShadow = !software;
          mesh.position.copy(posOffset);
          mesh.rotation.copy(rotEuler);
          const sc = spec3D?.scale || { x: 1, y: 1, z: 1 };
          mesh.scale.set(sc.x, sc.y, sc.z);
          mesh.userData = {
            pieceKey: piece.pieceKey,
            pieceName: piece.name,
            baseColorHex: spec3D?.colorHex || '#B8849C',
          };

          const seamLine = new THREE.Line(seamLineGeometry, seamMat);
          seamLine.visible = showSeamRef.current;
          mesh.add(seamLine);

          modelGroup.add(mesh);
          interactiveMeshes.push(mesh);
          pieceInstances.push({
            mesh,
            seamLine,
            basePos: posOffset.clone(),
            explodeVec: explodeVec.clone(),
            baseScale: mesh.scale.clone(),
            pieceKey: piece.pieceKey,
          });
        };

        const basePos = new THREE.Vector3(
          spec3D?.position.x ?? 0,
          spec3D?.position.y ?? 0.72,
          spec3D?.position.z ?? 0
        );
        const baseRot = new THREE.Euler(
          THREE.MathUtils.degToRad(spec3D?.rotationDeg.x ?? 0),
          THREE.MathUtils.degToRad(spec3D?.rotationDeg.y ?? 0),
          THREE.MathUtils.degToRad(spec3D?.rotationDeg.z ?? 0)
        );
        const baseExplode = new THREE.Vector3(
          spec3D?.explodeOffset?.x ?? 0,
          spec3D?.explodeOffset?.y ?? 0.15,
          spec3D?.explodeOffset?.z ?? 0.35
        );

        if (radCount > 1) {
          for (let r = 0; r < radCount; r++) {
            const angle = (r / radCount) * Math.PI * 2;
            const pos = new THREE.Vector3(
              basePos.x + Math.sin(angle) * radRadius,
              basePos.y,
              basePos.z + Math.cos(angle) * radRadius
            );
            const rot = new THREE.Euler(
              radTilt || baseRot.x,
              angle,
              baseRot.z
            );
            const exp = new THREE.Vector3(
              Math.sin(angle) * 0.42 + baseExplode.x * 0.3,
              baseExplode.y,
              Math.cos(angle) * 0.42 + baseExplode.z * 0.3
            );
            spawnVariant(pos, rot, exp);
          }
        } else {
          spawnVariant(basePos, baseRot, baseExplode);
          if (mirrorDup) {
            const mPos = new THREE.Vector3(-basePos.x || -0.22, basePos.y, basePos.z);
            const mRot = new THREE.Euler(baseRot.x, -baseRot.y, -baseRot.z);
            const mExp = new THREE.Vector3(-baseExplode.x || -0.45, baseExplode.y, baseExplode.z);
            spawnVariant(mPos, mRot, mExp);
          }
        }
      });

      // Ground full assembly neatly onto y = 0.03 pedestal top and normalize total height
      scene.add(modelGroup);
      modelGroup.updateMatrixWorld(true);
      _box.setFromObject(modelGroup);
      if (!_box.isEmpty()) {
        const size = _box.getSize(_vecA);
        const maxDim = Math.max(0.25, size.x, size.y, size.z);
        const fitScale = 1.15 / maxDim;
        modelGroup.scale.setScalar(fitScale);
        modelGroup.updateMatrixWorld(true);
        _box.setFromObject(modelGroup);
        const center = _box.getCenter(_vecB);
        modelGroup.position.x -= center.x;
        modelGroup.position.z -= center.z;
        modelGroup.position.y -= _box.min.y - 0.04;
      }

      // Compute full object ideal camera home target
      modelGroup.updateMatrixWorld(true);
      _box.setFromObject(modelGroup);
      const modelCenter = _box.isEmpty() ? new THREE.Vector3(0, 0.55, 0) : _box.getCenter(new THREE.Vector3());
      const modelSphere = _box.isEmpty() ? new THREE.Sphere(modelCenter, 0.7) : _box.getBoundingSphere(new THREE.Sphere());
      const defaultCamDist = Math.max(1.55, modelSphere.radius * 2.5);
      const defaultCamPos = new THREE.Vector3(
        modelCenter.x + defaultCamDist * 0.55,
        modelCenter.y + defaultCamDist * 0.36,
        modelCenter.z + defaultCamDist * 0.85
      );

      const camera = new THREE.PerspectiveCamera(
        38,
        (container.clientWidth || 640) / Math.max(1, container.clientHeight || 480),
        0.05,
        30
      );
      camera.position.copy(defaultCamPos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(modelCenter);
      controls.enableDamping = !software;
      controls.dampingFactor = 0.08;
      controls.minDistance = 0.65;
      controls.maxDistance = 5.5;
      controls.maxPolarAngle = Math.PI * 0.52;
      controls.update();

      // Smooth camera glide goals (cancelled immediately on user drag)
      let isFocusing = false;
      const desiredTarget = controls.target.clone();
      const desiredCamPos = camera.position.clone();

      controls.addEventListener('start', () => {
        isFocusing = false;
      });
      controls.addEventListener('change', () => {
        scheduleRender();
      });

      const computeSelectionFocus = () => {
        const key = selectedKeyRef.current;
        if (!key) {
          return;
        }
        const matches = pieceInstances.filter((entry) => entry.pieceKey === key);
        if (matches.length === 0) return;

        // Focus the primary mesh for this pattern piece and compute outward viewing vector
        const primaryMesh = matches[0].mesh;
        primaryMesh.updateMatrixWorld(true);
        _box.setFromObject(primaryMesh);
        _box.getCenter(_vecA); // piece world center

        desiredTarget.copy(_vecA);
        // Aim camera from outside the object looking straight toward the selected piece
        _vecB.copy(_vecA).sub(modelCenter);
        _vecB.y = Math.max(0.15, _vecB.y + 0.18);
        if (_vecB.lengthSq() < 0.01) {
          _vecB.set(0.35, 0.28, 0.85);
        }
        _vecB.normalize();

        _box.getBoundingSphere(_sphere);
        const focusDist = Math.max(1.05, Math.min(2.2, _sphere.radius * 3.4));
        desiredCamPos.copy(_vecA).addScaledVector(_vecB, focusDist);
        desiredCamPos.y = Math.max(0.28, desiredCamPos.y);
        isFocusing = true;
      };

      focusTriggerRef.current = computeSelectionFocus;
      resetViewRef.current = () => {
        desiredTarget.copy(modelCenter);
        desiredCamPos.copy(defaultCamPos);
        isFocusing = true;
        scheduleRender();
      };

      // Update piece highlight visuals & exploded offset
      const syncPieceStates = () => {
        const activeKey = selectedKeyRef.current;
        const expVal = explodeRef.current;
        const showSeams = showSeamRef.current;

        const updatedMats = new Set<THREE.Material>();

        for (const inst of pieceInstances) {
          const isSelected = activeKey !== null && inst.pieceKey === activeKey;
          const isDimmed = activeKey !== null && !isSelected;

          // Position with smooth explosion offset
          _vecC.copy(inst.basePos).addScaledVector(inst.explodeVec, expVal);
          if (isSelected) {
            _vecC.addScaledVector(inst.explodeVec, 0.14);
          }
          inst.mesh.position.copy(_vecC);

          const scaleMult = isSelected ? 1.045 : 1.0;
          inst.mesh.scale.set(
            inst.baseScale.x * scaleMult,
            inst.baseScale.y * scaleMult,
            inst.baseScale.z * scaleMult
          );

          if (inst.seamLine) {
            inst.seamLine.visible = showSeams;
          }

          const mat = inst.mesh.material as THREE.MeshPhysicalMaterial;
          if (!updatedMats.has(mat)) {
            updatedMats.add(mat);
            if (isSelected) {
              mat.emissive.set('#9D5C7A');
              mat.emissiveIntensity = 0.42;
              mat.opacity = 1;
              mat.transparent = false;
            } else if (isDimmed) {
              mat.emissive.set('#000000');
              mat.emissiveIntensity = 0;
              mat.opacity = 0.56;
              mat.transparent = true;
            } else {
              mat.emissive.set('#000000');
              mat.emissiveIntensity = 0;
              mat.opacity = 1;
              mat.transparent = false;
            }
          }
        }
      };

      // Pointer click (raycast with drag guard) + hover
      const raycaster = new THREE.Raycaster();
      const ndc = new THREE.Vector2();
      let downX = 0;
      let downY = 0;

      const updatePointerNdc = (e: PointerEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      };

      const onPointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };

      let lastHoverCheckTs = 0;
      const onPointerMove = (e: PointerEvent) => {
        const now = performance.now();
        if (now - lastHoverCheckTs < 50) return;
        lastHoverCheckTs = now;
        updatePointerNdc(e);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(interactiveMeshes, false);
        if (hits.length > 0) {
          renderer.domElement.style.cursor = 'pointer';
          setHoveredPieceName(String(hits[0].object.userData.pieceName || ''));
        } else {
          renderer.domElement.style.cursor = 'grab';
          setHoveredPieceName(null);
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (dist > 6) return;
        updatePointerNdc(e);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(interactiveMeshes, false);
        if (hits.length > 0) {
          const hitKey = String(hits[0].object.userData.pieceKey || '');
          if (hitKey) {
            onSelectRef.current(hitKey);
          }
        } else {
          onSelectRef.current(null);
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      if (!software) {
        renderer.compile(scene, camera);
      }

      let resizeRaf = 0;
      const ro = new ResizeObserver(() => {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
          if (!container) return;
          const w = Math.max(100, container.clientWidth);
          const h = Math.max(100, container.clientHeight);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          scheduleRender();
        });
      });
      ro.observe(container);

      // Coalesced on-demand animation loop + software-WebGL afterDraw gating
      let rafId = 0;
      let pollTimeoutId = 0;
      let disposed = false;
      let renderBusy = false;
      let renderDirty = false;
      let prevTs = performance.now();

      const afterDraw = (done: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.fenceSync !== 'function') {
          pollTimeoutId = window.setTimeout(done, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            pollTimeoutId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            pollTimeoutId = window.setTimeout(done, 80);
          }
        };
        pollTimeoutId = window.setTimeout(poll, 5);
      };

      const drawFrame = (now: number) => {
        rafId = 0;
        if (disposed) return;

        const dt = Math.min(0.1, (now - prevTs) / 1000);
        prevTs = now;

        syncPieceStates();

        let keepAnimating = false;

        if (isFocusing) {
          controls.target.x = THREE.MathUtils.damp(controls.target.x, desiredTarget.x, 7, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, desiredTarget.y, 7, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, desiredTarget.z, 7, dt);
          camera.position.x = THREE.MathUtils.damp(camera.position.x, desiredCamPos.x, 6, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, desiredCamPos.y, 6, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, desiredCamPos.z, 6, dt);
          if (
            controls.target.distanceTo(desiredTarget) < 0.006 &&
            camera.position.distanceTo(desiredCamPos) < 0.008
          ) {
            isFocusing = false;
          } else {
            keepAnimating = true;
          }
        } else if (autoRotateRef.current) {
          modelGroup.rotation.y += dt * 0.55;
          keepAnimating = true;
        }

        const controlsMoving = controls.update();
        if (controlsMoving && !software) {
          keepAnimating = true;
        }

        renderer.render(scene, camera);

        const finishDraw = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || keepAnimating)) {
            renderDirty = false;
            scheduleRender();
          }
        };

        if (software) {
          afterDraw(finishDraw);
        } else {
          finishDraw();
        }
      };

      function scheduleRender() {
        if (disposed) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        if (rafId !== 0) return;
        renderBusy = true;
        renderDirty = false;
        rafId = requestAnimationFrame(drawFrame);
      }
      requestRenderRef.current = scheduleRender;

      if (selectedKeyRef.current) {
        computeSelectionFocus();
      }
      scheduleRender();

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        cancelAnimationFrame(resizeRaf);
        clearTimeout(pollTimeoutId);
        ro.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        controls.dispose();
        disposableGeos.forEach((g) => g.dispose());
        disposableMats.forEach((m) => m.dispose());
        disposableTextures.forEach((t) => t.dispose());
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'Unable to initialize interactive 3D viewport.'
      );
      return;
    }
  }, [pattern]);

  if (webglError) {
    return (
      <div className="h-full w-full flex items-center justify-center p-6 text-center bg-[#FAF6F8]">
        <div className="max-w-sm rounded-2xl border border-[#EADFE6] bg-white p-6 shadow-sm">
          <Sparkles className="w-6 h-6 text-[#9D5C7A] mx-auto mb-2" />
          <p className="text-sm font-medium text-[#271C24]">3D Viewport Unavailable</p>
          <p className="text-xs text-[#6E5A67] mt-1">{webglError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#FAF6F8] select-none">
      {/* Three.js Canvas Mount */}
      <div ref={mountRef} className="h-full w-full" />

      {/* Lightweight Top Corner Part Readout (no blur over WebGL canvas) */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 flex items-start justify-between gap-2">
        <div className="rounded-lg border border-[#EADFE6] bg-white/95 px-3 py-1.5 shadow-sm">
          <div className="text-[11px] font-medium text-[#7C3F5B]">
            360° Interactive Model · Drag to orbit, scroll to zoom
          </div>
          <div className="text-xs font-semibold text-[#271C24] mt-0.5">
            {hoveredPieceName
              ? `Click to inspect: ${hoveredPieceName}`
              : selectedPieceKey
                ? `Selected: ${pattern.pieces.find((p) => p.pieceKey === selectedPieceKey)?.name ?? selectedPieceKey}`
                : 'Click any fabric panel to sync with the 2D pattern'}
          </div>
        </div>
      </div>

      {/* Collapsible Bottom 3D Studio Controls Dock */}
      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1.5 max-w-[95%]">
        {controlsCollapsed ? (
          <button
            onClick={() => setControlsCollapsed(false)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#EADFE6] text-xs font-medium text-[#271C24] hover:border-[#9D5C7A] shadow-sm transition-colors"
          >
            <ChevronUp className="w-3.5 h-3.5 text-[#9D5C7A]" />
            Show 3D Controls
          </button>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-2.5 px-3.5 py-2 rounded-2xl bg-white border border-[#EADFE6] shadow-md">
            <label className="flex items-center gap-2 text-[11px] font-medium text-[#271C24]">
              <Layers className="w-3.5 h-3.5 text-[#9D5C7A]" />
              <span>Explode</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={explodeFactor}
                onChange={(e) => setExplodeFactor(Number(e.target.value))}
                className="mauve-slider w-20 cursor-pointer"
                aria-label="Explode assembled pieces"
              />
            </label>

            <span className="text-[#DFD1DA]">|</span>

            <button
              onClick={() => setAutoRotate((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                autoRotate
                  ? 'bg-[#9D5C7A] text-white'
                  : 'bg-[#FAF4F7] text-[#5C4955] hover:bg-[#F3E5EC]'
              }`}
            >
              <RotateCw className="w-3 h-3" />
              Spin
            </button>

            <button
              onClick={() => setShowSeamLines((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                showSeamLines
                  ? 'bg-[#FAF4F7] border border-[#DFD1DA] text-[#7C3F5B]'
                  : 'bg-[#FAF4F7] text-[#8B7280]'
              }`}
            >
              <Scissors className="w-3 h-3" />
              Seams
            </button>

            <button
              onClick={() => {
                onSelectPiece(null);
                setExplodeFactor(0);
                resetViewRef.current();
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#FAF4F7] text-[#5C4955] hover:bg-[#F3E5EC] transition-colors"
              title="Reset 3D camera & selection"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>

            <button
              onClick={() => setControlsCollapsed(true)}
              className="p-1 rounded-md text-[#8B7280] hover:text-[#271C24] hover:bg-[#FAF4F7]"
              title="Hide controls"
              aria-label="Hide 3D controls"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Subtle Empty Pieces Guard */}
      {pattern.pieces.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#FAF6F8]/80">
          <div className="flex items-center gap-2 text-xs text-[#6E5A67]">
            <Eye className="w-4 h-4 text-[#9D5C7A]" />
            Draft a pattern to preview its interactive 3D structure.
          </div>
        </div>
      )}
    </div>
  );
};
