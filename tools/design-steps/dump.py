import json,glob,os
def walk(o,path,out):
    if isinstance(o,dict):
        if '$value' in o or 'token' in o: out.append((path,o)); return
        for k,v in o.items(): walk(v,path+[k],out)
    else: out.append((path,o))
for f in sorted(glob.glob('design/components/*/*.json')+glob.glob('app/hires/*/*.json')):
    d=json.load(open(f))
    def find(o,p):
        if isinstance(o,dict):
            for k,v in o.items():
                if k in('visuals','motion','motions'): 
                    out=[];walk(v,p+[k],out)
                    for pa,val in out: print(f.replace('design/components/','C/').replace('app/hires/','H/'),'.'.join(pa),json.dumps(val))
                else: find(v,p+[k])
        elif isinstance(o,list):
            for i,v in enumerate(o): find(v,p+[str(i)])
    find(d,[])
