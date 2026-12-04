import { roundScoringPool, finalScoringPool } from './scoring-tiles.ts';
import type { Axial } from '../map/hex.ts';
import type { Research, Resources, Power } from './resources.ts';
import type { Player } from './factions.ts';
import { seededRandom } from '../map/state.ts';
import type { RulesMode } from '../map/state.ts';
export const TRACKS: (keyof Research)[]=['terraforming','navigation','artificialIntelligence','gaiaProject','economy','science'];
export const TRACK_NAMES:Record<keyof Research,string>={terraforming:'테라포밍',navigation:'항법',artificialIntelligence:'인공지능',gaiaProject:'가이아 프로젝트',economy:'경제',science:'과학'};
export type Cost=Partial<Resources>&{power?:number;tokens?:number;gaiaformers?:number};
export type MineBonus={gaiaPhase?:boolean;steps?:number;range?:number;free?:boolean;asteroid?:boolean;unlimited?:boolean};
export type Pending={playerId:string;kind:'technology'|'research'|'mine'|'gaia'|'range'|'federation-token'|'rescore'|'lost-planet'|'gaia-return'|'tinker'|'charge';powerOptions?:Power[];optional?:boolean;lowest?:boolean;track?:keyof Research;bonus?:MineBonus};
export interface MainState {
  holdTurn:boolean;postAction:boolean;revision:number;passed:string[];used:string[];pending:Pending[];
  technologies:Record<string,{id:string;covered:boolean;covers?:string}[]>;
  technologySlots:{id:string;track?:keyof Research;ship?:string;advanced?:boolean;remaining:number}[];
  federationSupply:Record<string,number>;reservedFederation:string;
  federationTokens:Record<string,{id:string;green:boolean;source:string}[]>;
  federations:{ownerId:string;structures:string[];satellites:Axial[];stations:Axial[]}[];
  explored:Record<string,string[]>;shipSlots:Record<string,string[]>;
  artifacts:string[];ownedArtifacts:Record<string,string[]>;virtualMines:Record<string,string[]>;
  gaiaFormers:Record<string,number>;academy:Record<string,('knowledge'|'qic')[]>;
  economySide:'A'|'B';roundScoring:string[];finalScoring:string[];finalScores:Record<string,number>;
  tinkerTiles:Record<string,string[]>;tinkerSelected:Record<string,string>;
}
export const BASIC_TECH=['charge4','income-ore-power','ore-qic','income-credits','income-credits-knowledge','gaia-vp','types-knowledge','structure-power','vp7'];
export const ADVANCED_TECH=['mines-vp','trading-vp','gaia-vp-instant','sectors-vp','sectors-ore','federations-vp','pass-labs','pass-federations','pass-types','event-research','event-mine','event-trading','action-ore','action-knowledge','action-qic-credits'];
export const EXP_ADVANCED=['large-vp','deep-vp','pass-asteroid','pass-deep','event-terraform','event-ship'];
export const FEDERATIONS:Record<string,Cost&{tokens?:number;tokensIII?:number;green?:boolean}>={knowledge:{vp:6,knowledge:2},ore:{vp:7,ore:2},credits:{vp:7,credits:6},qic:{vp:8,qic:1},tokens:{vp:8,tokens:2},vp:{vp:12,green:false},gleens:{ore:1,knowledge:1,credits:2},'gold-vp':{vp:12},'gold-tech':{},'gold-mine':{},'gold-terraform':{},'gold-credits':{credits:8,vp:8},'gold-ore':{ore:2,qic:1,vp:4},'gold-tokens':{tokensIII:2,vp:8},'gold-knowledge':{knowledge:4,vp:6}};
export const ARTIFACTS=['asteroid','proto','gaia-track','science-track','tracks','income-tokens','knowledge-qic','ore-credits-a','ore-credits-b','income-knowledge-ore','rescore','types','deep'];
export const SHIPS=['twilight','eclipse','rebellion','tfmars'];
export const TECH_NAMES:Record<string,string>={'charge4':'특별 행동: 파워 4충전','income-ore-power':'수입: 광석 1 · 파워 1','ore-qic':'즉시: 광석 1 · QIC 1','income-credits':'수입: 크레딧 4','income-credits-knowledge':'수입: 크레딧 1 · 지식 1','gaia-vp':'가이아 광산: 3승점','types-knowledge':'즉시: 행성 종류당 지식 1','structure-power':'의회·학원 파워 4','vp7':'즉시: 7승점','lf-resources':'즉시: 광석 1 · 지식 3','lf-mine':'즉시: 무료 광산 · 테라포밍 2단계','lf-range':'항법 거리 +1'};
export function createMainState(mode:RulesMode,players:readonly Player[],seed:string|number):MainState {
  const random=seededRandom(`${seed}:main-actions`);
  const shuffle=<T>(a:readonly T[])=>{const out=[...a];for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;};
  const byPlayer=<T>(f:()=>T)=>Object.fromEntries(players.map(p=>[p.id,f()]));
  const basic=shuffle(BASIC_TECH),advanced=shuffle([...ADVANCED_TECH,...(mode==='lost-fleet'?EXP_ADVANCED:[])]);
  const technologySlots:MainState['technologySlots']=basic.map((id,i)=>({id,...(TRACKS[i]?{track:TRACKS[i]}:{}),remaining:players.length}));
  technologySlots.push(...advanced.slice(0,mode==='base'?6:7).map((id,i)=>({id,...(TRACKS[i]?{track:TRACKS[i]}:{}),advanced:true,remaining:1})));
  const federationSupply:Record<string,number>=Object.fromEntries(['knowledge','ore','credits','qic','tokens','vp'].map(id=>[id,3]));
  const reservedFederation=shuffle(Object.keys(federationSupply))[0];federationSupply[reservedFederation]--;
  if(mode==='lost-fleet') {
    const tech=shuffle(['lf-resources','lf-mine','lf-range']);
    const ships=SHIPS.filter(ship=>players.length!==2||ship!=='rebellion');
    ships.filter(ship=>ship!=='twilight').forEach((ship,i)=>technologySlots.push({id:tech[i],ship,remaining:players.length}));
    shuffle(Object.keys(FEDERATIONS).filter(id=>id.startsWith('gold'))).slice(0,ships.length).forEach((id,i)=>federationSupply[`${ships[i]}:${id}`]=1);
  }
  const explored=byPlayer<string[]>(()=>[]),shipSlots=Object.fromEntries(SHIPS.map(id=>[id,[] as string[]]));
  for(const p of players)if(mode==='lost-fleet'&&p.factionId==='moweyds'){explored[p.id]=['tfmars'];shipSlots.tfmars.push(p.id);}
  return {holdTurn:false,postAction:false,revision:0,passed:[],used:[],pending:[],technologies:byPlayer(()=>[]),technologySlots,federationSupply,reservedFederation,federationTokens:byPlayer(()=>[]),federations:[],explored,shipSlots,artifacts:mode==='lost-fleet'?shuffle(ARTIFACTS).slice(0,players.length):[],ownedArtifacts:byPlayer(()=>[]),virtualMines:byPlayer(()=>[]),gaiaFormers:byPlayer(()=>0),academy:byPlayer(()=>[]),economySide:random()<.5?'A':'B',roundScoring:shuffle(roundScoringPool(mode)).slice(0,6),finalScoring:shuffle(finalScoringPool(mode)).slice(0,2),finalScores:{},tinkerTiles:byPlayer(()=>['charge','terraform','qic','terraform3','qic3','knowledge3']),tinkerSelected:{}};
}
Object.assign(TECH_NAMES,{
 'mines-vp':'즉시: 광산당 2승점','trading-vp':'즉시: 교역소당 4승점','gaia-vp-instant':'즉시: 가이아당 2승점','sectors-vp':'즉시: 섹터당 2승점','sectors-ore':'즉시: 섹터당 광석 1','federations-vp':'즉시: 연방 토큰당 5승점','pass-labs':'패스: 연구소당 3승점','pass-federations':'패스: 연방 토큰당 3승점','pass-types':'패스: 행성 종류당 1승점','event-research':'연구 진보: 2승점','event-mine':'광산 건설: 3승점','event-trading':'교역소 업그레이드: 3승점','action-ore':'특별 행동: 광석 3','action-knowledge':'특별 행동: 지식 3','action-qic-credits':'특별 행동: QIC 1 · 크레딧 5','large-vp':'즉시: 의회·학원당 6승점','deep-vp':'즉시: 깊은 섹터당 4승점','pass-asteroid':'패스: 소행성당 2승점','pass-deep':'패스: 깊은 섹터당 3승점','event-terraform':'테라포밍 단계당 2승점','event-ship':'함선 QIC 행동: 4승점',
});
export const FEDERATION_NAMES:Record<string,string>={knowledge:'6승점 · 지식 2',ore:'7승점 · 광석 2',credits:'7승점 · 크레딧 6',qic:'8승점 · QIC 1',tokens:'8승점 · 토큰 I 2',vp:'12승점 (회색)',gleens:'광석 1 · 지식 1 · 크레딧 2','gold-vp':'12승점 (녹색)','gold-tech':'기술 획득','gold-mine':'무료 광산 · 무제한 거리','gold-terraform':'무료 광산 · 테라포밍 3단계','gold-credits':'8승점 · 크레딧 8','gold-ore':'4승점 · 광석 2 · QIC 1','gold-tokens':'8승점 · 토큰 III 2','gold-knowledge':'6승점 · 지식 4'};
export const ARTIFACT_NAMES:Record<string,string>={asteroid:'7승점 · 소행성 광산',proto:'7승점 · 원시 행성 광산','gaia-track':'가이아 연구 레벨당 3승점','science-track':'과학 연구 레벨당 3승점',tracks:'3레벨 이상 트랙당 3승점','income-tokens':'수입: 토큰 III 2','knowledge-qic':'지식 3 · QIC 1','ore-credits-a':'광석 2 · 크레딧 5','ore-credits-b':'광석 3 · 크레딧 3','income-knowledge-ore':'수입: 지식 1 · 광석 1',rescore:'연방 보상 반복',types:'3승점 + 행성 종류',deep:'깊은 섹터당 3승점'};
export const FREE_NAMES:Record<string,string>={'power-qic':'파워 4 → QIC 1','power-ore':'파워 3 → 광석 1','power-knowledge':'파워 4 → 지식 1','power-credit':'파워 1 → 크레딧 1','qic-ore':'QIC 1 → 광석 1','ore-credit':'광석 1 → 크레딧 1','knowledge-credit':'지식 1 → 크레딧 1','ore-token':'광석 1 → 토큰 I 1',burn:'토큰 II 1 제거 → 다른 토큰 III 이동','burn-brainstone':'토큰 II 1 제거 → 브레인스톤 III 이동','burn-discard-brainstone':'브레인스톤 제거 → 토큰 II를 III로','xenos-token':'광석 1 → 토큰 III 1','bal-taks':'포머 가이아 이동 → QIC 1',nevlas:'토큰 III 가이아 이동 → 지식 1','hadsch-ore':'크레딧 3 → 광석 1','hadsch-knowledge':'크레딧 4 → 지식 1','hadsch-qic':'크레딧 4 → QIC 1'};
