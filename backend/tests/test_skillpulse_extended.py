"""63 additional SkillPulse tests. Keep existing test files unchanged."""
from datetime import date, timedelta
from io import BytesIO
import base64
import pytest
from flask_jwt_extended import create_access_token
from app import create_app
from app.config import Config
from app.extensions import db
from models import User, WorkerProfile, ContractorProfile, Skill, Job, JobApplication, Availability, Notification, Rating, WorkerPhoto
from services.matching_service import rank_workers_for_job
from services.wage_advisor_service import get_wage_recommendation

class TestConfig:
    TESTING = True
    SECRET_KEY = 'isolated-test-secret'
    JWT_SECRET_KEY = 'isolated-test-jwt-secret-at-least-32-bytes'
    SQLALCHEMY_DATABASE_URI = 'sqlite://'
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {}

@pytest.fixture
def app(tmp_path):
    app = create_app(TestConfig)
    app.root_path = str(tmp_path)  # isolate uploaded photos too
    with app.app_context():
        assert db.engine.url.get_backend_name() == 'sqlite'
        assert db.engine.url.database in (None, '', ':memory:')
        db.create_all()
        try:
            yield app
        finally:
            db.session.remove()
            db.drop_all()

@pytest.fixture
def client(app):
    return app.test_client()

def check(response, status):
    assert response.status_code == status, response.get_json(silent=True)
    return response.get_json(silent=True)

def headers(user):
    return {'Authorization': 'Bearer ' + create_access_token(identity=str(user.id), additional_claims={'role': user.role})}

def user(role, name):
    u = User(email=f'{name}@example.test', role=role, password_hash='unused-test-hash')
    db.session.add(u); db.session.flush()
    return u

def worker(skill, name='worker', **changes):
    u = user('worker', name)
    values = dict(user_id=u.id, full_name=name, phone='9000000000', verification_status='verified', latitude=12.9716, longitude=77.5946, expected_wage=400, experience_years=2, area_text='Test Area')
    values.update(changes)
    w = WorkerProfile(**values); w.skills.append(skill)
    db.session.add(w); db.session.flush()
    db.session.add(Availability(worker_id=w.id, available_date=date.today()+timedelta(days=1), is_available=True))
    db.session.flush()
    return u, w

def contractor(name='contractor'):
    u = user('contractor', name)
    c = ContractorProfile(user_id=u.id, company_name=name, contact_person=name, phone='9000000001')
    db.session.add(c); db.session.flush()
    return u, c

def job(c, skill, **changes):
    values = dict(contractor_id=c.id, skill_id=skill.id, job_date=date.today()+timedelta(days=1), latitude=12.9716, longitude=77.5946, wage=500, min_experience=1, workers_required=1, status='POSTED', area_text='Test Area')
    values.update(changes)
    j = Job(**values); db.session.add(j); db.session.flush(); return j

@pytest.fixture
def data(app):
    s = Skill(name='Painter'); db.session.add(s); db.session.flush()
    cu,c = contractor(); wu,w = worker(s); j = job(c,s)
    admin = user('admin','admin'); db.session.commit()
    return dict(s=s,cu=cu,c=c,wu=wu,w=w,j=j,admin=admin)

def application(data, status='PENDING', w=None):
    a = JobApplication(job_id=data['j'].id, worker_id=(w or data['w']).id, status=status, match_score=80, score_breakdown={})
    db.session.add(a); db.session.commit(); return a

def registration(**changes):
    p = dict(email='new@example.test', password='Passw0rd123', role='worker', full_name='New Worker', phone='9000000000')
    p.update(changes); return p

class TestAuth:
    def test_worker_registration(self, client):
        check(client.post('/api/auth/register',json=registration()),201)
        assert WorkerProfile.query.count()==1
        assert User.query.one().password_hash != 'Passw0rd123'
    def test_contractor_registration(self, client):
        check(client.post('/api/auth/register',json=registration(role='contractor',company_name='Test',contact_person='Owner')),201)
        assert ContractorProfile.query.count()==1
    @pytest.mark.parametrize('changes',[{'email':'invalid'}, {'password':'abc'}],ids=['invalid_email','weak_password'])
    def test_invalid_registration(self,client,changes):
        check(client.post('/api/auth/register',json=registration(**changes)),400)
        assert User.query.count()==0
    def test_duplicate_email(self,client):
        check(client.post('/api/auth/register',json=registration()),201)
        check(client.post('/api/auth/register',json=registration()),400)
        assert User.query.count()==1
    @pytest.mark.parametrize('mode,status',[('valid',200),('wrong_password',401),('inactive',401)])
    def test_login(self,client,mode,status):
        check(client.post('/api/auth/register',json=registration()),201)
        if mode=='inactive':
            User.query.one().is_active=False; db.session.commit()
        result=check(client.post('/api/auth/login',json={'email':'new@example.test','password':'wrong' if mode=='wrong_password' else 'Passw0rd123'}),status)
        if status==200:
            assert result['access_token']
            check(client.get('/api/auth/me',headers={'Authorization':'Bearer '+result['access_token']}),200)
        else: assert 'access_token' not in result

