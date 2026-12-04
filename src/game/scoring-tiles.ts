import type { RulesMode } from '../map/state.ts';
export interface RoundScoringTile {id:string;name:string;event:string;vp:number;file?:string;expansion?:boolean}
const round=(id:string,name:string,event:string,vp:number,file?:string,expansion=false):RoundScoringTile=>({id,name,event,vp,file:file?`round_scoring_tiles/${expansion?'lost_fleet':'base'}/${file}.png`:undefined,expansion});
// Ten physical base tiles: the two large-building tiles have the same multiplayer effect.
export const ROUND_SCORING_TILES:RoundScoringTile[]=[
 round('mine','광산 건설','mine',2,'mine_2vp'),
 round('large','의회·아카데미 업그레이드','large',5,'planetary_institute_academy_5vp'),
 round('research','연구 진보','research',2,'research_progress_2vp'),
 round('trading3','교역소 업그레이드','trading',3,'trading_station_3vp'),
 round('trading4','교역소 업그레이드','trading',4,'trading_station_4vp'),
 round('large-2','의회·아카데미 업그레이드','large',5,'planetary_institute_academy_5vp'),
 round('federation','연방 토큰 획득','federation',5,'federation_5vp'),
 round('gaia3','가이아 행성 광산 건설','gaia',3,'gaia_mine_3vp'),
 round('gaia4','가이아 행성 광산 건설','gaia',4,'gaia_mine_4vp'),
 round('terraform','테라포밍 단계','terraform',2,'terraforming_step_2vp'),
 round('new-sector','새 섹터 식민지화','new-sector',3,'new_sector_3vp',true),
 round('new-type','새 행성 종류 식민지화','new-type',3,'new_planet_type_3vp',true),
 round('lab','연구소 업그레이드','lab',4,'research_lab_4vp',true),
];
export interface FinalScoringTile {id:string;name:string;neutral:number;file?:string;expansion?:boolean}
export const FINAL_SCORING_TILES:FinalScoringTile[]=[
 {id:'structures',name:'전체 구조물',neutral:11,file:'base/structures'},
 {id:'federated',name:'연방 내 구조물',neutral:10,file:'base/structures_in_federations'},
 {id:'gaia',name:'가이아 행성',neutral:4,file:'base/gaia_planets'},
 {id:'satellites',name:'위성',neutral:8,file:'base/satellites'},
 {id:'sectors',name:'식민지화한 섹터',neutral:6,file:'base/sectors'},
 {id:'types',name:'식민지화한 행성 종류',neutral:5,file:'base/final_planet'},
 {id:'deep',name:'식민지화한 깊은 섹터',neutral:3,file:'lost_fleet/deep_space_sectors',expansion:true},
 {id:'asteroid',name:'식민지화한 소행성',neutral:3,file:'lost_fleet/asteroids',expansion:true},
 {id:'distance',name:'의회와 아카데미 사이 최대 거리',neutral:8,file:'lost_fleet/planetary_institute_academy_distance',expansion:true},
];
export const roundScoringPool=(mode:RulesMode)=>ROUND_SCORING_TILES.filter(t=>mode==='lost-fleet'||!t.expansion).map(t=>t.id);
export const finalScoringPool=(mode:RulesMode)=>FINAL_SCORING_TILES.filter(t=>mode==='lost-fleet'||!t.expansion).map(t=>t.id);
export function roundScoringTile(id:string):RoundScoringTile {
 const tile=ROUND_SCORING_TILES.find(t=>t.id===id);if(!tile)throw new Error(`알 수 없는 라운드 점수 타일: ${id}`);return tile;
}
export function finalScoringTile(id:string,mode:RulesMode):FinalScoringTile {
 const tile=FINAL_SCORING_TILES.find(t=>t.id===id);if(!tile)throw new Error(`알 수 없는 최종 점수 타일: ${id}`);
 const adjusted=id==='types'&&mode==='lost-fleet'?{...tile,neutral:6,file:'lost_fleet/final_planet_lostfleet'}:tile;
 return {...adjusted,file:adjusted.file?`final_scoring_tiles/${adjusted.file}.png`:undefined};
}
