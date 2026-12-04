"""Optional remaining-VP model. Explicit device selection; no silent CPU fallback."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import torch
import numpy as np
import tempfile

ENCODER = 'strategic-vector-v1'
SIZE = 4352
torch.set_num_threads(1)

def device(name):
    if name == 'mps' and not torch.backends.mps.is_available():
        raise RuntimeError('Apple GPU(MPS)를 사용할 수 없습니다. CPU로 자동 대체하지 않습니다.')
    if name == 'cuda' and not torch.cuda.is_available():
        raise RuntimeError('CUDA GPU를 사용할 수 없습니다.')
    if name not in ('cpu', 'mps', 'cuda'):
        raise ValueError('device: cpu, mps, cuda 중 하나를 사용하세요.')
    return torch.device(name)

def network():
    return torch.nn.Sequential(torch.nn.Linear(SIZE, 128), torch.nn.ReLU(), torch.nn.Linear(128, 4))

def sync(d):
    if d.type == 'mps': torch.mps.synchronize()
    if d.type == 'cuda': torch.cuda.synchronize()

def train(args):
    with tempfile.TemporaryDirectory(prefix='gaia-value-') as cache:
        train_cached(args, Path(cache))

def train_cached(args, cache):
    d = device(args.device)
    if args.epochs < 1 or args.epochs > 1000 or args.batch_size < 1 or args.batch_size > 8192:
        raise ValueError('epochs/batch-size 범위가 올바르지 않습니다.')
    source = Path(args.dataset)
    manifest = json.loads((source / 'manifest.json').read_text())
    if manifest['encoderVersion'] != ENCODER or manifest['vectorSize'] != SIZE:
        raise ValueError('호환되지 않거나 손상된 데이터셋입니다.')
    count = manifest['points']
    if not isinstance(count, int) or count < 2: raise ValueError('경험이 부족합니다.')
    # Keep the large feature matrix on disk and transfer only minibatches to GPU.
    vectors = np.memmap(cache/'vectors.bin', dtype='float32', mode='w+', shape=(count, SIZE))
    y, mask = torch.zeros(count,4), torch.zeros(count,4)
    groups = {'train':set(), 'evaluation':set()}; indices = {'train':[], 'evaluation':[]}
    digest = hashlib.sha256(b'"'); seen = 0
    with (source/'points.jsonl').open(newline='') as data:
        for index, line in enumerate(data):
            digest.update(json.dumps(line, ensure_ascii=False)[1:-1].encode())
            r = json.loads(line); p = r['payload']; seen += 1
            if index >= count or p['datasetVersion'] != manifest['version'] or p['encoderVersion'] != ENCODER or p['split'] not in groups or len(r['vector']) != SIZE or p['players'] not in (2,3,4) or len(p['remainingScores']) != p['players']:
                raise ValueError('잘못된 경험 행입니다.')
            vector = np.asarray(r['vector'], dtype='float32'); targets = torch.tensor(p['remainingScores'], dtype=torch.float32)/250
            if not np.isfinite(vector).all() or not torch.isfinite(targets).all(): raise ValueError('유한하지 않은 데이터입니다.')
            vectors[index] = vector; y[index,:p['players']] = targets; mask[index,:p['players']] = 1
            indices[p['split']].append(index); groups[p['split']].add(p['setupGroup'])
    digest.update(b'"')
    if seen != count or digest.hexdigest() != manifest['pointsSha']: raise ValueError('경험 파일의 무결성 검증 실패')
    if groups['train'] & groups['evaluation']: raise ValueError('학습/평가 셋업이 겹칩니다.')
    x = torch.from_numpy(vectors)
    def tensors(split):
        return (x,y,mask,torch.tensor(indices[split],dtype=torch.int64)) if indices[split] else None
    training, evaluation = tensors('train'), tensors('evaluation')
    if training is None or evaluation is None: raise ValueError('학습/평가 분할에 각각 경험이 필요합니다.')
    torch.manual_seed(args.seed)
    model = network().to(d)
    optimizer = torch.optim.Adam(model.parameters(), lr=0.001)
    x, y, mask, train_ids = training
    for _ in range(args.epochs):
        model.train()
        for ids in train_ids[torch.randperm(len(train_ids))].split(args.batch_size):
            xb, yb, mb = x[ids].to(d), y[ids].to(d), mask[ids].to(d)
            loss = (((model(xb)-yb)**2)*mb).sum()/mb.sum()
            optimizer.zero_grad(); loss.backward(); optimizer.step()
    model.eval()
    def metrics(data):
        squared = absolute = count = 0.0
        with torch.inference_mode():
            for ids in data[3].split(args.batch_size):
                error = (model(data[0][ids].to(d)).cpu()-data[1][ids])*250
                m = data[2][ids]; squared += float((error.square()*m).sum()); absolute += float((error.abs()*m).sum()); count += float(m.sum())
        return {'rmseVP':(squared/count)**0.5, 'maeVP':absolute/count}
    result = {'train':metrics(training), 'evaluation':metrics(evaluation)}
    sync(d)
    root = Path(args.models); root.mkdir(parents=True, exist_ok=True)
    import io
    buffer = io.BytesIO(); torch.save({k:v.cpu() for k,v in model.state_dict().items()}, buffer)
    weights = buffer.getvalue(); weights_sha = hashlib.sha256(weights).hexdigest()
    contract = {'format':'gaia-value-model', 'schemaVersion':1, 'encoderVersion':ENCODER, 'vectorSize':SIZE, 'hiddenSize':128,
        'target':'remaining-vp-v1', 'scale':250, 'datasetVersion':manifest['version'], 'versions':manifest['versions'],
        'weightsSha':weights_sha, 'device':str(d), 'torchVersion':torch.__version__, 'epochs':args.epochs, 'seed':args.seed,
        'batchSize':args.batch_size, 'trainCount':len(train_ids), 'evaluationCount':len(evaluation[3]), 'metrics':result}
    version = hashlib.sha256(json.dumps(contract, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    dest = root/version; dest.mkdir(exist_ok=False)
    (dest/'model.pt').write_bytes(weights)
    (dest/'manifest.json').write_text(json.dumps({**contract, 'version':version}, indent=2)+'\n')
    print(json.dumps({'version':version, 'device':str(d), 'path':str(dest), 'metrics':result, 'activated':False}), flush=True)

def serve(args):
    from model_encoding import encoding_contract, check_encoding
    d = device(args.device); models = {}; contracts={}
    print(json.dumps({'ready':True, 'device':str(d)}), flush=True)
    for line in sys.stdin:
        req = None
        try:
            req = json.loads(line); version = req['version']
            if len(version) != 64 or any(c not in '0123456789abcdef' for c in version): raise ValueError('잘못된 모델 버전입니다.')
            if version not in models:
                root = Path(args.models)/version; meta = json.loads((root/'manifest.json').read_text())
                contract = {k:v for k,v in meta.items() if k != 'version'}
                enc=encoding_contract(meta['encoderVersion'])
                if meta.get('format')=='gaia-policy-value-model': check_encoding(meta,meta['encoderVersion'])
                elif meta['encoderVersion']!=ENCODER: raise ValueError('구형 가치 모델 인코더 불일치')
                if hashlib.sha256(json.dumps(contract, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest() != version or hashlib.sha256((root/'model.pt').read_bytes()).hexdigest() != meta['weightsSha'] or meta['vectorSize'] != enc['vectorSize']:
                    raise ValueError('모델 무결성/인코더 검증 실패')
                from policy_model import PolicyValueNetwork, ACTION_ENCODER
                from win_model import WinPolicyNetwork, EconomyPolicyNetwork
                if meta.get('format')=='gaia-policy-value-model' and meta.get('actionEncoderVersion')!=enc['actionEncoderVersion']: raise ValueError('행동 인코더 불일치')
                model = EconomyPolicyNetwork(meta['encoderVersion']) if meta.get('target')=='win-score-economy-return-v1' else WinPolicyNetwork(meta['encoderVersion']) if meta.get('target')=='win-and-final-vp-v1' else PolicyValueNetwork(meta['encoderVersion']) if meta.get('format')=='gaia-policy-value-model' else network(); model.load_state_dict(torch.load(root/'model.pt', map_location='cpu', weights_only=True)); model.to(d).eval()
                if len(models) >= 2: models.pop(next(iter(models)))
                models[version] = model;contracts[version]=enc
            x = torch.tensor(req['vectors'], dtype=torch.float32, device=d)
            if x.ndim != 2 or x.shape[1] != contracts[version]['vectorSize'] or x.shape[0] > 128 or not torch.isfinite(x).all(): raise ValueError('잘못된 예측 입력입니다.')
            policies=[]; wins=None; returns=None
            with torch.inference_mode():
                model=models[version]
                features=model.state(x) if hasattr(model,'predict_from_features') else None
                prediction=model.predict_from_features(features) if features is not None else {'values':model(x)}
                result=(prediction['values']*250).cpu()
                if 'returns' in prediction: returns=prediction['returns'].cpu().tolist()
                if 'wins' in prediction: wins=prediction['wins'].sigmoid().cpu().tolist()
                actions=req.get('actions',[None]*len(x))
                if len(actions)!=len(x): raise ValueError('정책 배치 크기 불일치')
                for i,choices in enumerate(actions):
                    if choices is None: policies.append(None); continue
                    if not hasattr(models[version],'policy'): raise ValueError('정책을 포함하지 않은 모델')
                    ab=torch.tensor(choices,dtype=torch.float32,device=d)
                    if ab.ndim!=2 or ab.shape[1]!=contracts[version]['actionVectorSize'] or not 1<=len(ab)<=1000 or not torch.isfinite(ab).all(): raise ValueError('잘못된 행동 벡터')
                    logits=model.policy_from_features(features[i:i+1],ab.unsqueeze(0)).cpu()[0]
                    if not torch.isfinite(logits).all(): raise ValueError('유한하지 않은 정책')
                    policies.append(logits.tolist())
            sync(d)
            if not torch.isfinite(result).all(): raise ValueError('유한하지 않은 예측값입니다.')
            print(json.dumps({'id':req['id'], 'values':result.tolist(), 'device':str(d), 'policies':policies, **({'wins':wins} if wins is not None else {}), **({'returns':returns} if returns is not None else {})}), flush=True)
        except Exception as e:
            print(json.dumps({'id':req.get('id') if isinstance(req,dict) else None, 'error':str(e)}), flush=True)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('operation', choices=['check','train','train-policy','init-win','train-win','serve'])
    parser.add_argument('--device', default='mps', choices=['cpu','mps','cuda'])
    parser.add_argument('--dataset'); parser.add_argument('--models', default='.local/ai/models')
    parser.add_argument('--epochs', type=int, default=20); parser.add_argument('--batch-size', type=int, default=128); parser.add_argument('--seed', type=int, default=1)
    parser.add_argument('--parent'); parser.add_argument('--versions')
    parser.add_argument('--reward-version', default='win-first-v1', choices=['win-first-v1','win-score-economy-v1'])
    parser.add_argument('--encoder-version',default='strategic-vector-v1',choices=['strategic-vector-v1','structured-state-v2'])
    parser.add_argument('--fixed-setup-fingerprint')
    parser.add_argument('--strategy-version', default='none', choices=['none','expert-strategy-v1','expert-strategy-v2','expert-strategy-v3','expert-strategy-v4','expert-strategy-v5','expert-strategy-v6','expert-strategy-v7','expert-strategy-v8','expert-strategy-v9','expert-strategy-v10','expert-strategy-v11','expert-strategy-v12','expert-strategy-v13','expert-strategy-v14','expert-strategy-v15','expert-strategy-v16','expert-strategy-v17','expert-strategy-v18','expert-strategy-v19','expert-strategy-v20','expert-strategy-v21','expert-strategy-v22','expert-strategy-v23','expert-strategy-v24','expert-strategy-v25','expert-strategy-v26'])
    parser.add_argument('--economy-weight',type=int,default=1,choices=[0,1])
    args = parser.parse_args()
    if args.operation == 'check':
        d = device(args.device); x = torch.randn(128,128,device=d); y=x@x; sync(d)
        print(json.dumps({'device':str(y.device), 'finite':bool(y.isfinite().all()), 'torchVersion':torch.__version__, 'mpsAvailable':torch.backends.mps.is_available()}))
    elif args.operation == 'train': train(args)
    elif args.operation in ('init-win','train-win'):
        from win_model import run_win
        run_win(args,device(args.device))
    elif args.operation == 'train-policy':
        from policy_model import train_policy
        train_policy(args,device(args.device))
    else: serve(args)

if __name__ == '__main__':
    try: main()
    except Exception as e: print(json.dumps({'error':str(e)}),file=sys.stderr,flush=True); sys.exit(1)
