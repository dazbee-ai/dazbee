import json, hashlib, urllib.request, sys
API='http://localhost:8801/workspaces/dev-workspace/brands/dev-brand-coffee'
def call(method, url, body=None, ctype='application/json'):
    data = json.dumps(body).encode() if body is not None and ctype=='application/json' else body
    r = urllib.request.Request(url, data=data, method=method, headers={'content-type': ctype})
    with urllib.request.urlopen(r) as res: 
        t = res.read(); return json.loads(t) if t else None
def upload(path, name):
    b = open(path,'rb').read(); sha = hashlib.sha256(b).hexdigest()
    t = call('POST', API+'/assets/uploads', {'sha256':sha,'byteSize':len(b),'contentType':'image/webp','name':name})
    if t.get('upload'):
        u = t['upload']; print(json.dumps(u)[:300])
        req = urllib.request.Request(u['url'], data=b, method=u.get('method','PUT'), headers=u.get('headers',{'content-type':'image/webp'}))
        urllib.request.urlopen(req).read()
        a = call('POST', API+'/assets', {'sha256':sha,'name':name})
    else: a = t['asset']
    return a['id']
can = upload('/home/user/dazbee-ai/dazbee/mocks/img/4029.webp','Raspberry can')
print('asset', can)
INK='#1B1B1FFF'; CREAM='#FFF6E8FF'
def frame(fid, name, w, h, x, order):
    return {'pageId':'p1','name':name,'width':w,'height':h,'x':x,'y':0,'fills':[{'type':'solid','color':'#F6C83AFF'}],'order':order}
frames = {'sq':frame('sq','Square',1080,1080,0,'a0'),'st':frame('st','Story',1080,1920,1280,'a1'),'ls':frame('ls','Landscape',1920,1080,2560,'a2')}
nodes = {}
def add(fid, key, n):
    n['parentId']=fid; n['link']=key; nodes[f'{fid}-{key}']=n
for fid,(w,h) in {'sq':(1080,1080),'st':(1080,1920),'ls':(1920,1080)}.items():
    s = min(w,h)/1080
    add(fid,'photo',{'type':'graphic','index':'a0','name':'Can photo','role':'product','props':{'x':0,'y':0,'width':w,'height':h,'shape':{'kind':'rect'},'fills':[{'type':'image','assetId':can,'fit':'fill'}]}})
    hx = 72*s; hy = 80*s if fid!='st' else 180
    add(fid,'headline',{'type':'text','index':'a1','name':'Headline','role':'headline','props':{'x':hx,'y':hy,'width':(w-2*hx) if fid!='ls' else 900,'height':140*s,'text':'Pop the summer.','style':{'fontFamily':'Noto Sans','fontSize':104*s,'color':INK,'fontWeight':800}}})
    add(fid,'sub',{'type':'text','index':'a2','name':'Subhead','role':'subhead','props':{'x':hx,'y':hy+150*s,'width':(w-2*hx) if fid!='ls' else 900,'height':60*s,'text':'Raspberry sparkling. Zero sugar.','style':{'fontFamily':'Noto Sans','fontSize':44*s,'color':INK,'fontWeight':500}}})
    by = h-170*s
    add(fid,'cta',{'type':'graphic','index':'a3','name':'Shop button','role':'cta','props':{'x':hx,'y':by,'width':300*s,'height':96*s,'shape':{'kind':'rect','radius':48*s},'fills':[{'type':'solid','color':INK}]}})
    add(fid,'ctatext',{'type':'text','index':'a4','name':'Shop now','role':'cta','props':{'x':hx+52*s,'y':by+22*s,'width':220*s,'height':54*s,'text':'Shop now','style':{'fontFamily':'Noto Sans','fontSize':38*s,'color':CREAM,'fontWeight':700}}})
    add(fid,'badge',{'type':'graphic','index':'a5','name':'New badge','role':'badge','props':{'x':w-260*s,'y':h-300*s if fid!='ls' else 80*s,'width':180*s,'height':180*s,'shape':{'kind':'ellipse'},'fills':[{'type':'solid','color':'#E8364FFF'}]}})
    add(fid,'badgetext',{'type':'text','index':'a6','name':'NEW','role':'badge','props':{'x':w-260*s,'y':(h-300*s if fid!='ls' else 80*s)+60*s,'width':180*s,'height':60*s,'text':'NEW','style':{'fontFamily':'Noto Sans','fontSize':44*s,'color':CREAM,'fontWeight':800,'align':'center'}}})
content = {'meta':{'designId':'x','name':'x'},'pages':{'p1':{'name':'Page 1','order':'a0'}},'frames':frames,'nodes':nodes}
try:
    d = call('POST', API+'/designs', {'name':'Raspberry summer launch','content':content})
    print(json.dumps(d)[:300])
except urllib.error.HTTPError as e:
    print(e.code, e.read()[:2000])
