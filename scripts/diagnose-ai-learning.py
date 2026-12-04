"""Read-only audit of frozen completed learning generations. Never trains or activates."""
import json,sys,math,collections,hashlib
from pathlib import Path
import torch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
from win_model import WinPolicyNetwork,load_parent
from policy_model import STATE_SIZE
torch.set_num_threads(1)
root=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
cycles=[1,8,12,16];models=Path('.local/ai/models');datasets=Path('.local/ai/policy-datasets')
report={'source':str(root),'frozenCycles':cycles,'models':[],'behaviour':[]}

def metric():return dict(n=0,brier=0.,constantBrier=0.,bce=0.,confident=0,wrongConfident=0,sumWins=0.,labelWins=0.,policyKL=0.,maxVisits=0.,singleChoice=0)
def add(m,prob,labels,logits,visits):
    p=prob.clamp(1e-7,1-1e-7);y=labels;v=torch.tensor(visits,dtype=torch.float32);v=v/v.sum();lp=logits.log_softmax(-1)
    m['n']+=1;m['brier']+=float((p-y).square().mean());m['constantBrier']+=float((torch.full_like(y,.25)-y).square().mean());m['bce']+=float(-(y*p.log()+(1-y)*(1-p).log()).mean());m['confident']+=int(((p>.9)|(p<.1)).sum());m['wrongConfident']+=int((((p>.9)&(y==0))|((p<.1)&(y==1))).sum());m['sumWins']+=float(p.sum());m['labelWins']+=float(y.sum());m['policyKL']+=float((v*(v.clamp_min(1e-30).log()-lp)).sum());m['maxVisits']+=float(v.max());m['singleChoice']+=int(len(visits)==1)

def finish(m):return {k:(v/m['n'] if k not in ['n','confident','wrongConfident','singleChoice'] else v) for k,v in m.items()}
for cycle in cycles:
    d=json.loads((root/f'cycle-{cycle}'/'dataset.json').read_text());t=json.loads((root/f'cycle-{cycle}'/'model.json').read_text());meta,weights=load_parent(models,t['version']);net=WinPolicyNetwork().eval();net.load_state_dict(weights)
    metrics=collections.defaultdict(metric);groups=collections.defaultdict(set);seenRows=set();rounds=collections.Counter();duplicateRows=0
    with torch.inference_mode():
        for line in (datasets/d['version']/'rows.jsonl').open():
            r=json.loads(line);groups[r['split']].add(r['setupGroup']);rounds[(r['split'],r['round'])]+=1
            fp=r['stateFingerprint'];duplicateRows+=int(fp in seenRows);seenRows.add(fp)
            x=torch.tensor([r['vector']],dtype=torch.float32);a=torch.tensor([r['actions']],dtype=torch.float32);labels=torch.tensor(r['wins'],dtype=torch.float32);p=net.win(x).sigmoid()[0,:len(labels)];logits=net.policy(x,a)[0]
            for k in [r['split'],r['split']+':round:'+str(r['round'])]:add(metrics[k],p,labels,logits,r['visits'])
            # Feature removal sensitivity, not a claim that the removed block caused overfit.
            if cycle==16:
                for label,begin,end in [('no-explicit',0,256),('no-hashed-state',256,2304),('no-board',2304,4352)]:
                    xx=x.clone();xx[:,begin:end]=0;pp=net.win(xx).sigmoid()[0,:len(labels)];add(metrics[r['split']+':'+label],pp,labels,logits,r['visits'])
    report['models'].append({'cycle':cycle,'version':t['version'],'dataset':d['version'],'parameters':sum(p.numel() for p in net.parameters()),'rows':d['rows'],'uniqueGames':{k:len(v) for k,v in groups.items()},'splitOverlap':len(groups['train']&groups['evaluation']),'duplicateStateFingerprints':duplicateRows,'metrics':{k:finish(v) for k,v in metrics.items()},'trainingMetrics':meta['metrics']})
    print('model',cycle,metrics['evaluation']['n'],flush=True)

for cycle in cycles:
 for kind in ['self-play','arena']:
    directory=root/f'cycle-{cycle}'/kind;batch=json.loads((directory/'report.json').read_text());roles={}
    for item in batch['results']:
     if item['status']!='completed':continue
     room=json.loads((directory/(item['id']+'.room.json')).read_text());game=room['game'];seats={s['playerId']:s for s in room['seats']}
     def role(pid):return 'baseline' if seats[pid]['ai']['search']['valueVersion']!='win-first-v1' else 'learner'
     def get(pid):
      k=role(pid)
      if k not in roles:roles[k]={'playerGames':0,'vp':0.,'ships':0,'federations':0,'researchSum':0,'tracksAtLeast3':0,'structures':collections.Counter(),'actions':collections.Counter(),'searches':0,'budgetLimited':0,'depth':collections.Counter(),'roots':0,'visits':0,'choices':0,'priorTopSame':0,'nonforcedRoots':0,'passWithBuildInRoot':0,'passes':0,'qic':0,'ore':0,'credits':0,'knowledge':0}
      return roles[k]
     for p in game['players']:
      s=get(p['id']);s['playerGames']+=1;s['vp']+=p['resources']['vp'];s['ships']+=len(game['main']['explored'][p['id']]);s['federations']+=sum(f['ownerId']==p['id'] for f in game['main']['federations']);s['researchSum']+=sum(p['research'].values());s['tracksAtLeast3']+=sum(v>=3 for v in p['research'].values());s['structures'].update(b['type'] for b in game['structures'] if b['ownerId']==p['id'])
      for r in ['ore','credits','knowledge','qic']:s[r]+=p['resources'][r]
     for d in room['record']['decisions']:
      s=get(d['playerId']);trace=d.get('analysis',{}).get('search',{})
      s['searches']+=1;s['budgetLimited']+=int(trace.get('budgetLimited',False));s['depth'][str(trace.get('depth'))]+=1
      for req in d['requests']:s['actions'][req['type']]+=1
      for r in trace.get('roots',[]):
       s['roots']+=1;s['visits']+=sum(v['visits'] for v in r['visits']);s['choices']+=len(r['visits'])
       if len(r['visits'])>1:
        s['nonforcedRoots']+=1
        selected=r['selected'];top=max(v['prior'] for v in r['visits']);s['priorTopSame']+=int(any(v['action']==selected and abs(v['prior']-top)<1e-12 for v in r['visits']))
       if r['selected']['type']=='PASS':
        s['passes']+=1;s['passWithBuildInRoot']+=int(any(v['action']['type'] in ['BUILD_MINE','UPGRADE'] for v in r['visits']))
    report['behaviour'].append({'cycle':cycle,'kind':kind,'roles':roles})
    print('behaviour',cycle,kind,flush=True)
(out/'audit.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
