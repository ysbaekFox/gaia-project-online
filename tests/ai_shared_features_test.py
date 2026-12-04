import copy,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
import torch
from win_model import EconomyPolicyNetwork,WinPolicyNetwork
from policy_model import PolicyValueNetwork
from model_encoding import encoding_contract,LAYOUT

torch.set_num_threads(1)
class SharedFeaturesTests(unittest.TestCase):
 def inputs(self,version):
  c=encoding_contract(version);x=torch.randn(2,c['vectorSize'])*.1;a=torch.randn(2,4,c['actionVectorSize'])*.1
  if version==LAYOUT['encoderVersion']:
   cells=x[:,LAYOUT['globalSize']:].reshape(2,LAYOUT['maxCells'],LAYOUT['cellSize']);cells[:,:,0]=1;cells[:,:,3:9]=0;cells[:,0,3]=2;cells[:,1,4]=1
  return x,a
 def test_outputs_gradients_and_state_dict_are_preserved(self):
  for version in ['strategic-vector-v1',LAYOUT['encoderVersion']]:
   for cls in [PolicyValueNetwork,WinPolicyNetwork,EconomyPolicyNetwork]:
    with self.subTest(version=version,model=cls.__name__):
     torch.manual_seed(4);old=cls(version);new=copy.deepcopy(old);x,a=self.inputs(version)
     expected={'values':old(x),'policy':old.policy(x,a)}
     if hasattr(old,'win'):expected['wins']=old.win(x)
     if hasattr(old,'returns'):expected['returns']=old.returns(x)
     calls=[];hook=new.state.register_forward_hook(lambda *args:calls.append(1));actual=new.predict(x,a);hook.remove()
     self.assertEqual(len(calls),1);self.assertEqual(set(expected),set(actual));self.assertEqual(list(old.state_dict()),list(new.state_dict()))
     for k in actual:torch.testing.assert_close(actual[k],expected[k],atol=1e-7,rtol=1e-6)
     sum(v.square().sum()+v.sum() for v in expected.values()).backward();sum(v.square().sum()+v.sum() for v in actual.values()).backward()
     for (name,p),(other,q) in zip(old.named_parameters(),new.named_parameters()):
      self.assertEqual(name,other)
      if p.grad is not None:torch.testing.assert_close(q.grad,p.grad,atol=2e-6,rtol=2e-5)
 def test_features_are_reused_for_different_candidate_counts(self):
  m=EconomyPolicyNetwork(LAYOUT['encoderVersion']);x,a=self.inputs(LAYOUT['encoderVersion']);h=m.state(x)
  for count in [1,2,4]:torch.testing.assert_close(m.policy_from_features(h,a[:,:count]),m.policy(x,a[:,:count]))
if __name__=='__main__':unittest.main()
