import {mkdirSync,writeFileSync} from 'node:fs';
import {technologyScenario} from './technology-scenario.ts';
import {createGameSnapshot} from '../src/game/snapshot.ts';
import {loadGameSnapshot} from '../src/game/load-snapshot.ts';
const snapshot=createGameSnapshot(technologyScenario().state);
const cases:Record<string,(x:typeof snapshot)=>void>={
 negativeOre:x=>{x.gameState.players[0].resources.ore=-1;},
 researchLevel99:x=>{x.gameState.players[0].research.science=99;},
 duplicatePlayerOrder:x=>{x.gameState.playerOrder=x.gameState.players.map(()=>x.gameState.players[0].id);},
 offBoardStructure:x=>{x.gameState.structures[0].position={q:999,r:999};},
 inconsistentShuttleSlots:x=>{x.gameState.main.shipSlots.twilight=[];},
 negativeTechSupply:x=>{x.gameState.main.technologySlots[0].remaining=-5;},
 invalidPending:x=>{x.gameState.main.pending=[{playerId:'p1',kind:'unknown' as any}];},
 wrongGeneratorVersion:x=>{x.versions.mapGenerator='incompatible-future';},
 inconsistentAcademy:x=>{x.gameState.main.academy.p1=[];},
 unknownPhase:x=>{x.gameState.round.phase='unknown' as any;},
};
const results=Object.entries(cases).map(([name,mutate])=>{const copy=structuredClone(snapshot);mutate(copy);try{loadGameSnapshot(JSON.stringify(copy));return {name,accepted:true};}catch(e){return {name,accepted:false,message:(e as Error).message};}});
mkdirSync('test-results/game-state-audit',{recursive:true});
writeFileSync('test-results/game-state-audit/invalid-inputs.json',JSON.stringify(results,null,2)+'\n');console.log(results);
