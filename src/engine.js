/*
 * RA rule engine
 * - Pure functions, no DOM access: the same file runs in the browser (window.RAEngine)
 *   and in Node for tests or a future API server (module.exports).
 * - Rules are data (src/rules/*.json). The engine only knows how to evaluate conditions.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RAEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STATUS_ORDER = ['fail', 'review', 'todo', 'pass', 'info'];
  // How the rule's basis was checked: legal text, regulator guidance, secondary source, or a heuristic.
  const VERIFICATION_LEVELS = ['원문', '기관 안내', '2차 자료', '휴리스틱'];
  const HANGUL = /[ㄱ-힝]/;
  const LATIN = /[A-Za-z]/;

  // ---------- input normalisation ----------
  function norm(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function stripParens(s) {
    return norm(String(s || '').replace(/\([^)]*\)/g, ' '));
  }
  function parseIngredients(text) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    // One per line; a single line is split on ", " (comma + space) so names like
    // "1,2-Hexanediol" stay whole.
    const parts = raw.includes('\n') ? raw.split(/\n+/) : raw.split(/,\s+/);
    return parts.map(s => s.replace(/^[\s\-•·]+|[\s,]+$/g, '')).filter(Boolean);
  }
  function parseLines(text) {
    return String(text || '').split(/\n+/).map(s => s.trim()).filter(Boolean);
  }
  function numOrNull(v) {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function prepare(input) {
    const ingredients = parseIngredients(input.ingredients);
    const claims = parseLines(input.claims);
    const volumeMl = numOrNull(input.volumeMl);
    return {
      raw: input,
      fields: {
        productName: input.productName || '',
        nameIngredient: input.nameIngredient || '',
        nameIngredientContent: input.nameIngredientContent || '',
        volumeMl,
        netFlOz: volumeMl === null ? null : (volumeMl / 29.5735).toFixed(2),
        productType: input.productType || 'leave_on',
        krFunctional: input.krFunctional || 'none',
        krFunctionalApproved: !!input.krFunctionalApproved,
        shelfLifeMonths: numOrNull(input.shelfLifeMonths),
        paoMonths: numOrNull(input.paoMonths),
        hasNano: !!input.hasNano,
        hasCmr: !!input.hasCmr,
        originCountry: input.originCountry || '대한민국',
        ingredientCount: ingredients.length
      },
      ingredients: ingredients.map(name => ({ name, n: norm(name), bare: stripParens(name) })),
      claims: claims.map(text => ({
        text,
        lang: HANGUL.test(text) ? 'ko' : (LATIN.test(text) ? 'en' : 'other')
      }))
    };
  }

  // ---------- condition evaluation ----------
  // Every evaluator returns { hit: boolean, evidence: string[] }
  function claimsInScope(ctx, scope) {
    if (!scope || scope === 'all') return ctx.claims;
    return ctx.claims.filter(c => c.lang === scope);
  }

  function evaluate(cond, ctx, lists, rule) {
    if (!cond) return { hit: false, evidence: [] };
    if (cond.always) return { hit: true, evidence: [] };

    if (cond.all) {
      const rs = cond.all.map(c => evaluate(c, ctx, lists, rule));
      return { hit: rs.every(r => r.hit), evidence: rs.flatMap(r => r.evidence) };
    }
    if (cond.any) {
      const rs = cond.any.map(c => evaluate(c, ctx, lists, rule));
      return { hit: rs.some(r => r.hit), evidence: rs.filter(r => r.hit).flatMap(r => r.evidence) };
    }
    if (cond.not) {
      const r = evaluate(cond.not, ctx, lists, rule);
      return { hit: !r.hit, evidence: [] };
    }

    if (cond.field) {
      const v = ctx.fields[cond.field];
      const empty = v === null || v === undefined || v === '' || v === false;
      let hit = false;
      switch (cond.op) {
        case 'empty': hit = empty; break;
        case 'notEmpty': hit = !empty; break;
        case 'eq': hit = v === cond.value; break;
        case 'neq': hit = v !== cond.value; break;
        case 'in': hit = Array.isArray(cond.value) && cond.value.includes(v); break;
        case 'lte': hit = !empty && v <= cond.value; break;
        case 'gt': hit = !empty && v > cond.value; break;
        case 'true': hit = v === true; break;
        default: throw new Error('Unknown op ' + cond.op + ' in ' + (rule && rule.id));
      }
      return { hit, evidence: [] };
    }

    if (cond.ingredientIn) {
      const list = lists[cond.ingredientIn];
      if (!list) throw new Error('Unknown list ' + cond.ingredientIn);
      const found = [];
      for (const ing of ctx.ingredients) {
        for (const item of list.items) {
          const name = typeof item === 'string' ? item : item.name;
          const targets = [name].concat(typeof item === 'string' ? [] : (item.aliases || [])).map(norm);
          if (targets.includes(ing.n) || targets.includes(ing.bare)) {
            found.push(typeof item === 'string' || !item.note ? ing.name : ing.name + ' — ' + item.note);
          }
        }
      }
      return { hit: found.length > 0, evidence: found };
    }

    if (cond.ingredientMatches || cond.ingredientMatchesList) {
      let pats = cond.ingredientMatches;
      if (cond.ingredientMatchesList) {
        const list = lists[cond.ingredientMatchesList];
        if (!list) throw new Error('Unknown list ' + cond.ingredientMatchesList);
        pats = list.patterns;
      }
      const res = pats.map(p => new RegExp(p, 'i'));
      const found = ctx.ingredients.filter(i => res.some(re => re.test(i.name))).map(i => i.name);
      return { hit: found.length > 0, evidence: found };
    }

    if (cond.claimMatches) {
      const res = cond.claimMatches.map(p => new RegExp(p, 'i'));
      const found = claimsInScope(ctx, cond.scope).filter(c => res.some(re => re.test(c.text))).map(c => c.text);
      return { hit: found.length > 0, evidence: found };
    }

    // Claims that belong to a functional category the product is not approved for.
    if (cond.claimFunctionalMismatch) {
      const map = lists[cond.claimFunctionalMismatch];
      if (!map) throw new Error('Unknown map ' + cond.claimFunctionalMismatch);
      const declared = ctx.fields.krFunctional;
      const approved = ctx.fields.krFunctionalApproved;
      const found = [];
      for (const c of claimsInScope(ctx, cond.scope)) {
        for (const [type, pattern] of Object.entries(map.items)) {
          if (new RegExp(pattern, 'i').test(c.text) && !(approved && type === declared)) {
            found.push(c.text + ' — ' + (map.labels[type] || type) + ' 관련 표현');
            break;
          }
        }
      }
      return { hit: found.length > 0, evidence: found };
    }

    throw new Error('Unknown condition in ' + (rule && rule.id) + ': ' + JSON.stringify(cond));
  }

  function fill(template, ctx) {
    return String(template || '').replace(/\{(\w+)\}/g, (_, k) => {
      const v = ctx.fields[k];
      return v === null || v === undefined || v === '' ? '—' : String(v);
    });
  }

  // ---------- run ----------
  // A market can carry its own label data: ingredientsKr / claimsKr for KR, ingredientsEu for EU, and so on.
  // When a market has none, it is judged on the shared fields (ingredients / claims).
  function marketInput(input, country) {
    const suffix = country.charAt(0) + country.slice(1).toLowerCase();
    const local = Object.assign({}, input);
    const data = {};
    for (const k of ['ingredients', 'claims']) {
      const v = input[k + suffix];
      const own = v != null && String(v).trim() !== '';
      if (own) local[k] = v;
      data[k] = own ? 'own' : 'shared';
    }
    return { local, data };
  }

  function run(input, ruleSets, lists) {
    const out = {};
    for (const set of ruleSets) {
      const { local, data } = marketInput(input, set.country);
      const ctx = prepare(local);
      const findings = [];
      for (const rule of set.rules) {
        const trig = evaluate(rule.when, ctx, lists, rule);
        if (trig.hit) {
          findings.push(makeFinding(rule, rule.severity, rule.message, trig.evidence, ctx, set));
          continue;
        }
        if (rule.passWhen) {
          const ok = evaluate(rule.passWhen, ctx, lists, rule);
          if (ok.hit) findings.push(makeFinding(rule, 'pass', rule.passMessage || '적합', [], ctx, set));
        }
      }
      findings.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
      out[set.country] = { meta: set.meta, data, findings, summary: summarize(findings) };
    }
    return out;
  }

  function makeFinding(rule, status, message, evidence, ctx, set) {
    return {
      id: rule.id,
      country: set.country,
      category: rule.category,
      title: rule.title,
      status,
      message: fill(message, ctx),
      evidence: [...new Set(evidence)],
      fix: status === 'pass' ? '' : fill(rule.fix || '', ctx),
      refs: rule.refs || [],
      verification: rule.verification || '',
      risk: status === 'pass' ? '' : (rule.risk || ''),
      verified: rule.verified || set.meta.verified
    };
  }

  function summarize(findings) {
    const s = { fail: 0, review: 0, todo: 0, pass: 0, info: 0 };
    for (const f of findings) s[f.status]++;
    return s;
  }

  // ---------- rule-set validation (used by tests and by an admin editor later) ----------
  function validateRuleSet(set, lists) {
    const errors = [];
    const ids = new Set();
    const okSev = ['fail', 'review', 'todo', 'info'];
    const okCat = ['classification', 'ingredient', 'label', 'claim', 'registration'];
    const okVer = VERIFICATION_LEVELS;
    const okRef = ['원문', '기관 안내', '2차 자료'];
    for (const r of set.rules) {
      if (!r.id) errors.push('rule without id');
      if (ids.has(r.id)) errors.push('duplicate id ' + r.id);
      ids.add(r.id);
      if (!okSev.includes(r.severity)) errors.push(r.id + ': bad severity');
      if (!okCat.includes(r.category)) errors.push(r.id + ': bad category');
      if (!r.refs || !r.refs.length) errors.push(r.id + ': no source (refs) — every rule needs one');
      for (const ref of r.refs || []) {
        if (!/^https:\/\//.test(ref.url || '')) errors.push(r.id + ': ref url must be https');
        if (!okRef.includes(ref.type)) errors.push(r.id + ': ref type must be one of ' + okRef.join(', '));
      }
      if (r.risk && !['high', 'medium'].includes(r.risk)) errors.push(r.id + ': risk must be high or medium');
      // Keyword-detected claims cannot prove a violation on their own: they must be 'review'.
      if (r.when && JSON.stringify(r.when).includes('claimMatches') && r.severity === 'fail') errors.push(r.id + ': keyword claim rules must use review, not fail');
      if (!okVer.includes(r.verification)) errors.push(r.id + ': verification must be one of ' + okVer.join(', '));
      try {
        const ctx = prepare({});
        evaluate(r.when, ctx, lists, r);
        if (r.passWhen) evaluate(r.passWhen, ctx, lists, r);
      } catch (e) { errors.push(e.message); }
    }
    return errors;
  }

  return { run, marketInput, prepare, evaluate, validateRuleSet, parseIngredients, STATUS_ORDER, VERIFICATION_LEVELS };
});
