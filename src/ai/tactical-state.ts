import {technologyEconomyValue} from './technology-economy.ts';
/** The current policy's shared state terms. Training Phi remains versioned in
 * scoringConversionEconomy; these guide search, not fabricated game rewards. */
import type {GameState} from '../game/setup.ts';
import {colonyCounts} from '../game/effects.ts';
import {passPoints} from '../game/main-actions.ts';
import {baselineValue} from './baseline.ts';
import {ownedTechnologyRunway,technologyPreparation} from './technology-return.ts';
import {qicConversionPotential,federationFundingPotential} from './conversion-opportunities.ts';
import {developmentEconomyValue} from './development-economy.ts';
import {expansionPotential} from './expansion-opportunities.ts';
import {navigationRunway} from './research-landmarks.ts';
import {gaiaFollowupValue,terraformStagingValue} from './expansion-development.ts';
import {stockValue} from './resource-planning.ts';
import {federationConcentration} from './federation-balance.ts';
const cache=new WeakMap<GameState,Map<string,ReturnType<typeof compute>>>();
function compute(s:GameState,id:string){
 const p=s.players.find(p=>p.id===id)!,c=colonyCounts(s,id);
 // baselineValue already counts these booster passes, but omitted owned
 // advanced pass tiles and the former booster. Add only the missing part.
 const baselinePass:Record<string,number>={'base-06':c.mines,'base-07':c.labs*3,'base-08':c.trading*2,'base-09':c.large*4,'base-10':c.gaia,'lost-fleet-02':c.types,'lost-fleet-03':c.deep*2};
 const ended=s.round.phase==='ended';
 return {state:baselineValue(s,id),technologyEconomy:technologyEconomyValue(s,id),
  passRewards:ended||s.main.passed.includes(id)?0:passPoints(s,p)-(baselinePass[s.round.selectedBoosters[id]]??0),
  technologyRunway:ownedTechnologyRunway(s,id),technologyPreparation:technologyPreparation(s,id),
  qicConversion:qicConversionPotential(s,id),federationFunding:federationFundingPotential(s,id),
  federationConcentration:-federationConcentration(s,id),resourceStock:stockValue(s,id),
  expansionOptions:expansionPotential(s,id),developmentEconomy:developmentEconomyValue(s,id),
  navigationRunway:navigationRunway(s,id).score,gaiaFollowup:gaiaFollowupValue(s,id),terraformStaging:terraformStagingValue(s,id)};
}
export function tacticalStateTerms(s:GameState,id:string){let m=cache.get(s);if(!m){m=new Map();cache.set(s,m);}if(!m.has(id))m.set(id,compute(s,id));return m.get(id)!;}
export function tacticalStateValue(s:GameState,id:string){return Object.values(tacticalStateTerms(s,id)).reduce((v,x)=>v+x,0);}
export function tacticalStateDelta(before:GameState,id:string,after:GameState){
 const a=tacticalStateTerms(before,id),b=tacticalStateTerms(after,id);
 return Object.fromEntries((Object.keys(a) as (keyof typeof a)[]).map(k=>[k,b[k]-a[k]]));
}
