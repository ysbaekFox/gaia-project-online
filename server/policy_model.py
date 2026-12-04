"""Joint state value + legal-candidate policy. Targets are search visits, not sampled actions."""
import hashlib
import io
import json
import math
from pathlib import Path
import torch

ACTION_ENCODER = 'action-features-v1'
ACTION_SIZE = 256
STATE_SIZE = 4352

class PolicyValueNetwork(torch.nn.Module):
    def __init__(self,encoder_version='strategic-vector-v1'):
        super().__init__()
        from model_encoding import encoding_contract, HexStateNetwork
        contract=encoding_contract(encoder_version)
        self.input_size=contract['vectorSize'];self.action_size=contract['actionVectorSize']
        self.state = torch.nn.Sequential(torch.nn.Linear(STATE_SIZE,128),torch.nn.ReLU()) if encoder_version=='strategic-vector-v1' else HexStateNetwork()
        self.value = torch.nn.Linear(128,4)
        self.action = torch.nn.Sequential(torch.nn.Linear(self.action_size,64),torch.nn.Tanh())
        self.context = torch.nn.Linear(128,64)
        self.bias = torch.nn.Linear(64,1)
        # Zero residual starts from the existing search prior, not a random replacement.
        torch.nn.init.zeros_(self.context.weight);torch.nn.init.zeros_(self.context.bias)
        torch.nn.init.zeros_(self.bias.weight);torch.nn.init.zeros_(self.bias.bias)
    def forward(self,x): return self.value(self.state(x))
    def policy(self,x,actions): return self.policy_from_features(self.state(x),actions)
    def policy_from_features(self,features,actions):
        h = self.context(features).unsqueeze(1)
        a = self.action(actions)
        return (h*a).sum(-1)/8+self.bias(a).squeeze(-1)

    def predict(self,x,actions=None):
        return self.predict_from_features(self.state(x),actions)
    def predict_from_features(self,features,actions=None):
        # Keep state_dict keys and public single-head methods compatible with saved models.
        result={'values':self.value(features)}
        if hasattr(self,'win_head'): result['wins']=self.win_head(features)
        if hasattr(self,'return_head'): result['returns']=self.return_head(features)
        if actions is not None: result['policy']=self.policy_from_features(features,actions)
        return result

