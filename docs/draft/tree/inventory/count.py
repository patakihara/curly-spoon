import re,collections,json
t=open('../flutter/all.txt').read() if 0 else open('all.txt').read()
P=re.split(r'^===== (.+)$',t,flags=re.M)[1:]; F=dict(zip(P[::2],P[1::2]))
css=collections.defaultdict(set); tags=collections.Counter(); n=0; els=0
feat={'measures the DOM':r'offsetWidth|offsetHeight|getBoundingClientRect|ResizeObserver|clientWidth|scrollWidth','sets scroll position':r'scrollTo\(|scrollTop \+?=|scrollLeft [-+]?=|scroll(Left|Top) -=','own state':r'setState\(|forceUpdate','timers/frames':r'requestAnimationFrame|setTimeout','plays own motion':r'animate\.(change|loop|run)','fixed px z-index':r'z-index'}
R={}
for k,s in F.items():
    b,j=s.split('--js',1); R[k]={'els':len(re.findall(r'<(?!/|sc-)[\w-]+',b)),'ifs':b.count('<sc-if'),'fors':b.count('<sc-for'),'js':len(j.splitlines()),**{f:bool(re.search(r,j)) for f,r in feat.items()}}
    R[k]['branches']=b.count('.is.')
    els+=R[k]['els']
    for st in re.findall(r'style="([^"]*)"',b):
        for d in st.split(';'):
            if ':' in d: css[d.split(':')[0].strip()].add(k); n+=1
print('files',len(F),'elements',els,'declarations',n,'distinct css',len(css))
for p,v in sorted(css.items(),key=lambda x:-len(x[1])): print(p,len(v), '' if len(v)>3 else sorted(v))
for f in list(feat): print(f,[k for k in R if R[k][f]])
print('branches on what the child is',{k:v['branches'] for k,v in R.items() if v['branches']})
print('ifs',sum(v['ifs'] for v in R.values()),'fors',sum(v['fors'] for v in R.values()))
json.dump(R,open('inventory/counts.json','w'),indent=1)

# every CSS property used, by the basic piece that would take it
M={'box':'background background-color border-radius border-start-start-radius border-start-end-radius border-end-start-radius border-end-end-radius border border-top border-bottom box-shadow opacity overflow clip-path width height min-width min-height max-width max-height aspect-ratio padding padding-block padding-inline padding-top padding-bottom padding-inline-start padding-inline-end margin margin-top margin-inline margin-inline-start margin-inline-end transform transform-origin visibility',
'row/column/wrap':'display flex flex-direction flex-wrap align-items align-self justify-content gap order','stack':'position inset inset-inline inset-inline-start inset-inline-end top left right bottom z-index isolation',
'grid':'grid-template-columns grid-template-rows grid-auto-flow grid-auto-columns','scroll':'overflow-x overflow-y overscroll-behavior scroll-snap-type scroll-snap-align scroll-padding scrollbar-width',
'text':'color font font-family font-size font-weight font-stretch font-variant-numeric letter-spacing line-height text-align text-overflow text-transform text-wrap white-space overflow-wrap -webkit-line-clamp -webkit-box-orient','icon':'font-variation-settings font-feature-settings','press':'cursor outline outline-offset pointer-events touch-action','field':'--placeholder-ink color-scheme',
'web only':'box-sizing will-change','effects (blur, mask, grey veil)':'filter mask -webkit-mask mask-image -webkit-mask-image backdrop-filter'}
inv={p:k for k,v in M.items() for p in v.split()}
print('unplaced',[p for p in css if p not in inv]); print({k:sum(p in css for p in v.split()) for k,v in M.items()})