class TestJobPosting:
    @pytest.mark.parametrize('mode,status',[('valid',201),('missing_skill',400),('past_date',400),('negative_wage',400),('invalid_latitude',400),('worker_role',403)])
    def test_post_job(self,client,data,mode,status):
        p=dict(skill_name='Painter',job_date=str(date.today()+timedelta(days=1)),latitude=12.97,longitude=77.59,wage=500)
        if mode=='missing_skill': p.pop('skill_name')
        if mode=='past_date': p['job_date']=str(date.today()-timedelta(days=1))
        if mode=='negative_wage': p['wage']=-1
        if mode=='invalid_latitude': p['latitude']=91
        before=Job.query.count()
        check(client.post('/api/contractor/jobs',json=p,headers=headers(data['wu' if mode=='worker_role' else 'cu'])),status)
        assert Job.query.count()==before+(status==201)

class TestJobApplication:
    @pytest.mark.parametrize('mode,status',[('valid',201),('duplicate',400),('closed',400),('unavailable',400),('unauthenticated',401)])
    def test_apply(self,client,data,mode,status):
        if mode=='duplicate': application(data)
        if mode=='closed': data['j'].status='COMPLETED'
        if mode=='unavailable': Availability.query.one().is_available=False
        db.session.commit(); before=JobApplication.query.count()
        check(client.post(f"/api/jobs/{data['j'].id}/apply",headers={} if mode=='unauthenticated' else headers(data['wu'])),status)
        assert JobApplication.query.count()==before+(status==201)
        if status==201: assert JobApplication.query.one().status=='PENDING'

class TestMatching:
    @pytest.mark.parametrize('mode',['eligible','wrong_skill','missing_availability','far_away','missing_coordinates','double_booking','ranking','score_breakdown'])
    def test_matching(self,data,mode):
        w=data['w']; j=data['j']; candidates=[w]
        if mode=='wrong_skill': w.skills.clear()
        if mode=='missing_availability': db.session.delete(Availability.query.one())
        if mode=='far_away': w.latitude=15
        if mode=='missing_coordinates': w.latitude=None
        if mode=='double_booking': application(data,'SELECTED')
        if mode=='ranking':
            _,other=worker(data['s'],'farther',latitude=13.02); candidates=[other,w]
        db.session.commit()
        result=rank_workers_for_job(j,candidates,Config.MATCHING_WEIGHTS_PATH)
        if mode in ('wrong_skill','missing_availability','far_away','missing_coordinates','double_booking'): assert result==[]
        else:
            assert result[0]['worker'].id==w.id
            assert 0<=result[0]['match_score']<=100
            if mode=='ranking': assert len(result)==2 and result[0]['match_score']>result[1]['match_score']
            if mode=='score_breakdown':
                b=result[0]['breakdown']; assert b['distance_km']==0
                assert result[0]['match_score']==pytest.approx(100*(.3*b['location_score']+.2*b['experience_score']+.2*b['wage_score']+.3*b['reliability_score']),abs=.1)

class TestSelection:
    @pytest.mark.parametrize('mode,status',[('select',200),('reject',200),('duplicate',400),('capacity',400),('wrong_owner',404)])
    def test_selection(self,client,data,mode,status):
        a=application(data,'SELECTED' if mode=='duplicate' else 'PENDING')
        u=data['cu']; data['j'].status='MATCHING'
        if mode=='capacity':
            _,w=worker(data['s'],'second'); application(data,'SELECTED',w)
        if mode=='wrong_owner': u,_=contractor('other')
        db.session.commit(); action='reject' if mode=='reject' else 'select'
        check(client.post(f'/api/contractor/applications/{a.id}/{action}',headers=headers(u)),status)
        db.session.refresh(a)
        assert a.status==('REJECTED' if mode=='reject' else 'SELECTED' if mode in ('select','duplicate') else 'PENDING')

class TestLifecycle:
    @pytest.mark.parametrize('initial,target,status',[('POSTED','MATCHING',200),('POSTED','COMPLETED',400),('IN_PROGRESS','COMPLETED',200),('MATCHING','CANCELLED',200),('COMPLETED','MATCHING',400)])
    def test_transition(self,client,data,initial,target,status):
        j=data['j']; j.status=initial
        a=application(data,'SELECTED') if initial=='IN_PROGRESS' else None
        db.session.commit()
        check(client.post(f'/api/contractor/jobs/{j.id}/status',json={'status':target},headers=headers(data['cu'])),status)
        db.session.refresh(j); assert j.status==(target if status==200 else initial)
        if a: assert a.status=='COMPLETED'

