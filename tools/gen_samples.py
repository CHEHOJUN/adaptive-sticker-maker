"""まめたのテスト用スタンプ（A/B/C）と正解レイヤーを生成する。
使い方: python tools/gen_samples.py   （要: rsvg-convert, Pillow, numpy, 日本語フォント Noto Sans CJK JP）
"""
import json, os, subprocess
from pathlib import Path
import numpy as np
from PIL import Image
ROOT = Path(__file__).resolve().parent.parent
P = json.load(open(ROOT / 'assets' / 'mameta_parts.json', encoding='utf-8'))
W, H = 370, 320
BROWN = '#4A3426'
def mameta(x, y, s, arms, face):
    return f'<svg x="{x}" y="{y}" width="{s}" height="{s}" viewBox="0 0 200 200" overflow="visible">{P["base"]}{P[arms]}{P[face]}</svg>'
def text(t, x, y, size, anchor='middle'):
    return (f'<text x="{x}" y="{y}" font-family="Noto Sans CJK JP" font-weight="900" font-size="{size}" '
            f'text-anchor="{anchor}" fill="{BROWN}" stroke="#FFFFFF" stroke-width="{size*0.18:.1f}" '
            f'stroke-linejoin="round" paint-order="stroke">{t}</text>')
def bubble(x, y, w, h, tail, f1=0.18, f2=0.36):  # tail: (tx, ty) tip point; base on left-bottom of bubble
    r = h/2
    tx, ty = tail
    bx1, bx2 = x + w*f1, x + w*f2
    path = (f'M{x+r} {y} H{x+w-r} A{r} {r} 0 0 1 {x+w-r} {y+h} H{bx2} L{tx} {ty} L{bx1} {y+h} '
            f'H{x+r} A{r} {r} 0 0 1 {x+r} {y} Z')
    return f'<path d="{path}" fill="#FFFFFF" stroke="{BROWN}" stroke-width="5" stroke-linejoin="round"/>'
def svgdoc(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">{body}</svg>'
def render(svg, out):
    tmp = out + '.svg'
    open(tmp, 'w').write(svg)
    subprocess.run(['rsvg-convert', '-w', str(W), '-h', str(H), '-o', out, tmp], check=True)
    os.remove(tmp)
def bbox(png):
    a = np.array(Image.open(png).convert('RGBA'))[:, :, 3]
    ys, xs = np.where(a > 8)
    return [int(xs.min()), int(ys.min()), int(xs.max()-xs.min()+1), int(ys.max()-ys.min()+1)] if len(xs) else None

S = [
 # id, type, phrase, polite, char(x,y,s,arms,face), text(x,y,size), bubble
 ('01_ohayou','A_separated','おはよう！','おはようございます！',(85,110,200,'wave','normal'),(185,72,50),None),
 ('02_arigatou','A_separated','ありがとう！','ありがとうございます！',(10,90,220,'down','happy'),(240,64,40),None),
 ('03_ryoukai','A_separated','りょうかい！','承知しました！',(150,100,210,'wave','wink'),(140,76,38),None),
 ('04_gomenne','B_overlap','ごめんね…','申し訳ありません…',(75,40,230,'down','sad'),(185,250,52),None),
 ('05_yatta','B_overlap','やったー！','やりました！',(70,50,240,'up','happy'),(190,175,56),None),
 ('06_otsukare','B_overlap','おつかれ！','お疲れさまです！',(85,30,220,'down','sleepy'),(185,200,50),None),
 ('07_suki','C_bubble','すき！','大好きです！',(0,110,210,'down','love'),(272,92,44),(190,30,170,96,(205,170))),
 ('08_e','C_bubble','えっ！？','えっ、本当ですか！？',(130,100,220,'up','surprised'),(112,84,40),(20,24,190,96,(200,140),0.62,0.80)),
 ('09_ryo','C_bubble','りょ！','了解です！',(0,105,215,'wave','wink'),(280,96,46),(200,34,160,96,(208,170))),
]
root = str(ROOT / 'samples')
index = []
for sid, typ, phrase, polite, ch, tx, bb in S:
    d = f'{root}/{typ}/{sid}'; os.makedirs(d + '/gt', exist_ok=True)
    c = mameta(*ch)
    t = text(phrase, *tx)
    b = bubble(*bb[:4], *bb[4:]) if bb else ''
    render(svgdoc(b + c + t if typ != 'B_overlap' else c + t), f'{d}/input.png')
    render(svgdoc(c), f'{d}/gt/character.png')
    render(svgdoc(t), f'{d}/gt/text.png')
    layers = [{'id':'character','role':'character','src':'character.png','flip':'auto','facing':'right','bbox':bbox(f'{d}/gt/character.png')}]
    if bb:
        render(svgdoc(b), f'{d}/gt/bubble.png')
        layers.append({'id':'bubble','role':'bubble','src':'bubble.png','flip':'follow_character','bbox':bbox(f'{d}/gt/bubble.png')})
    layers.append({'id':'text','role':'text','flip':'never','orientation':'upright','placement':'mirror_position',
                   'bbox':bbox(f'{d}/gt/text.png'),
                   'variants':[{'when':{'tone':'casual'},'src':'text.png','content':phrase},
                               {'when':{'tone':'polite'},'src':None,'content':polite,'note':'作者が描くか、AI生成の文字画像候補を採用する想定'}]})
    meta = {'version':'0.1','id':sid,'size':{'w':W,'h':H},'layout_type':typ,'layers':layers,
            'contrast':{'auto_outline':True,'outline_px':3},'fallback':'input.png',
            'inpainting_required': typ == 'B_overlap'}
    json.dump(meta, open(f'{d}/gt/sticker.json','w',encoding='utf-8'), ensure_ascii=False, indent=2)
    index.append({'id':sid,'type':typ,'phrase':phrase,'path':f'samples/{typ}/{sid}'})
json.dump(index, open(f'{root}/index.json','w',encoding='utf-8'), ensure_ascii=False, indent=2)
print('ok', len(index))
