#!/bin/bash
export PATH=/home/user/node26/bin:$PATH
id claude >/dev/null 2>&1 && U=claude || U=pgrun
su $U -c "/usr/lib/postgresql/16/bin/pg_ctl -D /home/user/pg/data -o '-p 55432 -k /home/user/pg' -l /home/user/pg/pg.log start" >/dev/null 2>&1
up() { curl -s -o /dev/null --max-time 2 "$1"; }
up http://127.0.0.1:59000 || { nohup /home/user/motoenv/bin/moto_server -H 127.0.0.1 -p 59000 > /tmp/moto.log 2>&1 & sleep 3; }
/home/user/motoenv/bin/python -I - <<'PY'
import boto3
s=boto3.client('s3',endpoint_url='http://127.0.0.1:59000',aws_access_key_id='dazbee',aws_secret_access_key='dazbee-local-secret',region_name='us-east-1')
try: s.create_bucket(Bucket='dazbee-try-it-1')
except Exception: pass
s.put_object(Bucket='dazbee-try-it-1',Key='workspaces/dev-workspace/originals/bf0f01309294868f8325b596c8a01c19c06a56f41eab0b3595db540b2f9f52e3',Body=open('/home/user/dazbee-ai/dazbee/mocks/img/4029.webp','rb').read(),ContentType='image/webp')
PY
R=/home/user/dazbee-ai/dazbee; DB=postgres://dazbee:dazbee-local@127.0.0.1:55432/dazbee_try_it_1
up http://127.0.0.1:8801 || (cd $R/apps/api && nohup env DATABASE_URL=$DB API_PORT=8801 SYNC_TOKEN_SECRET=local-only-sync-token-secret-0000 DAZBEE_DEV_SESSION=on SESSION_SECRET=local-only-session-secret-0000000 WEB_URL=http://localhost:3101 STORAGE_ENDPOINT=http://127.0.0.1:59000 STORAGE_BUCKET=dazbee-try-it-1 STORAGE_ACCESS_KEY_ID=dazbee STORAGE_SECRET_ACCESS_KEY=dazbee-local-secret STORAGE_REGION=us-east-1 STORAGE_PUBLIC_ENDPOINT=http://127.0.0.1:59000 STORAGE_CREATE_BUCKET=on node src/main.ts > /home/user/run/api.log 2>&1 &)
up http://127.0.0.1:1301 || (cd $R/apps/sync && nohup env DATABASE_URL=$DB SYNC_PORT=1301 SYNC_TOKEN_SECRET=local-only-sync-token-secret-0000 node --max-old-space-size=768 src/main.ts > /home/user/run/sync.log 2>&1 &)
up http://127.0.0.1:3101 || (cd $R && nohup env API_URL=http://localhost:8801 SYNC_URL=ws://localhost:1301 pnpm --filter @dazbee/web dev --port 3101 > /home/user/run/web.log 2>&1 &)
sleep 15
curl -s -o /dev/null -w "%{http_code}\n" --max-time 200 http://localhost:3101/w/dev-workspace/brands/dev-brand-coffee/designs/va65mm13zr1q
