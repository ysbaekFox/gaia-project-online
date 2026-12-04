/** Short synthesized cues: no network assets and no audio on snapshot replay. */
export const soundNotes={cover:[280,160],select:[620],cancel:[440,320],confirm:[520,780],error:[180,140],turn:[660,880],build:[220,150],upgrade:[220,330,440],research:[440,554,660],power:[260,390,520],income:[740,880,1100],technology:[520,660,880],federation:[330,440,660,880],explore:[200,400,800],gaia:[300,450,600],special:[550,825],pass:[500,375],round:[440,660,880,1100],end:[523,659,784,1047],action:[330]} as const;
export type SoundKind=keyof typeof soundNotes;
let context:AudioContext|null=null;
let lastTime=0;
let voices:{oscillator:OscillatorNode;gain:GainNode}[]=[];
export function soundEnabled(){try{return typeof window!=='undefined'&&localStorage.getItem('gaia:sound')==='on';}catch{return false;}}
export function unlockSound(){
 if(!soundEnabled())return;
 try{context??=new AudioContext();void context.resume().catch(()=>{});}catch{/* Audio is optional. */}
}
export function stopSound(){for(const {oscillator,gain} of voices){try{oscillator.stop();}catch{}oscillator.disconnect();gain.disconnect();}voices=[];}
export function playSound(kind:SoundKind){
 if(!soundEnabled()||typeof document==='undefined'||document.hidden||context?.state!=='running')return;
 const now=performance.now();if(kind==='select'&&now-lastTime<90)return;lastTime=now;
 // A committed result replaces the quiet input cue rather than layering sounds.
 stopSound();
 const audio=context;
 soundNotes[kind].forEach((frequency,i)=>{
  const oscillator=audio.createOscillator(),gain=audio.createGain(),start=audio.currentTime+i*.085;
  oscillator.type=['build','upgrade','explore','cover'].includes(kind)?'triangle':'sine';oscillator.frequency.value=frequency;
  gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(kind==='select'?.018:.04,start+.012);gain.gain.exponentialRampToValueAtTime(.001,start+.14);
  oscillator.connect(gain);gain.connect(audio.destination);voices.push({oscillator,gain});oscillator.start(start);oscillator.stop(start+.16);
  oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();voices=voices.filter(v=>v.oscillator!==oscillator);};
 });
}
export function actionSound(type:string):SoundKind{
 switch(type){
  case 'place-initial-structure':case 'BUILD_MINE':case 'CHOOSE_MINE':case 'CHOOSE_LOST_PLANET':return 'build';
  case 'UPGRADE':return 'upgrade';
  case 'RESEARCH':case 'CHOOSE_RESEARCH':return 'research';
  case 'CHOOSE_TECH':return 'technology';
  case 'FORM_FEDERATION':case 'CHOOSE_FEDERATION':case 'CHOOSE_RESCORE':return 'federation';
  case 'EXPLORE':return 'explore';
  case 'GAIA_PROJECT':case 'CHOOSE_GAIA':case 'GAIA_RETURN':return 'gaia';
  case 'RESOLVE_INCOME':case 'RESOLVE_POWER':case 'CHOOSE_CHARGE':return 'power';
  case 'FINISH_INCOME':return 'income';
  case 'SPECIAL_ACTION':case 'PUBLIC_ACTION':case 'ARTIFACT':case 'CHOOSE_TINKER':return 'special';
  case 'SELECT_BOOSTER':return 'technology';
  case 'PASS':return 'pass';
  case 'END_TURN':return 'turn';
  default:return 'action';
 }
}
