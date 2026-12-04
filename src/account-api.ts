let csrfToken='';
export function setAccountCsrf(value:string){csrfToken=value;}
export async function accountRequest(path:string,body?:unknown,headers:Record<string,string>={}){
 const res=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:{...headers,...(body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrfToken})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 const result=await res.json();
 if(!res.ok){if(res.status===401&&!['/api/auth/login','/api/auth/session'].includes(path))window.dispatchEvent(new Event('account-expired'));throw new Error(result.error??'요청에 실패했습니다.');}
 if(result.csrfToken)setAccountCsrf(result.csrfToken);
 return result;
}
