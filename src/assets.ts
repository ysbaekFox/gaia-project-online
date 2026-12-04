// Sector filenames remain catalog-relative; Vite resolves PNGs from the shared assets directory.
const images = import.meta.glob('../assets/sector_tiles/*/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string,string>;
export function sectorImage(file: string): string {
  const url=images[`../assets/sector_tiles/${file}`];
  if(!url) throw new Error(`누락된 이미지: assets/sector_tiles/${file}`);
  return url;
}

import type { StructureType } from './game/factions.ts';
import mineImage from '../structures/mine.png';
import tradingImage from '../structures/trading_station.png';
import labImage from '../structures/research_lab.png';
import academyImage from '../structures/academy.png';
import instituteImage from '../structures/planetary_institute.png';
export const STRUCTURE_IMAGES:Record<StructureType,string>={mine:mineImage,planetaryInstitute:instituteImage,tradingStation:tradingImage,researchLab:labImage,academy:academyImage};
// Crop only transparent padding in the SVG viewport; retain the original PNG files.
export const STRUCTURE_VIEWBOX:Record<StructureType,string>={mine:'73 111 110 121',planetaryInstitute:'17 44 222 188',tradingStation:'53 72 149 160',researchLab:'56 86 144 146',academy:'40 67 176 165'};
// Size the visible silhouette, excluding PNG padding, by upgrade tier.
export const STRUCTURE_MAP_SIZE:Record<StructureType,number>={mine:76,tradingStation:88,researchLab:96,planetaryInstitute:124,academy:104};

// Hand-traced face junctions in the original 256×256 PNG coordinate system.
// Each Y joins the top face to the left/right walls and continues down their shared edge.
export const STRUCTURE_EDGES:Record<StructureType,{path:string;strokeWidth:number}>={
  tradingStation:{path:'',strokeWidth:4},researchLab:{path:'',strokeWidth:4},academy:{path:'',strokeWidth:4},
  mine:{path:'M 86 144 L 116 159 L 170 140 M 116 159 L 113 229',strokeWidth:4},
  planetaryInstitute:{
    path:'M 77 95 L 126 116 L 178 95 M 126 116 L 126 151 M 42 137 L 126 170 L 214 136 M 126 170 L 126 229',
    strokeWidth:7,
  },
};

const boosterImages=import.meta.glob('../assets/round_boosters/*/*.png',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
export function boosterImage(file:string):string {
  const image=boosterImages[`../assets/round_boosters/${file}`];
  if(!image)throw new Error(`누락된 부스터 이미지: ${file}`);
  return image;
}

const scoringImages=import.meta.glob('../assets/*scoring_tiles/*/*.png',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
export function scoringImage(file?:string):string|undefined {return file?scoringImages[`../assets/${file}`]:undefined;}

const technologyImages=import.meta.glob('../assets/*technology_tiles/*/*.png',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
export function technologyImage(file?:string):string|undefined {return file?technologyImages[`../assets/${file}`]:undefined;}

const fleetTokenImages=import.meta.glob(['../assets/federation_tokens/*/*.png','../assets/artifacts/lost_fleet/*.png'],{eager:true,query:'?url',import:'default'}) as Record<string,string>;
export function fleetTokenImage(file?:string):string|undefined {return file?fleetTokenImages[`../assets/${file}`]:undefined;}
