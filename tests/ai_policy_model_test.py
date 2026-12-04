import hashlib
import io
import contextlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
from policy_model import train_policy, STATE_SIZE, ACTION_SIZE
import torch
torch.set_num_threads(1)

class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)
    def tearDown(self):self.temp.cleanup()
    def dataset(self,overlap=False,bad_visits=False):
        rows=[]
        for i in range(24):
            first=[0.0]*ACTION_SIZE;second=first.copy();first[0]=1;second[1]=1
            rows.append({'split':'train' if i<16 else 'evaluation','setupGroup':'shared' if overlap else str(i//8),'vector':[0.0]*STATE_SIZE,'actions':[first,second],'visits':[-1,3] if bad_visits else [0,10],'remainingScores':[40,30,20,10]})
        raw=''.join(json.dumps(r)+'\n' for r in rows).encode();(self.root/'rows.jsonl').write_bytes(raw)
        m={'format':'gaia-policy-dataset','encoderVersion':'strategic-vector-v1','actionEncoderVersion':'action-features-v1','rows':24,'rowsSha':hashlib.sha256(raw).hexdigest(),'versions':{}}
        m['version']=hashlib.sha256(json.dumps(m,sort_keys=True,separators=(',',':')).encode()).hexdigest();(self.root/'manifest.json').write_text(json.dumps(m))
        return SimpleNamespace(dataset=str(self.root),models=str(self.root/'models'),epochs=20,batch_size=8,seed=1)
    def test_training_targets_and_variable_candidate_inference(self):
        args=self.dataset();out=io.StringIO()
        with contextlib.redirect_stdout(out):train_policy(args,torch.device('cpu'))
        r=json.loads(out.getvalue());self.assertGreater(r['metrics']['evaluation']['topActionAccuracy'],.9)
        rows=[json.loads(x) for x in (self.root/'rows.jsonl').read_text().splitlines()];actions=rows[0]['actions']
        request={'id':1,'version':r['version'],'vectors':[[0.0]*STATE_SIZE]*3,'actions':[actions,list(reversed(actions)),None]}
        script=Path(__file__).resolve().parents[1]/'server/value-model.py'
        p=subprocess.run([sys.executable,str(script),'serve','--device','cpu','--models',args.models],input=json.dumps(request)+'\n',text=True,capture_output=True,check=True,timeout=30)
        result=json.loads(p.stdout.splitlines()[-1]);self.assertEqual(result['device'],'cpu');self.assertEqual(result['policies'][0],list(reversed(result['policies'][1])));self.assertIsNone(result['policies'][2]);self.assertGreater(result['policies'][0][1],result['policies'][0][0])
        again=io.StringIO()
        with contextlib.redirect_stdout(again):train_policy(args,torch.device('cpu'))
        repeated=json.loads(again.getvalue());self.assertEqual(repeated['version'],r['version']);self.assertTrue(repeated['reused'])
    def test_overlap_rejected(self):
        with self.assertRaisesRegex(ValueError,'셋업 분리'):train_policy(self.dataset(overlap=True),torch.device('cpu'))
    def test_invalid_visits_rejected(self):
        with self.assertRaisesRegex(ValueError,'방문 분포'):train_policy(self.dataset(bad_visits=True),torch.device('cpu'))

if __name__=='__main__':unittest.main()