class TestWageAdvisor:
    @pytest.mark.parametrize('mode',['missing_skill','unknown_skill','invalid_experience','invalid_wage','historical_range','other_area','worker_fallback','classification'])
    def test_wage(self,data,mode):
        p=dict(skill_name='Painter',area_text='Test Area',offered_wage=500)
        if mode=='missing_skill': p['skill_name']=''
        if mode=='unknown_skill': p['skill_name']='Unknown'
        if mode=='invalid_experience': p['experience_years']=81
        if mode=='invalid_wage': p['offered_wage']=-1
        if mode in ('historical_range','classification','other_area'):
            for wage in (600,700): job(data['c'],data['s'],wage=wage)
            if mode=='other_area': p['area_text']='Different Area'
            if mode=='classification': p['offered_wage']=100
        if mode=='worker_fallback':
            worker(data['s'],'second',expected_wage=500); worker(data['s'],'third',expected_wage=600)
        db.session.commit(); r=get_wage_recommendation(**p)
        if mode in ('missing_skill','unknown_skill','invalid_experience','invalid_wage'): assert not r['success'] and r['error']
        else:
            assert r['success']
            if mode in ('historical_range','classification'):
                assert r['basis']=='historical_job_offers' and r['recommended_range']=={'minimum':500,'median':600,'maximum':700}
                if mode=='classification': assert r['offered_wage_classification']=='below_range'
            if mode=='other_area': assert r['basis']=='insufficient_data' and r['recommended_range'] is None
            if mode=='worker_fallback': assert r['basis']=='worker_expectations' and r['recommended_range']['median']==500

PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=')
class TestPhotos:
    @pytest.mark.parametrize('mode,status',[('valid',200),('unsupported',400),('fake_image',400),('oversized',400),('missing',400),('wrong_role',403)])
    def test_upload(self,client,data,mode,status):
        content,name=PNG,'photo.png'
        if mode=='unsupported': name='photo.txt'
        if mode=='fake_image': content=b'not an image'
        if mode=='oversized': content=PNG+b'x'*(2*1024*1024)
        payload={} if mode=='missing' else {'photo':(BytesIO(content),name)}
        check(client.post('/api/worker/photo',data=payload,content_type='multipart/form-data',headers=headers(data['cu' if mode=='wrong_role' else 'wu'])),status)
        assert WorkerPhoto.query.count()==(status==200)
        if status==200:
            r=client.get(f"/api/worker-photos/{data['w'].id}",headers=headers(data['wu']))
            assert r.status_code==200 and r.data==PNG
            r.close()

class TestRatings:
    @pytest.mark.parametrize('mode,status',[('valid',201),('out_of_range',400),('not_completed',400),('duplicate',400)])
    def test_rating(self,client,data,mode,status):
        a=application(data,'PENDING' if mode=='not_completed' else 'COMPLETED')
        url=f'/api/contractor/applications/{a.id}/rate'; h=headers(data['cu'])
        if mode=='duplicate': check(client.post(url,json={'rating_value':4},headers=h),201)
        before=Rating.query.count()
        check(client.post(url,json={'rating_value':6 if mode=='out_of_range' else 4},headers=h),status)
        assert Rating.query.count()==before+(status==201)
        if status==201: assert data['w'].average_rating==4

class TestAdmin:
    @pytest.mark.parametrize('mode,status',[('verify',200),('invalid_verification',400),('deactivate',200),('activate',200),('wrong_role',403)])
    def test_admin(self,client,data,mode,status):
        w=data['w']; u=data['wu']; h=headers(data['admin'])
        if mode in ('deactivate','activate'):
            u.is_active=(mode=='deactivate'); db.session.commit()
            check(client.post(f'/api/admin/users/{u.id}/{mode}',headers=h),status)
            assert u.is_active==(mode=='activate')
        else:
            w.verification_status='pending'; db.session.commit()
            check(client.post(f'/api/admin/workers/{w.id}/verify',json={'verification_status':'invalid' if mode=='invalid_verification' else 'verified'},headers=headers(u) if mode=='wrong_role' else h),status)
            assert w.verification_status==('verified' if status==200 else 'pending')

class TestNotifications:
    @pytest.mark.parametrize('mode',['list_own','mark_read','other_users_notification'])
    def test_notifications(self,client,data,mode):
        own=Notification(user_id=data['wu'].id,message='Own',notif_type='SELECTED')
        other=Notification(user_id=data['cu'].id,message='Other',notif_type='SELECTED')
        db.session.add_all([own,other]); db.session.commit(); h=headers(data['wu'])
        if mode=='list_own':
            r=check(client.get('/api/notifications',headers=h),200)
            assert [n['id'] for n in r['notifications']]==[own.id]
        else:
            target=own if mode=='mark_read' else other
            check(client.post(f'/api/notifications/{target.id}/read',headers=h),200 if mode=='mark_read' else 404)
            assert target.is_read==(mode=='mark_read')
