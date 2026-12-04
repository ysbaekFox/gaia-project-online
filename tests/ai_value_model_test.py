import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest

script = Path(__file__).resolve().parents[1]/'server/value-model.py'
spec = importlib.util.spec_from_file_location('gaia_value', script)
value = importlib.util.module_from_spec(spec); spec.loader.exec_module(value)

class ValueModelTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='gaia-value-test-')
        self.root = Path(self.temp.name)
    def tearDown(self): self.temp.cleanup()
    def dataset(self, overlap=False, nonfinite=False):
        data = self.root/'data'; data.mkdir()
        rows = []
        for i in range(12):
            n = 2+i%3; vector = [0.0]*value.SIZE; vector[i] = 0.5
            if nonfinite and i == 0: vector[0] = float('nan')
            split = 'train' if i<6 else 'evaluation'
            rows.append({'vector':vector, 'payload':{'encoderVersion':value.ENCODER, 'datasetVersion':'a'*64, 'players':n,
                'remainingScores':[30+i+j for j in range(n)], 'split':split, 'setupGroup':'same' if overlap else split}})
        raw = ''.join(json.dumps(r)+'\n' for r in rows)
        (data/'points.jsonl').write_text(raw)
        manifest = {'version':'a'*64, 'encoderVersion':value.ENCODER, 'vectorSize':value.SIZE, 'points':12,
                    'pointsSha':hashlib.sha256(json.dumps(raw,ensure_ascii=False,separators=(',',':')).encode()).hexdigest(), 'versions':{}}
        (data/'manifest.json').write_text(json.dumps(manifest))
        return SimpleNamespace(device='cpu',epochs=1,batch_size=4,seed=1,dataset=str(data),models=str(self.root/'models'))
    def test_cpu_device_and_no_silent_gpu_fallback(self):
        self.assertEqual(str(value.device('cpu')),'cpu')
        if not value.torch.backends.mps.is_available():
            with self.assertRaisesRegex(RuntimeError,'자동 대체'): value.device('mps')
        with self.assertRaises(ValueError): value.device('invalid')
    def test_shared_setup_rejected(self):
        with self.assertRaisesRegex(ValueError,'겹칩니다'): value.train(self.dataset(overlap=True))
        self.assertFalse((self.root/'models').exists())
    def test_nonfinite_rejected(self):
        with self.assertRaisesRegex(ValueError,'유한하지'): value.train(self.dataset(nonfinite=True))
    def test_corrupt_data_rejected(self):
        args=self.dataset();path=Path(args.dataset)/'manifest.json';m=json.loads(path.read_text());m['pointsSha']='bad';path.write_text(json.dumps(m))
        with self.assertRaisesRegex(ValueError,'무결성'): value.train(args)
    def test_train_batched_inference_and_corrupt_weights(self):
        args=self.dataset();out=io.StringIO()
        with contextlib.redirect_stdout(out): value.train(args)
        result=json.loads(out.getvalue());root=Path(result['path']);manifest=json.loads((root/'manifest.json').read_text())
        self.assertEqual(manifest['trainCount'],6);self.assertEqual(manifest['evaluationCount'],6);self.assertEqual(result['device'],'cpu')
        request={'id':1,'version':result['version'],'vectors':[[0.0]*value.SIZE]*2}
        def infer():
            completed=subprocess.run([sys.executable,str(script),'serve','--device','cpu','--models',args.models],input=json.dumps(request)+'\n',text=True,capture_output=True,timeout=30,check=True)
            return [json.loads(line) for line in completed.stdout.splitlines()]
        ready,output=infer();self.assertEqual(ready['device'],'cpu');self.assertEqual(output['values'][0],output['values'][1]);self.assertEqual(len(output['values'][0]),4)
        with (root/'model.pt').open('ab') as f:f.write(b'corrupt')
        self.assertIn('검증 실패',infer()[1]['error'])

if __name__ == '__main__': unittest.main()
