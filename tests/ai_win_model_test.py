import contextlib,hashlib,io,json,sys,tempfile,unittest,subprocess
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
from win_model import run_win,load_parent,canonical,digest,TARGET
from model_encoding import encoding_contract
from policy_model import STATE_SIZE,ACTION_SIZE
import torch
torch.set_num_threads(1)
class WinModelTests(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);(self.root/'versions.json').write_text('{"engine":"test"}')
 def tearDown(self):self.tmp.cleanup()
 def runmodel(self,**kwargs):
  args=SimpleNamespace(operation='init-win',device='cpu',versions=str(self.root/'versions.json'),models=str(self.root/'models'),parent=None,epochs=5,batch_size=4,seed=1,**{})
  for k,v in kwargs.items():setattr(args,k,v)
  out=io.StringIO()
  with contextlib.redirect_stdout(out):run_win(args,torch.device('cpu'))
  return json.loads(out.getvalue())
 def dataset(self,bad=False):
  rows=[]
  for i in range(8):
   rows.append({'split':'train' if i<4 else 'evaluation','setupGroup':'t' if i<4 else 'v','vector':[0.]*STATE_SIZE,'actions':[[1.]+[0.]*(ACTION_SIZE-1),[0.,1.]+[0.]*(ACTION_SIZE-2)],'visits':[3,1],'finalScores':[100,100,50,40],'wins':[1,0,0,0] if bad else [1,1,0,0]})
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m={**encoding_contract('strategic-vector-v1'),'target':TARGET,'versions':{'engine':'test'},'records':[],'rows':len(rows),'rowsSha':digest(raw)};m['version']=digest(canonical(m));(self.root/'manifest.json').write_text(json.dumps(m));return str(self.root)
 def test_warm_start_and_win_inference(self):
  initial=self.runmodel();trained=self.runmodel(operation='train-win',parent=initial['version'],dataset=self.dataset());meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['parentVersion'],initial['version']);self.assertNotEqual(initial['weightsSha'],trained['weightsSha']);self.assertEqual(meta['trainedSetupGroups'],['t']);self.assertIn('winBrier',trained['metrics']['evaluation'])
  req={'id':1,'version':trained['version'],'vectors':[[0.]*STATE_SIZE],'actions':[[[0.]*ACTION_SIZE]]}
  p=subprocess.run([sys.executable,str(Path(__file__).resolve().parents[1]/'server/value-model.py'),'serve','--device','cpu','--models',str(self.root/'models')],input=json.dumps(req)+'\n',capture_output=True,text=True,check=True,timeout=20)
  r=json.loads(p.stdout.splitlines()[-1]);self.assertEqual(len(r['wins'][0]),4);self.assertTrue(all(0<=v<=1 for v in r['wins'][0]));self.assertEqual(len(r['policies'][0]),1)
  next_model=self.runmodel(operation='train-win',parent=trained['version'],dataset=str(self.root));self.assertNotEqual(trained['version'],next_model['version']);self.assertEqual(next_model['parentVersion'],trained['version'])
 def test_human_choices_use_explicit_labels_and_weighted_training(self):
  initial=self.runmodel();self.dataset()
  rows=[json.loads(line) for line in (self.root/'rows.jsonl').read_text().splitlines()]
  for i,r in enumerate(rows):
   human=i in (0,4);r['policySource']='human-choice-v1' if human else 'search-visits-v1';r['sampleWeight']=.8 if human else 3.2/3
   if human:del r['visits'];r['policyTargets']=[1,0]
  def persist():
   raw=''.join(json.dumps(r)+'\n' for r in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m=json.loads((self.root/'manifest.json').read_text());m.pop('version',None);m['rowsSha']=digest(raw);m['policyTarget']='mixed-search-human-v1';m['humanLearning']={'version':'human-demonstrations-v1','fraction':.2,'counts':{k:{'human':1,'self':3} for k in ['train','evaluation']}};m['version']=digest(canonical(m));(self.root/'manifest.json').write_text(json.dumps(m))
  persist();trained=self.runmodel(operation='train-win',parent=initial['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'mixed-search-human-v1');self.assertEqual(meta['humanLearning']['fraction'],.2);self.assertNotEqual(initial['weightsSha'],trained['weightsSha'])
  rows[0]['sampleWeight']=1;persist()
  with self.assertRaisesRegex(ValueError,'비율 가중치'):self.runmodel(operation='train-win',parent=initial['version'],dataset=str(self.root))
  rows[0]['sampleWeight']=.8;rows[0]['visits']=[1,0];persist()
  with self.assertRaisesRegex(ValueError,'원핫'):self.runmodel(operation='train-win',parent=initial['version'],dataset=str(self.root))
 def test_incorrect_joint_win_labels_rejected(self):
  initial=self.runmodel()
  with self.assertRaisesRegex(ValueError,'승리 라벨'):self.runmodel(operation='train-win',parent=initial['version'],dataset=self.dataset(True))
 def test_tampered_parent_rejected(self):
  initial=self.runmodel();(self.root/'models'/initial['version']/'model.pt').write_bytes(b'broken')
  with self.assertRaisesRegex(ValueError,'무결성'):self.runmodel(operation='train-win',parent=initial['version'],dataset=self.dataset())
if __name__=='__main__':unittest.main()
