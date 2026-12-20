import type {ComponentPanel, Design} from '../local/developable/design';
import {buildForm} from '../local/developable/forms';
import {distance,pt, sampleGeometry,translateGeometry,type Point} from '../local/developable/geometry';
import type {GraphBuilder} from '../local/graphBuilder';
import {containsPlacement} from '../local/surfaceContainment';
import {rectangle} from '../stitch/jacketWindow';
import type {PatternPiece, TechPack} from '../types/pattern';
import {DraftConstraint} from './diagnostic';
import {mountingOrigins,type Area} from './mountIntervals';
import type {Motion,ProgramFeature} from './featureSchema';

export type Feature<K extends ProgramFeature['kind']>=Extract<ProgramFeature,{kind:K}>;
export type Measurements={width:number;height:number;depth:number};
type SurfaceTarget={panel?:string;copy?:number;centerMm?:number;topMm?:number};
type Surface=ReturnType<typeof measureSurface>;
type Mount={s:Surface;copy:number;corners:number[]};
type Step={title:string;text:string;pieces:string[]};
type WorkStep=(title:string,instruction:string,keys:string[])=>void;

export function measureSurface(p:ComponentPanel,design:Design){
  const {geometry,edgeGroups}=buildForm(p.form,design.panels,design.lofts);
  const sampled=sampleGeometry(geometry);
  const xs=sampled.points.map(p=>p.x),ys=sampled.points.map(p=>p.y);
  const x0=Math.min(...xs),y0=Math.min(...ys);
  const points=sampled.points.map(({x,y})=>pt(x-x0,y-y0));
  return {
    panel:p,points,width:Math.max(...xs)-x0,height:Math.max(...ys)-y0,
    ranges:edgeGroups??sampled.ranges,geometry:translateGeometry(geometry,-x0,-y0),
  };
}

/** An operation can only consume clear, measured fabric. Reserve its complete
 * footprint, including its hidden layers, independently on each copy. */
export class FeatureWork {
  readonly hosts:Surface[];
  readonly panels:ComponentPanel[]=[];
  readonly overlays:Design['joins']=[];
  readonly before:Step[]=[];
  readonly through:Step[]=[];
  readonly after:Step[]=[];
  readonly hardware:TechPack['notions']=[];
  readonly motion:Motion[]=[];
  insertFrame?:Design['insertFrame'];
  readonly declarations:((graph:GraphBuilder)=>void)[]=[];
  readonly materials=new Map<string,[string,string]>();
  readonly layers=new Map<string,string[]>();
  readonly thickness=new Map<string,number>();
  readonly lining=new Map<string,string>();
  private readonly partial=new Set<string>();
  private readonly occupied=new Map<string,Area[]>();
  private checks=0;
  private sweepWork=0;

