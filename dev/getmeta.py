import json, subprocess, time, os
from concurrent.futures import ThreadPoolExecutor
allq=json.load(open('data/all.json'))
todo=[q for q in allq if not q['isPaidOnly'] and q['categoryTitle'] in ('Algorithms','pandas','Database','Concurrency')]
done=set()
if os.path.exists('data/meta.jsonl'):
    for l in open('data/meta.jsonl'):
        done.add(json.loads(l)['slug'])
todo=[q for q in todo if q['titleSlug'] not in done]
Q='query q($titleSlug: String!){question(titleSlug:$titleSlug){questionFrontendId metaData exampleTestcaseList exampleTestcases content codeSnippets{langSlug code}}}'
def fetch(q):
    slug=q['titleSlug']
    for attempt in range(4):
        r=subprocess.run(['curl','-s','https://leetcode.com/graphql/','-H','Content-Type: application/json','-A','Mozilla/5.0 Chrome/130','-d',json.dumps({"query":Q,"variables":{"titleSlug":slug}})],capture_output=True,text=True).stdout
        try:
            d=json.loads(r)['data']['question']
            d['codeSnippets']=[s for s in (d['codeSnippets'] or []) if s['langSlug'] in ('python3','pythondata')]
            return {'slug':slug,'category':q['categoryTitle'],**d}
        except Exception:
            time.sleep(2+attempt*3)
    return {'slug':slug,'category':q['categoryTitle'],'failed':True}
with open('data/meta.jsonl','a') as f, ThreadPoolExecutor(6) as ex:
    for i,res in enumerate(ex.map(fetch,todo)):
        f.write(json.dumps(res)+'\n')
        if i%250==0: print(i, flush=True)
print('done', len(todo))
