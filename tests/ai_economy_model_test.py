import contextlib,io,json,sys,tempfile,unittest,subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
from win_model import run_win,load_parent,canonical,digest,ECONOMY_TARGET,ECONOMY_VERSION,terminal_utilities,evidence_policy_targets
from model_encoding import encoding_contract
from policy_model import STATE_SIZE,ACTION_SIZE
import torch
torch.set_num_threads(1)
class EconomyModelTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);(self.root/'versions.json').write_text('{"engine":"test"}')
 def tearDown(self):self.tmp.cleanup()
 def runmodel(self,**kwargs):
  args=SimpleNamespace(operation='init-win',versions=str(self.root/'versions.json'),models=str(self.root/'models'),parent=None,epochs=5,batch_size=4,seed=1,reward_version=ECONOMY_VERSION,economy_weight=1)
  for k,v in kwargs.items():setattr(args,k,v)
  out=io.StringIO()
  with contextlib.redirect_stdout(out):run_win(args,torch.device('cpu'))
  return json.loads(out.getvalue())
 def dataset(self,weight=1,bad=False):
  rows=[]
  for i in range(8):
   scores=[160,150,100,90];rewards=terminal_utilities(scores);phi=[.2,.2,.1,.1]
   rows.append({'split':'train' if i<4 else 'evaluation','setupGroup':'t' if i<4 else 'v','vector':[0.]*STATE_SIZE,'actions':[[1.]+[0.]*(ACTION_SIZE-1),[0.,1.]+[0.]*(ACTION_SIZE-2)],'visits':[3,1],'finalScores':scores,'wins':[1,0,0,0],'terminalUtilities':rewards,'potential':phi,'shapedReturns':[v-weight*p+(1 if bad else 0) for v,p in zip(rewards,phi)]})
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m={**encoding_contract('strategic-vector-v1'),'target':ECONOMY_TARGET,'economyWeight':weight,'versions':{'engine':'test'},'records':[],'rows':len(rows),'rowsSha':digest(raw)};m['version']=digest(canonical(m));(self.root/'manifest.json').write_text(json.dumps(m));return str(self.root)
 def test_best_epoch_restored_and_return_inference(self):
  initial=self.runmodel();trained=self.runmodel(operation='train-win',parent=initial['version'],dataset=self.dataset());meta,weights=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['target'],ECONOMY_TARGET);self.assertEqual(meta['economyWeight'],1);self.assertNotEqual(initial['weightsSha'],trained['weightsSha'])
  selection=meta['selection'];best=min(selection['curve'],key=lambda x:x['validationLoss']);self.assertEqual(selection['bestEpoch'],best['epoch'])
  ev=meta['metrics']['evaluation'];self.assertAlmostEqual(ev['policyLoss']+.5*ev['winLoss']+.25*ev['scoreLoss']+ev['returnLoss'],best['validationLoss'],places=5)
  req={'id':1,'version':trained['version'],'vectors':[[0.]*STATE_SIZE],'actions':[[[0.]*ACTION_SIZE]]}
  p=subprocess.run([sys.executable,str(Path(__file__).resolve().parents[1]/'server/value-model.py'),'serve','--device','cpu','--models',str(self.root/'models')],input=json.dumps(req)+'\n',capture_output=True,text=True,check=True,timeout=20)
  result=json.loads(p.stdout.splitlines()[-1]);self.assertEqual(len(result['returns'][0]),4);self.assertEqual(len(result['wins'][0]),4)
 def test_worse_updates_restore_parent_exactly(self):
  initial=self.runmodel();_,parent=load_parent(self.root/'models',initial['version'])
  def bad_step(optimizer,*args,**kwargs):
   with torch.no_grad():
    for group in optimizer.param_groups:
     for p in group['params']:p.add_(100)
  with patch.object(torch.optim.AdamW,'step',bad_step):
   trained=self.runmodel(operation='train-win',parent=initial['version'],dataset=self.dataset())
  meta,actual=load_parent(self.root/'models',trained['version']);self.assertTrue(meta['selection']['parentRetained']);self.assertEqual(meta['selection']['epochsRun'],2)
  self.assertTrue(all(torch.equal(parent[k],v) for k,v in actual.items()))
 def test_mismatched_parent_weight_and_tampered_reward_rejected(self):
  initial=self.runmodel()
  with self.assertRaisesRegex(ValueError,'라벨'):self.runmodel(operation='train-win',parent=initial['version'],dataset=self.dataset(bad=True))
  with self.assertRaisesRegex(ValueError,'부모 모델'):self.runmodel(operation='train-win',parent=initial['version'],economy_weight=0,dataset=self.dataset(weight=0))
  old=self.runmodel(reward_version='win-first-v1')
  with self.assertRaisesRegex(ValueError,'부모 모델'):self.runmodel(operation='train-win',parent=old['version'],dataset=self.dataset())
 def test_no_shaping_ablation_has_same_terminal_objective(self):
  initial=self.runmodel(economy_weight=0)
  trained=self.runmodel(operation='train-win',parent=initial['version'],economy_weight=0,dataset=self.dataset(weight=0))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['economyWeight'],0)
 def test_expert_contract_and_real_weight_update(self):
  strategy='expert-strategy-v1';initial=self.runmodel(strategy_version=strategy)
  self.dataset()
  with self.assertRaisesRegex(ValueError,'데이터셋 전략'):self.runmodel(operation='train-win',strategy_version=strategy,parent=initial['version'],dataset=str(self.root))
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']=strategy
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save()
  with self.assertRaisesRegex(ValueError,'행의 전략'):self.runmodel(operation='train-win',strategy_version=strategy,parent=initial['version'],dataset=str(self.root))
  for row in rows:row['strategyVersion']=strategy
  save()
  trained=self.runmodel(operation='train-win',strategy_version=strategy,parent=initial['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['strategyVersion'],strategy);self.assertNotEqual(initial['weightsSha'],trained['weightsSha'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):self.runmodel(operation='train-win',parent=initial['version'],dataset=str(self.root))
 def test_planning_v2_isolated_from_v1_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v1')
  new=self.runmodel(strategy_version='expert-strategy-v2')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v2',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v2';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v2'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v2',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v2');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_competition_v3_isolated_from_v2_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v2')
  new=self.runmodel(strategy_version='expert-strategy-v3')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v3',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v3';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v3'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v3',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v3');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_navigation_v4_isolated_from_v3_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v3')
  new=self.runmodel(strategy_version='expert-strategy-v4')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v4',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v4';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v4'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v4',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v4');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_technology_race_v5_isolated_from_v4_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v4')
  new=self.runmodel(strategy_version='expert-strategy-v5')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v5',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v5';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v5'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v5',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v5');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_research_pressure_v6_isolated_from_v5_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v5')
  new=self.runmodel(strategy_version='expert-strategy-v6')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v6',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v6';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v6'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v6',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v6');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_activation_v7_isolated_from_v6_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v6')
  new=self.runmodel(strategy_version='expert-strategy-v7')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v7',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v7';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v7'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v7',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v7');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_circulation_v8_isolated_from_v7_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v7')
  new=self.runmodel(strategy_version='expert-strategy-v8')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v8',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v8';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v8'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v8',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v8');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_development_v9_isolated_from_v8_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v8')
  new=self.runmodel(strategy_version='expert-strategy-v9')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v9',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v9';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v9'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v9',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v9');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_fleet_v10_isolated_from_v9_and_can_train(self):
  old=self.runmodel(strategy_version='expert-strategy-v9')
  new=self.runmodel(strategy_version='expert-strategy-v10')
  self.assertEqual(old['weightsSha'],new['weightsSha'])
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v10',parent=old['version'],dataset=self.dataset())
  self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m['strategyVersion']='expert-strategy-v10';m['potentialVersion']='planning-liquidation-potential-v2'
  for row in rows:row['strategyVersion']='expert-strategy-v10'
  raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
  m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v10',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v10');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
 def test_evidence_v11_contract_targets_training_and_v10_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v10');new=self.runmodel(strategy_version='expert-strategy-v11')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v11',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v11',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v11',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v11',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v11',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v11',parent=new['version'],dataset=str(self.root))
 def test_early_charge_v12_contract_training_and_v11_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v11');new=self.runmodel(strategy_version='expert-strategy-v12')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v12',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v12',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v12',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v12',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v12',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v12',parent=new['version'],dataset=str(self.root))
 def test_free_plan_v13_contract_training_and_v12_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v12');new=self.runmodel(strategy_version='expert-strategy-v13')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v13',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v13',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v13',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v13',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v13',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v13',parent=new['version'],dataset=str(self.root))
 def test_token_preparation_v14_contract_training_and_v13_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v13');new=self.runmodel(strategy_version='expert-strategy-v14')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v14',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v14',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v14',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v14',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v14',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v14',parent=new['version'],dataset=str(self.root))
 def test_round_horizon_v15_contract_training_and_v14_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v14');new=self.runmodel(strategy_version='expert-strategy-v15')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v15',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v15',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v15',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v15',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v15',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v15',parent=new['version'],dataset=str(self.root))
 def test_opportunity_v16_contract_training_and_v15_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v15');new=self.runmodel(strategy_version='expert-strategy-v16')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v16',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v16',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v16',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v16',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v16',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v16',parent=new['version'],dataset=str(self.root))
 def test_timing_v17_contract_training_and_v16_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v16');new=self.runmodel(strategy_version='expert-strategy-v17')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v17',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v17',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v17',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v17',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v17',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v17',parent=new['version'],dataset=str(self.root))
 def test_resource_v18_contract_training_and_v17_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v17');new=self.runmodel(strategy_version='expert-strategy-v18')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v18',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v18',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v18',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v18',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v18',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v18',parent=new['version'],dataset=str(self.root))
 def test_opening_v19_contract_training_and_v18_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v18');new=self.runmodel(strategy_version='expert-strategy-v19')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v19',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v19',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v19',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v19',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v19',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v19',parent=new['version'],dataset=str(self.root))
 def test_setup_v20_contract_training_and_v19_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v19');new=self.runmodel(strategy_version='expert-strategy-v20')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v20',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v20',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v20',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v20',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v20',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v20',parent=new['version'],dataset=str(self.root))
 def test_federation_v21_contract_training_and_v20_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v20');new=self.runmodel(strategy_version='expert-strategy-v21')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v21',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v21',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v21',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v21',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v21',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v21',parent=new['version'],dataset=str(self.root))
 def test_expansion_v22_contract_training_and_v21_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v21');new=self.runmodel(strategy_version='expert-strategy-v22')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v22',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v22',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v22',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v22',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v22',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v22',parent=new['version'],dataset=str(self.root))
 def test_balance_v23_contract_training_and_v22_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v22');new=self.runmodel(strategy_version='expert-strategy-v23')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v23',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v23',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v23',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v23',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v23',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v23',parent=new['version'],dataset=str(self.root))
 def test_v24_cli_accepts_strategy_and_creates_isolated_model(self):
  script=Path(__file__).resolve().parents[1]/'server'/'value-model.py'
  result=subprocess.run([sys.executable,str(script),'init-win','--device','cpu','--models',str(self.root/'cli-models'),'--versions',str(self.root/'versions.json'),'--strategy-version','expert-strategy-v24','--encoder-version','structured-state-v2','--reward-version','win-score-economy-v1'],capture_output=True,text=True,check=True)
  data=json.loads(result.stdout);meta,_=load_parent(self.root/'cli-models',data['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v24');self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1')
 def test_multi_v24_contract_training_and_v23_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v23');new=self.runmodel(strategy_version='expert-strategy-v24')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v24',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v24',potentialVersion='planning-liquidation-potential-v2',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v24',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v24',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v24',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v24',parent=new['version'],dataset=str(self.root))
 def test_v25_cli_accepts_strategy_and_creates_isolated_model(self):
  script=Path(__file__).resolve().parents[1]/'server'/'value-model.py'
  result=subprocess.run([sys.executable,str(script),'init-win','--device','cpu','--models',str(self.root/'cli-models'),'--versions',str(self.root/'versions.json'),'--strategy-version','expert-strategy-v25','--encoder-version','structured-state-v2','--reward-version','win-score-economy-v1'],capture_output=True,text=True,check=True)
  data=json.loads(result.stdout);meta,_=load_parent(self.root/'cli-models',data['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v25');self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1')
 def test_technology_v25_contract_training_and_v24_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v24');new=self.runmodel(strategy_version='expert-strategy-v25')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v25',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v25',potentialVersion='technology-return-potential-v1',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v25',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v25',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v25',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v25',parent=new['version'],dataset=str(self.root))
 def test_v26_cli_accepts_strategy_and_creates_isolated_model(self):
  script=Path(__file__).resolve().parents[1]/'server'/'value-model.py'
  result=subprocess.run([sys.executable,str(script),'init-win','--device','cpu','--models',str(self.root/'cli-models'),'--versions',str(self.root/'versions.json'),'--strategy-version','expert-strategy-v26','--encoder-version','structured-state-v2','--reward-version','win-score-economy-v1'],capture_output=True,text=True,check=True)
  data=json.loads(result.stdout);meta,_=load_parent(self.root/'cli-models',data['version'])
  self.assertEqual(meta['strategyVersion'],'expert-strategy-v26');self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1')
 def test_scoring_v26_contract_training_and_v25_isolation(self):
  old=self.runmodel(strategy_version='expert-strategy-v25');new=self.runmodel(strategy_version='expert-strategy-v26')
  self.assertNotEqual(old['version'],new['version'])
  with self.assertRaisesRegex(ValueError,'부모 모델 전략'):
   self.runmodel(operation='train-win',strategy_version='expert-strategy-v26',parent=old['version'],dataset=self.dataset())
  self.dataset();rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()]
  m=json.loads((self.root/'manifest.json').read_text());m.update(strategyVersion='expert-strategy-v26',potentialVersion='scoring-conversion-potential-v1',searchPolicyTarget='search-evidence-prior-v1',policyTarget='search-evidence-prior-v1')
  for row in rows:row.update(strategyVersion='expert-strategy-v26',policySource='search-evidence-prior-v1',visits=[1,1],policyPriors=[.999,.001],policyTargets=[.999,.001])
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save();trained=self.runmodel(operation='train-win',strategy_version='expert-strategy-v26',parent=new['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['policyTarget'],'search-evidence-prior-v1');self.assertNotEqual(new['weightsSha'],trained['weightsSha'])
  rows[0]['policyTargets']=[.5,.5];save()
  with self.assertRaisesRegex(ValueError,'근거 표적'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v26',parent=new['version'],dataset=str(self.root))
  rows[0]['policyTargets']=[.999,.001];m.pop('searchPolicyTarget');save()
  with self.assertRaisesRegex(ValueError,'표적 버전'):self.runmodel(operation='train-win',strategy_version='expert-strategy-v26',parent=new['version'],dataset=str(self.root))
 def test_evidence_targets_retain_revisits_and_reject_fractional_counts(self):
  row={'visits':[3,1,0],'policyPriors':[.3,.1,.6],'policyTargets':[2.75,.25,0]}
  self.assertEqual(evidence_policy_targets(row,3),[2.75,.25,0])
  row['visits']=[1.5,1,0]
  with self.assertRaisesRegex(ValueError,'근거 표적'):evidence_policy_targets(row,3)
 def test_fixed_setup_trajectory_split_and_parent_isolation(self):
  fixed='f'*64;initial=self.runmodel(fixed_setup_fingerprint=fixed);self.dataset()
  rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()];m=json.loads((self.root/'manifest.json').read_text())
  m.update({'fixedSetupFingerprint':fixed,'split':'fixed-setup-trajectories-v1'})
  for row in rows:row.update({'setupGroup':'same-board','recordId':'a' if row['split']=='train' else 'b','splitGroup':'a' if row['split']=='train' else 'b'})
  def save():
   raw=''.join(json.dumps(x)+'\n' for x in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
   m['rowsSha']=digest(raw);m['version']=digest(canonical({k:v for k,v in m.items() if k!='version'}));(self.root/'manifest.json').write_text(json.dumps(m))
  save()
  trained=self.runmodel(operation='train-win',fixed_setup_fingerprint=fixed,parent=initial['version'],dataset=str(self.root))
  meta,_=load_parent(self.root/'models',trained['version']);self.assertEqual(meta['fixedSetupFingerprint'],fixed);self.assertEqual(meta['seenSetupGroups'],['same-board'])
  self.assertEqual(meta['trainedTrajectoryGroups'],['a']);self.assertEqual(meta['validationTrajectoryGroups'],['b'])
  with self.assertRaisesRegex(ValueError,'고정 셋업'):self.runmodel(operation='train-win',parent=trained['version'],dataset=str(self.root))
  for row in rows:
   if row['split']=='evaluation':row['recordId']=row['splitGroup']='a'
  save()
  with self.assertRaisesRegex(ValueError,'분리'):self.runmodel(operation='train-win',fixed_setup_fingerprint=fixed,parent=trained['version'],dataset=str(self.root))
if __name__=='__main__':unittest.main()
