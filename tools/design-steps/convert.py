import json,glob,re,os,sys
os.chdir('.')
SPACE={2:'2xs',4:'xs',6:'sm',8:'md',12:'lg',16:'xl',20:'2xl',24:'3xl',32:'4xl',40:'5xl',48:'6xl'}
SPACE_NEAR={3:4,10:8,13:12,14:16,18:16,28:24,38:40}
SIZE={11:'2xs',13:'xs',14:'sm',15:'md',16:'lg',18:'xl',22:'2xl',28:'3xl',36:'4xl'}
SIZE_NEAR={10:11,12:13,17:16,20:22,24:22,30:28,40:36}
WEIGHT={400:'regular',500:'medium',600:'semibold',700:'bold',900:'black'}
RAD={2:'full',4:'xs',6:'sm',8:'sm',10:'md',12:'md',16:'lg',24:'xl',32:'2xl',999:'full'}
SHADOW={'0 2px 6px rgba(0,0,0,.14)':'card','0 2px 6px rgba(0,0,0,.12), 0 8px 24px rgba(0,0,0,.10)':'card',
 '0 3px 8px rgba(0,0,0,.25)':'raised','0 1px 3px rgba(0,0,0,.25)':'card','0 4px 12px rgba(0,0,0,.2)':'raised',
 '0 12px 32px rgba(0,0,0,.2)':'dialog','0 12px 32px rgba(0,0,0,.35)':'artwork','0 8px 24px rgba(0,0,0,.18)':'artwork',
 '4px 0 24px rgba(0,0,0,.12)':'sideStart','4px 0 24px rgba(0,0,0,.18)':'sideStart',
 '-2px 0 8px rgba(0,0,0,.12)':'sideEnd','-8px 0 24px rgba(0,0,0,.12)':'sideEnd',
 '0 0 0 1px rgba(128,128,128,.2), 0 6px 18px rgba(0,0,0,.35)':'popup','0 0 0 1px rgba(255,255,255,.1), 0 4px 16px rgba(0,0,0,.4)':'popup',
 '0 -8px 24px rgba(0,0,0,.16)':'bottomSheet'}
# (owner, visual, value) → another step than the nearest, or a value of its own
SPECIAL={('alphaIndex','gap',1):'{space.2xs}',('alphaIndex','keyPad','1px 4px'):[0,'xs'],('dropdown','padX',14):'{space.lg}',
 ('listRow','notePadY',14):'{space.lg}',('dialog','titleSize',20):'{font.size.xl}',('toggleSwitch','thumbSize',18):16,
 ('contentBlock','artInk','rgba(255,255,255,.85)'):'{color.onArt}',('listRow','currentFill','rgba(244,72,98,.18)'):'{color.currentFill}',
 ('localSearch','fillClosed','rgba(0,0,0,0)'):'transparent',
 ('appBar','washMask','linear-gradient(#000,transparent)'):'linear-gradient({color.mask},transparent)',
 ('header','washMask','radial-gradient(75% 100% at 50% 0,#000 15%,transparent)'):'radial-gradient(75% 100% at 50% 0,{color.mask} 15%,transparent)'}
OWNSIZE=re.compile(r'(icon|logo|art|thumb|check|chevron|clear|trailing|figure|entry|dot|mark)Size$',re.I)
def category(n):
    if n.endswith('Ms'): return 'time'
    if re.search('shadow',n,re.I): return 'shadow'
    if n in ('focusRingOffset','closeOffset'): return None
    if re.search('gap|pad|margin|inset|gutter|offset',n,re.I) or n in ('handleTop','actionsTop','moreEnd','popupMinEdge','bottom'): return 'space'
    if re.search('radius|corner',n,re.I): return 'radius'
    if n.endswith('Size') and not OWNSIZE.search(n): return 'size'
    if n.endswith('Weight'): return 'weight'
def tok(t): return {'token':t}
class L(list): pass
count={'n':0}; log=[]
def step(table,near,v,prefix):
    w=near.get(v,v); return tok(prefix+table[w]),w
def convert(owner,name,v):
    """new value or None to keep"""
    k=(owner,name,v)
    if k in SPECIAL:
        s=SPECIAL[k]; 
        if isinstance(s,list): return [x if x==0 else tok('space.'+x) for x in s]
        if isinstance(s,str) and re.fullmatch(r'\{[\w.]+\}',s): return tok(s[1:-1])
        return s
    if v in ('radius.frontLayer',): return None
    c=category(name)
    if c=='shadow':
        if isinstance(v,str) and v!='none': return tok('shadow.'+SHADOW[v])
    elif c=='time':
        if v==150: return tok('motion.duration.short')
    elif c=='space':
        if isinstance(v,(int,float)) and not isinstance(v,bool) and v: t,w=step(SPACE,SPACE_NEAR,v,'space.'); return t
        if isinstance(v,str) and 'px' in v: return box(v,SPACE,SPACE_NEAR,'space.')
    elif c=='radius':
        if isinstance(v,int) and v: return tok('radius.'+RAD[v])
        if isinstance(v,str) and 'px' in v: return box(v,RAD,{},'radius.')
    elif c=='size':
        if isinstance(v,int) and v: return step(SIZE,SIZE_NEAR,v,'font.size.')[0]
    elif c=='weight':
        if isinstance(v,int): return tok('font.weight.'+WEIGHT[v])
    if c=='space' and name=='cardMargin' and v=='0': return 0
    return None
