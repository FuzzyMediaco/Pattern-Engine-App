import { LoftSimulation } from './LoftSimulation';
import { supportedLoft } from '../local/developable/loftAssembly';
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import { buildAssemblyPiece, scaleForPattern, pieceColor, renderAssemblyPreview } from '../utils/assemblyPreview';
import {supportsGarmentPose, type GarmentPose} from '../utils/garmentPose';
import { sewnDetails, fabricInstanceScale } from '../utils/sewnForms';
import {pieceFinish, swatchSize, textileAppearance, textileSwatch} from '../utils/textileSwatch';
import {plushCamera} from '../utils/plushCamera';
import type { Piece3DMaterialFinish, UniversalPatternBundle } from '../types/pattern';

interface Object3DViewerProps {
  pattern: UniversalPatternBundle;
  selectedPieceKey: string | null;
  onSelectPiece: (pieceKey: string | null) => void;
  focusTriggerNonce?: number;
  previewUrl?: string;
  pose: GarmentPose;
  onPoseChange: (pose:GarmentPose) => void;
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

function createTextileTextures(finish: Piece3DMaterialFinish, maxAnisotropy: number) {
  const height= textileSwatch(finish);
  const appearance=textileAppearance[finish];
  // Bake one seamless diffuse and pile-height swatch per stock. Dye is
  // applied by the individual piece material, independent of the shared map.
  const diffuse=new Uint8Array(swatchSize*swatchSize);
  for(let i=0;i<height.length;i++)
    diffuse[i]=Math.round(255*(1-appearance.contrast*(1-height[i]/255)));
  const texture=(data:Uint8Array)=>{
    const pixels=new Uint8Array(data.length*4);
    for(let i=0;i<data.length;i++){
      const pixel=i*4;
      pixels[pixel]=pixels[pixel+1]=pixels[pixel+2]=data[i];
      pixels[pixel+3]=255;
    }
    const map=new THREE.DataTexture(pixels,swatchSize,swatchSize,THREE.RGBAFormat);
    map.wrapS=map.wrapT=THREE.RepeatWrapping;
    map.magFilter=THREE.LinearFilter;
    map.minFilter=THREE.LinearMipmapLinearFilter;
    map.generateMipmaps=true;
    map.anisotropy=Math.min(4,Math.max(1,maxAnisotropy));
    map.needsUpdate=true;
    return map;
  };
  return {diffuse:texture(diffuse),bump:texture(height)};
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

export const Object3DViewer: React.FC<Object3DViewerProps> = ({
  pattern,
  selectedPieceKey,
  onSelectPiece,
  focusTriggerNonce = 0,
  previewUrl,
  pose,
  onPoseChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const stuffed = pattern.draftSpec?.componentDesign?.fill === 'loose-fiber';
  const construction = pattern.draftSpec?.constructionId;
  const garment = supportsGarmentPose(pattern);
  const fittedView = stuffed || garment || construction==='hi';
  const [showSeamLines, setShowSeamLines] = useState(!fittedView);
  const [controlsCollapsed, setControlsCollapsed] = useState(true);
  const [hoveredPieceName, setHoveredPieceName] = useState<string | null>(null);
  const [showStudy,setShowStudy]=useState(false);
  const studyAvailable=!!supportedLoft(pattern);
  const assemblyLabel=garment
    ? (pose === 'relaxed' ? 'Approximate worn drape' : 'Construction assembly')
    : 'Approximate assembly';
  const [webglError, setWebglError] = useState<string | null>(null);
  const staticPreview=useMemo(() => webglError && (garment
    ? renderAssemblyPreview(pattern,0,pose)
    : previewUrl ?? renderAssemblyPreview(pattern)),[webglError,garment,pattern,pose,previewUrl]);

  // Refs synced to animation loop
  const explodeRef = useRef(0);
  const autoRotateRef = useRef(false);
  const showSeamRef = useRef(!fittedView);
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
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, software ? 1 : 2));
      renderer.setSize(container.clientWidth || 640, container.clientHeight || 480);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = fittedView ? 1.02 : 1.08;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#F6F2F3');
      scene.fog = new THREE.Fog('#FAF6F8', 6, 16);

      // Procedural PMREM studio environment so silk, plush, twill, and mauve trim catch soft reflections
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = fittedView ? .29 : .65;
      roomEnv.dispose();
      pmrem.dispose();

      // 3-point warm key + cool fill + mauve rim light rig
      const hemi = new THREE.HemisphereLight('#FFF9F1', '#8E777D', 0.60);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight('#FFF5F0', 1.45);
      keyLight.position.set(-2.0, 3.9, 1.9);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.setScalar(software ? 512 : 1024);
      Object.assign(keyLight.shadow.camera,{left:-1,right:1,top:1.5,bottom:-1,near:.1,far:9});
      keyLight.shadow.camera.updateProjectionMatrix();
      keyLight.shadow.bias = -.0003;
      keyLight.shadow.normalBias = .002;
      keyLight.shadow.intensity = .50;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight('#F1E3EB', 0.85);
      rimLight.position.set(2.6, 2.2, -2.8);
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
      discMesh.receiveShadow = true;
      pedestalGroup.add(discMesh);

      const ringGeo = new THREE.RingGeometry(1.06, 1.075, 64);
      const ringMat = new THREE.MeshBasicMaterial({ color: '#D8BECB', side: THREE.DoubleSide });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.002;
      pedestalGroup.add(ringMesh);
      if (fittedView) {
        // Keep the contact shadow visible while giving the actual pieces the
        // full phone viewport. The display stand isn't part of the pattern.
        discMesh.visible = false;
        ringMesh.visible = false;
        shadowPlane.scale.setScalar(.68);
      }
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(16,16),
        new THREE.ShadowMaterial({color:0x685868,opacity:.18,depthWrite:false}));
      ground.rotation.x = -Math.PI/2;
      ground.receiveShadow = true;
      ground.visible = fittedView;
      pedestalGroup.add(ground);
      scene.add(pedestalGroup);

