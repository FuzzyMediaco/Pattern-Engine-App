import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Box3, Mesh, Vector3} from 'three';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {draftLocalPattern} from '../src/local/construction';
import {localDesign} from '../src/atelier/localDesign';
import {sampleTrousers,emptyPlan} from '../src/stitch/plan';
import {studies, pairedSetting, type StudyKind} from '../src/stitch/spatial';
import {spatialModel} from '../src/stitch/spatialModel';
import {buildAssemblyPiece} from '../src/utils/assemblyPreview';
import {sewnDetails} from '../src/utils/sewnForms';
import {bomberIds} from '../src/local/developable/bomber';
import {supportsGarmentPose,usesCatalogCutView} from '../src/utils/garmentPose';
import type {UniversalPatternBundle,ConfirmedDraftSpec} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
function study(pattern:UniversalPatternBundle, kind:StudyKind){
  const d=studies(pattern).find(s=>s.kind===kind);
  assert.ok(d,'Missing '+kind+' teaching view');
  const model=spatialModel(pattern.draftSpec!,d);
  for(const t of [0,.5,1]){
    model.pose(t);
    assert.equal(model.groups.length,d.parts.length);
    for(const g of model.groups){
      const b=new Box3().setFromObject(g);
      assert.ok(!b.isEmpty());
      assert.ok([...b.min.toArray(),...b.max.toArray()].every(Number.isFinite));
    }
  }
  return model;
}
function kit():ConfirmedDraftSpec{
  return {
    constructionId:'backpack',category:'Bags',sourceType:'prompt',objectName:'Overnight pack',
    fabricType:'canvas',primaryColor:'#28493b',subSilhouette:'Boxed',unitSystem:'mm',
    targetDimensionsSummary:'460 × 430 × 180 mm',scaleMm:{width:460,height:430,depth:180},
    gradingStyle:'single-size',baseSize:'Custom',closures:['zipper'],features:['lining'],
    seamAllowanceMm:10,additionalNotes:'',stitch:{...emptyPlan(),
      bays:{bottleDiameterMm:76,bottleHeightMm:215,insulationMm:5,gripMm:4,divider:true},
      route:{plugWidthMm:16,plugHeightMm:10,bendMm:20,batteryWidthMm:76,
        batteryHeightMm:145,batteryDepthMm:20,side:'right'}}
  };
}
test('independent mechanism studies coexist and remain driven by cut stations',()=>{
  const pattern=draftLocalPattern(kit());
  assert.deepEqual(studies(pattern).map(s=>s.kind),['bays','route']);
  const bay=study(pattern,'bays');
  const [bottle,,insulation,hardware]=bay.groups;
  const divider=hardware.getObjectByName('bay-divider');
  assert.ok(divider);
  const bound=(g:import('three').Object3D)=>new Box3().setFromObject(g);
  bay.pose(0,0);
  const bottom=bound(bottle).min.y,partition=bound(divider).min.x;
  assert.equal(bottom,5);
  assert.ok(Math.abs(bound(insulation).getSize(new Vector3()).x-94)<.1);
  bay.pose(1,2);
  assert.ok(bound(bottle).min.y>bound(insulation).max.y);
  assert.ok(Math.abs(bound(divider).min.x-partition-44)<1);
  bay.dispose();

  const cable=study(pattern,'route');
  const[,channel]=cable.groups;
  cable.pose(0);const before=bound(channel);
  cable.pose(1);const after=bound(channel);
  assert.ok(after.min.x<before.min.x-5);
  cable.dispose();
  pattern.validation.passed=false;
  assert.deepEqual(studies(pattern),[]);
});

