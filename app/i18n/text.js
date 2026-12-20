// Which words in the source are shown to people, for the Babel plugin (./plugin.js) and the collector (./collect.js).
// Both read the code through the functions here, so what is collected is exactly what is replaced.
// How it works, in Turkish, for whoever adds a screen: docs/DIL.md.

const LETTER = /[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîûƏə]/;
const TURKISH = /[ÇĞİÖŞÜçğıöşüÂÎÛâîû]/;

/** Attributes whose words are read by people. */
const SHOWN_ATTR = /^(title|subtitle|label|sublabel|text|placeholder|accessibilityLabel|accessibilityHint|hint|message|body|note|footer|header|caption|description|desc|empty|cta|button|action|confirm|cancel|value|unit|suffix|prefix|badge|tip|reason|info|detail|right|left|name|emptyTitle|emptyText|emptyBody|okLabel|doneLabel|actionLabel|buttonLabel)$/;
/** Attributes that never hold words, whatever they look like. */
const CODE_ATTR = /^(key|testID|nativeID|id|source|src|uri|href|style|icon|family|color|type|kind|variant|mode|autoComplete|textContentType|keyboardType|resizeMode|accessibilityRole|art)$/;
/** Methods whose string argument is compared or looked up, not shown. */
const LOOKUP = new Set(['includes', 'indexOf', 'lastIndexOf', 'startsWith', 'endsWith', 'split', 'replace', 'replaceAll', 'match', 'has', 'get', 'set', 'delete', 'getItem', 'setItem', 'removeItem', 'localeCompare', 'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'toLocaleLowerCase', 'toLocaleUpperCase']);
/** Calls that write for the developer, not for the person. */
const LOG_CALL = new Set(['report', 'breadcrumb', 'reportError', 'noteCrash', 'captureMessage', 'addBreadcrumb']);
const SAME = new Set(['===', '!==', '==', '!=', 'in']);

/** JSX text as React draws it: lines trimmed and joined with one space (Babel's own rule). */
function jsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  let last = 0;
  lines.forEach((l, i) => {
    if (/[^ \t]/.test(l)) last = i;
  });
  let out = '';
  lines.forEach((l, i) => {
    let s = l.replace(/\t/g, ' ');
    if (i !== 0) s = s.replace(/^ +/, '');
    if (i !== lines.length - 1) s = s.replace(/ +$/, '');
    if (s) out += s + (i !== last ? ' ' : '');
  });
  return out;
}

/** The words without the space around them, which is put back as it was. */
function trimmed(s) {
  const lead = /^\s*/.exec(s)[0];
  const key = s.trim();
  return { lead: key ? lead : '', key, trail: key ? s.slice(lead.length + key.length) : '' };
}

/** The string or the string with holes ("{0} kişi") a node stands for; null for anything else. */
function wordsOf(node) {
  if (node.type === 'StringLiteral') return { text: node.value, args: [] };
  if (node.type === 'TemplateLiteral') {
    let text = '';
    node.quasis.forEach((q, i) => {
      text += q.value.cooked + (i < node.expressions.length ? `{${i}}` : '');
    });
    return { text, args: node.expressions };
  }
  return null;
}

/** Climbs out of what only picks or joins a value: a ? b : c, a ?? b, (a), a as T. */
function outerOf(path) {
  let p = path;
  for (;;) {
    const up = p.parentPath;
    if (!up) return p;
    if (up.isConditionalExpression() && p.key !== 'test') p = up;
    else if (up.isLogicalExpression()) p = up;
    else if (up.isTSAsExpression() || up.isTSSatisfiesExpression() || up.isTSNonNullExpression() || up.isParenthesizedExpression()) p = up;
    else if (up.isBinaryExpression({ operator: '+' })) p = up;
    else return p;
  }
}

const calleeName = (call) => {
  const c = call.node.callee;
  if (c.type === 'Identifier') return c.name;
  if ((c.type === 'MemberExpression' || c.type === 'OptionalMemberExpression') && !c.computed) return c.property.name;
  return '';
};

/**
 * What a string is there: 'same' (compared or a key: part of the program), 'code' (never words), 'shown' (surely read
 * by people), 'value' (words kept in a constant or passed on) or 'raw' (words the source keeps in Turkish).
 */
function roleOf(path) {
  const { node, parentPath: up } = path;
  if (path.findParent((p) => p.isTSType() || p.isTSEnumDeclaration())) return up.isTSLiteralType() ? 'same' : 'code';
  if (up.isImportDeclaration() || up.isExportDeclaration() || up.isImportExpression?.() || up.isDirective() || up.isTaggedTemplateExpression()) return 'code';
  if ((up.isObjectProperty() || up.isObjectMethod()) && up.node.key === node) return 'same';
  if ((up.isMemberExpression() || up.isOptionalMemberExpression()) && up.node.property === node) return 'same';
  if (up.isSwitchCase()) return 'same';
  if (up.isBinaryExpression() && SAME.has(up.node.operator)) return 'same';
  // ['a', 'b'].includes(x)
  if (up.isArrayExpression() && up.parentPath.isMemberExpression() && up.parentPath.node.object === up.node && LOOKUP.has(up.parentPath.node.property.name)) return 'same';
  // raw('…'), raw(['…']): kept in Turkish by the source itself (lib/i18n raw).
  if (path.findParent((p) => p.isCallExpression() && p.node.callee.type === 'Identifier' && p.node.callee.name === 'raw')) return 'raw';
  const out = outerOf(path);
  const at = out.parentPath;
  if (at.isBinaryExpression() && SAME.has(at.node.operator)) return 'same';
  if (at.isJSXExpressionContainer() || at.isJSXAttribute()) {
    const attr = at.isJSXAttribute() ? at : at.parentPath.isJSXAttribute() ? at.parentPath : null;
    if (!attr) return 'shown';
    const name = attr.node.name.name;
    return CODE_ATTR.test(name) ? 'code' : SHOWN_ATTR.test(name) ? 'shown' : 'value';
  }
  if ((at.isCallExpression() || at.isOptionalCallExpression() || at.isNewExpression()) && at.node.callee !== out.node) {
    const name = calleeName(at);
    if (LOOKUP.has(name)) return out.key === 0 && out.listKey === 'arguments' ? (TURKISH.test(wordsOf(node)?.text ?? '') ? 'same' : 'code') : 'value';
    if (LOG_CALL.has(name) || name === 'RegExp' || name === 'require') return 'code';
    const c = at.node.callee;
    if (c.type === 'MemberExpression' && c.object.type === 'Identifier' && c.object.name === 'console') return 'code';
    if (name === 'showAlert' || name === 'showToast') return 'shown';
  }
  return 'value';
}

/** Whether a string reads like words for people (the collector lists it; i18n/not-text.json takes the few it gets wrong). */
/** "%{0}": the sign's place differs by language. */
const PERCENT = /%\{\d+\}/;

/** Turkish words written with plain letters only: without them "5 dk", "sen" or " ile " would pass for code. */
const COMMON = /(?<![\p{L}\d/_:-])(dk|sn|sa|saat|saatte|dakika|saniye|ay|kez|adet|puan|puana|jeton|jetonluk|elmas|mesaj|mesaja|mikrofon|mikrofona|mikrofonda|koltuk|seviye|seviyede|seviyesiyle|seviyen|kilitli|favori|gerekli|gerekir|ile|ve|sen|sana|yok|bitti|sesli|arama|bekliyor|bekleniyor|kullan|tak|yaz|yap|ata|atama|son|kapak|hediye|ekle|ekledi|dedi|kart|el|eli|birini|birlikte|seriyle|kazanan|artan|azalan|sohbette|gidiyor|gitmiyor|istek|temizler|yer|kampanya|deneyim|prestij|belge|deneme|okey|biz|ilki|not|kopyala|manuel|komisyonu|rozeti|ikonu|balonu|talep|izin|ayar|kural|bozdurabilirsin|susturuldu|ses|bak|taleplerim|toplanan|toplam|merhaba|selam|reddedildi|devredildi|ajans|kapali|sohbet|benim|hafta|ikon|benzer|yazamaz|karakter|atamalar|kapsam|aile deneyimi|sira|lisans)(?![\p{L}/_-])/iu;
const CODE = /\p{L}:[^\s]|[&?=]\p{L}*=|\{\d+\}:|:\{\d|^[a-z]+=|deg\b|\dpx|\{$/u;

/** A single lower-case word ("sen", "jeton") may as well be an id: it is words only inside a sentence (fragmentOf). */
const BARE = /^[a-z]+$/;

/** Whether a bare word is a piece of a sentence: in a template, with a space to glue it, or the other half of a choice between words. */
function fragmentOf(path, text) {
  if (path.node.type === 'TemplateLiteral' || text !== text.trim()) return true;
  let top = path;
  while (top.parentPath && (top.parentPath.isConditionalExpression() || top.parentPath.isLogicalExpression() || top.parentPath.isParenthesizedExpression())) {
    if (top.parentPath.isConditionalExpression() && top.key === 'test') return false;
    top = top.parentPath;
  }
  if (top.parentPath?.isTemplateLiteral()) return true;
  if (top === path) return false;
  let words = false;
  top.traverse({
    'StringLiteral|TemplateLiteral'(p) {
      if (p.key !== 'test' && TURKISH.test(wordsOf(p.node).text)) words = true;
    },
  });
  return words;
}

function looksLikeWords(key, role) {
  if (PERCENT.test(key)) return true;
  if (COMMON.test(key) && !CODE.test(key)) return true;
  if (!LETTER.test(key.replace(/\{\d+\}/g, '')) || /rgba?\(|\dpx |^(Bearer|Accept|Content|Cache)[ -]/.test(key)) return false;
  if (TURKISH.test(key)) return true;
  const bare = key.replace(/\{\d+\}/g, '').trim();
  if (/^(https?:|[a-z]+:\/\/|\/|#|@|\.|data:)/.test(bare) || /[<>{}=;]|^[\w-]+\.[\w.]+$|_/.test(bare)) return false;
  if (role === 'shown') return /[A-Za-z]{2}/.test(bare) && !/^[a-z-]+$/.test(bare) ? true : / /.test(key) && /[A-Za-z]{2}/.test(bare);
  return /^[^A-Za-z]*[A-Z][a-z]+([ ,.!?…·:'’-]+[A-Za-z0-9{}]+)*[.?!…]?$/.test(key) || /[a-z]{2,} [a-z]{2,}/.test(key);
}

/** The children of an element that make one sentence: text with values or nested elements in it. Null when there is nothing to join. */
function sentenceOf(node) {
  const parts = [];
  let words = false;
  let holes = 0;
  for (const c of node.children) {
    if (c.type === 'JSXText') {
      const s = jsxText(c.value);
      if (s) parts.push(s);
      if (LETTER.test(s) || /%$/.test(s)) words = true;
    } else if (c.type === 'JSXExpressionContainer') {
      if (c.expression.type === 'JSXEmptyExpression') continue;
      if (c.expression.type === 'StringLiteral') parts.push(c.expression.value);
      else {
        parts.push(c.expression);
        holes++;
      }
    } else if (c.type === 'JSXElement' || c.type === 'JSXFragment') {
      parts.push(c);
      holes++;
    } else return null;
  }
  if (!words || !holes) return null;
  const args = [];
  let text = '';
  for (const p of parts) {
    if (typeof p === 'string') text += p;
    else {
      text += `{${args.length}}`;
      args.push(p);
    }
  }
  return { text, args };
}

module.exports = { LETTER, TURKISH, jsxText, trimmed, wordsOf, roleOf, looksLikeWords, sentenceOf, fragmentOf, BARE };
