import {initialPlacementAudit} from './initial-placement-planning.ts';
import {federationAudit} from './federation-audit.ts';
import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {economicSimulation} from './economic-simulation.ts';
import {economicReport} from './economic-report.ts';
import {serializeGameSnapshot} from '../src/game/snapshot.ts';
// Usage: node --experimental-strip-types scripts/simulate-economic-game.ts MAP_SEED COMPONENT_SEED [OUTPUT_JSON]
// Output is opt-in: a weaker trial must not silently replace the current review fixture.
const seed=Number(process.argv[2]??12),components=process.argv[3]??'scoring-156975';
if(!Number.isSafeInteger(seed))throw new Error('MAP_SEED must be an integer');
const {state,replay}=economicSimulation(seed,true,['moweyds','darkanians','geodens','hadsch-hallas'],components);
console.log(JSON.stringify({...economicReport(state),federations:federationAudit(replay.initial,replay.steps),initialPlacement:initialPlacementAudit(replay.initial,replay.steps)},null,2));
if(process.argv[4]){mkdirSync(dirname(process.argv[4]),{recursive:true});writeFileSync(process.argv[4],serializeGameSnapshot(state)+'\n');console.log(`Saved playable round-six checkpoint: ${process.argv[4]}`);}