def box(s,table,near,prefix):
    out=[]
    for p in s.split():
        if p=='0': out.append(0); continue
        n=int(p[:-2]); w=near.get(n,n); out.append(tok(prefix+table[w]))
    return out

# a JSON reader that keeps where each value stands, so only the values change in the files
WS=re.compile(r'\s*')
def parse(s,i,path,spans):
    i=WS.match(s,i).end(); start=i
    if s[i]=='{':
        i=WS.match(s,i+1).end(); out={}
        while s[i]!='}':
            k,i=json.decoder.scanstring(s,i+1); i=WS.match(s,i).end(); assert s[i]==':'
            out[k],i=parse(s,i+1,path+(k,),spans); i=WS.match(s,i).end()
            if s[i]==',': i=WS.match(s,i+1).end()
        i+=1
    elif s[i]=='[':
        i=WS.match(s,i+1).end(); out=[]
        while s[i]!=']':
            x,i=parse(s,i,path+(len(out),),spans); out.append(x); i=WS.match(s,i).end()
            if s[i]==',': i=WS.match(s,i+1).end()
        i+=1
    else:
        out,i=json.JSONDecoder().raw_decode(s,i)
    spans[path]=(start,i); return out,i

def emit(v,text,start):
    ind=re.match(r'[ \t]*',text[text.rfind('\n',0,start)+1:]).group(0)
    line=text[text.rfind('\n',0,start)+1:start]
    inline='{' in line
    def one(x):
        if isinstance(x,dict): return '{ "token": %s }'%json.dumps(x['token'])
        if isinstance(x,list): return '['+', '.join(one(y) for y in x)+']'
        return json.dumps(x,ensure_ascii=False)
    if isinstance(v,dict) and not inline: return '{\n%s  "token": %s\n%s}'%(ind,json.dumps(v['token']),ind)
    return one(v)

def leaves(v,path):
    if isinstance(v,dict):
        if 'token' in v or 'role' in v: yield path,v; return
        if 'cases' in v:
            for k,x in v['cases'].items(): yield from leaves(x,path+('cases',k))
            return
        if 'if' in v:
            yield from leaves(v['then'],path+('then',)); yield from leaves(v['else'],path+('else',)); return
    yield path,v

def timings(v,path):
    if isinstance(v,dict):
        for k,x in v.items():
            if k in ('ms','delay','each') and isinstance(x,int) and x:
                yield path+(k,),{120:tok('motion.duration.short'),400:tok('motion.duration.long'),700:tok('motion.duration.scrollThumbPause')}[x],x
            else: yield from timings(x,path+(k,))
    elif isinstance(v,list):
        for i,x in enumerate(v): yield from timings(x,path+(i,))

files=sorted(glob.glob('design/components/*/*.json')+glob.glob('app/hires/*/*.json'))
for f in files:
    text=open(f).read(); spans={}; data,_=parse(text,0,(),spans); owner=os.path.basename(f)[:-5]; edits=[]
    def visuals(vis,base):
        for name,row in vis.items():
            for st,val in row.items():
                for p,x in leaves(val,base+(name,st)):
                    if isinstance(x,dict) and 'token' in x:
                        t={'radius.frontLayer':'radius.2xl','font.subtitle.size':'font.size.2xs'}.get(x['token'])
                        if t: edits.append((p+('token',),t,x['token']))
                        continue
                    if isinstance(x,(dict,list)) or x is None or isinstance(x,bool): continue
                    n=convert(owner,name,x)
                    if n is not None and n!=x: edits.append((p,n,x))
    visuals(data.get('visuals',{}),('visuals',))
    visuals(data.get('placeholder',{}).get('visuals',{}),('placeholder','visuals'))
    for p,n,old in timings(data.get('motion',{}),('motion',)): edits.append((p,n,old))
    for p,n,old in sorted(edits,key=lambda e:-spans[e[0]][0]):
        a,b=spans[p]; text=text[:a]+emit(n,text,a)+text[b:]
        log.append((f,'.'.join(map(str,p)),old,n))
    if edits: json.loads(text); open(f,'w').write(text)
json.dump(log,open(sys.argv[1],'w'))
hand=[x for x in log if not (isinstance(x[2],str) and x[2] in ('radius.frontLayer','font.subtitle.size'))]
print('files',len({x[0] for x in log}),'edits',len(log),'hand-written values replaced',len(hand),'renamed token uses',len(log)-len(hand))