      // Compute uniform scale so largest pattern piece sits nicely in the ~1.4m showcase space
      const globalScaleFactor = scaleForPattern(pattern.pieces);

      const modelGroup = new THREE.Group();
      const pieceInstances: PieceInstanceEntry[] = [];
      const interactiveMeshes: THREE.Mesh[] = [];
      const disposableGeos: THREE.BufferGeometry[] = [discGeo, ringGeo, shadowPlane.geometry, ground.geometry];
      const disposableMats: THREE.Material[] = [discMat, ringMat, shadowPlane.material as THREE.Material, ground.material];
      const disposableTextures: THREE.Texture[] = [shadowTex];

      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      const swatches=new Map<Piece3DMaterialFinish,ReturnType<typeof createTextileTextures>>();

      pattern.pieces.forEach((piece) => {
        const { geometry, seamLineGeometry, instances, scale } = buildAssemblyPiece(pattern, piece, globalScaleFactor, pose);
        disposableGeos.push(geometry, seamLineGeometry);

        const finish=pieceFinish(pattern,piece);
        let maps=swatches.get(finish);
        if(!maps){
          maps=createTextileTextures(finish,maxAniso);
          swatches.set(finish,maps);
          disposableTextures.push(maps.diffuse,maps.bump);
        }
        const stock=textileAppearance[finish];
        const dye=new THREE.Color(pieceColor(piece,pattern));
        const mat = new THREE.MeshPhysicalMaterial({
          color:dye,
          map:maps.diffuse,
          bumpMap:maps.bump,
          bumpScale:globalScaleFactor*stock.relief,
          roughness:stock.roughness,
          metalness:0,
          sheen:stock.sheen,
          sheenRoughness:finish==='satin-silk' ? .35 : .85,
          sheenColor:dye.clone().lerp(new THREE.Color('#f4e9e4'),.15),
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

        const details = sewnDetails(pattern, piece, globalScaleFactor, pose);
        disposableGeos.push(...details);
        for (const [index, { position: posOffset, rotation: rotEuler, explode: explodeVec, mirrorZ }] of instances.entries()) {
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.position.copy(posOffset);
          mesh.rotation.copy(rotEuler);
          mesh.scale.copy(fabricInstanceScale(scale,instances[index]));
          mesh.userData = {
            pieceKey: piece.pieceKey,
            pieceName: piece.name,
            baseColorHex: pieceColor(piece, pattern),
          };

          const seamLine = new THREE.Line(seamLineGeometry, seamMat);
          seamLine.visible = showSeamRef.current;
          mesh.add(seamLine);
          if ((index === 0 || mirrorZ) && details.length) {
            const threads=new Map<string,THREE.LineBasicMaterial>();
            for (const line of details) {
              const color:string=line.userData.threadColor ?? '#442E3A';
              let thread=threads.get(color);
              if (!thread) {
                thread=new THREE.LineBasicMaterial({color});
                threads.set(color,thread); disposableMats.push(thread);
              }
              mesh.add(new THREE.Line(line,thread));
            }
          }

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
        modelGroup.position.y -= _box.min.y - (fittedView ? .005 : .04);
      }

      // Compute full object ideal camera home target
      modelGroup.updateMatrixWorld(true);
      _box.setFromObject(modelGroup);
      const modelCenter = _box.isEmpty() ? new THREE.Vector3(0, 0.55, 0) : _box.getCenter(new THREE.Vector3());
      if(stuffed && !_box.isEmpty()) modelCenter.y -= (_box.max.y-_box.min.y)*.10;
      const modelSphere = _box.isEmpty() ? new THREE.Sphere(modelCenter, 0.7) : _box.getBoundingSphere(new THREE.Sphere());
      const camera = new THREE.PerspectiveCamera(
        38,
        (container.clientWidth || 640) / Math.max(1, container.clientHeight || 480),
        0.05,
        60
      );
      const fitDistance = (radius: number) => {
        const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
        const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
        return Math.max(0.6, radius * 1.1 / Math.sin(Math.min(vertical, horizontal)));
      };
      const {azimuth,elevation}=plushCamera(pattern.draftSpec?.componentDesign);
      const homeDirection = stuffed ? new THREE.Vector3(Math.sin(azimuth),Math.tan(elevation),Math.cos(azimuth)).normalize()
        : new THREE.Vector3(garment ? .24 : .55,garment ? .14 : .36,.91).normalize();
      // A flat arrangement of stuffed arms takes only a fraction of its
      // bounding sphere. Fit the sewn vertices in the home camera frame.
      const right = new THREE.Vector3().crossVectors(camera.up,homeDirection).normalize();
      const up = new THREE.Vector3().crossVectors(homeDirection,right);
      const fitHome = () => {
        if (!fittedView) return fitDistance(modelSphere.radius);
        const vertical = Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
        const horizontal = vertical*camera.aspect;
        let distance = .65;
        for (const mesh of interactiveMeshes) {
          const positions = mesh.geometry.getAttribute('position');
          for (let i=0; i<positions.count; i++) {
            _vecA.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld).sub(modelCenter);
            const projected = Math.max(Math.abs(_vecA.dot(right))/horizontal,Math.abs(_vecA.dot(up))/vertical);
            distance = Math.max(distance,_vecA.dot(homeDirection)+projected*1.22);
          }
        }
        return distance;
      };
      const defaultCamPos = modelCenter.clone().addScaledVector(homeDirection, fitHome());
      camera.position.copy(defaultCamPos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(modelCenter);
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      controls.enableDamping = !software && !reducedMotion.matches;
      controls.dampingFactor = 0.08;
      controls.minDistance = 0.65;
      controls.maxDistance = Math.max(5.5, fitDistance(modelSphere.radius) * 3);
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
        const focusDist = fitDistance(_sphere.radius);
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
      let lastShadowPose='', lastShadowExplode=-1;
      const syncPieceStates = () => {
        const activeKey = selectedKeyRef.current;
        const expVal = explodeRef.current;
        const showSeams = showSeamRef.current;
        if((activeKey ?? '')!==lastShadowPose || expVal!==lastShadowExplode) {
          renderer.shadowMap.needsUpdate=true;
          lastShadowPose=activeKey ?? '';
          lastShadowExplode=expVal;
        }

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
          const oldDistance = fitHome();
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          const homeDistance = fitHome();
          controls.maxDistance = Math.max(5.5, homeDistance * 3);
          defaultCamPos.copy(modelCenter).addScaledVector(homeDirection, homeDistance);
          camera.position.sub(controls.target).multiplyScalar(homeDistance / oldDistance).add(controls.target);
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

        if (isFocusing && reducedMotion.matches) {
          controls.target.copy(desiredTarget);
          camera.position.copy(desiredCamPos);
          isFocusing = false;
        } else if (isFocusing) {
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
        envRT.dispose();
        keyLight.shadow.dispose();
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
  }, [pattern,pose,garment]);

  const posePicker=garment && <div role="group" aria-label="Garment pose"
    className="inline-flex rounded-lg border border-line bg-paper p-0.5 text-xs text-ink shadow-sm">
    {([{pose:'relaxed',label:'Worn drape'},{pose:'construction',label:'Construction'}] as const).map(option => (
      <button key={option.pose} type="button" aria-pressed={pose===option.pose} onClick={()=>onPoseChange(option.pose)}
        className={'min-h-11 rounded-md px-3 font-medium '+(pose===option.pose?'bg-soft text-berry':'hover:bg-tinted')}>
        {option.label}
      </button>
    ))}
  </div>;
  const studyButton=studyAvailable && <button type="button"
    className="absolute right-3 top-3 z-10 min-h-11 rounded-lg border border-edge bg-paper px-3 text-xs text-ink"
    onClick={()=>setShowStudy(true)}>Study fabric</button>;
  const study=showStudy&&studyAvailable&&<LoftSimulation key={pattern.id} pattern={pattern} onClose={()=>setShowStudy(false)} />;
  if (webglError) {
    return (
      <figure className="relative flex h-full min-h-56 w-full items-center justify-center bg-tinted">
        {staticPreview && <img src={staticPreview} alt={`Assembly of ${pattern.title}`} className="absolute inset-0 h-full w-full object-contain" />}
        {posePicker && <div className="absolute top-3 left-3 z-10">{posePicker}</div>}
        {studyButton}{study}
        <figcaption className="absolute bottom-3 rounded-lg bg-paper/95 px-3 py-1.5 text-xs text-muted">
          {assemblyLabel} · Static view
        </figcaption>
      </figure>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-tinted select-none">
      {studyButton}{study}
      {/* Three.js Canvas Mount */}
      <div ref={mountRef} className="h-full w-full" />

      {/* Lightweight Top Corner Part Readout (no blur over WebGL canvas) */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 flex items-start justify-between gap-2">
        <div className="rounded-lg border border-line bg-paper/95 px-3 py-1.5 shadow-sm">
          <div className="text-xs font-medium text-berry">
            {assemblyLabel}<span className="hidden sm:inline"> · Drag to turn, scroll to zoom</span>
          </div>
          <div className={'text-xs font-semibold text-ink mt-0.5 '+(selectedPieceKey || hoveredPieceName ? '' : 'hidden sm:block')}>
            {hoveredPieceName
              ? `Click to inspect: ${hoveredPieceName}`
              : selectedPieceKey
                ? `Selected: ${pattern.pieces.find((p) => p.pieceKey === selectedPieceKey)?.name ?? selectedPieceKey}`
                : 'Click any fabric panel to sync with the 2D pattern'}
          </div>
        </div>
      </div>

      {/* Collapsible Bottom 3D Studio Controls Dock */}
      <div className={'absolute z-10 flex flex-col items-center gap-1.5 max-w-[95%] '+(controlsCollapsed && !studyAvailable
        ? 'top-2 right-2 sm:top-auto sm:bottom-3.5 sm:right-auto sm:left-1/2 sm:-translate-x-1/2'
        : 'bottom-3.5 left-1/2 -translate-x-1/2')}>
        {controlsCollapsed ? (
          <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:items-center">
          {posePicker}
          <button
            aria-label="Show 3D controls" onClick={() => setControlsCollapsed(false)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-paper border border-line text-xs font-medium text-ink hover:border-accent shadow-sm transition-colors"
          >
            <ChevronUp className="w-3.5 h-3.5 text-berry" />
            <span className="sm:hidden">Controls</span><span className="hidden sm:inline">Show 3D controls</span>
          </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-2.5 px-3.5 py-2 rounded-2xl bg-paper border border-line shadow-md">
            {posePicker}
            <label className="flex items-center gap-2 text-xs font-medium text-ink">
              <Layers className="w-3.5 h-3.5 text-berry" />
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

            <button
              onClick={() => setAutoRotate((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                autoRotate
                  ? 'bg-action text-white'
                  : 'bg-tinted text-muted hover:bg-soft'
              }`}
            >
              <RotateCw className="w-3 h-3" />
              Spin
            </button>

            <button
              onClick={() => setShowSeamLines((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                showSeamLines
                  ? 'bg-tinted border border-edge text-berry'
                  : 'bg-tinted text-muted'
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
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-tinted text-muted hover:bg-soft transition-colors"
              title="Reset 3D camera & selection"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>

            <button
              onClick={() => setControlsCollapsed(true)}
              className="p-1 rounded-md text-muted hover:text-ink hover:bg-tinted"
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
        <div className="absolute inset-0 flex items-center justify-center bg-tinted/80">
          <div className="flex items-center gap-2 text-xs text-muted">
            <Eye className="w-4 h-4 text-berry" />
            Draft a pattern to preview its interactive 3D structure.
          </div>
        </div>
      )}
    </div>
  );
};
