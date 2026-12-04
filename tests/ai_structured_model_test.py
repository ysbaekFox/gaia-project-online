import unittest,sys,json,io,contextlib,tempfile,subprocess
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
import torch
from model_encoding import LAYOUT,encoding_contract
from win_model import EconomyPolicyNetwork,run_win,digest,canonical,ECONOMY_VERSION,ECONOMY_TARGET,terminal_utilities

torch.set_num_threads(1)
class StructuredModelTests(unittest.TestCase):
 def test_graph_padding_and_edges(self):
  model=EconomyPolicyNetwork(LAYOUT['encoderVersion']);x=torch.zeros(2,LAYOUT['vectorSize']);a=torch.zeros(2,3,LAYOUT['actionVectorSize'])
  self.assertEqual(tuple(model(x).shape),(2,4));self.assertTrue(torch.isfinite(model.policy(x,a)).all())
  offset=LAYOUT['globalSize'];width=LAYOUT['cellSize'];x[:,offset]=1;x[:,offset+width]=1;x[:,offset+width+10]=1
  initial=model(x);x[:,offset+3]=2;self.assertFalse(torch.equal(initial,model(x)))
  x[:,offset+3]=LAYOUT['maxCells']+1
  with self.assertRaisesRegex(ValueError,'인접'):model(x)
 def test_training_checkpoint_inference_and_old_model_rejection(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);(root/'versions.json').write_text('{"engine":"test"}');encoder=LAYOUT['encoderVersion']
   def run(**kw):
    args=SimpleNamespace(operation='init-win',device='cpu',versions=str(root/'versions.json'),models=str(root/'models'),parent=None,epochs=3,batch_size=2,seed=1,reward_version=ECONOMY_VERSION,encoder_version=encoder)
    for k,v in kw.items():setattr(args,k,v)
    out=io.StringIO()
    with contextlib.redirect_stdout(out):run_win(args,torch.device('cpu'))
    return json.loads(out.getvalue())
   first=run();rows=[]
   for i in range(6):
    scores=[80,50];terminal=terminal_utilities(scores)
    v=[0.]*LAYOUT['vectorSize'];v[0]=1.;v[LAYOUT['globalSize']]=1
    actions=[[0.]*LAYOUT['actionVectorSize'] for _ in range(2)];actions[0][0]=1;actions[1][1]=1
    rows.append({'split':'train' if i<3 else 'evaluation','setupGroup':'train' if i<3 else 'validation','vector':v,'actions':actions,'visits':[3,1],'finalScores':scores,'wins':[1,0],'potential':[0,0],'terminalUtilities':terminal,'shapedReturns':terminal})
   raw=''.join(json.dumps(r)+'\n' for r in rows).encode();(root/'rows.jsonl').write_bytes(raw)
   m={'target':ECONOMY_TARGET,'economyWeight':1,'versions':{'engine':'test'},'records':[],'rows':6,'rowsSha':digest(raw),**encoding_contract(encoder)};m['version']=digest(canonical(m));(root/'manifest.json').write_text(json.dumps(m))
   trained=run(operation='train-win',dataset=tmp,parent=first['version']);self.assertNotEqual(first['weightsSha'],trained['weightsSha'])
   req={'id':1,'version':trained['version'],'vectors':[rows[0]['vector']],'actions':[rows[0]['actions']]}
   result=subprocess.run([sys.executable,'server/value-model.py','serve','--device','cpu','--models',str(root/'models')],input=json.dumps(req)+'\n',text=True,capture_output=True,check=True,timeout=30)
   reply=json.loads(result.stdout.splitlines()[-1]);self.assertEqual(len(reply['values'][0]),4);self.assertEqual(len(reply['policies'][0]),2);self.assertEqual(len(reply['returns'][0]),4)
   old=run(encoder_version='strategic-vector-v1')
   with self.assertRaisesRegex(ValueError,'인코더'):run(operation='train-win',dataset=tmp,parent=old['version'])
   with self.assertRaisesRegex(ValueError,'인코더'):run(operation='train-win',dataset=tmp,parent=first['version'],encoder_version='strategic-vector-v1')
if __name__=='__main__':unittest.main()
