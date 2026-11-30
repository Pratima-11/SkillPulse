"""Additional isolated evaluation; run with pytest -s. No production DB writes."""
import random
from time import perf_counter
from statistics import median
from datetime import timedelta
import pytest
from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score, roc_auc_score, confusion_matrix
from test_skillpulse_extended import app, client, data, worker, application, headers, check, db, Config, Availability, JobApplication, Skill, contractor, job
from services.matching_service import rank_workers_for_job
from services.reliability_service import compute_rule_based_reliability
from ml.predict import predict_reliability
from types import SimpleNamespace

@pytest.mark.parametrize('size', [100, 500, 1000])
def test_matching_benchmark(data, size):
    rng = random.Random(42)
    j = data['j']; s = data['s']
    other = Skill(name='Benchmark other skill'); db.session.add(other); db.session.flush()
    candidates = []; eligible = set(); relevant = set()
    for i in range(size):
        kind = i % 5
        strong = i % 10 == 0
        _, w = worker(other if kind == 1 else s, f'benchmark{i}',
                      latitude=12.9716 + (0.5 if kind == 2 else (0 if strong else rng.uniform(.01,.03))),
                      expected_wage=400 if strong else 650, experience_years=3 if strong else 0)
        if kind == 3:
            Availability.query.filter_by(worker_id=w.id).one().is_available = False
        if kind == 4:
            application(data, 'SELECTED', w)
        if kind == 0:
            eligible.add(w.id)
            if strong: relevant.add(w.id)
        candidates.append(w)
    db.session.commit(); rng.shuffle(candidates)
    times=[]
    for _ in range(3):
        start=perf_counter(); ranked=rank_workers_for_job(j,candidates,Config.MATCHING_WEIGHTS_PATH); times.append((perf_counter()-start)*1000)
    ids=[r['worker'].id for r in ranked]
    baseline=[w.id for w in candidates if any(x.id==s.id for x in w.skills)]
    assert set(ids)==eligible and len(ids)==len(eligible)
    assert all(a['match_score']>=b['match_score'] for a,b in zip(ranked,ranked[1:]))
    k=10
    def precision(seq, truth): return len(set(seq)&truth)/max(1,len(seq))
    print(f'\nMATCHING n={size}: eligible={len(eligible)}, median_ms={median(times):.2f}, runs_ms={[round(t,2) for t in times]}')
    print(f'Eligibility precision: weighted={precision(ids,eligible):.3f}, skill-only={precision(baseline,eligible):.3f}; weighted recall={len(set(ids)&eligible)/len(eligible):.3f}')
    print(f'Top-{k} synthetic preference precision: weighted={precision(ids[:k],relevant):.3f}, skill-only={precision(baseline[:k],relevant):.3f}')
    assert set(ids[:k]) <= relevant


def test_reliability_synthetic_evaluation():
    # Independent seed; labels are simulated, not observed employment outcomes.
    rng=random.Random(8675309); y=[]; ml=[]; rules=[]
    for _ in range(500):
        accepted=rng.randint(5,60); completed=rng.randint(0,accepted); cancelled=rng.randint(0,accepted-completed)
        rating=rng.uniform(2.5,5); exp=rng.uniform(0,15)
        f=dict(jobs_accepted=accepted,jobs_completed=completed,jobs_cancelled=cancelled,average_rating=rating,experience_years=exp)
        latent=2.8*completed/accepted+.9*rating/5+.35*min(exp/10,1)-2.1*cancelled/(accepted+cancelled)+rng.gauss(0,.22)
        y.append(int(latent>=1)); ml.append(predict_reliability(f)); rules.append(compute_rule_based_reliability(SimpleNamespace(**f)))
    for name, scores in [('ML',ml),('Rule baseline',rules)]:
        assert all(0<=p<=1 for p in scores)
        pred=[int(p>=.5) for p in scores]
        print(f'\n{name} synthetic n=500: accuracy={accuracy_score(y,pred):.4f}, precision={precision_score(y,pred,zero_division=0):.4f}, recall={recall_score(y,pred,zero_division=0):.4f}, F1={f1_score(y,pred,zero_division=0):.4f}, AUC={roc_auc_score(y,scores):.4f}, confusion={confusion_matrix(y,pred).tolist()}')

@pytest.mark.parametrize('role', ['wu','cu','admin'])
def test_authenticated_identity(client,data,role):
    check(client.get('/api/auth/me',headers=headers(data[role])),200)

@pytest.mark.parametrize('url', ['/api/auth/me','/api/notifications'])
@pytest.mark.parametrize('token', [None,'invalid.token.value'])
def test_invalid_authentication(client,url,token):
    response=client.get(url,headers={'Authorization':'Bearer '+token} if token else {})
    assert response.status_code in (401,422)


def test_application_selection_flow(client,data):
    j=data['j']; cu=headers(data['cu']); wu=headers(data['wu'])
    check(client.post(f'/api/jobs/{j.id}/apply',headers=wu),201)
    a=JobApplication.query.one()
    check(client.post(f'/api/contractor/jobs/{j.id}/status',json={'status':'MATCHING'},headers=cu),200) if j.status=='POSTED' else None
    check(client.post(f'/api/contractor/applications/{a.id}/select',headers=cu),200)
    db.session.refresh(a); assert a.status=='SELECTED'
    # Remaining lifecycle transitions are covered in existing tests; do not force state here.
