import json, subprocess, time
out=[]; skip=0
while True:
    body=json.dumps({"query":"query q($skip:Int,$limit:Int){questionList(categorySlug:\"\", limit:$limit, skip:$skip, filters:{}){ totalNum data { titleSlug isPaidOnly categoryTitle }}}","variables":{"skip":skip,"limit":100}})
    r=subprocess.run(['curl','-s','https://leetcode.com/graphql/','-H','Content-Type: application/json','-A','Mozilla/5.0 Chrome/130','-d',body],capture_output=True,text=True).stdout
    d=json.loads(r)['data']['questionList']
    out+=d['data']; skip+=100
    if skip>=d['totalNum'] or not d['data']: break
    time.sleep(0.3)
json.dump(out,open('data/all.json','w'))
import collections
print(len(out), collections.Counter(x['categoryTitle'] for x in out), sum(x['isPaidOnly'] for x in out))