def train_policy(args,d):
    root=Path(args.dataset);m=json.loads((root/'manifest.json').read_text());raw=(root/'rows.jsonl').read_bytes()
    contract={k:v for k,v in m.items() if k!='version'}
    # JS stable JSON sorts keys. Metadata has only integral numeric parameters.
    canonical=json.dumps(contract,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
    if hashlib.sha256(canonical).hexdigest()!=m['version'] or hashlib.sha256(raw).hexdigest()!=m['rowsSha']:
        raise ValueError('정책 데이터셋 무결성 실패')
    if m['format']!='gaia-policy-dataset' or m['encoderVersion']!='strategic-vector-v1' or m['actionEncoderVersion']!=ACTION_ENCODER:
        raise ValueError('정책 데이터셋 인코더 불일치')
    for record in m.get('records',[]):
        identity=record['id']
        if len(identity)!=64 or any(c not in '0123456789abcdef' for c in identity) or record['file']!=f'records/{identity}.json' or hashlib.sha256((root/record['file']).read_bytes()).hexdigest()!=identity:
            raise ValueError('원본 대국 무결성 실패')
    if not 1<=args.epochs<=1000 or not 1<=args.batch_size<=8192: raise ValueError('잘못된 학습 예산')
    rows=[json.loads(line) for line in raw.splitlines()];groups={'train':set(),'evaluation':set()}
    if len(rows)!=m['rows'] or not rows: raise ValueError('학습 행 개수 불일치')
    max_actions=max(len(r['actions']) for r in rows)
    if max_actions<2 or max_actions>64: raise ValueError('행동 후보 수 범위 오류')
    x=torch.zeros(len(rows),STATE_SIZE);a=torch.zeros(len(rows),max_actions,ACTION_SIZE)
    target=torch.zeros(len(rows),max_actions);prior=torch.zeros(len(rows),max_actions);legal=torch.zeros(len(rows),max_actions,dtype=torch.bool)
    y=torch.zeros(len(rows),4);mask=torch.zeros(len(rows),4);indices={'train':[],'evaluation':[]}
    for i,r in enumerate(rows):
        split=r['split'];n=len(r['actions']);players=len(r['remainingScores'])
        if split not in groups or len(r['vector'])!=STATE_SIZE or players not in (2,3,4) or n!=len(r['visits']) or n<2 or any(len(v)!=ACTION_SIZE for v in r['actions']): raise ValueError('잘못된 정책 학습 행')
        counts=torch.tensor(r['visits'],dtype=torch.float32)
        if not torch.isfinite(counts).all() or (counts<0).any() or counts.sum()<=0: raise ValueError('잘못된 방문 분포')
        x[i]=torch.tensor(r['vector']);a[i,:n]=torch.tensor(r['actions']);target[i,:n]=counts/counts.sum();legal[i,:n]=True
        visits=r.get('teacher',{}).get('roots',[{}])[0].get('visits',[])
        weights=torch.tensor([v['prior'] for v in visits]) if visits else torch.ones(n)
        if len(weights)!=n or not torch.isfinite(weights).all() or (weights<=0).any(): raise ValueError('잘못된 탐색 사전 분포')
        prior[i,:n]=weights/weights.sum()
        y[i,:players]=torch.tensor(r['remainingScores'])/250;mask[i,:players]=1
        groups[split].add(r['setupGroup']);indices[split].append(i)
    if groups['train']&groups['evaluation'] or not all(indices.values()): raise ValueError('학습·평가 셋업 분리 필요')
    if not all(torch.isfinite(t).all() for t in [x,a,target,y]): raise ValueError('유한하지 않은 데이터')
    torch.manual_seed(args.seed);model=PolicyValueNetwork().to(d);optimizer=torch.optim.Adam(model.parameters(),lr=.001)
    def losses(ids):
        xb=x[ids].to(d);ab=a[ids].to(d);tb=target[ids].to(d);lb=legal[ids].to(d);yb=y[ids].to(d);mb=mask[ids].to(d)
        prediction=model.predict(xb,ab)
        logits=(prediction['policy']+prior[ids].to(d).clamp_min(1e-30).log()).masked_fill(~lb,-1e9)
        policy=-(tb*logits.log_softmax(-1)).sum(-1).mean()
        value=(((prediction['values']-yb)**2)*mb).sum()/mb.sum()
        return policy,value
    train_ids=torch.tensor(indices['train'])
    for _ in range(args.epochs):
        model.train()
        for ids in train_ids[torch.randperm(len(train_ids))].split(args.batch_size):
            policy,value=losses(ids);loss=policy+value
            optimizer.zero_grad();loss.backward();optimizer.step()
    model.eval()
    def metrics(split):
        policy_loss=uniform_loss=prior_loss=squared=absolute=count=hits=prior_hits=0
        with torch.inference_mode():
            for ids in torch.tensor(indices[split]).split(args.batch_size):
                policy,_=losses(ids);policy_loss+=float(policy)*len(ids)
                logits=(model.policy(x[ids].to(d),a[ids].to(d)).cpu()+prior[ids].clamp_min(1e-30).log()).masked_fill(~legal[ids],-1e9)
                hits+=int((logits.argmax(-1)==target[ids].argmax(-1)).sum())
                prior_hits+=int((prior[ids].argmax(-1)==target[ids].argmax(-1)).sum())
                prior_loss+=float(-(target[ids]*prior[ids].clamp_min(1e-30).log()).sum())
                uniform_loss+=float(legal[ids].sum(-1).float().log().sum())
                error=(model(x[ids].to(d)).cpu()-y[ids])*250
                squared+=float((error.square()*mask[ids]).sum());absolute+=float((error.abs()*mask[ids]).sum());count+=float(mask[ids].sum())
        n=len(indices[split]);return {'policyCrossEntropy':policy_loss/n,'uniformCrossEntropy':uniform_loss/n,'heuristicPriorCrossEntropy':prior_loss/n,'heuristicPriorTopAccuracy':prior_hits/n,'topActionAccuracy':hits/n,'maeVP':absolute/count,'rmseVP':(squared/count)**.5}
    result={split:metrics(split) for split in indices}
    if not all(torch.isfinite(p).all() for p in model.parameters()) or not all(math.isfinite(v) for metrics_row in result.values() for v in metrics_row.values()):
        raise ValueError('유한하지 않은 학습 결과')
    buffer=io.BytesIO();torch.save({k:v.cpu() for k,v in model.state_dict().items()},buffer);weights=buffer.getvalue()
    meta={'format':'gaia-policy-value-model','schemaVersion':1,'encoderVersion':'strategic-vector-v1','vectorSize':STATE_SIZE,'actionEncoderVersion':ACTION_ENCODER,'actionVectorSize':ACTION_SIZE,'hiddenSize':128,'target':'remaining-vp-v1','policyTarget':'search-visits-v1','policyMode':'log-prior-residual-v1','scale':250,'datasetVersion':m['version'],'versions':m['versions'],'weightsSha':hashlib.sha256(weights).hexdigest(),'device':str(d),'torchVersion':torch.__version__,'epochs':args.epochs,'seed':args.seed,'batchSize':args.batch_size,'trainCount':len(indices['train']),'evaluationCount':len(indices['evaluation']),'metrics':result}
    version=hashlib.sha256(json.dumps(meta,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
    dest=Path(args.models)/version;reused=False
    try: dest.mkdir(parents=True,exist_ok=False)
    except FileExistsError:
        if json.loads((dest/'manifest.json').read_text())!={**meta,'version':version} or hashlib.sha256((dest/'model.pt').read_bytes()).hexdigest()!=meta['weightsSha']:
            raise ValueError('기존 모델 무결성 실패')
        reused=True
    if not reused:
        (dest/'model.pt').write_bytes(weights);(dest/'manifest.json').write_text(json.dumps({**meta,'version':version},indent=2)+'\n')
    print(json.dumps({'version':version,'device':str(d),'path':str(dest),'metrics':result,'activated':False,'reused':reused}),flush=True)
