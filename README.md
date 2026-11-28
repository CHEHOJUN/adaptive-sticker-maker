# Adaptive Sticker Maker — Claude Code 시작 키트

LINE 적응형 스탬프 **제작 지원 툴**을 Claude Code로 개발하기 위한 시작 키트입니다.
(배경 레이어 기능은 제외. 레이어는 캐릭터 / 말풍선 / 문자 3종)

## 들어 있는 것
| 경로 | 내용 |
|---|---|
| `CLAUDE.md` | Claude Code가 매번 읽는 프로젝트 규칙 |
| `docs/spec.md` | 사양서 (범위, 레이어 규칙, AI 파이프라인, 화면, 마일스톤) |
| `docs/sticker.schema.json` | 내보내기 JSON 스키마 |
| `samples/` | まめた 테스트 스탬프 9장 (A 떨어짐 / B 겹침 / C 말풍선 × 3) + 정답 레이어 |
| `tools/eval_iou.py` | 분리 결과 정확도(IoU) 측정 |
| `tools/gen_samples.py` | 테스트 스탬프 생성기 (늘리고 싶을 때) |
| `assets/mameta_parts.json` | まめた SVG 파츠 |

## 시작하기
```bash
unzip adaptive-sticker-maker-starter.zip
cd adaptive-sticker-maker
git init && git add . && git commit -m "starter kit"
pip install pillow numpy
python tools/eval_iou.py --pred samples --self   # 모두 1.000이면 OK
claude
```

## Claude Code 첫 프롬프트 예시
1. `docs/spec.md와 CLAUDE.md, samples/를 읽고 M1 구현 계획을 세워줘. 폴더 구조와 작업 순서를 먼저 보여줘.`  (Plan 모드 추천)
2. `M1을 구현해줘. samples 9장을 수동 브러시로 분리해서 zip으로 내보낼 수 있으면 완료야.`
3. `M2: Gemini 모델 후보 2~3개를 정확도·응답 시간·비용으로 비교해줘. 그다음 업로드하면 Gemini가 자동으로 유형 판정·문구 읽기를 하게 붙여줘.`
4. `M3: Gemini 분할로 마스크를 만들고 tools/eval_iou.py 점수를 보여줘. text·bubble 평균 0.90이 목표야.`

## 배포 (Vercel)
저장소 루트의 `vercel.json`이 빌드 방법을 지정합니다. Vercel 프로젝트의 **Root Directory는 비워 둔 채(저장소 루트)** 연결하세요.
- 설치 `npm --prefix web ci` → 빌드 `npm --prefix web run build` → 배포 `web/dist`
- 루트 `api/analyze.ts`가 서버리스 함수(Gemini 프록시)가 됩니다. Vercel 환경 변수에 `GEMINI_API_KEY`를 넣고, 공개 데모라면 `ACCESS_TOKEN`도 넣으세요(사이트의 「AI設定」에서 같은 토큰을 입력한 사람만 사용 가능). 변수 목록은 `.env.example` 참고.
- Hobby(무료) 플랜은 비상업적 용도만 가능합니다(포트폴리오는 OK).

## 메모
- AI 처리는 Gemini API를 씁니다. 캐릭터는 생성하지 않고 반전만 하며(B 유형의 가려진 부분만 예외), 말풍선·글자 배치 제안과 장면별 글자 이미지 생성을 Gemini에 맡깁니다. 웹사이트로 배포하며 이미지 처리는 브라우저에서 합니다. Gemini 키는 서버리스 프록시의 환경 변수(로컬 개발은 `.env`의 `GEMINI_API_KEY`, 이미 `.gitignore`에 있음)에 넣거나, 사용자가 사이트에서 직접 입력(BYOK)합니다.
- 실제 작가 스탬프는 유료 티어 키로만 처리하세요 (무료 티어는 입력이 서비스 개선에 쓰일 수 있음).
- B 유형의 정답 캐릭터는 문자에 가려지지 않은 전체 모습입니다(인페인팅 목표).
- 실제 작가 스탬프로 테스트할 때는 작가 동의를 받고, 이미지는 브라우저 안에서만 다루세요(프록시는 저장·로그 없음).
