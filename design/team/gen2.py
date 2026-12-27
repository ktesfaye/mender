src=open('gen.py').read().split("a=head%")
exec(src[0]); body="a=head%"+src[1]+("a=head%".join(['']+src[2:]) if len(src)>2 else '')
body=body.replace("ROUND THE FIRE","WHAT THEY’RE SAYING TO EACH OTHER").replace('4 AT THE FIRE','3 WORKING, 1 BACK').replace('FOUR AT WORK','THREE AT WORK').replace("4 at work · 1h","3 at work · 1h").replace('like he would','like you would').replace("Scrolled it like you would. The","I scrolled through it. The").replace('01-team','01b-team')
head=head.replace('<div id="bg"></div>','<div id="bg"></div><div style="position:absolute;left:0;top:480px;width:400px;height:350px;background:radial-gradient(ellipse 70%% 62%% at 30%% 48%%,rgba(18,15,9,.93) 45%%,transparent)"></div>')
exec(body)
a=head%('3h 40m','3H AGO · ANSWERED')
a+='<div class="tag" style="top:200px;color:#a8c469"><i style="background:#a8c469;box-shadow:0 0 0 2px #35451c"></i>DONE · 6M AGO</div><div class="said" style="top:222px">The home screen now opens on the sky at your next hike, with its photo and a live map under it. It has been scrolled, rotated and opened with no signal, and it held up.</div>'
a+='<div class="r" style="left:432px;width:590px;top:380px"></div><div class="h" style="left:432px;top:398px">EXTRAS IT TRIED, NOT IN YOUR APP</div>'
for i,(n,h,p) in enumerate([('town-c','Trail sounds','Birds and creeks from the region you are heading to, very quiet.'),('town-a','Sunset line','A thin line showing how much daylight is left if you left now.'),('town-d','Boots by the door','A pair of boots that get muddier the more you hike.')]):
    y=432+i*94
    a+=f'<div class="t" style="position:absolute;left:432px;top:{y}px;width:560px"><img src="{folk(n+"-front-0")}"><p style="font-size:21px;margin:0;color:#f4e3c0">{h}</p><div style="font-family:Josefin;font-size:14.5px;line-height:20px;color:#b7a27c;margin-top:2px">{p}</div><div class="g" style="font-family:Hand;font-size:17px;margin-top:3px">try it<span style="margin-left:24px">keep it</span><span style="margin-left:24px">not for me</span></div></div>'
a+='<div class="r" style="left:1092px;right:40px;top:254px"></div>'+steps([(270,'','Sky follows the weather'),(296,'','Next hike opens from its photo'),(322,'','Live map, passed on the third try'),(348,'','Opening moment')])
a+='<div class="h" style="left:1092px;top:386px">ALL BACK</div>'+fire([('town-a',70,58,0),('town-b',252,48,0),('town-c',292,84,0),('town-d',112,92,0)]).replace('.42','.14')
a+=row(562,'the map','home, 9m ago','Opus',0)+row(593,'trying','home, 6m ago','Sonnet',0)+row(624,'looking','home, 1h ago','Haiku',0)+row(655,'the sky','home, 2h ago','Opus',0)
a+=cap(15,'What this used of the cap you set')
a+=tail%(ln(40,'Home screen, brought alive','done · 6m ago',1)+ln(300,'The map','done · 9m ago',0,1)+'<div class="tie" style="left:51px;width:260px"></div>'+ln(500,'Offline maps','done · 6h ago',0,1,'color:#8c7a5c'))
open('02-team-back.html','w').write(a)
