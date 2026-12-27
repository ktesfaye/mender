K='../workspaces/kit/'
def folk(n): return f'{K}lc/folk_{n}.png'
head=f'''<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="{K}lead-C3.css"><link rel="stylesheet" href="team.css">
<style>@font-face{{font-family:Grun;src:url({K}fonts/grunell-400-normal.otf)}}@font-face{{font-family:Corm;font-style:italic;src:url({K}fonts/cormorant-garamond-500-italic.woff2)}}</style></head><body data-ready="1"><div id="stage"><div id="bg"></div>
<div id="head"><span class="a">TRAILS</span><span class="s"> / </span><span class="b">Home screen, brought alive</span><div class="m">trails/main · Claude Code · %s · 1 turn</div></div>
<img id="rack" src="{K}today-top.png" style="display:none">
<div class="mode">context 21%% used · <span style="color:#b79af0">◆ Fable 5.2</span> · high</div>
<div class="r" style="left:40px;right:40px;top:142px"></div><div class="v" style="left:398px"></div><div class="v" style="left:1062px"></div>
<div class="h" style="left:40px;top:162px">WHAT YOU ASKED</div><div class="post"></div>
<div class="note"><small>%s</small>Make the home screen feel alive. I'm heading out, surprise me.</div>
<div class="h" style="left:432px;top:162px">WHAT IT SAID</div>
<div class="h" style="left:1092px;top:162px">WHAT IT'S AFTER</div><div class="after" style="top:186px">A home screen that feels like being outside, not a list of hikes.</div>'''
P={'mira':'town-a','otto':'town-b','wren':'town-c'}
def fire(people):
    s='<div class="fire">'+f'<img src="{K}campfire.png" style="left:160px;top:76px;width:52px">'
    for (n,x,y,on) in people:
        s+=f'<img src="{folk(n+"-front-0")}" style="left:{x}px;top:{y}px;width:28px;{"" if on else "filter:grayscale(1) brightness(.5)"}">'
        if on: s+=f'<u style="left:{x+11}px;top:{y-12}px"></u>'
    return s+'</div>'
def row(y,n,w,m,on): return f'<div class="row" style="top:{y}px"><span class="q {"" if on else "o"}"></span><span class="n">{n}</span><span class="w">{w}</span><span class="m">{m}</span></div>'
def t(n,who,when,p): return f'<div class="t"><img src="{folk(n+"-front-0")}"><b>{who}</b><s>{when}</s><p>{p}</p></div>'
def cap(k,said): return f'<div class="cap">{said}<div class="cells">'+''.join(f'<i class="{"f" if i<k else ""}"></i>' for i in range(24))+'</div></div>'
def ln(x,a,b,me=0,off=0,c=''): return f'<div class="ln {"me" if me else ""}" style="left:{x}px"><img src="{K}{"lanternoff" if off else "lantern"}.png"><span style="{c}">{a}</span><br><em>{b}</em></div>'
def steps(L): return ''.join(f'<div class="st {c}" style="top:{y}px">{x}</div>' for y,c,x in L)
tail='<div id="line2"></div><div id="cur2"></div><div class="rail"></div>%s</div></body></html>'
a=head%('1h 12m','1H AGO · WORKING ON IT')
a+='<div class="tag" style="top:200px"><i></i>SO FAR · JUST NOW</div><div class="said" style="top:222px">The sky over the header now follows the real weather at your next hike. The live map has gone back twice, it stuttered when you scroll.</div>'
a+='<div class="r" style="left:432px;width:590px;top:352px"></div><div class="h" style="left:432px;top:370px">ROUND THE FIRE</div><div class="talk" style="top:402px">'
a+=t('town-b','trying it out','2m','Scrolled it like he would. The map jumps when a photo loads. Sending it back.')
a+=t('town-a','the map','1m',"That's the photo pushing it down. Holding its space open first.")
a+=t('town-c','looking around','1m','Found free trail sounds, birds and creeks by region. Could be an extra?')
a+=t('town-e','lead','just now','Yes, as an extra. Keep it off the real home screen.')+'</div>'
a+=f'<div class="live" style="top:756px"><img src="{K}campfire.png">FOUR AT WORK <span style="font-family:Courier Prime;font-size:12px;letter-spacing:0">1h 12m</span></div>'
a+='<div class="r" style="left:1092px;right:40px;top:254px"></div>'+steps([(270,'','Sky follows the weather'),(296,'','Next hike opens from its photo'),(322,'on','Live map, sent back twice'),(348,'no','Opening moment')])
a+='<div class="h" style="left:1092px;top:386px">4 AT THE FIRE</div>'+fire([('town-a',70,58,1),('town-b',252,48,1),('town-c',292,84,1),('town-d',112,92,0)])
a+=row(562,'the map','fixing the jump','Opus',1)+row(593,'trying','scrolling the app','Sonnet',1)+row(624,'looking','trail sounds','Haiku',1)+row(655,'the sky','home, 14m ago','Opus',0)
a+=cap(9,'What this has used of the cap you set')
a+=tail%(ln(40,'Home screen, brought alive','4 at work · 1h',1)+ln(300,'The map','building · 22m')+f'<div class="tie" style="left:51px;width:260px"></div>'+ln(500,'Offline maps','done · 3h ago',0,1,'color:#8c7a5c'))
open('01-team-working.html','w').write(a)
