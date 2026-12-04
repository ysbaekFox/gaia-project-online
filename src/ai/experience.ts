import type {RecordedAction} from '../game/replay.ts';
import type {GameState} from '../game/setup.ts';
import {snapshotVersions} from '../game/compatibility.ts';
import {ENCODER_VERSION,encodeGame} from './encoding.ts';
export const VALUE_VERSION='final-vp-estimate-v1';
export const SEARCH_POLICY='mcts-retrieval-v1';
export interface ExperiencePayload {
 datasetVersion:string;encoderVersion:string;engine:string;rules:string;catalog:string;mode:string;players:number;
 phase:string;faction:string;split:'train'|'evaluation';setupGroup:string;recordId:string;decision:number;
 action:RecordedAction;remainingScores:number[];source:'self-play'|'human-ai';valueVersion:string;
}
export interface ExperiencePoint {id:string;vector:number[];payload:ExperiencePayload}
export interface Neighbor extends ExperiencePoint {score:number}
export interface RetrievalQuery {collection:string;vector:number[];must:Record<string,string|number>;excludeSetupGroup:string;limit:number;scoreThreshold:number}
export type Retriever=(query:RetrievalQuery)=>Promise<Neighbor[]>;
export function retrievalQuery(s:GameState,id:string,datasetVersion:string,setupGroup:string):RetrievalQuery {
 const v=snapshotVersions();return {collection:`gaia_${datasetVersion}`,vector:encodeGame(s,id).vector,
  must:{datasetVersion,encoderVersion:ENCODER_VERSION,engine:v.engine,rules:v.rules,catalog:v.catalog,mode:s.map.rulesMode,players:s.players.length,phase:s.round.phase,faction:s.players.find(p=>p.id===id)!.factionId,split:'train',valueVersion:VALUE_VERSION},excludeSetupGroup:setupGroup,limit:8,scoreThreshold:.65};
}
export function compatibleNeighbors(query:RetrievalQuery,points:Neighbor[]):Neighbor[]{
 return points.filter(p=>p&&Number.isFinite(p.score)&&p.score>=query.scoreThreshold&&Array.isArray(p.vector)&&p.vector.length===query.vector.length&&p.vector.every(Number.isFinite)&&p.payload&&
  Object.entries(query.must).every(([k,v])=>(p.payload as unknown as Record<string,unknown>)[k]===v)&&p.payload.setupGroup!==query.excludeSetupGroup&&
  Array.isArray(p.payload.remainingScores)&&p.payload.remainingScores.length===Number(query.must.players)&&p.payload.remainingScores.every(Number.isFinite)&&p.payload.action&&typeof p.payload.action.type==='string');
}
