import {encodeGame,ENCODER_VERSION,VECTOR_SIZE} from './encoding.ts';
import {encodeAction,ACTION_ENCODER_VERSION,ACTION_VECTOR_SIZE} from './action-encoding.ts';
import {encodeStructuredGame,encodeStructuredAction,encodeStructuredActions,STRUCTURED_ENCODER,STRUCTURED_LAYOUT} from './structured-encoding.ts';
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
export function encodingContract(version=ENCODER_VERSION){
 if(version===ENCODER_VERSION)return {encoderVersion:version,vectorSize:VECTOR_SIZE,actionEncoderVersion:ACTION_ENCODER_VERSION,actionVectorSize:ACTION_VECTOR_SIZE};
 if(version===STRUCTURED_ENCODER){const {encoderVersion,vectorSize,actionEncoderVersion,actionVectorSize}=STRUCTURED_LAYOUT;return {encoderVersion,vectorSize,actionEncoderVersion,actionVectorSize};}
 throw new Error(`지원하지 않는 모델 입력 버전: ${version}`);
}
export function encodeModelState(s:GameState,version=ENCODER_VERSION,perspective?:string){encodingContract(version);return version===ENCODER_VERSION?encodeGame(s,perspective):encodeStructuredGame(s,perspective);}
export function encodeModelAction(s:GameState,a:RecordedAction,version=ENCODER_VERSION,perspective?:string,after?:GameState){encodingContract(version);return version===ENCODER_VERSION?encodeAction(a):encodeStructuredAction(s,a,perspective,after);}
/** One candidate batch shares state-derived input preparation. */
export function encodeModelActions(s:GameState,actions:RecordedAction[],version=ENCODER_VERSION,perspective?:string,afterStates?:GameState[]){encodingContract(version);return version===ENCODER_VERSION?actions.map(encodeAction):encodeStructuredActions(s,actions,perspective,afterStates);}
/** Equality for recorded choices must not depend on hash collisions or request revisions. */
export function semanticActionKey(action:RecordedAction){
 const transient=new Set(['playerId','ownerId','turn','revision','stepIndex','holdTurn','cost','rewards']);
 function canonical(value:unknown,field=''):unknown{
  if(field==='position'&&value&&typeof value==='object'){const p=value as {q:number;r:number};return {q:p.q,r:p.r};}
  if(Array.isArray(value)){const items=value.map(x=>canonical(x));return ['structureIds','satellites'].includes(field)?items.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))):items;}
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k,v])=>!transient.has(k)&&v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v,k)]));
  return value;
 }
 return JSON.stringify(canonical(action));
}
