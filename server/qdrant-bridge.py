"""One JSON request per process. Local Qdrant owns its files only while holding our
cross-process lock; live workers and indexing cannot open the local store concurrently.
Use GAIA_QDRANT_URL to use the same client API against a server instead.
"""
import json
import os
import sys
import signal
from pathlib import Path

def run(req):
    from qdrant_client import QdrantClient, models
    location = Path(req['path'])
    url = os.environ.get('GAIA_QDRANT_URL')
    lock = None
    if not url:
        import fcntl
        location.parent.mkdir(parents=True, exist_ok=True)
        lock = open(str(location) + '.gaia-lock', 'a')
        fcntl.flock(lock, fcntl.LOCK_EX)
    client = QdrantClient(url=url, api_key=os.environ.get('GAIA_QDRANT_API_KEY'), timeout=10) if url else QdrantClient(path=str(location))
    try:
        collection = req['collection']
        if req['op'] == 'index':
            if not client.collection_exists(collection):
                client.create_collection(collection, vectors_config=models.VectorParams(size=req['size'], distance=models.Distance.COSINE))
            info = client.get_collection(collection).config.params.vectors
            if info.size != req['size'] or info.distance != models.Distance.COSINE:
                raise ValueError('Incompatible Qdrant vector contract')
            batch = []
            with open(req['pointsFile']) as data:
                for line in data:
                    point = json.loads(line)
                    if point['payload']['split'] != 'train':
                        continue
                    batch.append(models.PointStruct(**point))
                    if len(batch) == 64:
                        client.upsert(collection, points=batch, wait=True)
                        batch = []
            if batch:
                client.upsert(collection, points=batch, wait=True)
            return {'count': client.count(collection, exact=True).count}
        conditions = [models.FieldCondition(key=k, match=models.MatchValue(value=v)) for k, v in req['must'].items()]
        result = client.query_points(collection, query=req['vector'], limit=req['limit'], score_threshold=req['scoreThreshold'], with_payload=True, with_vectors=True,
            query_filter=models.Filter(must=conditions, must_not=[models.FieldCondition(key='setupGroup', match=models.MatchValue(value=req['excludeSetupGroup']))]))
        return [{'id': str(p.id), 'score': p.score, 'vector': p.vector, 'payload': p.payload} for p in result.points]
    finally:
        client.close()
        if lock:
            lock.close()

try:
    request = json.load(sys.stdin)
    def expired(_signum, _frame):
        raise TimeoutError('Qdrant operation deadline exceeded')
    signal.signal(signal.SIGALRM, expired)
    signal.alarm(request.get('timeoutSeconds', 8))
    print(json.dumps({'ok': True, 'result': run(request)}))
except Exception as error:
    print(json.dumps({'ok': False, 'error': str(error)}))
    sys.exit(1)
