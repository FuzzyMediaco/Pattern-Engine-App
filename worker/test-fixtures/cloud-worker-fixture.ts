import worker, { InferenceBudget } from '../index';

export { InferenceBudget };
const base = {
  kind:'plan', proposal:{version:1,name:'Test sea creature',material:'fleece',color:'#ad7655',
    dimensions:{height:304.8,width:252,depth:252},shape:{kind:'surface',sides:8,gap:90,contrast:true,
      stations:[[0,.88,.88,0,0],[.23,1,1,0,0],[.58,.97,.93,0,0],[.83,.62,.60,0,0],[1,.15,.15,0,0]],
      limbs:Array.from({length:8},(_,sector)=>({name:'Arm '+(sector+1),sector,center:.5,root:.85,
        reach:212+sector*3,tip:.3,curl:55+sector})),
      embroidery:[{name:'Eye',sector:1,triangle:4,size:.6},{name:'Eye',sector:2,triangle:4,size:.6}]}},
  changes:['Created a shell with eight arms.'],grounding:{observations:[],uncertainties:[]},
};

export default {
  async fetch(request: Parameters<typeof worker.fetch>[0], env: Parameters<typeof worker.fetch>[1]) {
    const localAi = {
      async run(_model: string, input: unknown) {
        const call = input as {response_format: {json_schema: {properties:Record<string,unknown>}},
          messages: {content:string}[]};
        const properties = call.response_format.json_schema.properties;
        let response: unknown;
        if (properties.method) response = {method:'surface',message:'',choices:[],
          checks:{appendageCount:8,embroideryCount:2,widestSection:{min:.2,max:.8}},grounding:{observations:[],uncertainties:[]}};
        else if (properties.verdict) response = {verdict:'revise',findings:['Lengthen the arms.'],
          correctionTargets:[{findingIndex:0,field:'reach'}],comparison:'closer'};
        else {
          const plan = structuredClone(base);
          if (call.messages[1].content.includes('Lengthen the arms.'))
            plan.proposal.shape.limbs.forEach(limb=>{limb.reach+=20;});
          response = plan;
        }
        return {response,usage:{prompt_tokens:20,completion_tokens:20,neurons:2}};
      },
    };
    return worker.fetch(request,{...env,AI:localAi});
  },
};
