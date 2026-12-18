import { useEffect, useRef } from 'react';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { spatialModel } from '../stitch/spatialModel';
import type { Study } from '../stitch/spatial';
import type { ConfirmedDraftSpec } from '../types/pattern';

type Projection = 'angle' | 'flat' | 'back';
type Stage = {
  pose:(fraction:number,station:number,part:number)=>void;
  view:(projection:Projection,zoom:number,reset:number)=>void;
};

export default function MechanismStage({spec,study,fraction,station,selected,projection,zoom,onPick,onFailure,onReady,reset}:{
  spec:ConfirmedDraftSpec;study:Study;fraction:number;station:number;selected:number;
  projection:Projection;zoom:number;onPick:(index:number)=>void;onFailure:()=>void;onReady:()=>void;reset:number;
}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const stage=useRef<Stage|undefined>(undefined);
  useEffect(()=>{
    const el=canvas.current!;
    if(!el.getContext('webgl2',{antialias:true,alpha:true})){onFailure();return;}
    let renderer:T.WebGLRenderer, model:ReturnType<typeof spatialModel>;
    try {
      model=spatialModel(spec,study);
      renderer=new T.WebGLRenderer({canvas:el,antialias:true,alpha:true});
    } catch {onFailure();return;}
    const {root,groups,eye,top}=model;
    const scene=new T.Scene(),bounds=new T.Box3();
    scene.add(root);
    for(const state of [0,.5,1]){
      model.pose(state,2);bounds.expandByObject(root);
    }
    if(study.lift) groups.forEach((_,i)=>{model.pose(1,2,i);bounds.expandByObject(root)});
    const size=bounds.getSize(new T.Vector3()), center=bounds.getCenter(new T.Vector3());
    const span=Math.max(1,size.length());
    const camera=new T.OrthographicCamera(-1,1,1,-1,.1,span*9);
    camera.position.copy(eye).normalize().multiplyScalar(3*span).add(center);
    camera.lookAt(center);
    const controls=new OrbitControls(camera,el);
    controls.target.copy(center);controls.enablePan=false;controls.enableZoom=false;
    controls.rotateSpeed=.64;
    controls.update();
    const warm=new T.DirectionalLight(0xffedd5,2.1);
    warm.position.set(-.55,1,1.7).multiplyScalar(span).add(center);
    warm.target.position.copy(center);
    warm.castShadow=true;
    Object.assign(warm.shadow.camera,{left:-span*.54,right:span*.54,top:span*.54,bottom:-span*.54,near:.01,far:4*span});
    warm.shadow.camera.updateProjectionMatrix();
    warm.shadow.mapSize.set(1024,1024);
    warm.shadow.normalBias=.31;warm.shadow.bias=-.00016;
    const cool=new T.DirectionalLight(0xe8f2ff,1.05);cool.position.set(1,.46,-.4);
    scene.add(warm,warm.target,cool,new T.HemisphereLight(0xfffeef,0xd4b3ab,1.6));
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=T.PCFShadowMap;
    renderer.setPixelRatio(Math.min(1.5,window.devicePixelRatio||1));
    let ready=false, frame=0,disposed=false,mag=1,active=-1,lastReset=-1;
    const render=()=>{
      frame=0;
      if(disposed||document.hidden||!el.clientWidth||!el.clientHeight)return;
      const aspect=el.clientWidth/el.clientHeight;
      camera.updateMatrixWorld();
      // Project all eight corners. Framing remains fixed across the slider
      // travel, with additional room for every orientation and phone shape.
      const v=camera.matrixWorld.elements;
      const extent=(i:number)=>Math.abs(v[i])*size.x+Math.abs(v[i+1])*size.y+Math.abs(v[i+2])*size.z;
      const half=Math.max(.546*extent(4)*el.clientHeight/Math.max(125,el.clientHeight-67),.546*extent(0)/aspect);
      camera.left=-half*aspect;camera.right=half*aspect;
      camera.top=half;camera.bottom=-half;
      camera.zoom=mag;
      camera.updateProjectionMatrix();
      try {renderer.render(scene,camera);} catch {onFailure();return;}
      if(!ready){ready=true;onReady();}
    };
    const draw=()=>{if(!frame&&!disposed) frame=requestAnimationFrame(render)};
    const resize=()=>{
      if(el.clientWidth&&el.clientHeight)renderer.setSize(el.clientWidth,el.clientHeight,false);
      draw();
    };
    const observer=new ResizeObserver(resize);
    observer.observe(el);
    const ray=new T.Raycaster();
    let start=[-5,-5];
    const down=(e:PointerEvent)=>{start=[e.clientX,e.clientY]};
    const up=(e:PointerEvent)=>{
      if(Math.hypot(e.clientX-start[0],e.clientY-start[1])>4)return;
      const b=el.getBoundingClientRect();
      ray.setFromCamera(new T.Vector2(2*(e.clientX-b.left)/b.width-1,1-2*(e.clientY-b.top)/b.height),camera);
      let obj:T.Object3D|undefined|null=ray.intersectObject(root,true)[0]?.object;
      while(obj&&!Number.isInteger(obj.userData.index))obj=obj.parent;
      if(obj)onPick(obj.userData.index);
    };
    const lost=(e:Event)=>{e.preventDefault();onFailure()};
    // Each group owns its emphasis material; shared colors must not cause
    // another component to highlight when selecting a stitch or fastener.
    const emphasis=groups.map(g=>{
      const variants=new Map<T.Material,T.MeshStandardMaterial>();
      g.traverse(obj=>{
        if(!(obj instanceof T.Mesh))return;
        const m:T.MeshStandardMaterial=obj.material;
        if(!variants.has(m))variants.set(m,m.clone());
        obj.material=variants.get(m);
      });
      return [...variants.values()];
    });
    stage.current={
      pose(p,station,index){
        model.pose(p,station,index);
        // Keep the current cutaway centered, including tall bottle travel.
        bounds.setFromObject(root);
        const target=bounds.getCenter(new T.Vector3());
        camera.position.add(target.clone().sub(controls.target));
        controls.target.copy(target);
        controls.update();
        bounds.getSize(size);
        if(index!==active){
          active=index;
          emphasis.forEach((parts,i)=>parts.forEach(m=>{
            m.emissive.set(i===index?0xffaf6d:0);
            m.emissiveIntensity=.09;
            const faded=index>=0&&i!==index;
            m.transparent=faded;
            m.depthWrite=!faded;
            m.opacity=faded?.22:1;
          }));
        }
        draw();
      },
      view(mode,scale,recenter){
        if(lastReset!==recenter){
          lastReset=recenter;
          const direction=mode==='angle'?eye:mode==='flat'?top:new T.Vector3(-eye.x,.3,-1);
          camera.position.copy(direction).normalize().multiplyScalar(span*3).add(controls.target);
          camera.lookAt(controls.target);
          controls.update();
        }
        mag=scale;
        draw();
      }
    };
    el.addEventListener('webglcontextlost',lost);
    el.addEventListener('pointerdown',down);
    el.addEventListener('pointerup',up);
    document.addEventListener('visibilitychange',draw);
    controls.addEventListener('change',draw);
    resize();
    return ()=>{
      disposed=true;cancelAnimationFrame(frame);observer.disconnect();
      document.removeEventListener('visibilitychange',draw);
      el.removeEventListener('pointerdown',down);
      el.removeEventListener('pointerup',up);
      el.removeEventListener('webglcontextlost',lost);
      controls.removeEventListener('change',draw);
      controls.dispose();
      emphasis.flat().forEach(m=>m.dispose());
      model.dispose();
      warm.shadow.dispose();
      renderer.dispose();
      stage.current=undefined;
    };
  },[spec,study,onPick,onFailure,onReady]);
  useEffect(()=>stage.current?.pose(fraction,station,selected),[fraction,station,selected,spec,study]);
  useEffect(()=>stage.current?.view(projection,zoom,reset),[projection,zoom,reset,spec,study]);
  return <canvas ref={canvas} role="img" aria-label={study.title+' in 3D. Drag to orbit or use the view controls. Tap a part to identify it.'}/>;
}
