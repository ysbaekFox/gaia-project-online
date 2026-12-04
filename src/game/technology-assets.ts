import type { RulesMode } from '../map/state.ts';
const BASIC_FILES:Record<string,string>={
 charge4:'action_charge_power','income-ore-power':'income_ore_power','ore-qic':'ore_qic','income-credits':'income_credits','income-credits-knowledge':'income_knowledge_credits','gaia-vp':'build_gaia_mine','types-knowledge':'knowledge_per_planet_type','structure-power':'planetary_institute_academy_power',vp7:'victory_points',
};
const ADVANCED_FILES:Record<string,string>={
 'mines-vp':'mines','trading-vp':'trading_stations','gaia-vp-instant':'gaia_planets','sectors-vp':'sectors','sectors-ore':'ore_per_sector','federations-vp':'federation_tokens','pass-labs':'pass_research_labs','pass-federations':'pass_federation_tokens','event-research':'research_progress','event-mine':'build_mine','event-trading':'build_trading_station','action-ore':'action_ore','action-knowledge':'action_knowledge','action-qic-credits':'action_qic_credits',
};
const EXP_ADVANCED_FILES:Record<string,string>={
 'large-vp':'planetary_institutes_academies','deep-vp':'deep_space_sectors','pass-asteroid':'pass_asteroids','pass-deep':'pass_deep_space_sectors','event-terraform':'terraforming_steps','event-ship':'qic_action','pass-types':'pass_planet_types',
};
const EXP_BASIC_FILES:Record<string,string>={'lf-resources':'ore_knowledge','lf-mine':'mine_terraforming','lf-range':'navigation_range'};
/** Asset edition is independent of the shared engine effect ID. */
export function technologyFile(id:string,mode:RulesMode):string|undefined {
 if(id==='pass-types')return `advanced_technology_tiles/${mode==='base'?'base':'lost_fleet'}/pass_planet_types.png`;
 if(BASIC_FILES[id])return `standard_technology_tiles/base/${BASIC_FILES[id]}.png`;
 if(ADVANCED_FILES[id])return `advanced_technology_tiles/base/${ADVANCED_FILES[id]}.png`;
 if(mode==='lost-fleet'&&EXP_ADVANCED_FILES[id])return `advanced_technology_tiles/lost_fleet/${EXP_ADVANCED_FILES[id]}.png`;
 if(mode==='lost-fleet'&&EXP_BASIC_FILES[id])return `standard_technology_tiles/lost_fleet/${EXP_BASIC_FILES[id]}.png`;
 return undefined;
}
