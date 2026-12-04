"""Versioned legacy win heads and win/score objective with potential-shaped returns."""
import hashlib, io, json, math, copy, tempfile
import numpy as np
from pathlib import Path
import torch
from model_encoding import encoding_contract, check_encoding
from policy_model import PolicyValueNetwork, STATE_SIZE, ACTION_SIZE, ACTION_ENCODER
TARGET='win-and-final-vp-v1'
ECONOMY_TARGET='win-score-economy-return-v1'
ECONOMY_VERSION='win-score-economy-v1'
def terminal_utilities(scores):
    return [int(v==max(scores))+.5*max(0,v)/(150+max(0,v)) for v in scores]
def digest(data): return hashlib.sha256(data).hexdigest()
def canonical(x): return json.dumps(x,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
class WinPolicyNetwork(PolicyValueNetwork):
    def __init__(self,encoder_version='strategic-vector-v1'):
        super().__init__(encoder_version)
        self.win_head=torch.nn.Linear(128,4)
    def win(self,x): return self.win_head(self.state(x))

class EconomyPolicyNetwork(WinPolicyNetwork):
    def __init__(self,encoder_version='strategic-vector-v1'):
        super().__init__(encoder_version)
        self.return_head=torch.nn.Linear(128,4)
        torch.nn.init.zeros_(self.return_head.weight);torch.nn.init.zeros_(self.return_head.bias)
    def returns(self,x): return self.return_head(self.state(x))

def load_parent(root,version):
    if len(version)!=64 or any(c not in '0123456789abcdef' for c in version): raise ValueError('잘못된 부모 모델')
    p=Path(root)/version;m=json.loads((p/'manifest.json').read_text())
    if digest(canonical({k:v for k,v in m.items() if k!='version'}))!=version or digest((p/'model.pt').read_bytes())!=m['weightsSha'] or m['target'] not in (TARGET,ECONOMY_TARGET): raise ValueError('부모 모델 무결성/목표 불일치')
    return m,torch.load(p/'model.pt',map_location='cpu',weights_only=True)

EVIDENCE_POLICY_TARGET='search-evidence-prior-v1'
def evidence_policy_targets(row,n):
    visits=row.get('visits',[]);priors=row.get('policyPriors',[]);targets=row.get('policyTargets',[])
    if len(visits)!=n or len(priors)!=n or len(targets)!=n or any(type(v)!=int or v<0 for v in visits) or any(not isinstance(p,(int,float)) or not math.isfinite(p) or p<0 for p in priors): raise ValueError('탐색 근거 표적 불일치')
    count=sum(v>0 for v in visits);total=sum(p for v,p in zip(visits,priors) if v>0)
    expected=[max(0,v-1)+(p/total if total else 1/count) if v else 0 for v,p in zip(visits,priors)]
    if not count or any(not isinstance(t,(int,float)) or not math.isfinite(t) or abs(t-e)>1e-9 for t,e in zip(targets,expected)): raise ValueError('탐색 근거 표적 불일치')
    return targets

def run_win(args,d):
    # Large v2 observations are staged on disk; only minibatches move to the device.
    with tempfile.TemporaryDirectory(prefix='gaia-win-training-') as cache:
        return run_win_cached(args,d,Path(cache))

def run_win_cached(args,d,cache):
    encoder_version=getattr(args,'encoder_version','strategic-vector-v1');encoding=encoding_contract(encoder_version)
    state_size=encoding['vectorSize'];action_size=encoding['actionVectorSize']
    fixed=getattr(args,'fixed_setup_fingerprint',None)
    if fixed is not None and (len(fixed)!=64 or any(c not in '0123456789abcdef' for c in fixed)): raise ValueError('잘못된 고정 셋업 지문')
    train_key='trainedTrajectoryGroups' if fixed else 'trainedSetupGroups'
    validation_key='validationTrajectoryGroups' if fixed else 'validationSetupGroups'
    strategy=getattr(args,'strategy_version','none')
    if strategy not in ('none','expert-strategy-v1','expert-strategy-v2','expert-strategy-v3','expert-strategy-v4','expert-strategy-v5','expert-strategy-v6','expert-strategy-v7','expert-strategy-v8','expert-strategy-v9','expert-strategy-v10','expert-strategy-v11','expert-strategy-v12','expert-strategy-v13','expert-strategy-v14','expert-strategy-v15','expert-strategy-v16','expert-strategy-v17','expert-strategy-v18','expert-strategy-v19','expert-strategy-v20','expert-strategy-v21','expert-strategy-v22','expert-strategy-v23','expert-strategy-v24','expert-strategy-v25','expert-strategy-v26'): raise ValueError('알 수 없는 전략 버전')
    strategy=None if strategy=='none' else strategy
    potential_version='scoring-conversion-potential-v1' if strategy=='expert-strategy-v26' else 'technology-return-potential-v1' if strategy=='expert-strategy-v25' else 'planning-liquidation-potential-v2' if strategy in ('expert-strategy-v2','expert-strategy-v3','expert-strategy-v4','expert-strategy-v5','expert-strategy-v6','expert-strategy-v7','expert-strategy-v8','expert-strategy-v9','expert-strategy-v10','expert-strategy-v11','expert-strategy-v12','expert-strategy-v13','expert-strategy-v14','expert-strategy-v15','expert-strategy-v16','expert-strategy-v17','expert-strategy-v18','expert-strategy-v19','expert-strategy-v20','expert-strategy-v21','expert-strategy-v22','expert-strategy-v23','expert-strategy-v24','expert-strategy-v25','expert-strategy-v26') else 'resource-income-potential-v1'
    reward_version=getattr(args,'reward_version','win-first-v1')
    if reward_version not in ('win-first-v1',ECONOMY_VERSION): raise ValueError('알 수 없는 목표 버전')
    economy=reward_version==ECONOMY_VERSION;target=ECONOMY_TARGET if economy else TARGET
    weight=getattr(args,'economy_weight',1)
    if weight not in (0,1): raise ValueError('경제 평가 가중치는 0 또는 1')
    torch.manual_seed(args.seed);model=(EconomyPolicyNetwork(encoder_version) if economy else WinPolicyNetwork(encoder_version)).to(d)
    optimizer=torch.optim.AdamW(model.parameters(),lr=.0003,weight_decay=.01) if economy else torch.optim.Adam(model.parameters(),lr=.001)
    selection=None
    parent=getattr(args,'parent',None);parent_meta=None
    if parent:
        parent_meta,weights=load_parent(args.models,parent)
        if parent_meta['target']!=target or (economy and parent_meta.get('economyWeight')!=weight): raise ValueError('부모 모델 목표/보조 평가 불일치: 새 실행에서 시작하세요.')
        if parent_meta.get('strategyVersion')!=strategy: raise ValueError('부모 모델 전략 버전 불일치')
        if economy and strategy in ('expert-strategy-v2','expert-strategy-v3','expert-strategy-v4','expert-strategy-v5','expert-strategy-v6','expert-strategy-v7','expert-strategy-v8','expert-strategy-v9','expert-strategy-v10','expert-strategy-v11','expert-strategy-v12','expert-strategy-v13','expert-strategy-v14','expert-strategy-v15','expert-strategy-v16','expert-strategy-v17','expert-strategy-v18','expert-strategy-v19','expert-strategy-v20','expert-strategy-v21','expert-strategy-v22','expert-strategy-v23','expert-strategy-v24','expert-strategy-v25','expert-strategy-v26') and parent_meta.get('potentialVersion')!=potential_version: raise ValueError('부모 모델 잠재 가치 버전 불일치')
        if parent_meta.get('fixedSetupFingerprint')!=fixed: raise ValueError('부모 모델 고정 셋업 불일치')
        check_encoding(parent_meta,encoder_version)
        model.load_state_dict(weights)
    versions=json.loads(Path(args.versions).read_text()) if getattr(args,'versions',None) else None
    metrics={};dataset=None;counts={};seen=set(parent_meta.get('seenSetupGroups',[]) if parent_meta else [])
    if args.operation=='train-win':
        root=Path(args.dataset);m=json.loads((root/'manifest.json').read_text());rows_file=root/'rows.jsonl'
        with rows_file.open('rb') as f: rows_sha=hashlib.file_digest(f,'sha256').hexdigest()
        if digest(canonical({k:v for k,v in m.items() if k!='version'}))!=m['version'] or rows_sha!=m['rowsSha'] or m.get('target')!=target or (economy and m.get('economyWeight')!=weight): raise ValueError('승리 데이터셋 무결성/목표 불일치')
        if m.get('fixedSetupFingerprint')!=fixed or (fixed and m.get('split')!='fixed-setup-trajectories-v1'): raise ValueError('데이터셋 고정 셋업 불일치')
        check_encoding(m,encoder_version)
        if m.get('strategyVersion')!=strategy: raise ValueError('데이터셋 전략 버전 불일치')
        if economy and strategy in ('expert-strategy-v2','expert-strategy-v3','expert-strategy-v4','expert-strategy-v5','expert-strategy-v6','expert-strategy-v7','expert-strategy-v8','expert-strategy-v9','expert-strategy-v10','expert-strategy-v11','expert-strategy-v12','expert-strategy-v13','expert-strategy-v14','expert-strategy-v15','expert-strategy-v16','expert-strategy-v17','expert-strategy-v18','expert-strategy-v19','expert-strategy-v20','expert-strategy-v21','expert-strategy-v22','expert-strategy-v23','expert-strategy-v24','expert-strategy-v25','expert-strategy-v26') and m.get('potentialVersion')!=potential_version: raise ValueError('데이터셋 잠재 가치 버전 불일치')
        if not parent: raise ValueError('연속 학습에는 부모 모델이 필요합니다.')
        versions=m['versions'];dataset=m['version']
        if parent_meta['versions']!=versions: raise ValueError('부모 모델 게임 버전 불일치')
        for r in m['records']:
            if len(r['id'])!=64 or any(c not in '0123456789abcdef' for c in r['id']) or r['file']!=f"records/{r['id']}.json" or digest((root/r['file']).read_bytes())!=r['id']: raise ValueError('원본 기록 무결성 실패')
        def rows():
            with rows_file.open() as f:
                for line in f: yield json.loads(line)
        count=0;maximum=0
        for r in rows():
            if r.get('strategyVersion')!=strategy: raise ValueError('행의 전략 버전 불일치')
            count+=1;maximum=max(maximum,len(r['actions']))
        if count!=m['rows'] or not count: raise ValueError('학습 행 수 불일치')
        groups={'train':set(),'evaluation':set()};indices={k:[] for k in groups}
        if maximum<1 or maximum>1000: raise ValueError('행동 수 범위 오류')
        def staging(name,shape):
            return torch.from_numpy(np.memmap(cache/name,dtype=np.float32,mode='w+',shape=shape))
        x=staging('states.f32',(count,state_size));a=staging('actions.f32',(count,maximum,action_size));pi=torch.zeros(count,maximum);legal=torch.zeros(count,maximum,dtype=torch.bool)
        returns=torch.zeros(count,4);sample_weights=torch.ones(count)
        human_learning=m.get('humanLearning')
        if human_learning and (human_learning.get('version')!='human-demonstrations-v1' or not 0<human_learning.get('fraction',0)<1): raise ValueError('사람 학습 계약 불일치')
        wins=torch.zeros(count,4);vp=torch.zeros(count,4);mask=torch.zeros(count,4)
        observed_sources={k:{'human':0,'self':0} for k in indices}
        for i,r in enumerate(rows()):
            n=len(r['actions']);players=len(r['finalScores']);split=r['split']
            if split not in indices or len(r['vector'])!=state_size or players not in (2,3,4) or len(r['wins'])!=players or len(r.get('policyTargets',r.get('visits',[])))!=n or n<1 or any(len(v)!=action_size for v in r['actions']): raise ValueError('잘못된 학습 행')
            scores=r['finalScores'];expected=[int(v==max(scores)) for v in scores]
            if r['wins']!=expected: raise ValueError('승리 라벨 불일치')
            if economy:
                phi=r.get('potential',[]);rewards=r.get('terminalUtilities',[]);targets=r.get('shapedReturns',[])
                if len(phi)!=players or len(targets)!=players or len(rewards)!=players or any(not math.isfinite(v) for v in phi+targets+rewards+scores): raise ValueError('경제 보상 행 불일치')
                if any(not 0<=v<.5 for v in phi): raise ValueError('잠재 가치 범위 오류')
                expected_rewards=terminal_utilities(scores)
                if any(abs(rewards[j]-expected_rewards[j])>1e-9 or abs(targets[j]-(rewards[j]-weight*phi[j]))>1e-9 for j in range(players)): raise ValueError('경제 보상 라벨 불일치')
                returns[i,:players]=torch.tensor(targets)
            human=r.get('policySource')=='human-choice-v1'
            if human:
                targets=r.get('policyTargets',[])
                if not human_learning or 'visits' in r or targets!=[1]+[0]*(n-1): raise ValueError('사람 선택은 실제 선택의 원핫 표적이어야 합니다.')
            elif strategy in ('expert-strategy-v11','expert-strategy-v12','expert-strategy-v13','expert-strategy-v14','expert-strategy-v15','expert-strategy-v16','expert-strategy-v17','expert-strategy-v18','expert-strategy-v19','expert-strategy-v20','expert-strategy-v21','expert-strategy-v22','expert-strategy-v23','expert-strategy-v24','expert-strategy-v25','expert-strategy-v26'):
                if m.get('searchPolicyTarget')!=EVIDENCE_POLICY_TARGET or r.get('policySource')!=EVIDENCE_POLICY_TARGET: raise ValueError('탐색 정책 표적 버전 불일치')
                targets=evidence_policy_targets(r,n)
            else:
                if 'policyTargets' in r: raise ValueError('알 수 없는 정책 표적 출처')
                targets=r['visits']
            sample_weight=r.get('sampleWeight',1)
            if not math.isfinite(sample_weight) or sample_weight<=0 or not human_learning and sample_weight!=1: raise ValueError('학습 표본 가중치 불일치')
            if human_learning:
                source='human' if human else 'self';counts_by_source=human_learning.get('counts',{}).get(split,{})
                if set(counts_by_source)!={'human','self'} or any(type(v)!=int or v<0 for v in counts_by_source.values()) or counts_by_source[source]==0: raise ValueError('사람 학습 출처 개수 불일치')
                observed_sources[split][source]+=1
                expected_weight=sum(counts_by_source.values())*(human_learning['fraction'] if human else 1-human_learning['fraction'])/counts_by_source[source] if all(counts_by_source.values()) else 1
                if abs(sample_weight-expected_weight)>1e-8: raise ValueError('사람 학습 비율 가중치 불일치')
            sample_weights[i]=sample_weight
            visits=torch.tensor(targets,dtype=torch.float32)
            if not torch.isfinite(visits).all() or (visits<0).any() or visits.sum()<=0: raise ValueError('잘못된 방문 분포')
            x[i]=torch.tensor(r['vector']);a[i,:n]=torch.tensor(r['actions']);pi[i,:n]=visits/visits.sum();legal[i,:n]=True
            wins[i,:players]=torch.tensor(r['wins']);vp[i,:players]=torch.tensor(scores)/250;mask[i,:players]=1
            if fixed and (r.get('splitGroup')!=r.get('recordId') or not isinstance(r.get('splitGroup'),str)): raise ValueError('고정 셋업 대국 단위 분할 필요')
            groups[split].add(r['splitGroup'] if fixed else r['setupGroup']);indices[split].append(i)
        if human_learning and observed_sources!=human_learning['counts']: raise ValueError('사람 학습 출처 개수 불일치')
        if groups['train']&groups['evaluation'] or not all(indices.values()): raise ValueError('학습·검증 셋업 분리 필요')
        if not all(torch.isfinite(batch).all() for t in [x,a,pi,wins,vp,returns] for batch in t.split(32)): raise ValueError('유한하지 않은 데이터')
        # Stable setup partitions also apply across generations, including replay windows.
        if groups['evaluation'] & set(parent_meta.get(train_key,[])): raise ValueError('이전 학습 셋업의 검증 재사용')
        if groups['train'] & set(parent_meta.get(validation_key,[])): raise ValueError('이전 검증 셋업의 학습 재사용')
        if not 1<=args.epochs<=1000 or not 1<=args.batch_size<=8192: raise ValueError('학습 예산 범위 오류')
        def losses(ids,with_predictions=False):
            xb=x[ids].to(d);ab=a[ids].to(d);mb=mask[ids].to(d)
            prediction=model.predict(xb,ab)
            policy_rows=-(pi[ids].to(d)*prediction['policy'].masked_fill(~legal[ids].to(d),-1e9).log_softmax(-1)).sum(-1)
            win_rows=torch.nn.functional.binary_cross_entropy_with_logits(prediction['wins'],wins[ids].to(d),reduction='none')*mb
            score_rows=(prediction['values']-vp[ids].to(d)).square()*mb
            return_rows=(prediction['returns']-returns[ids].to(d)).square()*mb if economy else score_rows*0
            if human_learning:
                sw=sample_weights[ids].to(d)
                policy=(policy_rows*sw).mean();win=(win_rows.sum(-1)/mb.sum(-1)*sw).mean()
                score=(score_rows.sum(-1)/mb.sum(-1)*sw).mean();value=(return_rows.sum(-1)/mb.sum(-1)*sw).mean()
            else:
                policy=policy_rows.mean();win=win_rows.sum()/mb.sum();score=score_rows.sum()/mb.sum();value=return_rows.sum()/mb.sum()
            result=(policy,win,score,value) if economy else (policy,win,score)
            return (result,prediction) if with_predictions else result
        def validation():
            model.eval();total=0.
            with torch.inference_mode():
                for batch in torch.tensor(indices['evaluation']).split(args.batch_size):
                    ls=losses(batch)
                    total+=float(ls[0]+.5*ls[1]+.25*ls[2]+ls[3])*len(batch)
            error=total/len(indices['evaluation'])
            if not math.isfinite(error): raise ValueError('유한하지 않은 검증 손실')
            return error
        best=validation() if economy else None;best_weights=copy.deepcopy(model.state_dict()) if economy else None
        best_epoch=0;stale=0;curve=[{'epoch':0,'validationLoss':best}] if economy else []
        for epoch in range(1,args.epochs+1):
            model.train()
            ids=torch.tensor(indices['train'])
            for batch in ids[torch.randperm(len(ids))].split(args.batch_size):
                ls=losses(batch)
                loss=ls[0]+.5*ls[1]+.25*ls[2]+ls[3] if economy else ls[0]+ls[1]+.1*ls[2]
                optimizer.zero_grad();loss.backward()
                if economy: torch.nn.utils.clip_grad_norm_(model.parameters(),1.)
                optimizer.step()
            if economy:
                error=validation();curve.append({'epoch':epoch,'validationLoss':error})
                if error<best-1e-6:
                    best=error;best_epoch=epoch;best_weights=copy.deepcopy(model.state_dict());stale=0
                else: stale+=1
                if stale>=2: break
        if economy:
            model.load_state_dict(best_weights)
            selection={'criterion':'validation-policy-win-score-return-loss-v1','bestEpoch':best_epoch,'epochsRun':len(curve)-1,'parentRetained':best_epoch==0,'patience':2,'curve':curve}
        model.eval()
        with torch.inference_mode():
            for split,ids in indices.items():
                totals=[0.]*(4 if economy else 3);brier=mae=count=0.
                for batch in torch.tensor(ids).split(args.batch_size):
                    ls,prediction=losses(batch,with_predictions=True)
                    for j,l in enumerate(ls):totals[j]+=float(l)*len(batch)
                    mb=mask[batch]
                    brier+=float(((prediction['wins'].sigmoid().cpu()-wins[batch]).square()*mb).sum())
                    mae+=float(((prediction['values'].cpu()-vp[batch]).abs()*250*mb).sum());count+=float(mb.sum())
                metrics[split]={**dict(zip(['policyLoss','winLoss','scoreLoss','returnLoss'] if economy else ['policyLoss','winLoss','scoreLoss'],[v/len(ids) for v in totals])),'winBrier':brier/count,'maeFinalVP':mae/count};counts[split]=len(ids)
        seen.update(r['setupGroup'] for r in rows())
    else:
        if not versions: raise ValueError('초기 모델에는 게임 버전이 필요합니다.')
        groups={'train':set(),'evaluation':set()}
    if not all(torch.isfinite(p).all() for p in model.parameters()) or not all(math.isfinite(v) for row in metrics.values() for v in row.values()): raise ValueError('유한하지 않은 모델')
    b=io.BytesIO();torch.save({k:v.cpu() for k,v in model.state_dict().items()},b);weights=b.getvalue()
    meta={'format':'gaia-policy-value-model','schemaVersion':2,**encoding,'hiddenSize':128,'target':target,'rewardVersion':reward_version,'policyTarget':m.get('policyTarget','search-visits-v1') if dataset else (EVIDENCE_POLICY_TARGET if strategy in ('expert-strategy-v11','expert-strategy-v12','expert-strategy-v13','expert-strategy-v14','expert-strategy-v15','expert-strategy-v16','expert-strategy-v17','expert-strategy-v18','expert-strategy-v19','expert-strategy-v20','expert-strategy-v21','expert-strategy-v22','expert-strategy-v23','expert-strategy-v24','expert-strategy-v25','expert-strategy-v26') else 'search-visits-v1'),'policyMode':'win-policy-v1','scale':250,'datasetVersion':dataset,'parentVersion':parent,'versions':versions,'weightsSha':digest(weights),'device':str(d),'torchVersion':torch.__version__,'epochs':args.epochs if dataset else 0,'seed':args.seed,'batchSize':args.batch_size,'counts':counts,'metrics':metrics,'seenSetupGroups':sorted(seen),train_key:sorted(groups['train']|set(parent_meta.get(train_key,[]) if parent_meta else [])),validation_key:sorted(groups['evaluation']|set(parent_meta.get(validation_key,[]) if parent_meta else [])),'optimizer':'adamw-reset-early-stop-v1' if economy else 'adam-reset-per-generation-v1',**({'economyWeight':weight,'potentialVersion':potential_version,'selection':selection,'learningRate':.0003,'weightDecay':.01} if economy else {})}
    if dataset and m.get('humanLearning'): meta['humanLearning']=m['humanLearning']
    if fixed: meta.update({'fixedSetupFingerprint':fixed,'validationScope':'same-setup-held-out-trajectories'})
    if strategy: meta['strategyVersion']=strategy
    version=digest(canonical(meta));dest=Path(args.models)/version;dest.mkdir(parents=True,exist_ok=True)
    if (dest/'manifest.json').exists():
        if json.loads((dest/'manifest.json').read_text())!={**meta,'version':version} or digest((dest/'model.pt').read_bytes())!=meta['weightsSha']: raise ValueError('기존 모델 무결성 실패')
    else:
        (dest/'model.pt').write_bytes(weights);(dest/'manifest.json').write_text(json.dumps({**meta,'version':version},indent=2)+'\n')
    print(json.dumps({'version':version,'parentVersion':parent,'device':str(d),'path':str(dest),'metrics':metrics,'weightsSha':meta['weightsSha'],'activated':False,**({'selection':selection} if economy else {})}),flush=True)
