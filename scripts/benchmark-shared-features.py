"""Compare repeated versus shared feature computation, using identical weights and inputs.
This is a neural compute microbenchmark, not whole-game throughput.
"""
import argparse,json,statistics,time,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
import torch
from win_model import EconomyPolicyNetwork
from model_encoding import LAYOUT
p=argparse.ArgumentParser();p.add_argument('--device',choices=['cpu','mps','cuda'],default='cpu');p.add_argument('--out');args=p.parse_args()
if args.device=='mps' and not torch.backends.mps.is_available():raise RuntimeError('MPS unavailable')
if args.device=='cuda' and not torch.cuda.is_available():raise RuntimeError('CUDA unavailable')
torch.set_num_threads(1);torch.manual_seed(19);d=torch.device(args.device);model=EconomyPolicyNetwork(LAYOUT['encoderVersion']).to(d)
def sync():
 if d.type=='mps':torch.mps.synchronize()
 elif d.type=='cuda':torch.cuda.synchronize()
def measure(fn,repeats=21):
 for _ in range(3):fn()
 samples=[]
 for _ in range(repeats):
  sync();start=time.perf_counter();fn();sync();samples.append((time.perf_counter()-start)*1000)
 return statistics.median(samples)
rows=[]
for batch in [1,8,32]:
 x=torch.randn(batch,LAYOUT['vectorSize'],device=d)*.1;a=torch.randn(batch,12,LAYOUT['actionVectorSize'],device=d)*.1
 cells=x[:,LAYOUT['globalSize']:].reshape(batch,LAYOUT['maxCells'],LAYOUT['cellSize']);cells[:,:,0]=1;cells[:,:,3:9]=0;cells[:,0,3]=2;cells[:,1,4]=1
 def repeated():return {'values':model(x),'wins':model.win(x),'returns':model.returns(x),'policy':model.policy(x,a)}
 with torch.inference_mode():
  expected=repeated();actual=model.predict(x,a)
  for k in expected:torch.testing.assert_close(actual[k],expected[k])
  before=measure(repeated);after=measure(lambda:model.predict(x,a))
 rows.append({'operation':'inference','batch':batch,'beforeMedianMs':before,'afterMedianMs':after,'speedup':before/after})
 if batch==32:
  def step(shared):
   model.zero_grad(set_to_none=True);result=model.predict(x,a) if shared else repeated();sum(v.square().mean() for v in result.values()).backward()
  before=measure(lambda:step(False),11);after=measure(lambda:step(True),11)
  rows.append({'operation':'forward-and-backward','batch':batch,'beforeMedianMs':before,'afterMedianMs':after,'speedup':before/after})
report={'device':str(d),'scope':'neural compute only; excludes engine, encoding, IPC and disk','torchVersion':torch.__version__,'rows':rows}
if args.out:Path(args.out).write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
