import { Jaeger, i18n as jaegerI18n } from '@freesewing/jaeger';
import { Hugo, i18n as hugoI18n } from '@freesewing/hugo';
import { Sven, i18n as svenI18n } from '@freesewing/sven';
import { Paco, i18n as pacoI18n } from '@freesewing/paco';
import { Sandy, i18n as sandyI18n } from '@freesewing/sandy';
import { Teagan, i18n as teaganI18n } from '@freesewing/teagan';
import { Simon, i18n as simonI18n } from '@freesewing/simon';
import { Tamiko, i18n as tamikoI18n } from '@freesewing/tamiko';
import { Octoplushy, i18n as octoI18n } from '@freesewing/octoplushy';
import { Hi, i18n as hiI18n } from '@freesewing/hi';

export const VERSION = '3.0.0';
export const humanize = value => String(value).replace(/^.*[.:]/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ').replace(/^./, s => s.toUpperCase());
export const FIELDS = {
  chest: ['Chest / bust circumference', 'Around the fullest part, tape level, arms relaxed.'],
  hips: ['Hip circumference', 'Around the fullest part of your hips.'],
  waist: ['Natural waist circumference', 'Around your natural waist. Do not add wearing ease.'],
  biceps: ['Upper arm circumference', 'Around the fullest part of the relaxed upper arm.'],
  hpsToBust: ['High shoulder to chest line', 'From the neck/shoulder junction vertically to the fullest chest line.'],
  hpsToWaistBack: ['High shoulder to back waist', 'From the neck/shoulder junction over the back to the waist.'],
  neck: ['Neck circumference', 'Around the base of the neck where a collar sits.'],
  shoulderToShoulder: ['Shoulder width', 'Across the back from shoulder tip to shoulder tip.'],
  shoulderSlope: ['Shoulder slope', 'Downward shoulder angle in degrees. Use a level and angle tool.'],
  waistToArmpit: ['Waist to armpit', 'Vertical distance from natural waist to armpit level.'],
  waistToHips: ['Waist to hip line', 'Vertical distance from natural waist to fullest hip line.'],
  shoulderToWrist: ['Shoulder to wrist', 'Shoulder tip to wrist with your arm slightly bent.'],
  shoulderToElbow: ['Shoulder to elbow', 'Shoulder tip to the elbow along a slightly bent arm.'],
  wrist: ['Wrist circumference', 'Around the wrist at the hand joint.'],
  head: ['Head circumference', 'Around the widest part of the head.'],
  crossSeam: ['Full crotch length', 'From front waist through the legs to back waist along the body.'],
  crossSeamFront: ['Front crotch length', 'From front waist to the centre of the crotch.'],
  seat: ['Seat circumference', 'Around the fullest part of the seat, tape level.'],
  seatBack: ['Back seat arc', 'Along the back half of the seat from side seam to side seam.'],
  waistBack: ['Back waist arc', 'Along the back half of your waist from side to side.'],
  waistToFloor: ['Waist to floor', 'Vertical distance from natural waist to the floor, barefoot.'],
  waistToKnee: ['Waist to knee', 'Vertical distance from waist to the centre of the knee.'],
  waistToSeat: ['Seated rise', 'Sit upright on a flat chair. Measure vertically from waist to chair.'],
  waistToUpperLeg: ['Waist to upper thigh', 'Vertical distance from waist to the fullest upper-thigh level.'],
  knee: ['Knee circumference', 'Around the centre of a slightly bent knee.'],
  heel: ['Heel diagonal circumference', 'Around the heel and top of the foot. The cuff must pass over this.'],
  upperLeg: ['Upper thigh circumference', 'Around the fullest upper thigh.'],
  bustSpan: ['Bust point spacing', 'Horizontal distance between the fullest points.'],
  highBust: ['High bust circumference', 'Around the chest above the bust, under the armpits.'],
  underBust: ['Underbust circumference', 'Around the torso immediately under the bust.'],
  garmentLength: ['Finished garment length', 'From the high shoulder to the finished hem.'],
  hand: ['Hand circumference', 'Around the knuckles without the thumb.'],
  palmLength: ['Palm length', 'From wrist crease to the base of the middle finger.'],
  indexLength: ['Index finger length', 'From the web to the fingertip.'],
  middleLength: ['Middle finger length', 'From the web to the fingertip.'],
  ringLength: ['Ring finger length', 'From the web to the fingertip.'],
  littleLength: ['Little finger length', 'From the web to the fingertip.'],
  thumbLength: ['Thumb length', 'From the thumb web to the thumb tip.'],
  fingerCirc: ['Middle finger circumference', 'Around the widest part of the middle finger.'],
};
const fs = (id, name, group, D, i18n, fabric, info, options = []) => ({ id, name, group, D, i18n, fabric, info, measurements: D.patternConfig.measurements, options, source: `https://freesewing.eu/docs/designs/${id}/` });
const n = (key, label, value, min, max, unit='mm') => ({ key, label, value, min, max, unit });
export const DESIGNS = [
  { id:'kimono', name:'Kimono robe', group:'Clothing', measurements:['chest','hips','biceps','shoulderToShoulder','shoulderToWrist','garmentLength'], fabric:'Woven cotton, linen or rayon. Prewash before cutting.', info:'Straight-panel wrap robe with rectangular sleeves, front band and tie belt.', options:[n('ease','Body ease',180,80,360),n('sleeveDepth','Sleeve depth',300,180,600),n('overlap','Front overlap',100,50,220)] },
  fs('hugo','Hoodie','Clothing',Hugo,hugoI18n,'Sweatshirt knit with crosswise stretch. Ribbing for cuffs and hem.','Raglan sleeves, shaped hood, kangaroo pocket and ribbed cuffs.', ['chestEase','lengthBonus','ribbingStretch']),
  fs('sven','Sweatshirt','Clothing',Sven,svenI18n,'Sweatshirt knit; ribbing for cuffs, neckline and hem.','Long sleeves with separate neckband, cuffs and waistband.', ['chestEase','lengthBonus']),
  fs('paco','Trousers / joggers','Clothing',Paco,pacoI18n,'Bottom-weight woven or stable sweatshirt fabric. Elastic for the waist.','Elastic waist, shaped crotch, pockets and optional elastic cuffs.', ['frontPockets','backPockets','elasticatedCuff','seatEase','lengthBonus']),
  { id:'tracksuit', name:'Sweatsuit', group:'Clothing', measurements:[...new Set([...Hugo.patternConfig.measurements,...Paco.patternConfig.measurements])], fabric:'Sweatshirt knit, ribbing and waist elastic.', info:'Complete hoodie and jogger patterns in one document.', options:[] },
  fs('jaeger','Tailored jacket','Clothing',Jaeger,jaegerI18n,'Suiting or coat-weight woven, lining, canvas and interfacing.','Sport-coat construction with lapels, two-part sleeves, pockets, facings and lining.', ['buttons','chestEase','waistEase','hipsEase','lengthBonus']),
  fs('simon','Button-down shirt','Clothing',Simon,simonI18n,'Shirting-weight woven fabric, interfacing and buttons.','Collar, collar stand, cuffs, sleeve plackets and shaped body.', ['chestEase','waistEase','lengthBonus']),
  fs('teagan','T-shirt','Clothing',Teagan,teaganI18n,'Jersey knit with crosswise stretch and neckband fabric.','Made-to-measure jersey top with set-in sleeves.', ['chestEase','lengthBonus']),
  fs('sandy','Circle skirt','Clothing',Sandy,sandyI18n,'Woven fabric, waistband interfacing and a suitable closure.','Parametric circle skirt with separate waistband.', ['circleRatio','lengthBonus','panels']),
  fs('tamiko','Zero-waste top','Clothing',Tamiko,tamikoI18n,'Lightweight woven cotton, linen or rayon.','Geometric top with a fabric-efficient cutting layout.', []),
  { id:'glove', name:'Stretch gloves', group:'Accessories', defaultSa:3, measurements:['hand','palmLength','indexLength','middleLength','ringLength','littleLength','thumbLength','fingerCirc','wrist'], fabric:'Soft four-way stretch knit or thin stretch fleece. Not intended for leather or protective use.', info:'Two-panel, five-finger stretch glove with an integrated side thumb. Use 3–5 mm seams and cut mirrored pairs.',options:[n('cuffLength','Cuff length',55,25,180),n('ease','Hand ease',6,0,30)] },
  { id:'plush', name:'Stuffed animal', group:'Soft toys', measurements:[], fabric:'Fleece, minky or plush fabric and toy stuffing.', info:'Flat-sewn plush animal with a shaped body, ears, arms and legs. All parts are drafted to the selected dimensions.', options:[n('height','Finished body height',280,100,900),n('width','Finished body width',180,70,600),n('earLength','Ear length',70,20,300),n('limbLength','Limb length',90,30,300)] },
  fs('octoplushy','Octopus plush','Soft toys',Octoplushy,octoI18n,'Soft fleece or plush fabric and toy stuffing.','Sculpted octopus with head sections, eight arms and fabric eyes.', ['size','armLength','armWidth']),
  fs('hi','Shark plush','Soft toys',Hi,hiI18n,'Soft fleece or plush fabric and toy stuffing.','Three-dimensional shark with body panels, fins and mouth.', ['size']),
  {id:'tote',name:'Boxed tote bag',group:'Accessories',measurements:[],fabric:'Canvas or sturdy woven fabric. Optional lining and interfacing.',info:'Boxed-corner tote with shaped body panels and separate straps.',options:[n('width','Finished width',350,100,700),n('height','Finished height',360,100,800),n('depth','Finished depth',100,20,250),n('strapLength','Strap length',650,250,1600)]},
  {id:'pillow',name:'Envelope cushion',group:'Home',measurements:[],fabric:'Medium-weight woven fabric and a cushion insert.',info:'Full-size front and overlapping back panels, including seam allowances.',options:[n('width','Insert width',450,150,1000),n('height','Insert height',450,150,1000),n('overlap','Back overlap',120,60,300)]},
  {id:'panel',name:'Custom pieces',group:'Custom',measurements:[],fabric:'Choose fabric appropriate to your own construction.',info:'Draft rectangular, elliptical and polygon pieces in real dimensions. Custom assemblies need your own seam and construction plan.',options:[]},
];
export const BY_ID = Object.fromEntries(DESIGNS.map(d=>[d.id,d]));
export function optionsFor(d) {
  return d.options.map(o=>{
    if(typeof o !== 'string') return o;
    const c=d.D.patternConfig.options[o];
    return {key:o,label:humanize(o),value:c?.pct ?? c?.bool ?? c?.count ?? c?.mm ?? c?.deg ?? c?.dflt ?? 0,min:c?.min ?? 0,max:c?.max ?? 100,unit:c?.list?'select':c?.pct!==undefined?'%':c?.bool!==undefined?'boolean':c?.deg!==undefined?'degrees':c?.count!==undefined?'count':'mm',choices:c?.list, config:c};
  });
}
export const measurementLabel = key => FIELDS[key]?.[0] || humanize(key);
export const measurementHelp = key => FIELDS[key]?.[1] || `Measure ${humanize(key).toLowerCase()} on the body.`;
