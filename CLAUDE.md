# CLAUDE.md — Adaptive Sticker Maker

## 이 프로젝트는
LINE 적응형 스탬프(Phase 1)를 만드는 **크리에이터용 제작 지원 툴**의 프로토타입.
스탬프 PNG를 올리면 **Gemini API가 자동으로** **캐릭터 / 말풍선 / 문자** 레이어 분리안을 만든다 → 작가가 검수 → 미리보기 → `sticker.json`+레이어 PNG로 내보낸다.
AI는 **Gemini API 하나로 통일**(판정·문구 읽기·분할·B 유형 가림 보정·말풍선/글자 배치 제안·글자 이미지 생성). 로컬 OCR·SAM·LaMa 등은 쓰지 않는다.
포트폴리오용 개인 프로젝트이며, 실제 작가 테스트(M5)까지가 목표.

- 사양: `docs/spec.md` (작업 전에 반드시 읽을 것)
- 출력 스키마: `docs/sticker.schema.json`
- 테스트 데이터: `samples/` (A_separated / B_overlap / C_bubble 각 3장, `gt/`가 정답)

## 반드시 지킬 것
- **배경 레이어·배경 변경 기능은 만들지 않는다.** 레이어는 character / bubble / text 3종뿐.
- **AI는 제안만, 작가가 확정.** 자동 실행은 분리안 생성까지. 검수(브러시 수정) 단계를 생략하는 흐름 금지.
- **캐릭터는 생성하지 않는다. 반전만.** 유일한 예외는 B 유형에서 글자에 가려졌던 부분 채우기.
- 장면별 글자는 Gemini가 원본과 비슷한 스타일로 **이미지 후보**를 생성할 수 있다. 생성 글자는 후보이며, 작가가 채택·재생성·직접 그린 이미지로 교체 중에서 고른다. 문구 일치는 재판독으로 검증.
- `text` 레이어는 절대 반전하지 않는다(위치만 미러). `bubble`은 캐릭터와 함께 반전.
- **웹사이트**로 만든다. 원본 이미지는 사용자 브라우저 안에서만 보관·처리. Gemini API에는 처리 중인 1장만 보내고, 프록시는 이미지·결과를 저장하거나 로그에 남기지 않는다. 실제 작가 스탬프는 유료 티어 키로만.
- Gemini 호출은 서버리스 프록시(호출 횟수 제한 필수) 또는 BYOK(사용자 키, 브라우저 탭에만 보관). 운영자 키를 브라우저 코드에 넣지 않는다.
- B 유형 가림 보정 결과는 text 마스크 안쪽만 원본에 합성한다. 나머지 픽셀은 원본 유지.
- 프록시용 API 키는 호스팅 환경 변수 / 로컬 `.env`의 `GEMINI_API_KEY`로만. 커밋하지 않는다.
- 내보내기에는 항상 `fallback.png`(합성된 원본)를 포함한다.

## 구조 (만들어 갈 것)
```
web/      React + TypeScript + Vite 정적 사이트 (UI, Canvas 미리보기·브러시, 이미지 처리 전부, zip 내보내기)
api/      서버리스 함수 (M2~, Gemini 프록시만. 저장·로그 없음)
tools/    gen_samples.py (테스트 데이터 생성), eval_iou.py (정확도 평가)
samples/  테스트 스탬프와 정답
docs/     spec.md, sticker.schema.json
```

## 작업 방식
- 새 마일스톤은 **계획 먼저 제안 → 합의 후 구현**. 마일스톤은 `docs/spec.md` 7장 순서(M1→M5).
- 분리 로직을 바꾸면 `python tools/eval_iou.py --pred out/`를 돌려 결과(IoU 표)를 보고한다. 점수가 내려가면 원인부터 설명.
- Gemini 모델(버전)을 고를 때는 후보 2~3개를 **정확도·응답 시간·비용**으로, 그 밖의 라이브러리는 **정확도·CPU 처리 시간·라이선스**로 비교한 표를 먼저 보여준다.
- UI 문구는 **일본어**, 코드 주석과 커밋 메시지는 한국어 또는 영어.
- 디자인은 LINE Design System(LDSM) 톤: LINE Green `#06C755`, Gray 900 `#111111`, 본문 `#3F3F3F`, 표면 `#F5F5F5`, 선 `#DFDFDF`, 시스템 폰트.

## 명령어
```
# Python (평가용). 시스템 Python에 numpy/Pillow가 없으므로 venv 사용
python3 -m venv .venv && .venv/bin/pip install pillow numpy jsonschema
.venv/bin/python tools/eval_iou.py --pred samples --self   # 평가 스크립트 동작 확인
.venv/bin/python tools/eval_iou.py --pred out/              # 書き出す →「out/ に保存（開発用）」 후 평가
python tools/gen_samples.py                                 # 샘플 재생성 (rsvg-convert, Noto Sans CJK JP 필요)

# web/ (정적 사이트)
cd web && npm install
npm run dev        # http://localhost:5173 (개발 서버에서만 out/ 저장 버튼이 보임)
npm test           # vitest (반전·합성·브러시 도구·sticker.json 스키마·정답 JSON 9건)
npm run build      # tsc 타입 검사 + vite build → web/dist/
npm run eval:analyze                          # M2: 후보 모델로 samples 9장 판정·문구 읽기·시간·비용 비교 (.env의 GEMINI_API_KEY)
npm run eval:analyze -- --models gemini-3.5-flash-lite --runs 3 --limit 9
```
- Gemini 호출은 `web/src/lib/gemini/`(프롬프트·스키마·정규화·호출) 한 곳에서. Interactions API(`ai.interactions.create`)를 쓰고 **항상 `store: false`**(Google 측 저장 금지).
- `/api/analyze`는 `api/analyze.ts`(Vercel)와 개발 서버(vite.config.ts)가 같은 `handler.ts`를 쓴다. 개발 서버는 루트 `.env`의 키를 읽는다.
- 배포는 Vercel. 루트 `vercel.json`(Root Directory = 저장소 루트, 출력 `web/dist`). 서버리스 함수는 루트 `api/`에 둔다.
  - 함수는 번들되지 않고 Node ESM으로 실행된다(루트 `package.json`의 `"type": "module"`). `api/`에서 불러오는 `web/src` 모듈의 상대 import에는 `.js` 확장자를 붙일 것(없으면 배포 후 함수가 시작 시 죽는다).
  - 운영 주소: https://adaptive-sticker-maker.vercel.app (main에 push하면 자동 배포)
- 작업 상태는 브라우저 IndexedDB에 저장된다(`web/src/lib/persist.ts`). 업로드 화면의 「保存した作業をすべて削除」로 지운다.
(api/를 만들면 실행·테스트 명령을 여기에 추가할 것)
