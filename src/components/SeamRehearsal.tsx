import {useEffect, useMemo, useRef, useState} from 'react';
import {Pause, Play, RotateCcw} from 'lucide-react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import type {ConstructionJoin, UniversalPatternBundle} from '../types/pattern';
import {seamOutline, detectSoftwareWebGL} from '../utils/seamStudy';
import {pieceFinish, textileSwatch, swatchSize} from '../utils/textileSwatch';
import {IconButton} from './StudioControls';
import type {Handle, PinPanel, PinStudy, SeamRig} from '../local/developable/clothSeam';
import FabricWorker from '../local/developable/clothSeam.worker?worker&inline';

/** Camera and fabric resources belong to this sheet only. The parent scene
 * keeps its orbit target, pose and layer selection while sewing is inspected. */
function makeScene(container: HTMLDivElement, rig: SeamRig, result: PinStudy, fail: () => void) {
  const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true, powerPreference: 'low-power'});
  const software = detectSoftwareWebGL(renderer.getContext());
  renderer.setPixelRatio(software ? 0.9 : Math.min(1.5, window.devicePixelRatio || 1));
  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', fail);
  container.appendChild(canvas);
  const scene = new THREE.Scene();
  const stage = new THREE.Group();
  stage.scale.z = -1;
  scene.add(stage);
  scene.add(new THREE.HemisphereLight(0xfff5ef, 0xf8e9fd, 1.5));
  const light = new THREE.DirectionalLight(0xfffaf5, 1.8);
  light.position.set(-3, 5, 4);
  scene.add(light);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 50000);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI * 0.49;
  const box = new THREE.Box3();
  box.setFromArray(rig.lower.vertices);
  for (const frame of result.frames) box.union(new THREE.Box3().setFromArray(frame));
  const center = box.getCenter(new THREE.Vector3());
  center.z *= -1;
  const span = box.getSize(new THREE.Vector3());
  const radius = Math.max(span.x, span.z, rig.lift);
  const count = rig.fractions.length;
  // A light contact shadow makes it possible to distinguish the layer still
  // held in the air from the part of the panel touching the table.
  const reach = 1.25 * radius;
  renderer.shadowMap.enabled = !software;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  light.position
    .normalize()
    .multiplyScalar(2 * reach)
    .add(center);
  light.target.position.copy(center);
  scene.add(light.target);
  light.castShadow = true;
  light.shadow.intensity = 0.68;
  light.shadow.mapSize.setScalar(512);
  Object.assign(light.shadow.camera, {
    left: -reach,
    right: reach,
    top: reach,
    bottom: -reach,
    near: 1,
    far: 4 * reach,
  });
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.bias = -0.0003;
  light.shadow.radius = 3;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(reach * 4, reach * 4),
    new THREE.ShadowMaterial({opacity: 0.18, side: THREE.DoubleSide}),
  );
  ground.rotation.x = -Math.PI * 0.5;
  ground.position.y = -radius * 0.014;
  ground.receiveShadow = true;
  stage.add(ground);
  ground.visible = !software;
  const weave = new THREE.DataTexture(
    textileSwatch('denim-twill').slice(),
    swatchSize,
    swatchSize,
    THREE.RedFormat,
  );
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.magFilter = THREE.LinearFilter;
  weave.minFilter = THREE.LinearMipmapLinearFilter;
  weave.generateMipmaps = true;
  weave.needsUpdate = true;
  function cloth(panel: PinPanel, color: string, railColor: string) {
    const geometry = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(panel.vertices.slice(), 3);
    geometry.setAttribute('position', pos);
    geometry.setIndex(new THREE.BufferAttribute(panel.triangles, 1));
    const uv = new THREE.BufferAttribute(new Float32Array(2 * pos.count), 2);
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 180, pos.getZ(i) / 180);
    geometry.setAttribute('uv', uv);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geometry,
      software
        ? new THREE.MeshLambertMaterial({color, side: THREE.DoubleSide})
        : new THREE.MeshStandardMaterial({
            color,
            side: THREE.DoubleSide,
            roughness: 0.9,
            bumpMap: weave,
            bumpScale: 0.09,
          }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = panel === rig.lower;
    mesh.frustumCulled = false;
    stage.add(mesh);
    const rail = new THREE.BufferGeometry();
    rail.setAttribute('position', pos);
    rail.setIndex([...Array.from({length: panel.rimCount}, (_, i) => i), 0]);
    const hem = new THREE.Line(rail, new THREE.LineBasicMaterial({color: railColor}));
    hem.frustumCulled = false;
    stage.add(hem);
    return {pos, geometry};
  }
  cloth(rig.lower, '#ecac7f', '#984c36');
  const top = cloth(rig.upper, '#75bdb3', '#126960');
  const links = new THREE.BufferGeometry();
  const cord = new THREE.BufferAttribute(new Float32Array(6 * 5), 3);
  links.setAttribute('position', cord);
  const guides = new THREE.LineSegments(
    links,
    new THREE.LineDashedMaterial({
      color: '#8b5765',
      dashSize: radius * 0.018,
      gapSize: radius * 0.014,
      transparent: true,
      opacity: 0.8,
    }),
  );
  guides.frustumCulled = false;
  stage.add(guides);
  const markerSize = radius * 0.012;
  const stationIndex = [0, 0.25, 0.5, 0.75, 1].map((f) =>
    rig.fractions.reduce((best, v, i) => (Math.abs(v - f) < Math.abs(rig.fractions[best] - f) ? i : best), 0),
  );
  const markers = new THREE.InstancedMesh(
    new THREE.SphereGeometry(markerSize, 12, 8),
    new THREE.MeshBasicMaterial(),
    10,
  );
  markers.frustumCulled = false;
  stage.add(markers);
  const bars = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.0035 * radius, 0.0035 * radius, 1, 8),
    new THREE.MeshBasicMaterial(),
    (count - 1) * 2,
  );
  bars.frustumCulled = false;
  stage.add(bars);
  const xform = new THREE.Object3D(),
    delta = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  const lowerDye = new THREE.Color('#b45135'),
    upperDye = new THREE.Color('#116c60'),
    sewn = new THREE.Color('#8b1742');
  function draw() {
    renderer.render(scene, camera);
  }
  function frame(index: number) {
    const sample = Math.floor(index),
      weight = index - sample;
    const a = result.frames[sample],
      b = result.frames[sample + 1];
    const topVertices = top.pos.array,
      pinned = result.joined[sample];
    if (!weight) topVertices.set(a);
    else for (let i = 0; i < a.length; i++) topVertices[i] = a[i] + (b[i] - a[i]) * weight;
    top.pos.needsUpdate = true;
    top.geometry.computeVertexNormals();
    for (let side = 0; side < 2; side++) {
      const source = side ? topVertices : rig.lower.vertices;
      for (let i = 0; i < count - 1; i++) {
        const key = side * (count - 1) + i;
        xform.position.fromArray(source, 3 * i);
        delta.fromArray(source, 3 * i + 3).sub(xform.position);
        xform.position.addScaledVector(delta, 0.5);
        xform.scale.set(1, delta.length(), 1);
        xform.quaternion.setFromUnitVectors(up, delta.normalize());
        xform.updateMatrix();
        bars.setMatrixAt(key, xform.matrix);
        bars.setColorAt(key, i + 1 < pinned ? sewn : side ? upperDye : lowerDye);
      }
      for (let i = 0; i < 5; i++) {
        const k = stationIndex[i];
        xform.position.fromArray(source, k * 3);
        xform.scale.setScalar(i === 0 ? 1.4 : 0.78);
        xform.updateMatrix();
        markers.setMatrixAt(side * 5 + i, xform.matrix);
        markers.setColorAt(side * 5 + i, k < pinned || i === 0 ? sewn : side ? upperDye : lowerDye);
        cord.setXYZ(2 * i + side, ...xform.position.toArray());
      }
    }
    cord.needsUpdate = true;
    guides.computeLineDistances();
    markers.instanceMatrix.needsUpdate = bars.instanceMatrix.needsUpdate = true;
    markers.instanceColor!.needsUpdate = bars.instanceColor!.needsUpdate = true;
    draw();
  }
  function reset() {
    const w = container.clientWidth,
      h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const across = new THREE.Vector3(),
      vertical = new THREE.Vector3();
    const aim = new THREE.Vector3(0.31, 0.82, 1).normalize();
    across.crossVectors(camera.up, aim).normalize();
    vertical.crossVectors(aim, across);
    const offset = new THREE.Vector3();
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let range = 0;
    for (const points of [rig.lower.vertices, ...result.frames]) {
      for (let i = 0; i < points.length; i += 3) {
        offset.set(points[i], points[i + 1], -points[i + 2]).sub(center);
        const fit = Math.max(Math.abs(offset.dot(vertical)), Math.abs(offset.dot(across)) / camera.aspect);
        range = Math.max(range, offset.dot(aim) + (fit * 1.19) / tan);
      }
    }
    controls.minDistance = range * 0.25;
    controls.maxDistance = range * 2.3;
    camera.far = Math.max(50000, range * 3);
    camera.updateProjectionMatrix();
    camera.position.copy(center).addScaledVector(aim, range);
    controls.target.copy(center);
    controls.update();
    draw();
  }
  const observe = new ResizeObserver(reset);
  observe.observe(container);
  reset();
  controls.addEventListener('change', draw);
  return {
    reset,
    frame,
    dispose() {
      observe.disconnect();
      controls.removeEventListener('change', draw);
      controls.dispose();
      canvas.removeEventListener('webglcontextlost', fail);
      stage.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          obj.material.dispose();
          if (obj instanceof THREE.InstancedMesh) obj.dispose();
        }
      });
      weave.dispose();
      light.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

