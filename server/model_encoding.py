"""The checked-in channel schema is generated from structured-encoding.ts; tests pin equality."""
import json
from pathlib import Path
import torch
LAYOUT=json.loads(Path(__file__).with_name('structured-layout.json').read_text())
LEGACY={'encoderVersion':'strategic-vector-v1','vectorSize':4352,'actionEncoderVersion':'action-features-v1','actionVectorSize':256}
def encoding_contract(version):
    if version==LEGACY['encoderVersion']: return LEGACY.copy()
    if version==LAYOUT['encoderVersion']: return {k:LAYOUT[k] for k in LEGACY}
    raise ValueError('지원하지 않는 모델 입력 버전')
def check_encoding(meta,version):
    if any(meta.get(k)!=v for k,v in encoding_contract(version).items()): raise ValueError('모델/데이터 인코더 계약 불일치')

class HexStateNetwork(torch.nn.Module):
    """Shared cell features + two hex-neighbor message steps, masked mean/max pooling.
    Index channels are used as graph edges, never as arbitrary numeric features.
    """
    def __init__(self):
        super().__init__()
        self.global_net=torch.nn.Sequential(torch.nn.Linear(LAYOUT['globalSize'],96),torch.nn.ReLU())
        self.cell=torch.nn.Linear(LAYOUT['cellSize'],32)
        self.messages=torch.nn.ModuleList([torch.nn.Linear(64,32) for _ in range(2)])
        self.combine=torch.nn.Sequential(torch.nn.Linear(160,128),torch.nn.ReLU())
    def forward(self,x):
        g=x[:,:LAYOUT['globalSize']]
        cells=x[:,LAYOUT['globalSize']:].reshape(-1,LAYOUT['maxCells'],LAYOUT['cellSize'])
        mask=cells[:,:,0:1]
        edges=cells[:,:,3:9].long()
        if ((edges<0)|(edges>LAYOUT['maxCells'])).any(): raise ValueError('잘못된 육각 인접 인덱스')
        features=cells.clone();features[:,:,3:9]=0
        h=self.cell(features).relu()*mask
        batch=torch.arange(len(x),device=x.device)[:,None,None]
        for layer in self.messages:
            padded=torch.cat([torch.zeros_like(h[:,:1]),h],dim=1)
            neighbors=padded[batch,edges].sum(2)/(edges>0).sum(2).clamp_min(1).unsqueeze(-1)
            h=layer(torch.cat([h,neighbors],dim=-1)).relu()*mask
        mean=h.sum(1)/mask.sum(1).clamp_min(1)
        maximum=h.masked_fill(mask==0,-1e9).amax(1)
        maximum=torch.where(mask.sum(1)>0,maximum,torch.zeros_like(maximum))
        return self.combine(torch.cat([self.global_net(g),mean,maximum],dim=-1))