test('waist inspection moves two strips symmetrically and holds hardware fixed',()=>{
  for(const t of [sampleTrousers(),{...sampleTrousers(),pitch:20,adjuster:'tabs' as const}]){
    const p=draftLocalPattern({...kit(),constructionId:'stitch-trousers',category:'Clothing',
      fabricType:'twill',stitch:{...emptyPlan(),trousers:t}});
    assert.ok(supportsGarmentPose(p));
    assert.ok(!usesCatalogCutView(p));
    for(const piece of p.pieces) {
      const assembly=buildAssemblyPiece(p,piece,.01);
      assert.equal(assembly.instances.length,piece.cutQty);
      assert.ok(assembly.geometry.getAttribute('stitchMm'));
      assembly.geometry.dispose();assembly.seamLineGeometry.dispose();
    }
    const model=study(p,'waist');
    const [strip,button]=model.groups;
    model.pose(0);
    const first=strip.position.x, fixed=new Box3().setFromObject(button).getCenter(new Vector3());
    model.pose(1);
    assert.equal(first-strip.position.x,60);
    assert.equal(pairedSetting(t,2).paired,t.pitch*4);
    assert.equal(pairedSetting(t,15).paired,120);
    assert.ok(new Box3().setFromObject(button).getCenter(new Vector3()).equals(fixed));
    model.dispose();
  }
});

test('lesson cutaway follows an edited inside pocket opening on both faces',()=>{
  const p=draftLocalPattern(localDesign('A tan bomber jacket with corduroy collar, silk lining and an inside zipper pocket'));
  const q=draftLocalPattern(localDesign('Make the inside pocket opening half an inch shorter',p.draftSpec));
  for(const [pattern,w] of [[p,146.05],[q,133.35]] as const){
    const scene=study(pattern,'window');
    for(const layer of [0,1,3]){
      const mesh=scene.groups[layer].children[0] as Mesh;
      const points=mesh.geometry.getAttribute('position');
      const inner:number[]=[];
      for(let i=0;i<points.count;i++){
        if(Math.abs(points.getY(i))<=5.1)inner.push(points.getX(i));
      }
      assert.ok(Math.abs(Math.max(...inner)-Math.min(...inner)-w)<.01);
    }
    scene.dispose();
  }
});

test('visible zipper rails walk both fronts to their actual waistband ends in both poses',()=>{
  const jacket=draftLocalPattern(localDesign('Tan bomber jacket with corduroy collar and two front hand pockets'));
  const spec=jacket.draftSpec!.componentDesign!.bomber!;
  for(const pose of ['relaxed','construction'] as const){
    const detail=(id:string)=>sewnDetails(jacket,jacket.pieces.find(piece=>piece.pieceKey===id)!,1,pose);
    const front=detail(bomberIds.front), band=detail(bomberIds.band);
    const collar=detail(bomberIds.collar), patch=detail(bomberIds.pocket);
    const rail=(list:typeof front,name:string)=>{
      const stroke=list.find(g=>g.userData.trimEdge===name);
      assert.ok(stroke?.index?.count,'Missing width on '+name);
      return stroke!.getAttribute('position');
    };
    const points=rail(front,'zipper');
    // Anchor vertices occur in pairs with the outboard edge of the tape.
    const hem=new Vector3().fromBufferAttribute(points,0);
    assert.ok(Math.abs(points.getY(points.count-2)-spec.zipperMm)<.01);
    for(let i=0;i<points.count;i+=2) {
      assert.ok(Math.abs(points.getX(i))<.001);
      assert.ok(points.getX(i+1)-points.getX(i)>3);
    }
    for(const side of ['end-left','end-right']){
      const waist=rail(band,side);
      assert.ok(hem.distanceTo(new Vector3().fromBufferAttribute(waist,0))<.01);
      assert.ok(Math.abs(waist.getY(waist.count-2))<.01);
      rail(collar,side);
    }
    rail(front,'neck');
    rail(patch,'mouth');
    // Check the ordered projection so an endpoint-only underarm chord
    // cannot bridge empty space between wrist and armpit.
    const sleeve=jacket.pieces.find(p=>p.pieceKey===bomberIds.sleeve)!;
    const arm=buildAssemblyPiece(jacket,sleeve,1,pose);
    const order=arm.seamLineGeometry.index!;
    const rim=arm.seamLineGeometry.getAttribute('position');
    for(let i=1;i<order.count;i++) {
      const start=new Vector3().fromBufferAttribute(rim,order.getX(i-1));
      const end=new Vector3().fromBufferAttribute(rim,order.getX(i));
      assert.ok(start.distanceTo(end)<24,'A projection line skips part of the worn sleeve.');
    }
    arm.geometry.dispose();
    arm.seamLineGeometry.dispose();
    for(const geometry of [...front,...band,...collar,...patch])geometry.dispose();
  }
});
