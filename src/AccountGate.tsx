import {createContext,useContext,useEffect,useState} from 'react';
import type {ReactNode,FormEvent} from 'react';
import type {AccountView} from './account.ts';
import {accountRequest,setAccountCsrf} from './account-api.ts';
const AccountContext=createContext<AccountView|null>(null);
export const useAccount=()=>useContext(AccountContext)!;
export function AccountGate({children}:{children:ReactNode}){
 const [user,setUser]=useState<AccountView|null>(null),[loading,setLoading]=useState(true),[panel,setPanel]=useState<'game'|'password'|'admin'>('game');
 const [name,setName]=useState(''),[password,setPassword]=useState(''),[next,setNext]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  void accountRequest('/api/auth/session').then(r=>{if(active)setUser(r.user);}).catch(()=>{}).finally(()=>{if(active)setLoading(false);});
  const expire=()=>{setUser(null);setPanel('game');setPassword('');setNext('');setAccountCsrf('');setError('다시 로그인하세요.');};
  window.addEventListener('account-expired',expire);return()=>{active=false;window.removeEventListener('account-expired',expire);};
 },[]);
 async function submit(e:FormEvent){e.preventDefault();if(busy)return;setBusy(true);setError('');try{
  const result=await accountRequest(user?'/api/auth/password':'/api/auth/login',user?{currentPassword:password,password:next}:{username:name,password});setUser(result.user);setPassword('');setNext('');setPanel('game');
 }catch(e){setError(e instanceof Error?e.message:'요청 실패');}finally{setBusy(false);}}
 async function logout(){setBusy(true);setError('');try{await accountRequest('/api/auth/logout',{});setUser(null);setPanel('game');setPassword('');setNext('');setAccountCsrf('');}catch(e){setError(String(e));}finally{setBusy(false);}}
 if(loading)return <main className="startup-loading">로그인 확인 중…</main>;
 const passwordForm=!!user&&(user.mustChangePassword||panel==='password');
 return <AccountContext.Provider value={user}>
  {user&&<header className="account-bar"><nav>{!user.mustChangePassword&&<><button onClick={()=>{setPanel(panel==='password'?'game':'password');setError('');}}>비밀번호 변경</button>{user.role==='admin'&&<button onClick={()=>{setPanel(panel==='admin'?'game':'admin');setError('');}}>{panel==='admin'?'게임으로':'계정 관리'}</button>}</>}<button disabled={busy} onClick={()=>void logout()}>로그아웃</button></nav></header>}
  {error&&<p className="account-error" role="alert">{error}</p>}
  {!user||passwordForm?<main className="account-panel"><h1>{passwordForm?'비밀번호 변경':'Gaia Project Online'}</h1><p>{passwordForm?'새 비밀번호는 12~128자로 입력하세요.':'관리자에게 발급받은 계정으로 로그인하세요.'}</p><form onSubmit={submit}>
   {!user&&<label>아이디<input value={name} onChange={e=>setName(e.target.value)} autoComplete="username" autoCapitalize="none" required maxLength={32}/></label>}
   <label>{user?'현재 비밀번호':'비밀번호'}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required maxLength={128}/></label>
   {user&&<label>새 비밀번호<input type="password" value={next} onChange={e=>setNext(e.target.value)} autoComplete="new-password" minLength={12} maxLength={128} required/></label>}
   <button className="primary" disabled={busy}>{busy?'처리 중…':user?'비밀번호 변경':'로그인'}</button>
  </form></main>:<>{panel==='admin'&&user.role==='admin'&&<AccountAdmin/>}<div className="account-content" hidden={panel!=='game'} key={user.id}>{new URLSearchParams(location.search).has('testState')&&user.role!=='admin'?<p className="account-error">관리자만 테스트 상태를 열 수 있습니다. <a href="/">게임으로</a></p>:children}</div></>}
 </AccountContext.Provider>;
}
function AccountAdmin(){
 const [users,setUsers]=useState<AccountView[]>([]),[name,setName]=useState(''),[secret,setSecret]=useState<{username:string;password:string}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function refresh(){setUsers((await accountRequest('/api/admin/accounts')).users);}
 useEffect(()=>{void refresh().catch(e=>setError(String(e)));},[]);
 async function run(path:string,body:unknown){if(busy)return;setBusy(true);setError('');setSecret(null);try{const r=await accountRequest(path,body);if(r.temporaryPassword)setSecret({username:r.user.username,password:r.temporaryPassword});setName('');await refresh();}catch(e){setError(e instanceof Error?e.message:'처리 실패');}finally{setBusy(false);}}
 return <main className="account-panel account-admin"><h1>계정 관리</h1><form onSubmit={e=>{e.preventDefault();void run('/api/admin/accounts',{username:name});}}><label>새 사용자 아이디<input value={name} onChange={e=>setName(e.target.value)} required minLength={2} maxLength={32} title="한글·영문·숫자·._-로 2~32자, 첫 글자는 한글·영문·숫자" autoCapitalize="none"/></label><button disabled={busy}>계정 발급</button><small>한글·영문·숫자·._-를 사용할 수 있습니다. 2~32자이며 첫 글자는 한글·영문·숫자여야 합니다.</small></form>
  {secret&&<section className="account-secret"><strong>{secret.username} 임시 비밀번호</strong><input aria-label="임시 비밀번호" readOnly value={secret.password} onFocus={e=>e.target.select()}/><p>사용자에게 전달하세요. 처음 로그인하면 변경해야 합니다.</p><button onClick={()=>setSecret(null)}>닫기</button></section>}
  {error&&<p role="alert">{error}</p>}<ul>{users.map(u=><li key={u.id}><span>{u.username} · {u.role==='admin'?'관리자':u.disabled?'비활성':'사용자'}</span>{u.role!=='admin'&&<div><button disabled={busy} onClick={()=>void run(`/api/admin/accounts/${u.id}/disabled`,{disabled:!u.disabled})}>{u.disabled?'활성화':'비활성화'}</button><button disabled={busy} onClick={()=>void run(`/api/admin/accounts/${u.id}/reset`,{})}>비밀번호 초기화</button></div>}</li>)}</ul>
 </main>;
}
