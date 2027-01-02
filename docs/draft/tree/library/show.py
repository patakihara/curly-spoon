import json,sys
def show(n,d=0,slot=''):
    p=n['props']
    keep={k:x for k,x in p.items() if k not in('visuals','slots','on','symbolVisuals','partVisuals','placeholderVisuals','nodeKey','component','id','optionProps','resolve','look','activate','ixFor','measure','imageCss','rectOf','reorder','scroller','reduced','dim') and x not in('ƒ',None)}
    print(' '*d+slot,n['dc'],p['component'],'shown' if n['shown'] else 'HIDDEN',json.dumps(keep,ensure_ascii=False)[:260])
    for k,l in p.get('slots',{}).items():
        for i,c in enumerate(l):
            if k=='items' and i>1: continue
            show(c,d+2,k+':')
for s in sys.argv[1:]:
    a=json.load(open(f'dump-{s}.json')); print('##',s,json.dumps({k:v for k,v in a.items() if k not in('slots','symbolVisuals','partVisuals','on')}))
    for k,l in a['slots'].items():
        for c in l: show(c,1,k+':')
