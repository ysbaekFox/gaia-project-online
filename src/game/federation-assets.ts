import {fleetFederationFile} from './fleet-assets.ts';
const BASE_FILES:Record<string,string>={knowledge:'knowledge',ore:'ore',credits:'credits',qic:'qic',tokens:'power_tokens',vp:'victory_points',gleens:'gleens'};
/** Supply defaults to the front. Owned tokens use their saved green flag.
 * Base VP is gray on both sides; base and fleet tokens have actual back artwork. */
export function federationFile(source:string,green=true):string|undefined {
 const id=source.split(':').at(-1)!;
 return BASE_FILES[id]?`federation_tokens/base/${BASE_FILES[id]}${green?'':'_back'}.png`:fleetFederationFile(id,green);
}
export const hasFederationBack=(source:string)=>!!federationFile(source,false);
