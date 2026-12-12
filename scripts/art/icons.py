import sys,os,subprocess
root,W=sys.argv[1],sys.argv[2]
INK="#4A4F5C"
def pat(pid,w,ang,col,base,sw):
    b='<rect width="%g" height="40" fill="%s"/>'%(w,base) if base else ''
    return '<pattern id="%s" width="%g" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(%g)">%s<path d="M%g 0v40" stroke="%s" stroke-width="%g" opacity=".85"/><path d="M%g 4v22" stroke="%s" stroke-width="%g" opacity=".6"/></pattern>'%(pid,w,ang,b,w*.3,col,sw,w*.8,col,sw*.55)
DEFS=pat("s",17,-45,"#8FAEC4","#E9F0F3",3.6)+pat("h",13,-50,"#3F7358","#D5E4D6",4.6)+pat("w",14,-60,"#9A6A45","#EFDCBE",4.8)+pat("g",12,-45,INK,None,3)
ART=('<ellipse cx="256" cy="452" rx="150" ry="16" fill="url(#g)" opacity=".55"/>'
 '<g stroke="%s" stroke-linecap="round" stroke-linejoin="round" fill="none">'
 '<circle cx="256" cy="218" r="158" fill="url(#s)" stroke="none"/>'
 '<path d="M110 262q70-46 146-18t146-22q-4 142-146 154T110 262z" fill="#FBF8F0" stroke-width="7"/>'
 '<path d="M250 318v-22h18v22" fill="url(#w)" stroke-width="7"/>'
 '<path d="M256 108l58 88h-30l52 100H176l52-100h-30z" fill="url(#h)" stroke-width="9"/>'
 '<path d="M256 108l32 49q-32 20-64 0z" fill="#FBF8F0" stroke-width="7"/>'
 '<path d="M142 190q16-66 82-92" stroke="#fff" stroke-width="15"/><path d="M160 204q14-48 60-70" stroke="#fff" stroke-width="8" opacity=".8"/>'
 '<ellipse cx="256" cy="218" rx="158" ry="155" transform="rotate(-12 256 218)" stroke-width="15"/>'
 '<ellipse cx="258" cy="216" rx="154" ry="159" transform="rotate(24 256 218)" stroke-width="7" opacity=".55"/>'
 '<path d="M176 372h160v26H176z" fill="url(#w)" stroke-width="10"/>'
 '<path d="M132 398l250-5 3 52-256 4z" fill="url(#w)" stroke-width="13"/>'
 '<path d="M124 402l266-2M386 388l2 64M392 446l-268 0M136 454l-2-62" stroke-width="6" opacity=".5"/>'
 '</g>')%INK
def svg(scale,rx=0,size=512,dy=-8):
    t=256-256*scale
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="%d" height="%d"><defs>%s</defs><rect width="512" height="512" rx="%d" fill="#F6F1E6"/><g transform="translate(%g %g) scale(%g)">%s</g></svg>\n'%(size,size,DEFS,rx,t,t+dy*scale,scale,ART))
open(root+"/icons/favicon.svg","w").write(svg(.98,96).replace(' width="512" height="512"><defs>','><defs>'))
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
def shot(name,scale,px):
    h=W+"/icon-%s.html"%name
    open(h,"w").write('<body style="margin:0;background:#F6F1E6">'+svg(scale,0,1024).replace('<svg ','<svg style="display:block" '))
    raw=W+"/icon-%s-raw.png"%name
    subprocess.run([chrome,"--headless=new","--disable-gpu","--hide-scrollbars","--user-data-dir="+W+"/chrome-prof","--window-size=1024,1024","--screenshot="+raw,"file://"+h],stderr=subprocess.DEVNULL,check=True)
    from PIL import Image
    im=Image.open(raw).convert("RGB"); assert im.size==(1024,1024),im.size
    for fn,p in px: im.resize((p,p),Image.LANCZOS).save(root+"/icons/"+fn,optimize=True); print(fn,p,os.path.getsize(root+"/icons/"+fn))
shot("any",.94,[("icon-512.png",512),("icon-192.png",192),("apple-touch-icon.png",180)])
shot("mask",.70,[("icon-maskable-512.png",512)])
from PIL import Image
sheet=Image.new("RGB",(512*2+192+180+48+50,512),"#888")
x=0
for fn in ["icon-512.png","icon-maskable-512.png","icon-192.png","apple-touch-icon.png"]:
    im=Image.open(root+"/icons/"+fn); sheet.paste(im,(x,0)); x+=im.size[0]+10
sheet.paste(Image.open(root+"/icons/icon-512.png").resize((48,48),Image.LANCZOS),(x,0))
sheet.paste(Image.open(root+"/icons/icon-512.png").resize((32,32),Image.LANCZOS),(x,60))
sheet.save(W+"/icons-sheet.png")
