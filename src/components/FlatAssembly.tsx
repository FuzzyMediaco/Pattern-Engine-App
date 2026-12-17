import {useEffect, useMemo, useRef, useState} from 'react';
import type {ConstructionJoin, Point2D, UniversalPatternBundle} from '../types/pattern';
import {joinPath, layoutCuts, selectionRole} from '../utils/unfoldAssembly';

const polyline=(points:Point2D[])=>points.map(p=>p.x+','+p.y).join(' ');

/** GPU-independent inspection. Reuses the physical slots and graph intervals
 * from the three-dimensional transition. No model-provided SVG is executed. */
export function FlatAssembly({pattern,selected,join,onPick}:{
  pattern:UniversalPatternBundle;
  selected:string|null;
  join?:ConstructionJoin;
  onPick:(key:string|null,copy?:number)=>void;
}){
  const ref=useRef<SVGSVGElement>(null);
  const [aspect,setAspect]=useState(1.2);
  useEffect(()=>{
    const element=ref.current;
    if(!element)return;
    const resize=new ResizeObserver(([{contentRect:{width,height}}])=>{
      if(width&&height)setAspect(width/height);
    });
    resize.observe(element);
    return ()=>resize.disconnect();
  },[]);
  const layout=useMemo(()=>layoutCuts(pattern.pieces,aspect),[pattern,aspect]);
  const w=layout.width*1.06,h=layout.height*1.06;
  return <svg ref={ref} width="100%" height="100%" role="img" aria-label="Physical cuts and their selected seam"
    viewBox={[-w/2,-h/2,w,h].join(' ')} onClick={()=>onPick(null)}>
    {layout.cuts.map(({piece,copy,x,y,cx,cy})=>{
      const key=piece.pieceKey;
      const outline=piece.seamAllowanceVerticesMm?.length?piece.seamAllowanceVerticesMm:piece.verticesMm;
      const rails=join?[join.a,join.b].filter(e=>e.piece===key&&e.copy===copy):[];
      const role=selectionRole(key,copy,selected,join);
      const fill=role==='primary'?'#eeb996':role==='mate'?'#a8d9d3':'#f4ede3';
      const mirror=piece.mirror&&copy%2===1?-1:1;
      return <g key={key+'-'+copy} transform={'translate('+x+' '+(-y)+') scale('+mirror+' 1) translate('+(-cx)+' '+(-cy)+')'}
        onClick={e=>{e.stopPropagation();onPick(key,copy);}} style={{cursor:'pointer'}} fill="none" stroke="#553344">
        <title>{piece.name}</title>
        <polygon points={polyline(outline)} fill={fill} vectorEffect="non-scaling-stroke"/>
        <polygon points={polyline(piece.verticesMm)} strokeDasharray="4 2" vectorEffect="non-scaling-stroke"/>
        {piece.constructionMarks?.map((m,i)=>m.copy===undefined||m.copy===copy?
          <polyline key={i} points={polyline(m.points)} vectorEffect="non-scaling-stroke"/>:null)}
        {piece.darts.map((d,i)=><polyline key={i} points={polyline([d.leg1,d.tip,d.leg2])} vectorEffect="non-scaling-stroke"/>)}
        {rails.map((edge,i)=><polyline key={i} points={polyline(joinPath(edge,piece))} stroke="#ba244d" strokeWidth={3} vectorEffect="non-scaling-stroke"/>)}
      </g>;
    })}
  </svg>;
}

/** Draw the actual seam interval at both ends of a connection. Matching dots
 * follow the graph orientation, even if one cut is a mirrored copy. */
export function SeamDiagram({guide,selected}:{
  guide:NonNullable<ReturnType<typeof import('../utils/unfoldAssembly').inspectJoin>>;
  selected:string|null;
}){
  const primaryIndex=guide.edges.findIndex(e=>e.piece.pieceKey===selected);
  return <div className="assembly-pair">
    {guide.edges.map(({piece,path,copy,reversed},i)=>{
      const shape=piece.seamAllowanceVerticesMm?.length ? piece.seamAllowanceVerticesMm : piece.verticesMm;
      const xs=shape.map(p=>p.x),ys=shape.map(p=>p.y);
      const left=Math.min(...xs),top=Math.min(...ys);
      const width=Math.max(...xs)-left,height=Math.max(...ys)-top;
      const unit=Math.max(width,height)*.036;
      const start=reversed?path.at(-1)!:path[0];
      const transform=piece.mirror&&copy%2===1?'translate('+(width+2*left)+' 0) scale(-1 1)':undefined;
      return <svg key={i} role="img" aria-label={'Start and seam on '+piece.name} viewBox={[left-2*unit,top-2*unit,width+4*unit,height+4*unit].join(' ')}>
        <g transform={transform}>
          <polygon points={polyline(shape)} fill={i===primaryIndex?'#eeb996':'#a8d9d3'}/>
          <polygon points={polyline(piece.verticesMm)} fill="none" stroke="#684452" strokeDasharray="3 2" vectorEffect="non-scaling-stroke"/>
          <polyline points={polyline(path)} fill="none" stroke="#b61d49" strokeWidth={3.2} vectorEffect="non-scaling-stroke"/>
          <circle cx={start.x} cy={start.y} r={unit} fill="#b61d49" stroke="white" strokeWidth={1.2} vectorEffect="non-scaling-stroke"/>
        </g>
      </svg>;
    })}
  </div>;
}
