"""Security regression tests using the existing isolated SQLite fixtures."""
from datetime import timedelta
from io import BytesIO
import pytest
from flask_jwt_extended import create_access_token
from test_skillpulse_extended import (
    app, client, data, headers, contractor, application, registration, PNG,
)
from app.extensions import db
from models import User, JobApplication, WorkerPhoto, Notification


@pytest.mark.parametrize('method,path', [
    ('GET','/api/admin/stats'), ('GET','/api/admin/workers'),
    ('GET','/api/admin/contractors'), ('GET','/api/admin/jobs'),
    ('GET','/api/worker/profile'), ('PUT','/api/worker/profile'),
    ('GET','/api/worker/availability'), ('GET','/api/worker/jobs/recommended'),
    ('GET','/api/worker/applications'), ('GET','/api/worker/dashboard-stats'),
    ('GET','/api/contractor/profile'), ('PUT','/api/contractor/profile'),
    ('GET','/api/contractor/jobs'), ('POST','/api/contractor/jobs'),
    ('GET','/api/contractor/dashboard-stats'), ('POST','/api/contractor/wage-advisor'),
    ('GET','/api/matching/job/1'), ('POST','/api/notifications/read-all'),
    ('GET','/api/worker-photos/1'), ('POST','/api/worker/photo'),
])
def test_missing_token(client, method, path):
    assert client.open(path, method=method).status_code == 401


@pytest.mark.parametrize('actor,method,path', [
    ('wu','GET','/api/admin/stats'), ('wu','GET','/api/admin/workers'),
    ('wu','GET','/api/admin/contractors'), ('wu','GET','/api/admin/jobs'),
    ('wu','GET','/api/contractor/profile'), ('wu','PUT','/api/contractor/profile'),
    ('wu','GET','/api/contractor/jobs'), ('wu','POST','/api/contractor/wage-advisor'),
    ('cu','GET','/api/admin/stats'), ('cu','GET','/api/admin/workers'),
    ('cu','GET','/api/worker/profile'), ('cu','PUT','/api/worker/profile'),
    ('cu','GET','/api/worker/availability'), ('cu','GET','/api/worker/applications'),
    ('admin','GET','/api/worker/profile'), ('admin','GET','/api/contractor/profile'),
])
def test_wrong_role(client,data,actor,method,path):
    assert client.open(path,method=method,headers=headers(data[actor])).status_code == 403


@pytest.mark.parametrize('kind',['expired','tampered','malformed'])
def test_invalid_token(client,data,kind):
    token=create_access_token(identity=str(data['wu'].id),additional_claims={'role':'worker'},expires_delta=timedelta(seconds=-60) if kind=='expired' else timedelta(minutes=5))
    if kind=='tampered':
        a,b,c=token.split('.'); token='.'.join((a,b,('A' if c[0]!='A' else 'B')+c[1:]))
    if kind=='malformed': token='not-a-jwt'
    assert client.get('/api/worker/profile',headers={'Authorization':'Bearer '+token}).status_code in (401,422)


def test_admin_registration_denied(client):
    assert client.post('/api/auth/register',json=registration(role='admin')).status_code==400
    assert User.query.count()==0


@pytest.mark.parametrize('field,value',[('email',"' OR '1'='1"),('password',"' OR '1'='1")])
def test_login_injection_rejected(client,field,value):
    assert client.post('/api/auth/register',json=registration()).status_code==201
    payload={'email':'new@example.test','password':'incorrect'}; payload[field]=value
    r=client.post('/api/auth/login',json=payload)
    assert r.status_code==401
    assert 'access_token' not in r.get_json()


@pytest.mark.parametrize('action',['applications','recommended-workers','status'])
def test_other_contractor_job_denied(client,data,action):
    other,_=contractor('other_security'); db.session.commit()
    j=data['j']; before=j.status
    r=client.open(f'/api/contractor/jobs/{j.id}/{action}',method='POST' if action=='status' else 'GET',json={'status':'MATCHING'} if action=='status' else None,headers=headers(other))
    assert r.status_code in (403,404)
    db.session.refresh(j); assert j.status==before


@pytest.mark.parametrize('action',['select','reject','rate'])
def test_other_contractor_application_denied(client,data,action):
    a=application(data,'COMPLETED' if action=='rate' else 'PENDING'); before=a.status
    other,_=contractor('other_security'); db.session.commit()
    r=client.post(f'/api/contractor/applications/{a.id}/{action}',json={'rating_value':4},headers=headers(other))
    assert r.status_code in (403,404)
    db.session.refresh(a); assert a.status==before


def test_read_all_notification_isolation(client,data):
    own=Notification(user_id=data['wu'].id,message='Own',notif_type='SELECTED')
    other=Notification(user_id=data['cu'].id,message='Other',notif_type='SELECTED')
    db.session.add_all([own,other]); db.session.commit()
    assert client.post('/api/notifications/read-all',headers=headers(data['wu'])).status_code==200
    db.session.refresh(own); db.session.refresh(other)
    assert own.is_read and not other.is_read


@pytest.mark.parametrize('name,content',[('photo.jpg',PNG),('photo.png',b''),('photo.svg',b'<svg/>')])
def test_invalid_photo(client,data,name,content):
    r=client.post('/api/worker/photo',data={'photo':(BytesIO(content),name)},headers=headers(data['wu']))
    assert r.status_code==400
    assert WorkerPhoto.query.count()==0


def test_photo_filename_isolation(client,data,app):
    from pathlib import Path
    r=client.post('/api/worker/photo',data={'photo':(BytesIO(PNG),'../../outside.png')},headers=headers(data['wu']))
    assert r.status_code==200
    name=WorkerPhoto.query.one().file_name
    assert Path(name).name==name and name!='outside.png'
    assert (Path(app.root_path)/'uploads'/'worker_photos'/name).read_bytes()==PNG


@pytest.mark.parametrize('path',['/api/auth/me','/api/worker/profile','/api/notifications'])
def test_deactivated_account_existing_token(client,data,path):
    h=headers(data['wu'])
    assert client.post(f"/api/admin/users/{data['wu'].id}/deactivate",headers=headers(data['admin'])).status_code==200
    assert client.get(path,headers=h).status_code in (401,403), 'Previously issued token still grants access after deactivation'