type Props = {pattern: UniversalPatternBundle; join: ConstructionJoin; selected: string | null};
export function SeamRehearsal({pattern, join, selected}: Props) {
  const outline = useMemo(() => seamOutline(pattern, join, selected), [pattern, join, selected]);
  const upper = selected === join.b.piece && join.b.piece !== join.a.piece ? join.a : join.b;
  const fabric = pattern.pieces.find((p) => p.pieceKey === upper.piece);
  const finish = fabric && pieceFinish(pattern, fabric);
  const [handle, setHandle] = useState<Handle>(
    finish === 'satin-silk' || finish === 'rib-knit'
      ? 'soft'
      : finish === 'canvas-waxed' || finish === 'denim-twill'
        ? 'firm'
        : 'woven',
  );
  const [result, setResult] = useState<PinStudy & {rig: SeamRig}>();
  const rig = result?.rig;
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [play, setPlay] = useState(false);
  const scene = useRef<ReturnType<typeof makeScene> | undefined>(undefined);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!outline) return;
    setPlay(false);
    setIndex(0);
    setError('');
    setResult(undefined);
    const fail = () => setError('The cloth preview could not load. Use the flat diagram.');
    let worker: Worker | undefined;
    try {
      worker = new FabricWorker();
      worker.onmessage = ({data}) => {
        if (data.error) setError(data.error);
        else setResult(data.result);
        worker?.terminate();
      };
      worker.onerror = () => {
        fail();
        worker?.terminate();
      };
      worker.postMessage({outline, handle});
    } catch {
      worker?.terminate();
      fail();
      return;
    }
    return () => worker?.terminate();
  }, [outline, handle]);
  useEffect(() => {
    if (!rig || !result || !host.current || error) return;
    const fail = () => {
      setError('3D became unavailable. Match the dots on the flat drawing.');
      setPlay(false);
    };
    try {
      scene.current = makeScene(host.current, rig, result, fail);
    } catch {
      fail();
      return;
    }
    return () => {
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, [rig, result, error]);
  useEffect(() => {
    if (result && !play) scene.current?.frame(index);
  }, [result, index, play]);
  useEffect(() => {
    if (!play || !result) return;
    let last = performance.now(),
      elapsed = 0;
    const begin = index;
    let next = 0;
    const advance = (now: number) => {
      elapsed += Math.max(0, Math.min(80, now - last));
      last = now;
      const i = Math.min(result.frames.length - 1, begin + elapsed / 70);
      scene.current?.frame(i);
      setIndex(Math.floor(i));
      if (i < result.frames.length - 1) next = requestAnimationFrame(advance);
      else setPlay(false);
    };
    next = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(next);
  }, [play, result]);
  if (!outline) return null;
  if (error) return <p role="status">{error}</p>;
  const stop = (result?.frames.length ?? 1) - 1;
  const progress = result?.joined[index] ?? 0;
  const fraction = rig && progress ? rig.fractions[progress - 1] : 0;
  const caption = !result
    ? 'Calculating…'
    : !progress
      ? 'Match the large dots'
      : fraction < 1
        ? 'Align · ' + Math.round(fraction * 100) + '%'
        : 'Edges aligned';
  return (
    <section className="seam-rehearsal" aria-label="3D seam rehearsal">
      <div className="seam-rig" ref={host} role="img" aria-label="Layered stitch edges. Drag to orbit the cloth." />
      <div className="seam-rehearsal-head">
        <span>{caption}</span>
        <select
          aria-label="Upper fabric stiffness"
          value={handle}
          onChange={(e) => setHandle(e.target.value as Handle)}
        >
          <option value="soft">Supple</option>
          <option value="woven">Woven</option>
          <option value="firm">Firm</option>
        </select>
      </div>
      <div className="seam-rehearsal-play">
        <IconButton
          label={play ? 'Pause alignment' : 'Play seam alignment'}
          disabled={!result}
          onClick={() => {
            if (!play && index === stop) setIndex(0);
            setPlay(!play);
          }}
        >
          {play ? <Pause /> : <Play />}
        </IconButton>
        <input
          type="range"
          aria-label="Seam alignment"
          aria-valuetext={caption}
          min={0}
          max={stop}
          value={index}
          onChange={(event) => {
            setPlay(false);
            setIndex(Number(event.target.value));
          }}
        />
        <IconButton
          label="Reset seam study"
          onClick={() => {
            setPlay(false);
            setIndex(0);
            scene.current?.reset();
          }}
        >
          <RotateCcw />
        </IconButton>
      </div>
      <p>Table simulation · Drag to orbit. Match the dots on the stitch lines. Allowances are hidden.</p>
      {result && result.maxStrain > 0.1 && (
        <p>These panels distort in the preview. Pin a sample to check how the edges meet.</p>
      )}
    </section>
  );
}
