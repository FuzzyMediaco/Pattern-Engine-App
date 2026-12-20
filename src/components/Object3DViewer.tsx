import {mountedHardware} from '../engineering/mountedHardware';
import {bindingMesh} from '../engineering/bindingMesh';
import {lapDriver} from '../engineering/lapSurface';
import {elasticGeometry, type LoopFilm} from '../engineering/loopMesh';
import './assemblyAtelier.css';
import {SeamRehearsal} from './SeamRehearsal';
import {detectSoftwareWebGL,inLayer,rehearsalAvailable,type LayerFilter} from '../utils/seamStudy';
import {createOpenings} from '../engineering/openingHardware';
import {placement,ringMotion} from '../engineering/sewnSurface';
import type {WearerPose} from '../engineering/mannequin';
import {joinsFor, spreadLayers, inspectJoin, selectionRole} from '../utils/unfoldAssembly';
import {formatLength} from '../local/intakeDimensions';
import {PatternMark} from './PatternLoading';
import { SeamDiagram } from './FlatAssembly';
import { LoftSimulation } from './LoftSimulation';
import { supportedLoft } from '../local/developable/loftAssembly';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Blend, Box, X, PanelsTopLeft, ChevronDown, ChevronUp, BookOpen, Ruler, Layers, RotateCcw, RotateCw, Scissors, ScanLine, Shirt, Wind } from 'lucide-react';
import { IconButton, StudioSheet } from './StudioControls';
import { safePreviewUrl } from '../local/librarySvg';
import { assemblyStatus, prepareAssembly, type AssemblyStatus, buildAssemblyPiece, scaleForPattern, pieceColor, renderAssemblyPreview } from '../utils/assemblyPreview';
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
  atelier?: boolean;
  onShowPattern?:()=>void;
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

export const Object3DViewer: React.FC<Object3DViewerProps> = props => {
  const {pattern,atelier,selectedPieceKey,onSelectPiece,onShowPattern}=props;
  const [prepared,setPrepared]=useState<{pattern:UniversalPatternBundle;status:AssemblyStatus}>();
  useEffect(()=>{
    let current=true;
    void prepareAssembly(pattern).then(()=>{
      if(current)setPrepared({pattern,status:assemblyStatus(pattern)});
    });
    return ()=>{current=false;};
  },[pattern]);
  if(!prepared || prepared.pattern!==pattern)return <div className="assembly-viewer" data-atelier={atelier||undefined}>
    <span className="assembly-building" role="status" aria-label="Preparing assembly"><PatternMark animated/></span>
  </div>;
  if(prepared.status.kind==='unavailable'){
    const piece=pattern.pieces.find(p=>p.pieceKey===selectedPieceKey)??pattern.pieces[0];
    return <div className="assembly-viewer assembly-unavailable" data-atelier={atelier||undefined}>
      <h3>Assembly unavailable</h3>
      <p>{prepared.status.reason} {prepared.status.missing.slice(0,3).join(' · ')}</p>
      {piece&&<>
        <svg viewBox={[-1,-1,piece.widthMm+2,piece.heightMm+2].join(' ')} role="img" aria-label={'Stitch outline of '+piece.name}>
          <path d={piece.pathD} fill={pieceColor(piece,pattern)} fillOpacity=".14" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
        </svg>
        <label>Technical outline <select value={piece.pieceKey} onChange={event=>onSelectPiece(event.target.value)}>
          {pattern.pieces.map(p=><option key={p.pieceKey} value={p.pieceKey}>{p.name}</option>)}
        </select></label>
      </>}
      {onShowPattern&&<button onClick={onShowPattern} type="button">Open Pattern</button>}
    </div>;
  }
  return <ReadyViewer key={pattern.id} {...props} status={prepared.status}/>;
};

