import json
p='./design/tokens.json'; s=open(p).read()
def tok(v,ty,d,ind):
    pad=' '*ind
    body=[f'"$value": {json.dumps(v)}',f'"$type": "{ty}"']+([f'"$description": {json.dumps(d)}'] if d else [])
    return '{\n'+',\n'.join(pad+'  '+b for b in body)+'\n'+pad+'}'
def entries(vals,ty,ind):   # "name": {…} lines at indent ind
    return ',\n'.join(' '*ind+f'"{k}": '+tok(v,ty,d,ind) for k,v,d in vals)
def group(name,vals,ty,ind):
    return ' '*ind+f'"{name}": {{\n'+entries(vals,ty,ind+2)+'\n'+' '*ind+'}'
space=group('space',[('2xs',2,'hairline nudges'),('xs',4,None),('sm',6,None),('md',8,None),('lg',12,None),('xl',16,'the usual edge padding'),('2xl',20,None),('3xl',24,None),('4xl',32,None),('5xl',40,None),('6xl',48,None)],'dimension',2)
radius=group('radius',[('none',0,None),('xs',4,'small art and bars'),('sm',8,None),('md',12,None),('lg',16,None),('xl',24,None),('2xl',32,'the front layer and other large surfaces'),('full',999,'pills, circles and round line ends'),('logoBar',12,"the logo's bars")],'dimension',2)
def cut(s,start,end,new): a=s.index(start); b=s.index(end); return s[:a]+new+s[b:]
s=cut(s,'  "radius": {','  "state": {',space+',\n'+radius+',\n')
size=group('size',[('2xs',11,'the second line under a title'),('xs',13,None),('sm',14,None),('md',15,None),('lg',16,'body text'),('xl',18,None),('2xl',22,'page titles'),('3xl',28,None),('4xl',36,'the largest detail title')],'dimension',4)
weight=group('weight',[('regular',400,None),('medium',500,None),('semibold',600,None),('bold',700,None),('black',900,'big detail titles')],'number',4)
s=cut(s,'    "subtitle": {','\n  "icon": {',size+',\n'+weight+'\n  },')
def after(s,anchor,new):
    a=s.index(anchor); b=s.index('\n    }',a)+len('\n    }'); return s[:b]+',\n'+new+s[b:]
s=after(s,'"staggerShort": {',  '  ') if False else s
a=s.index('"staggerShort": {'); b=s.index('}',a)+1
s=s[:b]+',\n'+entries([('scrollThumbPause',700,'how long a resting scroll thumb stays before it fades')],'duration',6)+s[b:]
a=s.index('"sideBeside": {'); b=s.index('}',a)+1
s=s[:b]+',\n'+entries([('raised','0 3px 8px rgba(0,0,0,.25)','a button or notice above the page'),('card','0 2px 6px rgba(0,0,0,.12), 0 8px 24px rgba(0,0,0,.10)','a resting card or sheet edge, and a pressed button'),
 ('popup','0 0 0 1px rgba(255,255,255,.1), 0 4px 16px rgba(0,0,0,.4)','a popup menu or a dragged row'),('dialog','0 12px 32px rgba(0,0,0,.2)',None),('artwork','0 12px 32px rgba(0,0,0,.35)','large cover art'),
 ('sideStart','4px 0 24px rgba(0,0,0,.18)','a panel over the page from the start side'),('sideEnd','-8px 0 24px rgba(0,0,0,.12)','a panel over the page from the end side')],'shadow',4)+s[b:]
a=s.index('"snackbarAction": {'); b=s.index('}',a)+1
s=s[:b]+',\n'+entries([('onArt','rgba(255,255,255,.85)','marks drawn over artwork'),('currentFill','rgba(244,72,98,.18)','the play colour, faint: the row that is playing'),('mask','#000000','the solid part of a fade mask; only its opacity shows')],'color',4)+s[b:]
json.loads(s); open(p,'w').write(s)
