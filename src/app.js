{
  const DATA = JSON.parse(document.getElementById('ra-data').textContent);
  const SETS = DATA.rules;
  const LISTS = DATA.lists;
  const EXAMPLES = DATA.presets;
  const SCHEMA = 'ra-checker/product@1';
  const KEY_PRODUCTS = 'ra-checker-products-v1';
  const KEY_CURRENT = 'ra-checker-current-v1';
  const KEY_LEGACY = 'ra-checker-input-v1';
  const FIELDS = ['productName', 'nameIngredient', 'nameIngredientContent', 'volumeMl', 'productType', 'krFunctional', 'krFunctionalApproved', 'shelfLifeMonths', 'paoMonths', 'originCountry', 'hasNano', 'hasCmr', 'ingredients', 'claims', 'ingredientsKr', 'claimsKr'];
  const BOOL = new Set(['krFunctionalApproved', 'hasNano', 'hasCmr']);
  const EMPTY = { productType: 'leave_on', krFunctional: 'none', originCountry: '대한민국' };
  const CATS = [
    { key: 'ingredient', label: '성분' },
    { key: 'label', label: '라벨·표시' },
    { key: 'claim', label: '효능 표현' },
    { key: 'registration', label: '등록·서류' }
  ];
  const STATUS = { fail: '수정 필요', review: '확인 필요', todo: '준비 필요', pass: '적합', info: '참고' };
  const ORDER = ['fail', 'review', 'todo', 'pass', 'info'];
  const VER = RAEngine.VERIFICATION_LEVELS;
  const TABS = [
    ...SETS.map(s => ({ id: s.country.toLowerCase(), country: s.country, name: s.meta.name })),
    { id: 'design', name: '설계·배포' }
  ];

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- product store (this browser only) ----------
  const store = {
    read(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch (e) { return d; } },
    write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };
  let mine = store.read(KEY_PRODUCTS, []);
  if (!Array.isArray(mine)) mine = [];
  const legacy = store.read(KEY_LEGACY, null);
  if (legacy && !mine.length && legacy.productName) {
    mine.push({ id: newId(), label: legacy.productName + ' (이전 입력)', input: clean(legacy), updatedAt: Date.now() });
    store.write(KEY_PRODUCTS, mine);
  }
  let currentId = store.read(KEY_CURRENT, EXAMPLES[0].id);
  let dirtyExample = false;
  let filter = 'all';
  let last = null;
  let deleteArmed = false;

  function newId() { return 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function findProduct(id) { return EXAMPLES.find(p => p.id === id) || mine.find(p => p.id === id); }
  function isExample(id) { return EXAMPLES.some(p => p.id === id); }
  // Keep only known fields with the right types (used for imports and saved data).
  function clean(input) {
    const o = {};
    for (const f of FIELDS) {
      const v = input ? input[f] : undefined;
      if (BOOL.has(f)) o[f] = !!v;
      else if (v === undefined || v === null) o[f] = EMPTY[f] ?? '';
      else o[f] = String(v);
    }
    return o;
  }
  function persist() { store.write(KEY_PRODUCTS, mine); store.write(KEY_CURRENT, currentId); }

  // ---------- form ----------
  function readForm() {
    const o = {};
    for (const f of FIELDS) { const el = $(f); o[f] = el.type === 'checkbox' ? el.checked : el.value; }
    return o;
  }
  function writeForm(input) {
    const c = clean(input);
    for (const f of FIELDS) { const el = $(f); if (el.type === 'checkbox') el.checked = c[f]; else el.value = c[f]; }
  }

  function renderProductBar() {
    const opt = p => `<option value="${esc(p.id)}"${p.id === currentId ? ' selected' : ''}>${esc(p.label)}</option>`;
    $('productSelect').innerHTML = `<optgroup label="예시 제품">${EXAMPLES.map(opt).join('')}</optgroup>` +
      (mine.length ? `<optgroup label="내 제품 (${mine.length})">${mine.map(opt).join('')}</optgroup>` : '');
    const p = findProduct(currentId);
    const ex = isExample(currentId);
    $('deleteProduct').disabled = ex;
    $('deleteProduct').textContent = '삭제';
    $('deleteProduct').classList.remove('danger');
    deleteArmed = false;
    $('saveProduct').textContent = ex ? '내 제품으로 저장' : '저장됨';
    $('saveProduct').disabled = !ex ? true : false;
    $('pstate').innerHTML = ex
      ? (dirtyExample ? '<b>예시를 수정 중이에요.</b> 다른 제품을 고르면 사라지니 남기려면 저장하세요.' : esc(p.note || '예시 제품은 수정해도 저장되지 않아요.'))
      : '내 제품은 수정하면 이 브라우저에 자동으로 저장돼요.';
    const src = p.sources || [];
    $('presetSrc').innerHTML = src.length ? '자료: ' + src.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join(', ') : '';
  }

  function selectProduct(id) {
    const p = findProduct(id) || EXAMPLES[0];
    currentId = p.id;
    dirtyExample = false;
    writeForm(p.input);
    persist();
    renderProductBar();
    render();
  }

  function onEdit() {
    const input = clean(readForm());
    if (isExample(currentId)) {
      dirtyExample = true;
    } else {
      const p = mine.find(x => x.id === currentId);
      if (p) { p.input = input; p.label = input.productName || '이름 없는 제품'; p.updatedAt = Date.now(); persist(); }
    }
    renderProductBar();
    render();
  }

  function addProducts(records) {
    let n = 0;
    for (const r of records) {
      if (!r || typeof r !== 'object' || typeof r.input !== 'object') continue;
      const input = clean(r.input);
      mine.push({ id: newId(), label: String(r.label || input.productName || '가져온 제품'), input, updatedAt: Date.now() });
      n++;
    }
    if (n) { currentId = mine[mine.length - 1].id; dirtyExample = false; persist(); writeForm(findProduct(currentId).input); renderProductBar(); render(); }
    return n;
  }

  // ---------- results ----------
  function currentTab() {
    const h = location.hash.replace('#', '');
    return TABS.some(t => t.id === h) ? h : 'kr';
  }
  function worst(findings) {
    for (const s of ORDER) if (findings.some(f => f.status === s)) return s;
    return 'none';
  }
  function renderTabs(res) {
    const cur = currentTab();
    $('tabs').innerHTML = TABS.filter(t => t.country).map(t => {
      const s = res[t.country].summary; const sub = `수정 ${s.fail} · 확인 ${s.review} · 준비 ${s.todo}`;
      return `<button class="tab" role="tab" type="button" data-tab="${t.id}" aria-selected="${t.id === cur}"><b>${esc(t.name)}</b><span>${sub}</span></button>`;
    }).join('');
  }
  function verdictText(name, s, high) {
    if (s.fail) return `${name}: 고쳐야 할 점 ${s.fail}건` + (s.review ? `, 검토할 점 ${s.review}건` : '');
    if (s.review) return `${name}: 검토할 점 ${s.review}건` + (high ? ` (위험 높음 ${high}건)` : '');
    return `${name}: 입력한 정보 기준으로는 막히는 점이 없어요`;
  }
  const highCount = r => r.findings.filter(f => f.status === 'review' && f.risk === 'high').length;
  const RISK = { high: '위험 높음', medium: '위험 보통' };
  const vbadge = v => v ? `<span class="vb v${Math.max(0, VER.indexOf(v))}" title="근거 확인 수준">${esc(v)}</span>` : '';

  function card(f) {
    const ev = f.evidence.length ? `<ul class="ev">${f.evidence.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '';
    const fix = f.fix ? `<p class="fix"><b>수정 제안</b>${esc(f.fix)}</p>` : '';
    const refs = f.refs.map(r => `<span><span class="rt">${esc(r.type || '')}</span><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.label)}</a></span>`).join('');
    const risk = f.risk ? ` <span class="risk ${f.risk}">${RISK[f.risk]}</span>` : '';
    return `<article class="card"><span class="pill ${f.status}">${STATUS[f.status]}</span>
      <h4>${esc(f.title)}${risk}</h4>
      <div><p>${esc(f.message)}</p>${ev}${fix}</div>
      <div class="refs">${vbadge(f.verification)}<span>${esc(f.id)} · 검증 ${esc(f.verified)}</span>${refs}</div></article>`;
  }

  function renderCountry(country) {
    const r = last[country];
    const s = r.summary;
    const stations = CATS.map(c => {
      const fs = r.findings.filter(f => f.category === c.key);
      const w = worst(fs);
      const n = w === 'none' ? '–' : w === 'pass' ? '✓' : w === 'info' ? 'i' : fs.filter(f => f.status === w).length;
      const nf = fs.filter(f => f.status === 'fail').length;
      const nr = fs.filter(f => f.status === 'review').length;
      const nt = fs.filter(f => f.status === 'todo').length;
      const label = w === 'none' ? '검사 항목 없음'
        : (nf || nr) ? [nf ? `수정 ${nf}` : '', nr ? `확인 ${nr}` : ''].filter(Boolean).join(' · ')
        : nt ? `준비 ${nt}` : w === 'info' ? `참고 ${fs.filter(f => f.status === 'info').length}` : '이상 없음';
      return `<button class="st" type="button" data-jump="g-${c.key}"><span class="dot ${w}">${n}</span><b>${c.label}</b><span>${label}</span></button>`;
    }).join('');
    const counts = { all: r.findings.length };
    for (const k of ORDER) counts[k] = s[k];
    const fbtn = (k, l) => `<button type="button" class="fb" data-filter="${k}" aria-pressed="${filter === k}">${l} ${counts[k]}</button>`;
    const shown = r.findings.filter(f => filter === 'all' || f.status === filter);
    const groups = CATS.map(c => {
      const fs = shown.filter(f => f.category === c.key);
      if (!fs.length) return '';
      return `<div class="group" id="g-${c.key}"><h3>${c.label}</h3>${fs.map(card).join('')}</div>`;
    }).join('') || '<p class="empty">이 조건에 해당하는 항목이 없어요.</p>';
    const pname = findProduct(currentId)?.label || '';
    const cls = r.findings.filter(f => f.category === 'classification');
    const clsBox = cls.map(f => `<div class="cls"><span class="cls-k">이 나라에서의 분류</span><h3>${esc(f.title)}</h3><p>${esc(f.message)}</p>${f.fix ? `<p class="fix"><b>다음 단계</b>${esc(f.fix)}</p>` : ''}<div class="refs">${vbadge(f.verification)}<span>${esc(f.id)}</span>${f.refs.map(x => `<span><span class="rt">${esc(x.type || '')}</span><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a></span>`).join('')}</div></div>`).join('');
    const own = r.data && (r.data.ingredients === 'own' || r.data.claims === 'own');
    const dataNote = own ? `<p class="datanote">이 나라 전용 표시사항으로 판단했어요.</p>` : (country === 'KR' ? `<p class="datanote">국문 전성분·문구가 비어 있어 공통(영문) 자료로 판단했어요.</p>` : `<p class="datanote">공통(영문) 표시사항으로 판단했어요.</p>`);
    return `${clsBox}<div class="verdict"><h2>${esc(verdictText(r.meta.name, s, highCount(r)))}</h2>${dataNote}
        <p>${esc(pname)} · ${esc(r.meta.law)} · 규칙 ${esc(r.meta.version)}</p></div>
      <div class="metro" aria-label="검토 영역별 결과"><div class="track"></div><div class="stations">${stations}</div></div>
      <div class="legend"><span><i style="background:var(--fail)"></i>수정 필요: 입력값으로 확인되는 요건 미충족</span><span><i style="background:var(--review)"></i>확인 필요: 자동 탐지된 위험 신호, 문맥·자료 확인 필요</span><span><i style="background:var(--todo)"></i>준비 필요: 갖출 서류·표시</span><span><i style="background:var(--pass)"></i>적합</span></div>
      <div class="bar"><div class="filters">${fbtn('all', '전체')}${fbtn('fail', '수정 필요')}${fbtn('review', '확인 필요')}${fbtn('todo', '준비 필요')}${fbtn('pass', '적합')}</div>
        <button type="button" class="btn" id="copy">검토 결과 복사</button></div>
      ${groups}`;
  }

  function renderDesign() {
    const total = SETS.reduce((a, s) => a + s.rules.length, 0);
    const vcount = (set, v) => set.rules.filter(r => r.verification === v).length;
    const rows = SETS.map(s => `<tr><td data-l="국가">${esc(s.meta.name)}</td><td data-l="규칙">${s.rules.length}</td>${VER.map(v => `<td data-l="${v}">${vcount(s, v)}</td>`).join('')}<td data-l="버전">${esc(s.meta.version)}</td></tr>`).join('');
    const sample = JSON.stringify({ schema: SCHEMA, label: '제품 이름', input: Object.fromEntries(FIELDS.map(f => [f, BOOL.has(f) ? false : (EMPTY[f] ?? '')])) }, null, 2);
    return `<div class="design">
      <a class="back" href="#kr">← 점검 결과로 돌아가기</a>
      <h2>규칙은 데이터, 제품도 데이터, 판정은 엔진</h2>
      <p>규칙 ${total}개가 모두 출처 링크와 검증 수준을 가지고 있습니다. 도구가 판단할 수 없는 부분은 '적합'이 아니라 '확인 필요'나 '준비 필요'로 표시합니다.</p>
      <div class="flow"><div><i></i><b>제품 데이터</b><span>예시 + 내 제품<br>JSON 가져오기·내보내기</span></div><div><i></i><b>규칙 데이터</b><span>국가별 JSON<br>조건·근거·검증 수준</span></div><div><i></i><b>판정 엔진</b><span>engine.js<br>DOM 없는 순수 함수</span></div><div><i></i><b>결과</b><span>국가 탭·근거 조항<br>브라우저에서 실행</span></div></div>
      <h3>적용 법규 체계</h3>
      <p>먼저 제품을 분류하고(화장품, 기능성화장품, OTC 의약품), 분류에 맞는 규칙을 적용합니다. 미용기기(LED 마스크 등)는 검토 범위에서 제외했습니다.</p>
      <div class="scroll"><table class="stack"><thead><tr><th>구분</th><th>한국</th><th>미국</th><th>EU</th></tr></thead><tbody>
        <tr><td data-l="구분">화장품 기본법</td><td data-l="한국">화장품법 + 시행규칙</td><td data-l="미국">FD&amp;C Act (MoCRA 반영) + 21 CFR 700–740</td><td data-l="EU">(EC) 1223/2009</td></tr>
        <tr><td data-l="구분">성분 기준</td><td data-l="한국">화장품 안전기준 등에 관한 규정</td><td data-l="미국">21 CFR 700 (금지·제한), Part 73·74 (색소)</td><td data-l="EU">1223/2009 부속서 II–VI, REACH·미세플라스틱 제한 (2023/2055)</td></tr>
        <tr><td data-l="구분">기능성·경계 품목</td><td data-l="한국">기능성화장품 심사 기준</td><td data-l="미국">OTC Monograph M020 (자외선차단제), M006 (여드름)</td><td data-l="EU">별도 범주 없음. 효능 표현은 655/2013</td></tr>
      </tbody></table></div>
      <p class="note">미국 자외선차단제의 근거는 1999년 21 CFR 352가 아니라 CARES Act(2020)로 효력이 생긴 OTC Monograph M020입니다. '안티에이징'은 OTC 범주가 아니며, 피부 구조를 바꾼다는 표현이면 의약품(또는 의료기기) 주장이 됩니다. REACH·미세플라스틱 규칙은 아직 넣지 않았습니다.</p>
      <h3>근거 확인 수준</h3>
      <p>원문: 법령·규정 원문을 직접 확인 · 기관 안내: 규제기관 공식 안내 페이지 · 휴리스틱: 성분명 패턴으로 추정해 '확인 필요'만 띄우는 규칙</p>
      <div class="scroll"><table class="stack"><thead><tr><th>국가</th><th>규칙</th>${VER.map(v => `<th>${v}</th>`).join('')}<th>버전</th></tr></thead><tbody>${rows}</tbody></table></div>
      <h3>제품 데이터 구조</h3>
      <p>예시 제품은 소스의 <code>src/presets/*.json</code> 파일입니다. 파일을 하나 추가하면 다음 빌드부터 예시 목록과 회귀 테스트에 함께 들어갑니다. 화면에서 만든 '내 제품'은 같은 형식으로 이 브라우저에 저장되고, JSON으로 옮길 수 있습니다.</p>
      <pre><code>${esc(sample)}</code></pre>
      <h3>설계 원칙</h3>
      <ul>
        <li><b>처방 비밀 유지:</b> 1단계는 서버 없이 브라우저에서만 판정·저장합니다.</li>
        <li><b>규칙과 코드 분리:</b> 규정이 바뀌면 JSON만 고칩니다. RA 담당자가 규칙을 검토·수정할 수 있습니다.</li>
        <li><b>근거 없는 규칙 금지:</b> https 출처, 출처 종류, 검증 수준이 없는 규칙은 빌드와 테스트가 실패합니다.</li>
        <li><b>회귀 테스트:</b> 예시 제품마다 기대 결과를 고정해, 규칙을 고쳤을 때 결과가 바뀌면 바로 알 수 있습니다.</li>
        <li><b>결과에 버전 표시:</b> 모든 결과에 규칙 ID, 검증일, 검증 수준이 붙습니다.</li>
      </ul>
      <h3>배포 로드맵</h3>
      <div class="scroll"><table class="stack"><thead><tr><th>단계</th><th>범위</th><th>구성</th></tr></thead><tbody>
        <tr><td data-l="단계">1. 프로토타입 (현재)</td><td data-l="범위">한국·미국·EU, 규칙 ${total}개, 제품 여러 개</td><td data-l="구성">정적 웹페이지 하나. GitHub Pages나 Vercel에 그대로 배포. 제품 저장은 이 브라우저에만</td></tr>
        <tr><td data-l="단계">2. 사내 도구</td><td data-l="범위">중국·일본·ASEAN 추가, 성분 함량 입력, 금지·제한 원료 전체 목록 원문 대조</td><td data-l="구성">규칙 API와 관리자 편집 화면, 로그인, 제품 DB(암호화), PDF 보고서, 규제 트래커와 연동한 규칙 변경 알림</td></tr>
        <tr><td data-l="단계">3. 서비스</td><td data-l="범위">브랜드·제조사·에이전시용</td><td data-l="구성">팀 단위 권한, 검토 이력(감사 추적), AI가 수정 문구를 제안하고 담당자가 확정하는 흐름, 다국어</td></tr>
      </tbody></table></div>
      <h3>지금 담지 않은 것</h3>
      <ul>
        <li>국내 사용 금지·제한 원료 전체 목록, EU 확대 알레르기 목록 80여 종 전체, 미국 OTC 성분 기준</li>
        <li>성분 함량 기반 판정 (현재는 성분 이름만 대조)</li>
        <li>중국·일본·동남아 규칙</li>
      </ul>
    </div>`;
  }

  function reportText() {
    const p = findProduct(currentId);
    const lines = [`K-뷰티 RA 체커 검토 결과 — ${p ? p.label : ''}`, ''];
    for (const s of SETS) {
      const r = last[s.country];
      lines.push(`[${r.meta.name}] ${verdictText(r.meta.name, r.summary, highCount(r))} (규칙 ${r.meta.version})`);
      for (const f of r.findings) {
        if (f.category === 'classification') { lines.push(`- 분류 | ${f.title}`); continue; }
        lines.push(`- ${STATUS[f.status]}${f.risk ? ' (' + RISK[f.risk] + ')' : ''} | ${f.title} (${f.id}, ${f.verification})`);
        for (const e of f.evidence) lines.push(`    · ${e}`);
        if (f.fix) lines.push(`    → ${f.fix}`);
      }
      lines.push('');
    }
    lines.push('학습용 프로토타입이며 법률 자문이 아닙니다.');
    return lines.join('\n');
  }

  function render() {
    const input = readForm();
    $('ingCount').textContent = `성분 ${RAEngine.parseIngredients(input.ingredients).length}개`;
    $('ingCountKr').textContent = `성분 ${RAEngine.parseIngredients(input.ingredientsKr).length}개`;
    last = RAEngine.run(input, SETS, LISTS);
    renderTabs(last);
    const tab = TABS.find(t => t.id === currentTab());
    const prod = findProduct(currentId);
    const disc = tab.country && prod && prod.disclaimer ? `<div class="disclaimer" role="note"><b>학습용 예시</b> ${esc(prod.disclaimer)}</div>` : '';
    $('view').innerHTML = tab.country ? disc + renderCountry(tab.country) : renderDesign();
  }

  async function copyText(text, btn, okLabel, label) {
    try { await navigator.clipboard.writeText(text); btn.textContent = okLabel; }
    catch (err) { btn.textContent = '복사할 수 없어요 · 아래 칸에서 직접 복사'; }
    setTimeout(() => { btn.textContent = label; }, 2000);
  }

  // ---------- events ----------
  let timer = null;
  $('form').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(onEdit, 150); });
  $('form').addEventListener('submit', e => e.preventDefault());
  $('form').addEventListener('click', e => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const ta = $(b.dataset.target || 'claims');
    ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + b.dataset.add;
    onEdit();
  });
  $('productSelect').addEventListener('change', e => selectProduct(e.target.value));
  $('newProduct').addEventListener('click', () => {
    const n = mine.filter(p => p.label.startsWith('새 제품')).length + 1;
    const p = { id: newId(), label: `새 제품 ${n}`, input: clean({ productName: `새 제품 ${n}` }), updatedAt: Date.now() };
    mine.push(p);
    selectProduct(p.id);
    $('productName').focus();
  });
  $('saveProduct').addEventListener('click', () => {
    if (!isExample(currentId)) return;
    const input = clean(readForm());
    const src = findProduct(currentId);
    const p = { id: newId(), label: (input.productName || src.label) + ' (내 사본)', input, updatedAt: Date.now() };
    mine.push(p);
    selectProduct(p.id);
  });
  $('deleteProduct').addEventListener('click', e => {
    if (isExample(currentId)) return;
    if (!deleteArmed) { deleteArmed = true; e.target.textContent = '한 번 더 누르면 삭제'; e.target.classList.add('danger'); return; }
    mine = mine.filter(p => p.id !== currentId);
    selectProduct(EXAMPLES[0].id);
  });
  $('exportProduct').addEventListener('click', e => {
    const p = findProduct(currentId);
    const text = JSON.stringify({ schema: SCHEMA, label: p.label, input: clean(readForm()) }, null, 2);
    $('ioText').value = text;
    copyText(text, e.target, '복사했어요', '현재 제품 JSON 보기·복사');
  });
  function importJson(text) {
    try {
      const v = JSON.parse(text);
      const n = addProducts(Array.isArray(v) ? v : [v]);
      $('pstate').innerHTML = n ? `<b>${n}개 제품을 가져왔어요.</b>` : '<b>가져올 제품이 없어요.</b> {"label": ..., "input": {...}} 형식인지 확인하세요.';
    } catch (err) {
      $('pstate').innerHTML = '<b>JSON을 읽을 수 없어요.</b> 괄호와 따옴표를 확인하세요.';
    }
  }
  $('importText').addEventListener('click', () => importJson($('ioText').value));
  $('importFile').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    file.text().then(importJson);
    e.target.value = '';
  });
  $('tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    filter = 'all';
    if (location.hash !== '#' + b.dataset.tab) location.hash = b.dataset.tab;
    else render();
  });
  window.addEventListener('hashchange', render);
  $('view').addEventListener('click', e => {
    const fb = e.target.closest('[data-filter]');
    if (fb) { filter = fb.dataset.filter; render(); return; }
    const st = e.target.closest('[data-jump]');
    if (st) { const g = document.getElementById(st.dataset.jump); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (e.target.id === 'copy') copyText(reportText(), e.target, '복사했어요', '검토 결과 복사');
  });

  $('foot').innerHTML = `규칙 버전 ${SETS.map(s => esc(s.meta.version)).join(' · ')} · 빌드 ${esc(DATA.build)} · 학습용 프로토타입이며 법률 자문이 아닙니다. 예시 제품은 공개 자료로 만든 학습용 예시로, 해당 브랜드와 무관하며 제품의 적법성을 판단한 것이 아닙니다. 판정은 공개된 규정 원문과 기관 안내를 바탕으로 하지만, 실제 출시 전에는 원문과 전문가 검토가 필요합니다.`;

  selectProduct(findProduct(currentId) ? currentId : EXAMPLES[0].id);
}
