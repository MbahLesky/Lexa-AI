import json, subprocess, os
from PIL import Image
src='/home/claude/lespa-portfolio/public'
out=json.loads(subprocess.check_output(['node','-e','''import("/home/claude/lespa-portfolio/src/content/caseStudies.js").then(m=>console.log(JSON.stringify(m.caseStudies.map(c=>({slug:c.slug,title:c.title||c.name,images:c.images})))))'''],stderr=subprocess.DEVNULL))
skip={'monilog','moniilog','yisi'}
cat=[]
for c in out:
    if c['slug'] in skip: continue
    for im in c['images']:
        p=src+im['src']; base=os.path.basename(im['src']).rsplit('.',1)[0]
        d=f"public/work/{c['slug']}"; os.makedirs(d,exist_ok=True)
        i=Image.open(p).convert('RGB'); i.thumbnail((1600,1600))
        i.save(f"{d}/{base}.jpg",quality=82)
        cat.append({"id":base.split('-')[0]+'-'+base.split('-')[1],"project":c['title'],"src":f"/work/{c['slug']}/{base}.jpg","alt":im['alt'],"page":f"https://www.iamlespa.com/work/{c['slug']}"})
json.dump(cat,open('knowledge/images.json','w'),indent=1,ensure_ascii=False)
print(len(cat))
