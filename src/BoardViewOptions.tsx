import type {RulesMode} from './map/state.ts';
export type BoardViewSelection={research:boolean;ships:boolean};
export type BoardViewControl={selection:BoardViewSelection;onChange:(selection:BoardViewSelection)=>void};
export function BoardViewOptions({mode,selection,onChange}:BoardViewControl&{mode:RulesMode}){
 return <div className="board-view-options" role="group" aria-label="보드 함께 보기">
  <label><input type="checkbox" checked={selection.research} onChange={e=>onChange({...selection,research:e.target.checked})}/>연구 트랙 함께 보기</label>
  {mode==='lost-fleet'&&<label><input type="checkbox" checked={selection.ships} onChange={e=>onChange({...selection,ships:e.target.checked})}/>잃어버린 함대 함께 보기</label>}
 </div>;
}
