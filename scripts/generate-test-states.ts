import {mkdirSync,readdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {technologyScenario} from './technology-scenario.ts';
import {incomeTotals} from './economic-simulation.ts';
import {serializeGameSnapshot} from '../src/game/snapshot.ts';
const dir=new URL('../public/test-states/',import.meta.url);
const {state}=technologyScenario();
if(state.round.number!==6||state.round.phase!=='action')throw new Error('Expected playable final round');
for(const p of state.players){const income=incomeTotals(state,p.id);if(p.resources.vp<50||income.ore<6||income.credits<2||income.knowledge<5||!state.main.explored[p.id].length||state.main.technologies[p.id].length<4)throw new Error('Score / income / exploration target was not met');}
const snapshot=serializeGameSnapshot(state);
mkdirSync(dir,{recursive:true});
// This folder contains generated test snapshots only; keep one current scenario.
for(const name of readdirSync(dir))if(name.endsWith('.json'))unlinkSync(new URL(name,dir));
writeFileSync(new URL('final-round.json',dir),snapshot+'\n');
console.log(`Saved final-round.json: round ${state.round.number}, ${state.history?.length} history entries, ${state.structures.length} structures.`);
