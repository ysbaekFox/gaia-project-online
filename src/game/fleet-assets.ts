/** Artwork mappings only; effects and supplies remain in MainState. */
const FEDERATION_FILES:Record<string,string>={
 'gold-vp':'victory_points','gold-tech':'technology_tile','gold-mine':'mine_unlimited_range',
 'gold-terraform':'mine_terraforming','gold-credits':'credits','gold-ore':'ore_qic',
 'gold-tokens':'power_tokens_area_iii','gold-knowledge':'knowledge',
};
const ARTIFACT_FILES:Record<string,string>={
 asteroid:'asteroid_mine',proto:'protoplanet_mine','gaia-track':'gaia_project_research',
 'science-track':'science_research',tracks:'research_tracks_level_three',
 'income-tokens':'income_power_tokens_area_iii','knowledge-qic':'knowledge_qic',
 'ore-credits-a':'credits_5_ore_2','ore-credits-b':'credits_3_ore_3',
 'income-knowledge-ore':'income_knowledge_ore',rescore:'rescore_federation_token',
 types:'planet_types',deep:'deep_space_sectors',
};
export function fleetFederationFile(id:string,green=true):string|undefined {
 return FEDERATION_FILES[id]?`federation_tokens/lost_fleet/${FEDERATION_FILES[id]}${green?'':'_back'}.png`:undefined;
}
export function artifactFile(id:string):string|undefined {
 return ARTIFACT_FILES[id]?`artifacts/lost_fleet/${ARTIFACT_FILES[id]}.png`:undefined;
}
