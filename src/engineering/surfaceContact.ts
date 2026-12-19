// World-space triangle contacts. A point-pair test alone misses a node that
// passes through the middle of a wide face. The hierarchy is built once,
// then refitted as the cloth moves. Coordinates and clearances are in mm.
type Bounds={loX:number;hiX:number;loY:number;hiY:number;loZ:number;hiZ:number};
type Branch=Bounds&{first:number;end:number;left?:Branch;right?:Branch};
type Coordinates=Float64Array|Float32Array;

export function surfaceContact(x:Coordinates,faces:number[]){
  // faces stores coordinate offsets, not particle numbers.
  const order=Array.from({length:faces.length/3},(_,i)=>3*i);
  const n=x.length/3;
  const edges:number[]=[];
  const seen=new Set<number>();
  for(let i=0;i<faces.length;i+=3)for(let k=0;k<3;k++){
    const a=faces[i+k],b=faces[i+(k+1)%3];
    const key=Math.min(a,b)*n+Math.max(a,b);
    if(!seen.has(key)){seen.add(key);edges.push(a,b);}
  }
  const blank=()=>({loX:Infinity,loY:Infinity,loZ:Infinity,hiX:-Infinity,hiY:-Infinity,hiZ:-Infinity});
  function refit(t:Branch){
    const a=t.left,b=t.right;
    if(a&&b){
      refit(a);refit(b);
      t.loX=Math.min(a.loX,b.loX);t.hiX=Math.max(a.hiX,b.hiX);
      t.loY=Math.min(a.loY,b.loY);t.hiY=Math.max(a.hiY,b.hiY);
      t.loZ=Math.min(a.loZ,b.loZ);t.hiZ=Math.max(a.hiZ,b.hiZ);
    }else{
      let lx=Infinity,ly=Infinity,lz=Infinity,hx=-Infinity,hy=-Infinity,hz=-Infinity;
      for(let j=t.first;j<t.end;j++)for(let k=order[j];k<order[j]+3;k++){
        const i=faces[k];
        lx=Math.min(lx,x[i]);hx=Math.max(hx,x[i]);
        ly=Math.min(ly,x[i+1]);hy=Math.max(hy,x[i+1]);
        lz=Math.min(lz,x[i+2]);hz=Math.max(hz,x[i+2]);
      }
      t.loX=lx;t.loY=ly;t.loZ=lz;t.hiX=hx;t.hiY=hy;t.hiZ=hz;
    }
  }
  function build(first:number,end:number):Branch{
    const node:Branch={first,end,...blank()};
    refit(node);
    if(end-first>8){
      const w=node.hiX-node.loX,h=node.hiY-node.loY,d=node.hiZ-node.loZ;
      const axis=w>=h&&w>=d?0:h>=d?1:2;
      const center=(i:number)=>x[faces[i]+axis]+x[faces[i+1]+axis]+x[faces[i+2]+axis];
      const sorted=order.slice(first,end).sort((a,b)=>center(a)-center(b));
      for(let i=first;i<end;i++)order[i]=sorted[i-first];
      const mid=(first+end)>>1;
      node.left=build(first,mid);node.right=build(mid,end);
    }
    return node;
  }
  const root=build(0,order.length);
  const stack:Branch[]=[];
  // The query box can be a vertex swept over its most recent step or
  // a complete mesh edge. Skip only actual incident triangle corners.
  let work=0;
  function query(i:number,j:number,other:Coordinates,margin:number,hit:(p:number,q:number,a:number,b:number,c:number)=>void){
    const lx=Math.min(x[i],other[j])-margin,hx=Math.max(x[i],other[j])+margin;
    const ly=Math.min(x[i+1],other[j+1])-margin,hy=Math.max(x[i+1],other[j+1])+margin;
    const lz=Math.min(x[i+2],other[j+2])-margin,hz=Math.max(x[i+2],other[j+2])+margin;
    stack.push(root);
    while(stack.length){
      const node=stack.pop()!;
      if(node.loX>hx||node.hiX<lx||node.loY>hy||node.hiY<ly||node.loZ>hz||node.hiZ<lz)continue;
      if(node.left&&node.right){stack.push(node.left,node.right);continue;}
      if((work+=node.end-node.first)>14000000)throw Error('Too many overlapping fabric triangles to verify this pose.');
      for(let k=node.first;k<node.end;k++){
        const id=order[k],a=faces[id],b=faces[id+1],c=faces[id+2];
        if(i===a||i===b||i===c||j===a||j===b||j===c)continue;
        hit(i,j,a,b,c);
      }
    }
  }

  const adjacent=(p:number,q:number)=>seen.has(Math.min(p,q)*n+Math.max(p,q));
  let contacts=0;
  function resolve(prior:Float64Array,movable:Uint8Array,margin:number,friction:number){
    refit(root);work=0;contacts=0;
    function correct(p:number,_:number,a:number,b:number,c:number){
      // Neighbouring material may be sampled more densely than its own
      // thickness. A local edge must not be pried out of the cloth.
      if(adjacent(p,a)||adjacent(p,b)||adjacent(p,c))return;
      const ux=x[b]-x[a],uy=x[b+1]-x[a+1],uz=x[b+2]-x[a+2];
      const vx=x[c]-x[a],vy=x[c+1]-x[a+1],vz=x[c+2]-x[a+2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      const square=nx*nx+ny*ny+nz*nz;
      if(square<1e-14)return;
      const px=x[p]-x[a],py=x[p+1]-x[a+1],pz=x[p+2]-x[a+2];
      const gap=nx*px+ny*py+nz*pz;
      // Barycentrics of the orthogonal foot, in the current triangle.
      const wb=((py*vz-pz*vy)*nx+(pz*vx-px*vz)*ny+(px*vy-py*vx)*nz)/square;
      if(wb<0||wb>1)return;
      const wc=((uy*pz-uz*py)*nx+(uz*px-ux*pz)*ny+(ux*py-uy*px)*nz)/square;
      const wa=1-wb-wc;
      if(wc<0||wa<0)return;
      const relative=(k:number)=>prior[p+k]-wa*prior[a+k]-wb*prior[b+k]-wc*prior[c+k];
      const last=relative(0)*nx+relative(1)*ny+relative(2)*nz;
      const side=last<0?-1:last>0?1:gap<0?-1:1;
      if(gap*side>=0&&gap*gap>=margin*margin*square)return;
      const wp=movable[p/3],ma=movable[a/3]*wa,mb=movable[b/3]*wb,mc=movable[c/3]*wc;
      const sum=wp+wa*ma+wb*mb+wc*mc;
      if(sum<1e-6)return;
      const scale=(side*margin*Math.sqrt(square)-gap)/(sum*square);
      for(let k=0;k<3;k++){
        const normal=k===0?nx:k===1?ny:nz;
        const push=normal*scale;
        const slide=((last/square)*normal-relative(k))*friction/sum;
        x[p+k]+=wp*push;prior[p+k]+=wp*slide;
        x[a+k]-=ma*push;prior[a+k]-=ma*slide;
        x[b+k]-=mb*push;prior[b+k]-=mb*slide;
        x[c+k]-=mc*push;prior[c+k]-=mc*slide;
      }
      contacts++;
    }
    for(let p=0;p<x.length;p+=3)query(p,p,prior,margin,correct);
    return contacts;
  }

  // Discrete edge/triangle audit, independent of the force solver. Test a
  // complete segment, so even a long edge crossing a face far from either
  // endpoint cannot be reported as a valid disjoint surface.
  function intersections(touched?:Set<number>){
    refit(root);work=0;
    let count=0;
    function crossing(p:number,q:number,a:number,b:number,c:number){
      const ux=x[b]-x[a],uy=x[b+1]-x[a+1],uz=x[b+2]-x[a+2];
      const vx=x[c]-x[a],vy=x[c+1]-x[a+1],vz=x[c+2]-x[a+2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      const px=x[p]-x[a],py=x[p+1]-x[a+1],pz=x[p+2]-x[a+2];
      const qx=x[q]-x[a],qy=x[q+1]-x[a+1],qz=x[q+2]-x[a+2];
      const d=nx*px+ny*py+nz*pz,e=nx*qx+ny*qy+nz*qz;
      // Include an edge lying on a separate sheet. Clip its barycentric
      // interval to the open triangle, leaving true common rims alone.
      if(d*e>=0){
        const square=nx*nx+ny*ny+nz*nz;
        if(square<=1e-14||Math.max(d*d,e*e)>square*1e-12)return;
        const s0=((py*vz-pz*vy)*nx+(pz*vx-px*vz)*ny+(px*vy-py*vx)*nz)/square;
        const t0=((uy*pz-uz*py)*nx+(uz*px-ux*pz)*ny+(ux*py-uy*px)*nz)/square;
        const s1=((qy*vz-qz*vy)*nx+(qz*vx-qx*vz)*ny+(qx*vy-qy*vx)*nz)/square;
        const t1=((uy*qz-uz*qy)*nx+(uz*qx-ux*qz)*ny+(ux*qy-uy*qx)*nz)/square;
        let lo=0,hi=1;
        for(const [f,g] of [[s0,s1],[t0,t1],[1-s0-t0,1-s1-t1]]){
          if(Math.max(f,g)<=1e-6)return;
          if(f<1e-6)lo=Math.max(lo,(1e-6-f)/(g-f));
          if(g<1e-6)hi=Math.min(hi,(1e-6-f)/(g-f));
        }
        if(hi-lo>1e-6){
          count++;
          if(touched)for(const i of [p,q,a,b,c])touched.add(i/3);
        }
        return;
      }
      const t=d/(d-e);
      if(t<1e-7||t>1-1e-7)return;
      const rx=px+(qx-px)*t,ry=py+(qy-py)*t,rz=pz+(qz-pz)*t;
      const square=nx*nx+ny*ny+nz*nz;
      const v=(ry*vz-rz*vy)*nx+(rz*vx-rx*vz)*ny+(rx*vy-ry*vx)*nz;
      const w=(uy*rz-uz*ry)*nx+(uz*rx-ux*rz)*ny+(ux*ry-uy*rx)*nz;
      if(square>1e-14&&v>=-square*1e-8&&w>=-square*1e-8&&v+w<=square*1.00000001){
        count++;
        if(touched)for(const i of [p,q,a,b,c])touched.add(i/3);
      }
    }
    for(let i=0;i<edges.length;i+=2)query(edges[i],edges[i+1],x,0,crossing);
    return count;
  }
  // Once intersections have been excluded, two nonintersecting triangles
  // reach their nearest separation at a vertex over a face or at two edges.
  // Distinguish stack levels so incident bends within a single sheet do
  // not spuriously consume the measured thickness of a neighbouring ply.
  function layerPenetration(radii:number[],levels:number[]){
    if(radii.length!==n||levels.length!==n||radii.some(r=>!(r>0&&Number.isFinite(r)))||
      levels.some(d=>!Number.isInteger(d)||d<0))throw Error('Every fabric particle needs a layer thickness.');
    refit(root);work=0;
    const outer=Math.max(...radii);
    let intrusion=0;
    function vertex(p:number,_:number,a:number,b:number,c:number){
      if(levels[p/3]===levels[a/3])return;
      const ux=x[b]-x[a],uy=x[b+1]-x[a+1],uz=x[b+2]-x[a+2];
      const vx=x[c]-x[a],vy=x[c+1]-x[a+1],vz=x[c+2]-x[a+2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      const square=nx*nx+ny*ny+nz*nz;
      if(square<1e-14)return;
      const px=x[p]-x[a],py=x[p+1]-x[a+1],pz=x[p+2]-x[a+2];
      const gap=nx*px+ny*py+nz*pz,depth=radii[p/3]+radii[a/3];
      if(gap*gap>=depth*depth*square)return;
      const wb=(py*vz-pz*vy)*nx+(pz*vx-px*vz)*ny+(px*vy-py*vx)*nz;
      if(wb<0||wb>square)return;
      const wc=(uy*pz-uz*py)*nx+(uz*px-ux*pz)*ny+(ux*py-uy*px)*nz;
      if(wc>=0&&wb+wc<=square)intrusion=Math.max(intrusion,depth-Math.abs(gap)/Math.sqrt(square));
    }
    const clamp=(s:number)=>Math.max(0,Math.min(1,s));
    function pair(p:number,q:number,a:number,b:number){
      const ux=x[q]-x[p],uy=x[q+1]-x[p+1],uz=x[q+2]-x[p+2];
      const vx=x[b]-x[a],vy=x[b+1]-x[a+1],vz=x[b+2]-x[a+2];
      const wx=x[p]-x[a],wy=x[p+1]-x[a+1],wz=x[p+2]-x[a+2];
      const u=ux*ux+uy*uy+uz*uz,v=vx*vx+vy*vy+vz*vz,uv=ux*vx+uy*vy+uz*vz;
      const uw=ux*wx+uy*wy+uz*wz,vw=vx*wx+vy*wy+vz*wz,det=u*v-uv*uv;
      let s=det>u*v*1e-12?clamp((uv*vw-v*uw)/det):0;
      const raw=(vw+s*uv)/v,t=clamp(raw);
      if(raw!==t)s=clamp((t*uv-uw)/u);
      const square=(wx+s*ux-t*vx)**2+(wy+s*uy-t*vy)**2+(wz+s*uz-t*vz)**2;
      const depth=radii[p/3]+radii[a/3];
      if(square<depth*depth)intrusion=Math.max(intrusion,depth-Math.sqrt(square));
    }
    function perimeter(p:number,q:number,a:number,b:number,c:number){
      if(levels[p/3]>=levels[a/3])return;
      pair(p,q,a,b);pair(p,q,b,c);pair(p,q,c,a);
    }
    for(let p=0;p<x.length;p+=3)query(p,p,x,radii[p/3]+outer,vertex);
    for(let k=0;k<edges.length;k+=2)query(edges[k],edges[k+1],x,radii[edges[k]/3]+outer,perimeter);
    return intrusion;
  }
  return {resolve,intersections,layerPenetration};
}
