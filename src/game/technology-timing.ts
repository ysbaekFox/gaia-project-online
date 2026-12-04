/** Effect timing is game data, independent of translated labels and cover placement.
 * Base PDF pp.2,13,24; Lost Fleet PDF pp.2,10,15 and docs/rules/tech-tiles.md.
 */
export type TechnologyTiming='instant'|'income'|'event'|'pass'|'special'|'passive';
export const TECH_TIMING:Readonly<Record<string,TechnologyTiming>>={
 'charge4':'special','income-ore-power':'income','ore-qic':'instant',
 'income-credits':'income','income-credits-knowledge':'income','gaia-vp':'event',
 'types-knowledge':'instant','structure-power':'passive','vp7':'instant',
 'lf-resources':'instant','lf-mine':'instant','lf-range':'passive',
 'mines-vp':'instant','trading-vp':'instant','gaia-vp-instant':'instant',
 'sectors-vp':'instant','sectors-ore':'instant','federations-vp':'instant',
 'pass-labs':'pass','pass-federations':'pass','pass-types':'pass',
 'event-research':'event','event-mine':'event','event-trading':'event',
 'action-ore':'special','action-knowledge':'special','action-qic-credits':'special',
 'large-vp':'instant','deep-vp':'instant','pass-asteroid':'pass','pass-deep':'pass',
 'event-terraform':'event','event-ship':'event',
};
export const TECH_TIMING_LABELS:Record<TechnologyTiming,string>={
 instant:'획득 즉시 한 번',income:'매 라운드 수입 단계',event:'조건을 충족할 때마다',
 pass:'패스할 때마다',special:'자기 차례에 라운드당 한 번',passive:'덮이지 않은 동안 지속',
};
