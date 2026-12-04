import { Component, StrictMode, useLayoutEffect } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import {usePageScrollBoundary} from './ui/use-page-scroll-boundary.ts';
import {AccountGate} from './AccountGate.tsx';

function StartupScroll({children}:{children:ReactNode}) {
  usePageScrollBoundary();
  useLayoutEffect(()=>{
    const reset=()=>{
      // Scroll support must never prevent the game from rendering.
      try { window.history.scrollRestoration='manual'; window.scrollTo(0,0); } catch { /* Optional browser API. */ }
    };
    reset();
    window.addEventListener('pageshow',reset);
    return()=>window.removeEventListener('pageshow',reset);
  },[]);
  return children;
}
function StartupError({message}:{message:string}) {
  return <main className="startup-error" role="alert"><h1>게임 화면을 불러오지 못했습니다.</h1><p>아래 오류 내용을 알려주시면 원인을 확인할 수 있습니다.</p><pre>{message}</pre><button onClick={()=>window.location.reload()}>다시 불러오기</button></main>;
}
class GameErrorBoundary extends Component<{children:ReactNode},{message:string|null}> {
  state:{message:string|null}={message:null};
  static getDerivedStateFromError(error:unknown){return {message:error instanceof Error?error.message:String(error)};}
  componentDidCatch(error:Error,info:ErrorInfo){console.error('Game render failed',error,info.componentStack);}
  render(){return this.state.message!==null?<StartupError message={this.state.message}/>:this.props.children;}
}
const root=createRoot(document.getElementById('root')!);
root.render(<main className="startup-loading" role="status">게임 화면을 불러오는 중입니다…</main>);
// Catch import errors too: an error boundary cannot catch a failed module import.
(new URLSearchParams(location.search).has('testState')?import('./TestStateLab.tsx').then(m=>({OnlineLobby:m.TestStateLab})):import('./OnlineLobby.tsx')).then(({OnlineLobby})=>{
  root.render(<StrictMode><StartupScroll><GameErrorBoundary><AccountGate><OnlineLobby/></AccountGate></GameErrorBoundary></StartupScroll></StrictMode>);
}).catch(error=>{
  console.error('Game module failed to load',error);
  root.render(<StartupScroll><StartupError message={error instanceof Error?error.message:String(error)}/></StartupScroll>);
});
