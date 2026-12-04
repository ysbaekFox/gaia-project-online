import {SETUP_VERSION} from './setup.ts';
import {GENERATOR_VERSION} from '../map/state.ts';
import {SECTORS,getTile} from '../map/catalog.ts';
import {FACTIONS,createPlayers} from './factions.ts';
import {BOOSTERS} from './boosters.ts';
import {BASIC_TECH,ADVANCED_TECH,EXP_ADVANCED,FEDERATIONS,ARTIFACTS,SHIPS} from './main-state.ts';
import {ROUND_SCORING_TILES,FINAL_SCORING_TILES} from './scoring-tiles.ts';
import {PLANET_WHEEL} from './terraforming.ts';

// Bump engine when transition semantics change; rules when the rule contract changes.
// A catalog fingerprint does not fingerprint source code.
export const ENGINE_VERSION='1.0.0';
export const RULES_VERSION='2026-11-22.1';
export const GAME_SNAPSHOT_VERSION=2;
/** Stable content identity, not a cryptographic signature or tamper protection. */
export function contentFingerprint(value:unknown):string {
 const stable=(v:unknown):unknown=>Array.isArray(v)?v.map(stable):v!==null&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,stable(x)])):v;
 let hash=2166136261;for(const c of JSON.stringify(stable(value))){hash^=c.charCodeAt(0);hash=Math.imul(hash,16777619);}
 return `fnv1a32:${(hash>>>0).toString(16).padStart(8,'0')}`;
}
const tiles=[...SECTORS,...Array.from({length:8},(_,i)=>['a','b'].map(face=>getTile(String(11+i),face as 'a'|'b','DeepSpace'))).flat(),...[...SHIPS,'proto','empty','asteroid_1','asteroid_2','asteroid_3','asteroid_4'].map(id=>getTile(id,'standard','Interspace'))];
const catalog=()=>({
 tiles:tiles.map(({id,kind,face,cells})=>({id,kind,face,cells})),
 factions:FACTIONS.map(({id,boardId,planet,expansion})=>({id,boardId,planet,expansion,starting:createPlayers([id])[0]})),
 boosters:BOOSTERS.map(({image,name,...b})=>b),
 basicTech:BASIC_TECH,advancedTech:ADVANCED_TECH,expansionTech:EXP_ADVANCED,federations:FEDERATIONS,artifacts:ARTIFACTS,
 round:ROUND_SCORING_TILES.map(({file,...t})=>t),final:FINAL_SCORING_TILES.map(({file,...t})=>t),planetWheel:PLANET_WHEEL,
});
let fingerprint:string|undefined;
export function snapshotVersions(){return {setup:SETUP_VERSION,mapGenerator:GENERATOR_VERSION,engine:ENGINE_VERSION,rules:RULES_VERSION,catalog:fingerprint??=contentFingerprint(catalog())};}
export function validateSnapshotVersions(value:unknown,legacy=false):void {
 if(value===null||typeof value!=='object')throw new Error('게임 버전 정보가 없습니다.');
 const actual=value as Record<string,unknown>,expected=snapshotVersions();
 for(const name of (legacy?['setup','mapGenerator']:Object.keys(expected)) as (keyof typeof expected)[])if(actual[name]!==expected[name])throw new Error(`호환되지 않는 게임 버전 · ${name}: ${String(actual[name])} (현재 ${expected[name]})`);
}