  constructor(readonly base:Design,readonly allowance:number,readonly dimensions:Measurements){
    this.hosts=base.panels
      .filter(p=>(p.material==='Main'||p.material==='Contrast')&&base.patchPocket?.panel!==p.id&&
        !base.joins.some(j=>j.overlay&&j.a.panel===p.id))
      .map(p=>measureSurface(p,base));
    // Walk nested authored backings one physical copy at a time. An
    // edge-only backing cannot be presumed to cover an entire opening.
    const overlays=base.joins.filter(j=>j.overlay);
    for(const host of this.hosts){
      const id=host.panel.id,seen=new Set([id]);
      for(const parent of seen){
        for(const child of new Set(overlays.filter(j=>j.b.panel===parent).map(j=>j.a.panel))){
          if(seen.has(child))throw Error('The backing stack on '+id+' contains a cycle or a repeated layer.');
          seen.add(child);
          const backing=base.panels.find(p=>p.id===child)!;
          const other=measureSurface(backing,base);
          const match=other.points.length===host.points.length&&other.points.every((p,i)=>distance(p,host.points[i])<.03);
          const copies=Array.from({length:host.panel.quantity},(_,i)=>i);
          if(!match||backing.quantity!==host.panel.quantity||!copies.every(i=>
            overlays.some(j=>j.a.panel===child&&j.b.panel===parent&&j.a.copy===i&&j.b.copy===i))){
            this.partial.add(id);
            continue;
          }
          if(backing.material==='Lining')this.lining.set(id,child);
          this.thickness.set(id,(this.thickness.get(id)??0)+(backing.material==='Lining'?.3:.6));
          this.addLayer(id,child);
        }
      }
    }
    if(!this.hosts.length)throw Error('Choose a shell panel with a supported material and a measured seam.');
  }
  addLayer(host:string,layer:string){
    const layers=this.layers.get(host)??[];
    if(!layers.includes(layer))this.layers.set(host,[...layers,layer]);
  }
  fullStack(host:string){
    if(this.partial.has(host))throw Error('Register every backing copy on '+host+' before cutting a through opening.');
    return this.layers.get(host)??[];
  }
  add(panel:ComponentPanel,material?:[string,string]){
    if(this.panels.some(p=>p.id===panel.id)||this.base.panels.some(p=>p.id===panel.id))throw Error('Duplicate attachment '+panel.id+'.');
    this.panels.push(panel);
    if(material)this.materials.set(panel.id,material);
    return panel.id;
  }
  rect(id:string,label:string,width:number,height:number,material:ComponentPanel['material']='Main',quantity=1){
    return this.add({id,label,material,quantity,form:{kind:'panel',width,height,corner:0}});
  }
  prepare(title:string,text:string,pieces:string[]){
    this.before.push({title,text,pieces});
    return title;
  }
  onStack(title:string,text:string,pieces:string[]){
    this.through.push({title,text,pieces});
    return title;
  }
  check(title:string,text:string,pieces:string[]){
    this.after.push({title,text,pieces});
    return title;
  }
  steps(phase:'before'|'through'|'after',write:WorkStep){
    for(const s of this[phase])write(s.title,s.text,s.pieces);
  }
  dress(pieces:PatternPiece[]){
    for(const p of pieces){
      const material=this.materials.get(p.pieceKey);
      if(material)[p.materialGroup,p.materialSpec]=material;
    }
  }
  declare(g:GraphBuilder){
    for(const write of this.declarations)write(g);
  }
  reserve(s:Surface,copy:number,a:Area,pad:number,footprint?:Point[]){
    return this.clear(s,copy,a,pad,true,footprint);
  }
  private clear(s:Surface,copy:number,a:Area,pad:number,commit:boolean,footprint?:Point[]){
    const rect={left:a.left-pad,top:a.top-pad,width:a.width+2*pad,height:a.height+2*pad};
    const key=s.panel.id+'.'+copy,used=this.occupied.get(key)??[];
    if(used.some(b=>rect.left<b.left+b.width&&rect.left+rect.width>b.left&&rect.top<b.top+b.height&&rect.top+rect.height>b.top))return false;
    const {width:w,height:h,left:x,top:y}=rect;
    if(x<-.0001||y<-.0001||x+w>s.width+.0001||y+h>s.height+.0001)return false;
    if((this.checks+=s.points.length*(footprint?.length??1))>2_000_000)throw Error('Specify the host, copy and transfer coordinates to reduce the placement search.');
    if(!containsPlacement(s.points,footprint??rectangle(x+w/2,y+h/2,w,h),.01))return false;
    if(commit)this.occupied.set(key,[...used,rect]);
    return true;
  }
  place(label:string,target:SurfaceTarget,width:number,height:number,pad=6,preferBand=false,minLeftMm=0){
    const candidates=this.hosts.filter(s=>!target.panel||s.panel.id===target.panel);
    if(!candidates.length)throw Error('No compatible attachment surface named '+target.panel+'. Check the material and panel ID.');
    candidates.sort((a,b)=>(preferBand?Number(b.panel.form.kind==='band')-Number(a.panel.form.kind==='band'):0)||b.width*b.height-a.width*a.height);
    // Preserve every already-issued result, including which physical copy
    // was chosen. Only search continuously if no prior station works.
    const missed:Mount[]=[];
    for(const s of candidates){
      const w=s.width-width-2*pad,h=s.height-height-2*pad;
      if(w<0||h<0)continue;
      const xs=target.centerMm!==undefined?[target.centerMm-width/2]:[.5,.25,.75,0,1].map(t=>pad+w*t);
      // Place straight hardware on the most elevated usable run. A coil
      // may follow a smooth bend but the rigid slider cannot turn a corner.
      const profile=s.panel.form.kind==='band'?s.panel.form.profile:undefined;
      const face=profile&&this.hosts.find(s=>s.panel.id===profile);
      const corners:number[]=[];
      if(face&&preferBand){
        const stations:{x:number;y:number}[]=[];
        for(const [name,r] of s.ranges){
          if(!name.startsWith('near-'))continue;
          const segment=face.ranges.get(name.slice(5));
          if(!segment)continue;
          const i=segment.start,n=face.points.length;
          const a=face.points[(i+n-1)%n],b=face.points[i],c=face.points[(i+1)%n];
          const dot=((b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y))/(distance(a,b)*distance(b,c));
          const left=s.points[r.start].x,right=s.points[r.end].x;
          if(dot<Math.cos(Math.PI/6))corners.push(right);
          if(right-left>=width+2*pad)
            stations.push({x:(left+right-width)/2,y:(b.y+face.points[segment.end%n].y)/2});
        }
        if(target.centerMm===undefined)xs.unshift(...stations.sort((a,b)=>a.y-b.y).map(p=>p.x));
      }
      const ys=target.topMm!==undefined?[target.topMm]:[.5,.25,.75,0,1].map(t=>pad+h*t);
      for(let copy=0;copy<s.panel.quantity;copy++){
        if(target.copy!==undefined&&target.copy!==copy+1)continue;
        missed.push({s,copy,corners});
        for(const top of ys)for(const left of xs){
          if(left<minLeftMm)continue;
          if(corners.some(x=>left<x&&x<left+width))continue;
          if(this.reserve(s,copy,{left,top,width,height},pad))return {s,host:s.panel.id,copy,left,top,x:left+width/2,y:top+height/2};
        }
      }
    }
    const fixed=target.centerMm===undefined?undefined:target.centerMm-width/2;
    const search=(site:Mount,left?:number,top?:number,suggest=false)=>{
      const {s,copy,corners}=site;
      const used=this.occupied.get(s.panel.id+'.'+copy)??[];
      let work=0;
      const spend=(cost:number)=>(work+=cost)<=150_000&&(this.sweepWork+=cost)<=2_000_000;
      for(const pos of mountingOrigins({host:s,used,corners,width,height,pad,minLeft:minLeftMm,left,top,spend})){
        // A suggestion is checked in the exact numeric representation the
        // planner will receive, and must fit the public measurement schema.
        const x=pos.left+width/2,at=suggest?x-width/2:pos.left;
        if(suggest&&(x<=0||x>3500||pos.top<=0||pos.top>3500))continue;
        if(at<minLeftMm||corners.some(c=>at<c&&c<at+width))continue;
        if(this.checks+s.points.length>2_000_000)return;
        if(this.clear(s,copy,{left:at,top:pos.top,width,height},pad,!suggest))
          return {s,host:s.panel.id,copy,left:at,top:pos.top,x,y:pos.top+height/2};
      }
    };
    for(const site of missed){
      const found=search(site,fixed,target.topMm);
      if(found)return found;
    }

    // No move is authorized when it would change an explicit coordinate.
    // Probe the same copy without reserving it to return a usable alternative.
    let alternative:ReturnType<typeof search>;
    if(fixed!==undefined||target.topMm!==undefined){
      for(const site of missed){
        if(fixed!==undefined&&target.topMm!==undefined)
          alternative=search(site,fixed,undefined,true)??search(site,undefined,target.topMm,true);
        alternative??=search(site,undefined,undefined,true);
        if(alternative)break;
      }
    }
    const s=alternative?.s??missed[0]?.s??candidates[0];
    const copy=alternative?.copy??missed[0]?.copy??(target.copy??1)-1;
    const required=[width+2*pad,height+2*pad] as const;
    const frame=[s.width,s.height] as const;
    const next=alternative&&{centerMm:alternative.x,topMm:alternative.top};
    const choices=[next?
      'If placement is editable, use the checked alternative on this copy. Keep confirmed positions fixed.':
      'Keep confirmed dimensions. Find a straight, unoccupied interval or mount on another compatible panel.'];
    if(copy>=s.panel.quantity)choices.unshift('Choose a physical copy from 1 to '+s.panel.quantity+'.');
    const side=Math.max(minLeftMm-pad,0);
    choices.push('Reserve at least '+Math.ceil(required[0]+side)+' × '+Math.ceil(required[1])+' mm on a clear rectangular face including margins.');
    throw new DraftConstraint(label+' needs '+required[0]+' × '+required[1]+' mm of clear fabric on '+
      (target.panel??'a shell panel')+(target.copy?' copy '+target.copy:'')+'. '+choices[0],{
      operation:'mount',constraint:'clearance',unit:'mm',piece:s.panel.id,rails:[],choices,
      mount:{copy:copy+1,frameMm:[...frame],requiredMm:[...required],padMm:pad,minLeftMm,
        occupied:this.occupied.get(s.panel.id+'.'+copy)?.length??0,
        centerMm:target.centerMm,topMm:target.topMm,alternative:next},
    });
  }
}
