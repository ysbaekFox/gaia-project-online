import {parentPort} from 'node:worker_threads';
import {chooseSearchDecision} from '../../src/ai/search.ts';
parentPort!.on('message',async ({id,game,settings})=>{
 const d=await chooseSearchDecision(game,settings);
 parentPort!.postMessage({id,kind:'checkpoint',decision:d});
 if(settings.seed==='stall'){while(true){/* deterministic watchdog fixture */}}
 if(settings.seed==='error'){parentPort!.postMessage({id,ok:false,code:'engine-error',message:'deliberate engine error'});return;}
 parentPort!.postMessage({id,ok:true,decision:d});
});