const ReadyViewer: React.FC<Object3DViewerProps & {status:AssemblyStatus}> = ({
  status,
  pattern,
  selectedPieceKey,
  onSelectPiece,
  focusTriggerNonce = 0,
  atelier = false,
  pose,
  onPoseChange,
  onShowPattern,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [joinId,setJoinId]=useState('');
  const [projection,setProjection]=useState('orbit');
  const [item,setItem]=useState('');
  const [stance,setStance]=useState<WearerPose>('standing');
  const [showForm,setShowForm]=useState(false);
  const [showFit,setShowFit]=useState(false);
  const [opening,setOpening]=useState(0);
  const [access,setAccess]=useState(0);
  const [selectedCopy,setSelectedCopy]=useState(0);
  const loops=pattern.draftSpec?.componentDesign?.motion?.filter(m=>m.kind==='loop')??[];
  const [loaded,setLoaded]=useState(false);
  const poseOptions=useRef({projection,item,stance,showForm,opening,access,loaded});
  const ring=placement(pattern).ring;
  const fitting=ring?.metrics.fit?.find(r=>r.pose===stance);
  const travel=ring?.zipper?.mm;
  const windows=pattern.draftSpec?.componentDesign?.motion?.filter(m=>m.kind==='zip'||m.kind==='pocket'&&m.apertureMm)??[];
  const hosts=[...new Set(windows.map(w=>w.panel+':'+w.copy))];
  const hostWindows=windows.filter(w=>w.panel+':'+w.copy===hosts[access]);
  const wrap=pattern.draftSpec?.componentDesign?.features?.find(f=>f.kind==='wrapClosure');
  const lap=wrap&&status.kind==='sewn'&&pattern.draftSpec?.componentDesign?.features?.every(f=>
    ['wrapClosure','interfacing','padding','lining'].includes(f.kind));
  const openable=lap?'Overlap':travel?'Back zipper':status.openings?(hostWindows[0]?.kind==='pocket'?'Pocket':'Zipper'):'';
  const mm=(n:number)=>Math.round(n*10)/10+' mm';
  const openingLabel=lap?Math.round(100*opening)+'%':travel?mm(opening*travel):hostWindows.map(w=>mm(opening*w.maxMm)).join(' · ');
  function inspectOpening(index:number) {
    const target=windows.find(w=>w.panel+':'+w.copy===hosts[index]);
    const inside=pattern.pieces.find(p=>p.pieceKey===target?.panel)?.fabricZone==='Lining';
    const strip=pattern.draftSpec?.componentDesign?.panels.find(p=>p.id===target?.panel)?.form.kind==='band';
    setProjection(travel?'back':inside?'inside':strip?'opening':target?.copy?'back':'front');
    setLayer(inside?'Lining':'all');
    setAutoRotate(false);setExplodeFactor(0);setAccess(index);
    onSelectPiece(null);
  }
  const garments=pattern.draftSpec?.constructionId==='tailoring'?
    Array.from(new Map(pattern.pieces.map(p=>[p.pieceKey.split('.')[0],p.name.split(' · ')[0]]))):[];
  useEffect(()=>{
    poseOptions.current={projection,item,stance,showForm,opening,access,loaded};
    requestRenderRef.current();
  },[projection,item,stance,showForm,opening,access,loaded]);
  const [layer,setLayer]=useState<LayerFilter>('all');
  const layerRef=useRef<LayerFilter>('all');
  const fabrics=useMemo(()=>Array.from(new Set(pattern.pieces.map(piece=>piece.fabricZone))),[pattern]);
  const showLayer=layer==='pair'&&!selectedPieceKey ? 'all' : layer;
  useEffect(()=>{
    if(!selectedPieceKey&&layer==='pair')setLayer('all');
    layerRef.current=showLayer;
    requestRenderRef.current();
  },[showLayer,layer,selectedPieceKey]);
  const joins = useMemo(()=>atelier?joinsFor(pattern,selectedPieceKey):[],[atelier,pattern,selectedPieceKey]);
  const chosenJoin=joins.find(j=>j.id===joinId)??joins.find(rehearsalAvailable)??joins[0];
  const join=useMemo(()=>chosenJoin&&chosenJoin.a.piece===chosenJoin.b.piece&&
    chosenJoin.b.copy===selectedCopy&&chosenJoin.a.copy!==selectedCopy
    ?{...chosenJoin,a:chosenJoin.b,b:chosenJoin.a,easeRatio:1/chosenJoin.easeRatio}
    :chosenJoin,[chosenJoin,selectedCopy]);
  const joinRef=useRef(join);
  function pickCopy(key:string|null,copy=0){
    if(atelier){
      setSelectedCopy(copy);
      if(item&&key&&!key.startsWith(item+'.'))setItem('');
      const available=joinsFor(pattern,key).filter(j=>[j.a,j.b].some(ref=>ref.piece===key&&ref.copy===copy));
      const seam=available.find(rehearsalAvailable)??available[0];
      if(key&&layer!=='pair'&&layer!=='all'&&pattern.pieces.find(p=>p.pieceKey===key)?.fabricZone!==layer)setLayer('all');
      setJoinId(seam?.id??'');
    }
    onSelectPiece(key);
  }
  const [explain,setExplain]=useState(false);
  const guide=useMemo(()=>join&&inspectJoin(pattern,join),[join,pattern]);
  const playFrame=useRef(0);
  const mateName=(candidate:typeof join)=>{
    if(!candidate)return '';
    const other=candidate.a.piece===selectedPieceKey?candidate.b:candidate.a;
    return pattern.pieces.find(p=>p.pieceKey===other.piece)?.name??other.piece;
  };
  useEffect(()=>{joinRef.current=join;requestRenderRef.current();},[join]);
  useEffect(()=>{
    setJoinId('');
    setLayer('all');
    setAutoRotate(false);
    setShowStudy(false);
    setExplain(false);
    setDrawings([]);
    setWebglError(null);
    setExplodeFactor(0);
    return ()=>cancelAnimationFrame(playFrame.current);
  },[pattern]);
  function moveTo(end:number){
    cancelAnimationFrame(playFrame.current);
    setAutoRotate(false);
    const duration=Math.abs(end-explodeFactor)*1020;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches || duration<20){
      setExplodeFactor(end);return;
    }
    const start=performance.now();
    function travel(time:number){
      const t=THREE.MathUtils.smoothstep(time-start,0,duration);
      setExplodeFactor(explodeFactor+(end-explodeFactor)*t);
      if(t<1)playFrame.current=requestAnimationFrame(travel);
    }
    playFrame.current=requestAnimationFrame(travel);
  }
  const [autoRotate, setAutoRotate] = useState(false);
  const stuffed = pattern.draftSpec?.componentDesign?.fill === 'loose-fiber';
  const construction = pattern.draftSpec?.constructionId;
  const garment = supportsGarmentPose(pattern) || !!pattern.draftSpec?.componentDesign?.fit || !!ring;
  const fittedView = atelier || stuffed || garment || construction==='hi';
  const [showSeamLines, setShowSeamLines] = useState(!fittedView);
  const [controlsCollapsed, setControlsCollapsed] = useState(true);
  const [hoveredPieceName, setHoveredPieceName] = useState<string | null>(null);
  const [showStudy,setShowStudy]=useState(false);
  const [showDrawings,setShowDrawings]=useState(false);
  const [drawings,setDrawings]=useState<(string|undefined)[]>([]);
  useEffect(()=>{
    if (!showDrawings) return;
    const frame=window.requestAnimationFrame(()=>{
      setDrawings(['front','back'].map(side=>renderAssemblyPreview(pattern,0,'construction',side as 'front'|'back')));
    });
    return ()=>window.cancelAnimationFrame(frame);
  },[showDrawings,pattern]);
  const studyAvailable=!!supportedLoft(pattern);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [fallbackAngle, setFallbackAngle] = useState(0);
  // Never carry the previous scene's ready flag into a new project or pose.
  const sceneId=useMemo(()=>Symbol(),[pattern,pose,atelier,Boolean(webglError)]);
  const [renderedScene,markRendered]=useState<symbol>();
  const sceneReady=renderedScene===sceneId;
  const assemblyLabel=atelier&&explodeFactor>.01 ? 'Exploded assembly' : status.pressure ? (pose==='relaxed'?'Estimated fill':'Before filling') : status.kind==='technical' ? 'Technical flat' : garment
    ? (pose === 'relaxed' ? 'Approximate worn drape' : 'Construction assembly')
    : 'Approximate assembly';

  const staticPreview = useMemo(() => {
    if (webglError) return renderAssemblyPreview(pattern, fallbackAngle, pose);
    return atelier?undefined:safePreviewUrl(pattern.finishedPreviewImageUrl);
  }, [webglError, pattern, fallbackAngle, pose]);

  // Refs synced to animation loop
  const explodeRef = useRef(0);
  const autoRotateRef = useRef(false);
  const showSeamRef = useRef(!fittedView);
  const selectedKeyRef = useRef<string | null>(selectedPieceKey);
  const onSelectRef = useRef(pickCopy);
  const requestRenderRef = useRef<() => void>(() => {});
  const focusTriggerRef = useRef<() => void>(() => {});
  const resetViewRef = useRef<() => void>(() => {});
  const nudgeViewRef = useRef<(key: string) => void>(() => {});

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
    onSelectRef.current = pickCopy;
  }, [onSelectPiece,pattern,atelier,layer,item]);

  useEffect(() => {
    selectedKeyRef.current = selectedPieceKey;
    if(!atelier)focusTriggerRef.current();
    setExplain(false);
    requestRenderRef.current();
  }, [selectedPieceKey, focusTriggerNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if(webglError)return;
    if (!container) return;

    setHoveredPieceName(null);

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
        alpha: atelier,
        powerPreference: 'high-performance',
      });
      // Cap pixels first on smaller GPUs. Software WebGL gets a lower-cost
      // textile shader and never renders a room-reflection cube map.
      const ratio=Math.min(window.devicePixelRatio || 1, software ? 1 : 1.65);
      renderer.setPixelRatio(ratio);
      renderer.setSize(container.clientWidth || 640, container.clientHeight || 480);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = fittedView ? 1.02 : 1.08;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;

      const scene = new THREE.Scene();
      scene.background = atelier ? null : new THREE.Color('#F6F2F3');
      scene.fog = new THREE.Fog('#FAF6F8', 6, 16);

      // Procedural PMREM studio environment so silk, plush, twill, and mauve trim catch soft reflections
      let envRT:THREE.WebGLRenderTarget|undefined;
      if(!software){
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        scene.environmentIntensity = fittedView ? .29 : .65;
        roomEnv.dispose();
        pmrem.dispose();
      }

      // 3-point warm key + cool fill + mauve rim light rig
      const hemi = new THREE.HemisphereLight('#FFF9F1', '#9d838f', software?1.25:.56);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight('#FFF1E5', software?1.95:1.67);
      keyLight.position.set(-2.0, 3.9, 1.9);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.setScalar(software ? 512 : 1024);
      Object.assign(keyLight.shadow.camera,{left:-1,right:1,top:1.5,bottom:-1,near:.1,far:9});
      keyLight.shadow.camera.updateProjectionMatrix();
      keyLight.shadow.bias = -.0003;
      keyLight.shadow.normalBias = .002;
      keyLight.shadow.intensity = .50;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight('#F6DBEC', 1.02);
      rimLight.position.set(2.6, 2.2, -2.8);
      scene.add(rimLight);
      // Dark suiting absorbs the overhead key. A low side fill reveals
      // the front roll, welt edges and trouser creases on software GPUs.
      if(construction==='tailoring'){
        const fill=new THREE.DirectionalLight('#e3ebff',software?1.35:.75);
        fill.position.set(3,1.1,4.6);
        scene.add(fill);
      }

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
      const sourceByKey=new Map(pattern.pieces.map(piece=>[piece.pieceKey,piece]));
      const interactiveMeshes: THREE.Mesh[] = [];
      const bankDrivers:((v:number)=>void)[]=[];
      const tapes:{mesh:THREE.Mesh;empty:THREE.BufferGeometry;full:THREE.BufferGeometry}[]=[];
      const hardware: {host:number;zip:ReturnType<typeof createOpenings>}[]=[];
      const cutaway=new THREE.Plane(new THREE.Vector3(0,0,-1),0);
      const clipping=[cutaway];
      const disposableGeos: THREE.BufferGeometry[] = [discGeo, ringGeo, shadowPlane.geometry, ground.geometry];
      const disposableMats: THREE.Material[] = [discMat, ringMat, shadowPlane.material as THREE.Material, ground.material];
      const disposableTextures: THREE.Texture[] = [shadowTex];

      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      const swatches=new Map<Piece3DMaterialFinish,ReturnType<typeof createTextileTextures>>();

      pattern.pieces.forEach((piece) => {
        const surface=buildAssemblyPiece(pattern,piece,globalScaleFactor,pose);
        if(surface.schematic)throw Error('No sewn pose is available.');
        const {instances,scale}=surface;
        for(const copy of surface.copies??[surface])disposableGeos.push(copy.geometry,copy.seamLineGeometry);

        const finish=pieceFinish(pattern,piece);
        let maps=swatches.get(finish);
        if(!maps){
          maps=createTextileTextures(finish,maxAniso);
          swatches.set(finish,maps);
          disposableTextures.push(maps.diffuse,maps.bump);
        }
        const stock=textileAppearance[finish];
        const dye=new THREE.Color(pieceColor(piece,pattern));
        const sheer=piece.materialGroup==='Organza';
        const baseMaterial={
          transparent:sheer,opacity:sheer ? .57 : 1,depthWrite:!sheer,
          color:dye,
          map:maps.diffuse,
          bumpMap:maps.bump,
          bumpScale:globalScaleFactor*stock.relief,
          roughness:stock.roughness,
          metalness:0,

          emissive: new THREE.Color('#000000'),
          emissiveIntensity: 0,
          side: THREE.DoubleSide,
        };
        const mat = software?new THREE.MeshStandardMaterial(baseMaterial):new THREE.MeshPhysicalMaterial({
          ...baseMaterial, sheen:stock.sheen,
          sheenRoughness:finish==='satin-silk' ? .35 : .85,
          sheenColor:dye.clone().lerp(new THREE.Color('#f4e9e4'),.15),
        });
        mat.userData.sheer=sheer;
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
          const {geometry,seamLineGeometry}=surface.copies?.[index]??surface;
          const copy=index%piece.cutQty;
          // Paired cuts can belong to different seams. Keep dye and weave
          // shared but allow either copy to be illuminated independently.
          const individual=atelier && copy!==0;
          const mesh = new THREE.Mesh(geometry,individual?mat.clone():mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.position.copy(posOffset);
          mesh.rotation.copy(rotEuler);
          mesh.scale.copy(fabricInstanceScale(scale,instances[index]));
          mesh.userData = {
            pieceKey: piece.pieceKey,
            pieceName: piece.name,copy,
            baseColorHex: pieceColor(piece, pattern),
          };

          const seamLine = new THREE.Line(seamLineGeometry,individual?seamMat.clone():seamMat);
          if(individual)disposableMats.push(mesh.material,seamLine.material);
          seamLine.visible = showSeamRef.current;
          mesh.add(seamLine);
          const d=pattern.draftSpec?.componentDesign;
          if(d?.drafting&&geometry.userData.freeEdges?.length){
            const edges=d.finishes.filter(f=>f.edge.panel===piece.pieceKey&&f.edge.copy===copy);
            const trim=edges.length&&edges.every(f=>f.treatment==='bind'&&f.allowanceMm===0)?
              bindingMesh(geometry,globalScaleFactor):undefined;
            if(trim){
              const tint=dye.clone().lerp(new THREE.Color('#ede0d4'),.09);
              const face=new THREE.MeshStandardMaterial({color:tint,side:THREE.DoubleSide,roughness:.86});
              const stitch=new THREE.LineBasicMaterial({color:tint.clone().lerp(new THREE.Color('#fbeade'),.32)});
              const border=new THREE.Mesh(trim.tape,face),row=new THREE.LineSegments(trim.thread,stitch);
              border.userData.detail=row.userData.detail=true;
              mesh.add(border,row);
              disposableMats.push(face,stitch);
              disposableGeos.push(trim.tape,trim.thread);
            }
          }
          if ((index === 0 || mirrorZ || Boolean(pattern.draftSpec?.componentDesign?.bomber)) && details.length) {
            const threads=new Map<string,THREE.LineBasicMaterial>();
            const trims=new Map<string,THREE.MeshBasicMaterial>();
            for (const line of details) {
              const color:string=line.userData.threadColor ?? '#442E3A';
              if(line.userData.trimEdge){
                let material=trims.get(color);
                if(!material){
                  material=new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,toneMapped:false});
                  trims.set(color,material);disposableMats.push(material);
                }
                const detail=new THREE.Mesh(line,material);
                detail.userData.detail=true;
                mesh.add(detail);
                continue;
              }
              let thread=threads.get(color);
              if (!thread) {
                thread=new THREE.LineBasicMaterial({color});
                threads.set(color,thread); disposableMats.push(thread);
              }
              const detail=new THREE.Line(line,thread);
              detail.userData.detail=true;
              mesh.add(detail);
            }
          }

          for(const part of mountedHardware(geometry,globalScaleFactor)){
            const material=new THREE.MeshStandardMaterial(part.geometry.userData.drawcordKind?
              {color:part.color,roughness:.85,side:THREE.DoubleSide}:
              {color:part.color,roughness:.36,metalness:.45});
            const detail=new THREE.Mesh(part.geometry,material);
            detail.castShadow=true;detail.userData.detail=true;mesh.add(detail);
            disposableMats.push(material);disposableGeos.push(part.geometry);
          }
          const driver=lapDriver(geometry);
          if(driver){
            bankDrivers.push(driver.apply);
            for(const cap of driver.buttons){
              const material=new THREE.MeshStandardMaterial({color:cap.color,roughness:.38,metalness:.46});
              const part=new THREE.Mesh(cap.base,material);
              part.matrixAutoUpdate=false;part.matrix.copy(cap.set(0));part.userData.detail=true;
              part.castShadow=true;mesh.add(part);
              bankDrivers.push(value=>{part.matrix.copy(cap.set(value));part.matrixWorldNeedsUpdate=true});
              disposableMats.push(material);disposableGeos.push(cap.base);
            }
          }
          for(const film of (geometry.userData.elastic??[]) as LoopFilm[]) {
            const empty=elasticGeometry(film.relaxed),full=elasticGeometry(film.loaded);
            const rib=new THREE.MeshStandardMaterial({color:'#d6bca3',roughness:.81,side:THREE.DoubleSide});
            const row=new THREE.Mesh(empty,rib);
            row.castShadow=true;row.receiveShadow=true;row.userData.detail=true;
            mesh.add(row);tapes.push({mesh:row,empty,full});
            disposableGeos.push(empty,full);disposableMats.push(rib);
          }
          if(geometry.userData.openings?.length) {
            const zip=createOpenings(geometry,globalScaleFactor);
            hardware.push({host:hosts.indexOf(piece.pieceKey+':'+copy),zip});
            mesh.add(zip.group);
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
      const {azimuth,elevation}=pattern.draftSpec?.componentDesign?.freeform?{azimuth:.28,elevation:.11}:plushCamera(pattern.draftSpec?.componentDesign);
      const homeDirection = stuffed ? new THREE.Vector3(Math.sin(azimuth),Math.tan(elevation),Math.cos(azimuth)).normalize()
        : new THREE.Vector3(garment ? .24 : .55,garment ? .17 : .36,.91).normalize();
      // A flat arrangement of stuffed arms takes only a fraction of its
      // bounding sphere. Fit the sewn vertices in the home camera frame.
      const right = new THREE.Vector3().crossVectors(camera.up,homeDirection).normalize();
      const up = new THREE.Vector3().crossVectors(homeDirection,right);
      // The rest pose remains the source for framing after any resize, even
      // when the pattern is currently exploded, spinning or laid flat.
      const restMatrices=interactiveMeshes.map(m=>m.matrixWorld.clone());
      if(atelier)spreadLayers(pattern,pieceInstances);
      const fitHome = (fan=false) => {
        if (!fittedView) return fitDistance(modelSphere.radius);
        const vertical = Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
        const horizontal = vertical*camera.aspect;
        let distance = .65;
        for (const [index,mesh] of interactiveMeshes.entries()) {
          const positions = mesh.geometry.getAttribute('position');
          for (let i=0; i<positions.count; i++) {
            _vecA.fromBufferAttribute(positions,i).applyMatrix4(restMatrices[index]).sub(modelCenter);
            if(fan)_vecA.addScaledVector(pieceInstances[index].explodeVec,.86*modelGroup.scale.x);
            const projected = Math.max(Math.abs(_vecA.dot(right))/horizontal,Math.abs(_vecA.dot(up))/vertical);
            distance = Math.max(distance,_vecA.dot(homeDirection)+projected*1.22);
          }
        }
        return distance;
      };
      let restingDistance=fitHome();
      const motion=ringMotion(pattern,globalScaleFactor,interactiveMeshes,pose);
      if(motion)modelGroup.add(motion.group);
      const defaultCamPos = modelCenter.clone().addScaledVector(homeDirection, restingDistance);
      camera.position.copy(defaultCamPos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(modelCenter);
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      controls.enableDamping = !software && !reducedMotion.matches;
      controls.dampingFactor = 0.08;
      controls.minDistance = 0.65;
      controls.maxDistance = Math.max(5.5, fitDistance(modelSphere.radius) * 3);
      controls.maxPolarAngle = Math.PI * .92;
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
        if (!key || atelier) {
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

      nudgeViewRef.current = (key) => {
        isFocusing = false;
        switch (key) {
          case 'ArrowLeft': controls.rotateLeft(Math.PI / 12); break;
          case 'ArrowRight': controls.rotateLeft(-Math.PI / 12); break;
          case 'ArrowUp': controls.rotateUp(Math.PI / 18); break;
          case 'ArrowDown': controls.rotateUp(-Math.PI / 18); break;
          case '+': case '=': controls.dollyIn(1 / 1.15); break;
          case '-': controls.dollyOut(1 / 1.15); break;
        }
        scheduleRender();
      };

      // Update piece highlight visuals & exploded offset
      let lastShadowPose='', lastShadowExplode=-1;
      let lastView='',lastOpen=-1;
      function frameView(view:string,fan:number) {
        const direction = view==='back'?new THREE.Vector3(0,.12,-1):
          view==='side'?new THREE.Vector3(1,.08,.015):
          view==='front'?new THREE.Vector3(0,.04,1):
          view==='inside'?new THREE.Vector3(.23,.58,1):
          view==='opening'?new THREE.Vector3(.12,1,.35):homeDirection.clone();
        direction.normalize();
        const visible=interactiveMeshes.filter(m=>m.visible);
        const box=new THREE.Box3();
        for(const mesh of visible){
          if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
          mesh.updateWorldMatrix(true,false);
          box.union(_box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
        }
        if(box.isEmpty())return;
        const target=box.getCenter(new THREE.Vector3());
        const xAxis=new THREE.Vector3().crossVectors(camera.up,direction).normalize();
        const yAxis=new THREE.Vector3().crossVectors(direction,xAxis);
        const vertical=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
        let distance=.65;
        for(const m of visible){
          const pos=m.geometry.getAttribute('position');
          for(let i=0;i<pos.count;i++){
            _vecA.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld).sub(target);
            const projected=Math.max(Math.abs(_vecA.dot(xAxis))/camera.aspect,Math.abs(_vecA.dot(yAxis)))/vertical;
            distance=Math.max(distance,_vecA.dot(direction)+projected*1.22);
          }
        }
        controls.maxDistance=Math.max(6,distance*3);
        if(controls.maxDistance+4>camera.far){
          camera.far=controls.maxDistance+8;
          camera.updateProjectionMatrix();
        }
        controls.target.copy(target);
        camera.position.copy(target).addScaledVector(direction,distance);
        pedestalGroup.visible=fan<.02&&!poseOptions.current.item&&poseOptions.current.stance!=='seated';
        isFocusing=false;
      }
      const syncPieceStates = () => {
        const activeKey = selectedKeyRef.current;
        const expVal = explodeRef.current;
        const showSeams = showSeamRef.current;
        const join=joinRef.current;
        const {projection,item,opening,stance,showForm,access,loaded}=poseOptions.current;
        const inside=projection==='inside'&&(!fabrics.includes('Lining')||!!status.openings);
        renderer.clippingPlanes=inside?clipping:[];
        const fan=THREE.MathUtils.smootherstep(expVal,0,1);
        const view=[projection,item,stance,showForm,expVal,access,loaded].join(':');
        const drawingState=[activeKey,join?.id,layerRef.current,view,opening].join(':');
        if(drawingState!==lastShadowPose || expVal!==lastShadowExplode) {
          renderer.shadowMap.needsUpdate=true;
          lastShadowPose=drawingState;
          lastShadowExplode=expVal;
        }
        for(const update of bankDrivers)update(opening);
        for(const tape of tapes)tape.mesh.geometry=loaded?tape.full:tape.empty;
        if(lastOpen!==opening||lastView!==view)for(const {host,zip} of hardware)zip.set(host===access?opening:0);
        lastOpen=opening;
        if(motion){
          motion.group.visible=layerRef.current==='all'&&expVal===0;
          motion.set(stance,opening,showForm);
        }
        const updatedMats = new Set<THREE.Material>();

        for (const inst of pieceInstances) {
          if(atelier) {
            const piece=sourceByKey.get(inst.pieceKey)!;
            const concealed=construction==='tailoring'&&piece.fabricZone==='Interfacing'&&!activeKey&&layerRef.current==='all'&&!expVal;
            const visible=!concealed&&(!item||inst.pieceKey.startsWith(item+'.'))&&
              inLayer(piece,inst.mesh.userData.copy,layerRef.current,activeKey,join);
            inst.mesh.visible=visible;
            if(!visible)continue;
          }
          const role=selectionRole(inst.pieceKey,inst.mesh.userData.copy,activeKey,join);
          const isSelected=role==='primary',isMate=role==='mate';
          const isDimmed = activeKey !== null && !isSelected && !isMate;
          if(atelier){
            inst.mesh.position.copy(inst.basePos).addScaledVector(inst.explodeVec,fan*.86);
          }else{
            _vecC.copy(inst.basePos).addScaledVector(inst.explodeVec,expVal+(isSelected ? .14 : 0));
            inst.mesh.position.copy(_vecC);
            inst.mesh.scale.copy(inst.baseScale).multiplyScalar(isSelected?1.045:1);
          }
          if (inst.seamLine) {
            inst.seamLine.visible = (showSeams || (atelier&&(isMate||isSelected)));
            if(atelier){
              const stroke=inst.seamLine.material as THREE.LineBasicMaterial;
              stroke.color.set(isSelected?'#ffb679':isMate?'#66e5cf':'#532941');
              stroke.opacity=isSelected||isMate?1:.55;
            }
          }

          const mat = inst.mesh.material as THREE.MeshStandardMaterial;
          if (!updatedMats.has(mat)) {
            updatedMats.add(mat);
            mat.emissive.set(isSelected?'#e7803d':isMate?'#257e70':'#000000');
            mat.emissiveIntensity=isSelected ? .45 : isMate ? .37 : 0;
            mat.opacity=isDimmed ? .20 : mat.userData.sheer ? .57 : 1;
            mat.transparent=mat.opacity<1;
            mat.depthWrite=!mat.transparent;
          }
        }
        if(atelier&&lastView!==view){frameView(projection,fan);lastView=view;}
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
        const hits = raycaster.intersectObjects(interactiveMeshes.filter(mesh=>mesh.visible),false)
          .filter(hit=>!renderer.clippingPlanes.length||cutaway.distanceToPoint(hit.point)>=0);
        if (hits.length > 0) {
          renderer.domElement.style.cursor = 'pointer';
          const {pieceName,pieceKey,copy}=hits[0].object.userData;
          const n=sourceByKey.get(pieceKey)?.cutQty??1;
          setHoveredPieceName(String(pieceName||'')+(n>1?' · Copy '+(copy+1)+' of '+n:''));
        } else {
          renderer.domElement.style.cursor = 'grab';
          setHoveredPieceName(null);
        }
      };

      const onPointerLeave = ()=>setHoveredPieceName(null);
      const onContextLost=()=>{
        cancelAnimationFrame(playFrame.current);
        setAutoRotate(false);
        setExplodeFactor(0);
        setWebglError('The graphics context was interrupted.');
      };
      renderer.domElement.addEventListener('webglcontextlost',onContextLost);
      const onPointerUp = (e: PointerEvent) => {
        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (dist > 6) return;
        updatePointerNdc(e);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(interactiveMeshes.filter(mesh=>mesh.visible),false)
          .filter(hit=>!renderer.clippingPlanes.length||cutaway.distanceToPoint(hit.point)>=0);
        if (hits.length > 0) {
          const hitKey = String(hits[0].object.userData.pieceKey || '');
          if (hitKey) {
            onSelectRef.current(hitKey,hits[0].object.userData.copy);
          }
        } else {
          onSelectRef.current(null);
        }
      };

      renderer.domElement.addEventListener('pointerleave', onPointerLeave);
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      if (!software) {
        renderer.compile(scene, camera);
      }

      const drawSize = renderer.getSize(new THREE.Vector2());
      const isVisible = () => !document.hidden && container.clientWidth > 0 && container.clientHeight > 0;
      const ro = new ResizeObserver(() => scheduleRender());
      ro.observe(container);

      // Coalesced on-demand animation loop + software-WebGL afterDraw gating
      let rafId = 0;
      let pollTimeoutId = 0;
      let paintFrame = 0;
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
            pollTimeoutId = window.setTimeout(done, 4);
          }
        };
        pollTimeoutId = window.setTimeout(poll, 5);
      };

      let firstFrame = true;
      const drawFrame = (now: number) => {
        rafId = 0;
        if (disposed) return;
        if (!isVisible()) {
          renderBusy = false;
          return;
        }

        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w !== drawSize.x || h !== drawSize.y) {
          const oldDistance = restingDistance;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          const homeDistance = restingDistance=fitHome();
          lastView='';
          lastShadowExplode=-1;
          controls.maxDistance = Math.max(5.5, homeDistance * 3);
          defaultCamPos.copy(modelCenter).addScaledVector(homeDirection, homeDistance);
          camera.position.sub(controls.target).multiplyScalar(homeDistance / oldDistance).add(controls.target);
          renderer.setSize(w, h);
          drawSize.set(w, h);
        }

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
          controls.rotateLeft(dt*.45);
          keepAnimating = true;
        }

        const controlsMoving = controls.update();
        if (controlsMoving && !software) {
          keepAnimating = true;
        }

        if(renderer.clippingPlanes.length)cutaway.setFromNormalAndCoplanarPoint(
          camera.getWorldDirection(_vecA),controls.target);
        try {renderer.render(scene, camera);} catch {onContextLost();return;}

        const finishDraw = () => {
          renderBusy = false;
          if (firstFrame && !disposed) {
            // The first draw's GPU fence must signal before scheduling the
            // paint. Do not mark a newly mounted, still empty canvas ready.
            paintFrame=requestAnimationFrame(()=>{
              if(!disposed){
                markRendered(sceneId);
              }
            });
            firstFrame = false;
          }
          if (!disposed && (renderDirty || keepAnimating)) {
            renderDirty = false;
            scheduleRender();
          }
        };

        if (software || firstFrame) {
          afterDraw(finishDraw);
        } else {
          finishDraw();
        }
      };

      function scheduleRender() {
        if (disposed || !isVisible()) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        if (rafId !== 0) return;
        renderBusy = true;
        renderDirty = false;
        rafId = requestAnimationFrame(drawFrame);
      }
      document.addEventListener('visibilitychange', scheduleRender);
      requestRenderRef.current = scheduleRender;

      if (!atelier && selectedKeyRef.current) {
        computeSelectionFocus();
      }
      scheduleRender();

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        clearTimeout(pollTimeoutId);
        cancelAnimationFrame(paintFrame);
        ro.disconnect();
        document.removeEventListener('visibilitychange', scheduleRender);
        renderer.domElement.removeEventListener('webglcontextlost',onContextLost);
        renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        controls.dispose();
        motion?.dispose();
        for(const {zip} of hardware)zip.dispose();
        disposableGeos.forEach((g) => g.dispose());
        disposableMats.forEach((m) => m.dispose());
        disposableTextures.forEach((t) => t.dispose());
        envRT?.dispose();
        keyLight.shadow.dispose();
        renderer.dispose();
        requestRenderRef.current=()=>{};
        resetViewRef.current=()=>{};
        focusTriggerRef.current=()=>{};
        nudgeViewRef.current=()=>{};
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
  }, [pattern,pose,garment,atelier,Boolean(webglError)]);

  const posePicker = status.pressure?<div className="assembly-pose" role="group" aria-label="Fill state">
    <IconButton label="Toggle stuffing" tip="above" aria-pressed={pose==='relaxed'} onClick={()=>onPoseChange(pose==='relaxed'?'construction':'relaxed')}>
      <Wind aria-hidden/>
    </IconButton>
  </div>:garment && <div className="assembly-pose" role="group" aria-label="Garment pose">
    <IconButton label="Worn drape" tip="above" aria-pressed={pose === 'relaxed'} onClick={() => onPoseChange('relaxed')}>
      <Shirt aria-hidden />
    </IconButton>
    <IconButton label="Construction" tip="above" aria-pressed={pose === 'construction'} onClick={() => onPoseChange('construction')}>
      <Box aria-hidden />
    </IconButton>
  </div>;

  return (
    <div className="assembly-viewer" data-atelier={atelier || undefined}>
      <div className="assembly-caption">
        <span>{assemblyLabel}{webglError ? ' · Static view' : ''}</span>
        {atelier && !webglError && <div className="assembly-choices">
          {garments.length>1&&<select aria-label="Inspect garment" value={item} onChange={e=>{
            setItem(e.target.value);setLayer('all');onSelectPiece(null);
          }}>
            <option value="">Full outfit</option>
            {garments.map(([key,name])=><option value={key} key={key}>{name}</option>)}
          </select>}
          <select aria-label="Assembly view" value={projection} onChange={event=>{
            const next=event.target.value;
            setAutoRotate(false);setProjection(next);
            setLayer(next==='inside'&&fabrics.includes('Lining')?'Lining':'all');
            onSelectPiece(null);
          }}>
            <option value="orbit">Orbit</option>
            <option value="front">Front</option>
            <option value="side">Side</option>
            <option value="back">Back</option>
            <option value="inside">{fabrics.includes('Lining')?'Inside · lining':'Inside · section'}</option>
            {!!status.openings&&<option value="opening">Top</option>}
          </select>
          <select aria-label="Select a piece in the assembly" value={selectedPieceKey??''} onChange={event=>pickCopy(event.target.value||null)}>
            <option value="">All pieces</option>
            {pattern.pieces.map(piece=><option key={piece.pieceKey} value={piece.pieceKey}>{piece.name}{selectedPieceKey===piece.pieceKey&&piece.cutQty>1?' · '+(selectedCopy+1):''}</option>)}
          </select>
          {join && <select aria-label="Show joined pieces" value={join.id} onChange={event=>{
            const next=joins.find(j=>j.id===event.target.value)!;
            setSelectedCopy((next.a.piece===selectedPieceKey?next.a:next.b).copy);
            setJoinId(next.id);
          }}>
            {joins.map((candidate,index)=><option key={candidate.id} value={candidate.id}>↔ {mateName(candidate)} · {index+1} · {candidate.id}</option>)}
          </select>}
          {guide&&<IconButton label="How to sew this seam" aria-haspopup="dialog" onClick={()=>setExplain(true)}><BookOpen aria-hidden/></IconButton>}
          {selectedPieceKey&&<IconButton label="Clear piece selection" onClick={()=>onSelectPiece(null)}><X aria-hidden/></IconButton>}
        </div>}
        {!atelier && selectedPieceKey && <strong>{pattern.pieces.find(piece => piece.pieceKey === selectedPieceKey)?.name}</strong>}
        {!atelier && !selectedPieceKey && hoveredPieceName && <strong>{hoveredPieceName}</strong>}
      </div>
      <div className="assembly-scene">
        {atelier&&showLayer!=='all'&&!webglError&&<button type="button" className="fabric-filter-clear" aria-label="Show all layers" onClick={()=>{setLayer('all');if(projection==='inside')setProjection('orbit');}}>
          {showLayer==='pair' ? (join?'Seam pair':'Selected piece') : showLayer} <X size={14} aria-hidden/>
        </button>}
        {atelier&&hoveredPieceName&&!selectedPieceKey&&<span className="assembly-hit">{hoveredPieceName}</span>}
        {staticPreview && <img src={staticPreview} className="assembly-placeholder" alt={webglError ? `Assembly of ${pattern.title}` : ''} />}
        {!webglError && !sceneReady && !staticPreview && <span className="assembly-building" role="status" aria-label="Preparing assembly"><PatternMark animated/></span>}
        {!webglError && <div ref={mountRef} className="assembly-webgl" data-ready={sceneReady || undefined}
          role="group" tabIndex={0} aria-label="Interactive assembly. Use arrow keys to rotate and plus or minus to zoom."
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-'].includes(event.key)) return;
            event.preventDefault();
            nudgeViewRef.current(event.key);
          }} />}
        {showStudy && studyAvailable && <LoftSimulation key={pattern.id} pattern={pattern} onClose={() => setShowStudy(false)} />}
      </div>
      {atelier&&!webglError&&<div className="assembly-scrub">
        {openable ? <>
          {hosts.length>1?<select aria-label="Choose opening" value={access} onChange={e=>{
            inspectOpening(Number(e.target.value));setOpening(0);
          }}>{hosts.map((host,index)=>{
            const w=windows.find(w=>w.panel+':'+w.copy===host)!;
            return <option value={index} key={host}>{w.kind==='pocket'?'Pocket':'Zipper'} · {index+1}</option>;
          })}</select>:<button type="button" aria-pressed={opening===0} onClick={()=>setOpening(0)}>{openable}</button>}
          <div className="assembly-track">
            <input type="range" aria-label={openable+' travel'} aria-valuetext={openingLabel} min={0} max={1000}
              value={Math.round(opening*1000)} onChange={e=>{
                if(!opening||explodeFactor)inspectOpening(access);
                setOpening(Number(e.target.value)/1000);
              }}/>
          </div>
          <button type="button" aria-label="Open fully" onClick={()=>{
            inspectOpening(access);setOpening(1);
          }}>{opening?openingLabel:'Open'}</button>
        </>:<>
          <button type="button" aria-label="Show exploded assembly" aria-pressed={explodeFactor===1} onClick={()=>moveTo(1)}><Layers aria-hidden/>Explode</button>
          <div className="assembly-track">
            <input type="range" aria-label="Assembly progress" aria-valuetext={assemblyLabel} min={0} max={1000} step={1}
              value={Math.round(1000*(1-explodeFactor))} onChange={e=>{
                cancelAnimationFrame(playFrame.current);setAutoRotate(false);setExplodeFactor(1-Number(e.target.value)/1000);
              }}/>
          </div>
          <button type="button" aria-pressed={explodeFactor===0} onClick={()=>moveTo(0)}><Box aria-hidden/>{status.kind==='technical'?'Joined':'Sewn'}</button>
        </>}
      </div>}
      <div className="assembly-dock" aria-label="Assembly tools" role="group">
        {atelier&&onShowPattern&&<IconButton label="Open flat cuts in Pattern" tip="above" onClick={onShowPattern}><PanelsTopLeft aria-hidden/></IconButton>}
        {atelier&&loops.length>0&&!webglError&&<IconButton label={loaded?'Relax elastic loops':'Stretch loops to load size'}
          tip="above" aria-pressed={loaded} onClick={()=>{
            const selected=loops[0];
            setAutoRotate(false);setProjection(selected.copy?'back':'front');
            setLayer('all');setLoaded(!loaded);
          }}><Ruler aria-hidden/></IconButton>}
        {atelier&&fitting&&!webglError&&<IconButton label="Check fit and posture" tip="above" aria-haspopup="dialog"
          onClick={()=>setShowFit(true)}><Ruler aria-hidden/></IconButton>}
        {atelier&&openable&&!webglError&&<IconButton label="Show exploded assembly" tip="above" aria-pressed={explodeFactor>.5}
          onClick={()=>moveTo(explodeFactor>.5?0:1)}><Layers aria-hidden/></IconButton>}
        {atelier&&!webglError&&(fabrics.length>1||selectedPieceKey)&&
          <label className="studio-icon fabric-filter" data-active={layer!=='all'} title="Isolate fabric layers">
            <Blend aria-hidden/>
            <select aria-label="Isolate fabric layers" value={showLayer} onChange={event=>{
              const value=event.target.value as LayerFilter;
              if(value!=='pair'&&value!=='all')onSelectPiece(null);
              setHoveredPieceName(null);setLayer(value);
            }}>
              <option value="all">All layers</option>
              {selectedPieceKey&&<option value="pair">{join?'Only this seam pair':'Only the selected piece'}</option>}
              {fabrics.map(zone=><option key={zone} value={zone}>{zone} only</option>)}
            </select>
          </label>}
        {posePicker}
        {pattern.draftSpec?.componentDesign?.bomber && <IconButton label="Front and back drawings" tip="above"
          aria-haspopup="dialog" onClick={()=>setShowDrawings(true)}><ScanLine aria-hidden /></IconButton>}
        {studyAvailable && <IconButton label="Study fabric" tip="above" aria-pressed={showStudy} onClick={() => setShowStudy(open => !open)}><Wind aria-hidden /></IconButton>}
        {webglError ? (
          <>
            <IconButton label="Turn" tip="above" onClick={()=>setFallbackAngle(angle => (angle + 1) % 4)}><RotateCw aria-hidden /></IconButton>
            <IconButton label="Retry 3D" tip="above" onClick={()=>setWebglError(null)}><RotateCcw aria-hidden/></IconButton>
          </>
        ) : <>
          {(atelier||!controlsCollapsed) && <>
            {!atelier&&<label className="assembly-explode" title="Explode assembled pieces">
              <Layers size={17} aria-hidden />
              <input type="range" min={0} max={1} step={0.05} value={explodeFactor} className="mauve-slider"
                aria-label="Explode assembled pieces" onChange={event => setExplodeFactor(Number(event.target.value))} />
            </label>}
              <IconButton label="Spin" tip="above" aria-pressed={autoRotate} onClick={() => setAutoRotate(spinning => !spinning)}><RotateCw aria-hidden /></IconButton>
              <IconButton label="Seams" tip="above" aria-pressed={showSeamLines} onClick={() => setShowSeamLines(shown => !shown)}><Scissors aria-hidden /></IconButton>
            <IconButton label="Reset 3D camera & selection" tip="above" onClick={() => {
              onSelectPiece(null);
              setLayer('all');setLoaded(false);setProjection('orbit');setOpening(0);setAccess(0);setStance('standing');setShowForm(false);setItem('');
              setAutoRotate(false);
              cancelAnimationFrame(playFrame.current);
              setExplodeFactor(0);
              resetViewRef.current();
            }}><RotateCcw aria-hidden /></IconButton>
          </>}
          {!atelier&&<IconButton label={controlsCollapsed ? 'Show 3D controls' : 'Hide 3D controls'} tip="above"
            aria-expanded={!controlsCollapsed} onClick={() => setControlsCollapsed(collapsed => !collapsed)}>
            {controlsCollapsed ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
          </IconButton>}
        </>}
      </div>
      {showFit&&fitting&&status.metrics&&<StudioSheet title="Fit and posture" onClose={()=>setShowFit(false)} className="assembly-seam-sheet">
        <div className="assembly-fit">
          <p>Estimated on a jointed form. The pattern stays fixed in every pose.</p>
          <div className="assembly-stance" role="group" aria-label="Wearer posture">
            {ring!.metrics.fit!.map(f=><button type="button" key={f.pose} aria-pressed={stance===f.pose}
              onClick={()=>{setStance(f.pose);setLayer('all');setExplodeFactor(0);setProjection(f.pose==='seated'?'side':'orbit');setShowFit(false);}}>
              {f.pose}
            </button>)}
          </div>
          <label><input type="checkbox" checked={showForm} onChange={e=>setShowForm(e.target.checked)}/> Show body form</label>
          <p>{fitting.source==='measured'?'Confirmed measurements':fitting.source==='sample'?'Sample measurements':'Estimated posture changes'}</p>
          <table>
            <thead><tr><th>Girth</th><th>Clearance</th><th>Target ease</th></tr></thead>
            <tbody>
              <tr><th>Waist</th><td>{mm(fitting.waistClearanceMm)}</td><td>{mm(fitting.waistEaseTargetMm)}</td></tr>
              <tr><th>Hip</th><td>{mm(fitting.hipClearanceMm)}</td><td>{mm(fitting.hipEaseTargetMm)}</td></tr>
            </tbody>
          </table>
          {Math.min(fitting.waistClearanceMm,fitting.hipClearanceMm)<0&&<p>Negative clearance means the fabric may pull in this pose. Check on a sample.</p>}
          <p>Standing simulation · {(100*status.metrics.rmsStrain).toFixed(1)}% RMS strain · {mm(status.metrics.penetrationMm)} maximum body penetration at mesh points.</p>
        </div>
      </StudioSheet>}
      {explain&&join&&guide&&<StudioSheet title={guide.step?.title??join.step} onClose={()=>setExplain(false)} className="assembly-seam-sheet">
        {!webglError&&<SeamRehearsal key={join.id} pattern={pattern} join={join} selected={selectedPieceKey}/>}
        <SeamDiagram guide={guide} selected={selectedPieceKey}/>
        <div className="assembly-edge-list">
          {guide.edges.map(({piece,copy,length},i)=><p key={i} data-active={selectionRole(piece.pieceKey,copy,selectedPieceKey,join)==='primary'}>
            <span>{piece.name}{piece.cutQty>1?' · '+(copy+1):''}</span><b>{formatLength(length,pattern.unitSystem)}</b>
          </p>)}
        </div>
        <p>{join.id} · Align the dots, then follow the highlighted edges.</p>
        {guide.step&&<p>{guide.step.instruction}</p>}
      </StudioSheet>}
      {showDrawings && <StudioSheet title="Front and back drawings" onClose={()=>setShowDrawings(false)}>
        {!drawings.length ? <p role="status">Preparing views from the draft…</p> :
          <div className="technical-drawings">{drawings.map((src,i)=><figure key={i}>
            {src && <img src={src} alt={i===0?'Front projection of the sewn pieces':'Back projection of the sewn pieces'} width="640" height="420" />}
            <figcaption>{i===0?'Front':'Back'}</figcaption>
          </figure>)}</div>}
      </StudioSheet>}
    </div>
  );
};
