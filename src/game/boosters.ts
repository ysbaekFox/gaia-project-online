import type { RulesMode } from '../map/state.ts';
import { seededRandom } from '../map/state.ts';
export interface Income { ore?:number;credits?:number;knowledge?:number;qic?:number;charge?:number;tokens?:number;vp?:number;tokensIII?:number }
export interface Booster {id:string;name:string;image:string;expansion:boolean;income:Income;effect:string}
// Stable IDs follow the numbered lists in base p.23 and Lost Fleet p.14.
export const BOOSTERS:readonly Booster[]=[
  {id:'base-01',name:'광석과 지식',image:'base/income_ore_knowledge.png',expansion:false,income:{ore:1,knowledge:1},effect:'수입: 광석 1 · 지식 1'},
  {id:'base-02',name:'크레딧과 QIC',image:'base/income_credits_qic.png',expansion:false,income:{credits:2,qic:1},effect:'수입: 크레딧 2 · QIC 1'},
  {id:'base-03',name:'파워 토큰과 광석',image:'base/income_power_tokens_ore.png',expansion:false,income:{tokens:2,ore:1},effect:'수입: 새 파워 토큰 2개(I) · 광석 1'},
  {id:'base-04',name:'테라포밍',image:'base/action_terraforming.png',expansion:false,income:{credits:2},effect:'수입: 크레딧 2 / 특별 행동: 무료 테라포밍 1단계 광산 건설(광산 비용 별도)'},
  {id:'base-05',name:'항법 거리',image:'base/action_range.png',expansion:false,income:{charge:2},effect:'수입: 파워 2충전 / 특별 행동: 거리 +3으로 광산 건설·가이아 프로젝트(확장: 함선 탐사도 가능)'},
  {id:'base-06',name:'광산',image:'base/pass_mines.png',expansion:false,income:{ore:1},effect:'수입: 광석 1 / 패스: 광산당 1승점'},
  {id:'base-07',name:'연구소',image:'base/pass_research_labs.png',expansion:false,income:{knowledge:1},effect:'수입: 지식 1 / 패스: 연구소당 3승점'},
  {id:'base-08',name:'교역소',image:'base/pass_trading_stations.png',expansion:false,income:{ore:1},effect:'수입: 광석 1 / 패스: 교역소당 2승점'},
  {id:'base-09',name:'의회와 학원',image:'base/pass_planetary_institutes_academies.png',expansion:false,income:{charge:4},effect:'수입: 파워 4충전 / 패스: 의회·학원당 4승점'},
  {id:'base-10',name:'가이아 행성',image:'base/pass_gaia_planets.png',expansion:false,income:{credits:4},effect:'수입: 크레딧 4 / 패스: 가이아 식민지당 1승점'},
  {id:'lost-fleet-01',name:'가이아포머',image:'lost_fleet/pass_gaiaformers.png',expansion:true,income:{ore:1},effect:'수입: 광석 1 / 패스: 획득한 가이아포머당 3승점(폐기한 포머 제외)'},
  {id:'lost-fleet-02',name:'행성 종류',image:'lost_fleet/pass_planet_types.png',expansion:true,income:{ore:1},effect:'수입: 광석 1 / 패스: 식민지화한 행성 종류당 1승점'},
  {id:'lost-fleet-03',name:'Deep Space',image:'lost_fleet/pass_deep_space_sectors.png',expansion:true,income:{credits:3},effect:'수입: 크레딧 3 / 패스: 식민지화한 Deep Space 섹터당 2승점'},
  {id:'lost-fleet-04',name:'즉시 가이아 변환',image:'lost_fleet/action_gaia_transformation.png',expansion:true,income:{charge:2},effect:'수입: 파워 2충전 / 특별 행동: 프로젝트 토큰 없이 즉시 가이아 변환(포머·거리 조건 유지)'},
];
export function booster(id:string):Booster {
  const tile=BOOSTERS.find(b=>b.id===id);if(!tile)throw new Error('알 수 없는 라운드 부스터입니다.');return tile;
}
export function drawBoosters(mode:RulesMode,count:number,seed:string|number):string[] {
  const pool=BOOSTERS.filter(b=>mode==='lost-fleet'||!b.expansion).map(b=>b.id),random=seededRandom(`${typeof seed}:${seed}:boosters`);
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
  return pool.slice(0,count+3);
}

/** Special actions printed on owned booster tiles (base p.23, expansion p.14). */
export const BOOSTER_SPECIAL_ACTIONS:Readonly<Record<string,string>>={
 'base-04':'booster-terraform','base-05':'booster-range','lost-fleet-04':'booster-gaia',
};
