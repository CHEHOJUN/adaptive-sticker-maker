"""分離結果を正解レイヤーと比較し、役割ごとの IoU を出す。

使い方:
  python tools/eval_iou.py --pred out/            # out/<sample_id>/{character,text,bubble}.png を評価
  python tools/eval_iou.py --pred samples --self   # 正解同士で動作確認（すべて 1.000 になる）

予測フォルダの構成:
  <pred>/<sample_id>/character.png, text.png, bubble.png(C のみ)
  （--self のときは samples/<type>/<id>/gt/ を予測として使う）
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ROLES = ["character", "text", "bubble"]
ALPHA_TH = 8  # これより大きいアルファを「その層のピクセル」とみなす


def mask(path: Path):
    if not path.exists():
        return None
    a = np.array(Image.open(path).convert("RGBA"))[:, :, 3]
    return a > ALPHA_TH


def iou(a, b):
    if a is None or b is None:
        return None
    inter = np.logical_and(a, b).sum()
    union = np.logical_or(a, b).sum()
    return 1.0 if union == 0 else float(inter / union)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pred", required=True)
    ap.add_argument("--self", action="store_true", help="正解同士で比較（動作確認用）")
    ap.add_argument("--min-iou", type=float, default=0.0, help="平均がこれ未満なら終了コード1")
    args = ap.parse_args()

    index = json.load(open(ROOT / "samples" / "index.json", encoding="utf-8"))
    rows, scores = [], {r: [] for r in ROLES}
    for s in index:
        gt_dir = ROOT / s["path"] / "gt"
        pred_dir = gt_dir if args.self else Path(args.pred) / s["id"]
        row = {"id": s["id"], "type": s["type"]}
        for r in ROLES:
            g = mask(gt_dir / f"{r}.png")
            if g is None:
                continue  # その層がないサンプル（A/B の bubble）
            p = mask(pred_dir / f"{r}.png")
            v = iou(g, p) if p is not None else 0.0
            row[r] = v
            scores[r].append(v)
        rows.append(row)

    print(f"{'id':<14}{'type':<13}" + "".join(f"{r:>11}" for r in ROLES))
    for row in rows:
        cells = "".join(f"{row[r]:>11.3f}" if r in row else f"{'-':>11}" for r in ROLES)
        print(f"{row['id']:<14}{row['type']:<13}{cells}")
    means = {r: (sum(v) / len(v)) for r, v in scores.items() if v}
    print("mean".ljust(27) + "".join(f"{means[r]:>11.3f}" if r in means else f"{'-':>11}" for r in ROLES))
    overall = sum(means.values()) / len(means)
    print(f"overall: {overall:.3f}")
    if overall < args.min_iou:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
