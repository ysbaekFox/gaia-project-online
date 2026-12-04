"""Reproduce one frozen generation in memory. No model or live run writes."""
import json,sys
from pathlib import Path
import torch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
from win_model import WinPolicyNetwork,load_parent
from policy_model import STATE_SIZE,ACTION_SIZE
torch.set_num_threads(1)
root=Path(sys.argv[1]);cycle=int(sys.argv[2]);out=Path(sys.argv[3]);m=json.loads((root/f'cycle-{cycle}'/'model.json').read_text());meta,finalweights=load_parent('.local/ai/models',m['version']);parent,weights=load_parent('.local/ai/models',meta['parentVersion'])
rows=[json.loads(s) for s in (Path('.local/ai/policy-datasets')/meta['datasetVersion']/'rows.jsonl').open()]
torch.manual_seed(meta['seed']);net=WinPolicyNetwork();net.load_state_dict(weights);opt=torch.optim.Adam(net.parameters(),lr=.001)
size=max(len(r['actions']) for r in rows);n=len(rows)
x=torch.zeros(n,STATE_SIZE);a=torch.zeros(n,size,ACTION_SIZE);pi=torch.zeros(n,size);legal=torch.zeros(n,size,dtype=torch.bool);y=torch.zeros(n,4);vp=torch.zeros(n,4);ids={'train':[],'evaluation':[]}
for i,r in enumerate(rows):
 k=len(r['actions']);x[i]=torch.tensor(r['vector']);a[i,:k]=torch.tensor(r['actions']);v=torch.tensor(r['visits'],dtype=torch.float32);pi[i,:k]=v/v.sum();legal[i,:k]=True;y[i]=torch.tensor(r['wins']);vp[i]=torch.tensor(r['finalScores'])/250;ids[r['split']].append(i)
ids={k:torch.tensor(v) for k,v in ids.items()}
def losses(b):
 logits=net.policy(x[b],a[b]).masked_fill(~legal[b],-1e9)
 policy=-(pi[b]*logits.log_softmax(-1)).sum(-1).mean();win=torch.nn.functional.binary_cross_entropy_with_logits(net.win(x[b]),y[b]);score=(net(x[b])-vp[b]).square().mean();return policy,win,score
def evaluate(epoch):
 net.eval();result={'epoch':epoch}
 with torch.inference_mode():
  for split,indices in ids.items():
   brier=ce=0.
   for b in indices.split(64):
    logits=net.win(x[b]);brier+=float((logits.sigmoid()-y[b]).square().sum());ce+=float(torch.nn.functional.binary_cross_entropy_with_logits(logits,y[b],reduction='sum'))
   result[split]={'winBrier':brier/(len(indices)*4),'winLoss':ce/(len(indices)*4)}
 print(json.dumps(result),flush=True);return result
curve=[evaluate(0)]
for epoch in range(meta['epochs']):
 net.train();indices=ids['train']
 for b in indices[torch.randperm(len(indices))].split(meta['batchSize']):
  p,w,v=losses(b);opt.zero_grad();(p+w+.1*v).backward();opt.step()
 curve.append(evaluate(epoch+1))
maxdiff=max(float((p.detach()-finalweights[k]).abs().max()) for k,p in net.state_dict().items())
out.write_text(json.dumps({'cycle':cycle,'model':m['version'],'parent':meta['parentVersion'],'curve':curve,'maxWeightDifferenceFromSaved':maxdiff,'modelsSaved':False,'activation':False},indent=2)+'\n')
print('max weight difference',maxdiff,flush=True)
