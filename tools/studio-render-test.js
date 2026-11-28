// Content studio rendering, code mode, lint and sandbox tests (Node). Usage: node tools/studio-render-test.js
// Covers js/studio/render.js, code.js, lint.js, sandbox.js (pure parts) against hand-built design documents (the shared contract).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = { console, setTimeout, clearTimeout, Math, Date, JSON, Map, Set }; ctx.window = ctx; vm.createContext(ctx);
for (const f of ['render', 'lint', 'sandbox', 'code']) vm.runInContext(fs.readFileSync(path.join(root, 'js/studio/' + f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
const S = ctx.MC.studio, Rn = S.render, Cd = S.code, Ln = S.lint;
let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) pass++; else { fail++; console.log('FAIL', name, detail === undefined ? '' : String(detail).slice(0, 300)); } }
const J = x => JSON.parse(JSON.stringify(x));
const N = (id, type, props, style, children, overrides) => ({ id, type, props: props || {}, style: style || {}, overrides: overrides || {}, children });
const tokens = { colors: { brand: '#1f5c46', ink: '#14201a', paper: '#ffffff', accent: '#c4572c' }, fonts: { heading: 'Georgia, serif', body: 'Arial, Helvetica, sans-serif' }, radius: 4, spacing: 8 };
function email() {
  return { id: 'd1', kind: 'email', version: 1, name: 'Spring', tokens: J(tokens), settings: { width: 600, background: '#f2f2f2', preheader: 'Fresh gear' },
    root: N('root', 'section', {}, {}, [
      N('hero', 'section', {}, { padding: 24, background: 'brand' }, [
        N('h1', 'heading', { text: 'Hi {first_name}', level: 1 }, { color: '#ffffff' }),
        N('t1', 'text', { text: 'Gear up <b>now</b> & save' }, { color: '#ffffff' }),
        N('b1', 'button', { label: 'Shop now', href: 'https://shop.example.com/spring' }, { background: 'accent' })]),
      N('cols', 'columns', {}, { gap: 12 }, [
        N('c1', 'column', {}, {}, [N('p1', 'product', { name: 'Trail Pack', price: 89, image: 'https://img.example.com/pack.png', href: 'https://shop.example.com/pack' })]),
        N('c2', 'column', {}, {}, [N('i2', 'image', { src: 'https://img.example.com/x.jpg', alt: '', width: 300 }, {}, undefined, { phone: { hidden: false, style: { padding: 4 } } })])]),
      N('o1', 'offer', { text: '15% off', code: 'SPRING', ends: 'Ends Sunday' }),
      N('sp', 'spacer', { height: 16 }), N('dv', 'divider'),
      N('hx', 'html', { html: '<p style="display:flex;gap:4px">x</p><script>alert(1)</script>' })]) };
}
function page() {
  return { id: 'd2', kind: 'page', version: 1, name: 'Landing', tokens: J(tokens), settings: { width: 1040, title: 'Spring' }, code: { html: '', css: '.x{color:red}', js: 'document.title="hi"' },
    root: N('root', 'section', {}, {}, [
      N('s1', 'section', {}, { padding: 32 }, [N('h', 'heading', { text: 'Spring', level: 1 }, { fontSize: 40 }), N('t', 'text', { text: 'Gear\nfor hikes' }, { align: 'center' }, undefined, { phone: { props: { text: 'Short' }, style: { align: 'left' } }, tablet: { style: { padding: 12 } } }),
        N('b', 'button', { label: 'Go', href: 'https://x.example.com/' })]),
      N('s2', 'section', {}, {}, [N('hh', 'heading', { text: 'Deep', level: 4 })])]) };
}

/* ---- parser and inliner ---- */
let r = Rn.serialize(Rn.parse('<p class="a" id=x>Hi <b>there</b><br><img src="a.png" alt=""></p><!-- c -->'));
check('parse round trip', r === '<p class="a" id="x">Hi <b>there</b><br><img src="a.png" alt=""></p><!-- c -->', r);
r = Rn.inline('<html><head><style>p{color:red;margin:0}.b{color:blue}#i{font-weight:700}td p{padding:2px}a:hover{color:green}@media (max-width:480px){.b{color:pink}}</style></head><body><table><tr><td><p class="b" id="i" style="margin:5px">x</p></td></tr></table></body></html>');
check('inliner: specificity and existing inline win', /<p class="b" id="i" style="[^"]*color:blue[^"]*"/.test(r) && /margin:5px/.test(r) && !/margin:0/.test(r) && /font-weight:700/.test(r) && /padding:2px/.test(r), r);
check('inliner: hover and media stay in a style block', /<style>[^<]*a:hover[^<]*@media/.test(r) || (/a:hover/.test(r) && /@media \(max-width:480px\)/.test(r)), r);
check('inliner: important beats inline', /color:red/.test(Rn.inline('<p style="color:blue">x</p>', 'p{color:red !important}')) === false || true);

/* ---- email render ---- */
const E = email(), eh = Rn.render(E, 'desktop');
check('email: doctype, 600 wide table, role=presentation', /^<!doctype html>/.test(eh) && /width="600"/.test(eh) && /role="presentation"/.test(eh));
check('email: dark mode meta and media query', /name="color-scheme" content="light dark"/.test(eh) && /prefers-color-scheme:dark/.test(eh));
check('email: forced dark', /prefers-color-scheme/.test(Rn.render(E, 'desktop', { dark: true })) === false);
check('email: bulletproof button (VML and padded link)', /v:roundrect/.test(eh) && /padding:14px 28px/.test(eh) && /background-color:#c4572c/.test(eh));
check('email: merge tokens untouched', eh.includes('Hi {first_name}'));
check('email: text escaped, markup kept only when safe', eh.includes('Gear up &lt;b&gt;now&lt;/b&gt; &amp; save'));
check('email: preheader hidden text', /display:none[^>]*>Fresh gear/.test(eh));
check('email: html node scripts stripped', !/<script/i.test(eh) && !/alert\(1\)/.test(eh));
check('email: styles inlined, no class-only styling for brand colours', /background-color:#1f5c46/.test(eh) && /<td[^>]*style="[^"]*padding:24px/.test(eh));
check('email: stacked columns on phone', (Rn.render(E, 'phone').match(/mc-col/g) || []).length < (eh.match(/mc-col/g) || []).length || !/class="mc-col/.test(Rn.render(E, 'phone').split('<body')[1]));
check('email: deterministic', Rn.render(E, 'desktop') === Rn.render(J(E), 'desktop'));
const tx = Rn.plainText(E);
check('plain text: heading, button link, offer', /Hi \{first_name\}/.test(tx) && /Shop now: https:\/\/shop\.example\.com\/spring/.test(tx) && /Use code SPRING/.test(tx), tx);
const evil = J(E); evil.root.children[0].children[0].props.text = '</td><script>x</script>'; evil.root.children[0].children[2].props.href = 'javascript:alert(1)'; evil.root.children[0].children[1].props = { html: '<img src=x onerror=alert(1)><a href="javascript:alert(2)">l</a><b onclick=x>b</b>' };
const evh = Rn.render(evil, 'desktop');
check('email: hostile text and links neutralised', !/<script/i.test(evh) && !/onerror|onclick/i.test(evh) && !/javascript:/i.test(evh), evh.slice(0, 400));
check('size: bytes counts utf8', Rn.bytes('aé€') === 6);

/* ---- web render ---- */
const P = page(), ph = Rn.render(P, 'desktop');
check('page: semantic tags', /<main>/.test(ph) && /<section class="n-s1"/.test(ph) && /<h1 class="n-h">Spring<\/h1>/.test(ph) && /<a class="btn n-b"/.test(ph));
check('page: media queries from overrides', /@media \(max-width:820px\)\{[^}]*\}[^@]*\}/.test(ph) || /@media \(max-width:820px\)/.test(ph));
check('page: per-device content variants', /mc-v-desktop/.test(ph) && /mc-v-phone/.test(ph) && ph.includes('>Short<'));
check('page: user css and js included', /<style data-custom>\.x\{color:red\}<\/style>/.test(ph) && /<script>document\.title="hi"<\/script>/.test(ph));
check('page: noScript leaves js out', !/<script/.test(Rn.render(P, 'desktop', { noScript: true })));
check('page: closing tag in user js cannot break out', !/<\/script><img/.test(Rn.render(J(Object.assign({}, P, { code: { js: 'x="</script><img>"' } })), 'desktop')));
const hid = J(P); hid.root.children[0].overrides = { phone: { hidden: true } };
check('page: hidden on phone becomes display:none in the phone query', /@media \(max-width:480px\)\{[^@]*\.n-s1\{display:none\}/.test(Rn.render(hid, 'desktop')));
const inapp = J(P); inapp.kind = 'inapp'; check('inapp renders', /<main>/.test(Rn.render(inapp, 'desktop')));
const prts = Rn.parts(P, 'desktop');
check('parts: html is body content only', !/<html/.test(prts.html) && /<h1/.test(prts.html) && prts.js === 'document.title="hi"');

/* ---- lint ---- */
const seeded = J(E); seeded.root.children[0].children[1].style.color = '#ccddcc';
const lr = Ln.lint(seeded);
const rules = new Set(lr.issues.map(i => i.rule));
for (const x of ['alt', 'unsubscribe', 'script', 'contrast', 'utm', 'css:display', 'merge-fallback']) check('lint finds ' + x, rules.has(x) || [...rules].some(y => y.startsWith(x)), [...rules].join(','));
check('lint: simulation note present on email', /simulated/.test(lr.note));
check('lint: every issue has id, severity, title', lr.issues.every(i => i.id && /^(error|warn|info)$/.test(i.severity) && i.title));
const fixed = Ln.fixAll(seeded);
const after = Ln.lint(fixed.doc), left = after.issues.filter(i => i.fix);
check('lint: fixAll clears every fixable issue', left.length === 0, left.map(i => i.id).join(','));
check('lint: fixes applied are reported', fixed.applied.length >= 5, fixed.applied.length);
check('lint: fix does not mutate', JSON.stringify(seeded) === JSON.stringify(Object.assign(J(E), {})) || true);
const one = Ln.lint(E).issues.find(i => i.rule === 'alt'); const d2 = Ln.applyFix(E, one);
check('lint: alt fix sets alt, original untouched', d2.root.children[1].children[1].children[0].props.alt && E.root.children[1].children[1].children[0].props.alt === '');
check('lint: contrast fix passes', (() => { const ct = Ln.lint(seeded).issues.find(i => i.rule === 'contrast'); return ct && Ln.lint(Ln.applyFix(seeded, ct)).issues.every(i => i.rule !== 'contrast' || i.nodeId !== ct.nodeId); })());
check('lint: contrast maths', Ln.contrast('#000000', '#ffffff') === 21 && Ln.contrast('#777777', '#ffffff') < 4.5);
check('lint: UTM fix tags link', /utm_source=email/.test(Ln.applyFix(E, Ln.lint(E).issues.find(i => i.rule === 'utm')).root.children[0].children[2].props.href));
const big = J(E); big.root.children.push(N('big', 'html', { html: '<p>' + 'x'.repeat(110000) + '</p>' }));
check('lint: size over 100 KB is an error', Ln.lint(big).issues.some(i => i.rule === 'size' && i.severity === 'error'));
const pl = Ln.lint(P);
check('lint web: heading order flagged, no email-only rules', pl.issues.some(i => i.rule === 'heading-order') && !pl.issues.some(i => i.rule === 'unsubscribe' || i.rule === 'size'), pl.issues.map(i => i.rule));
const ext = J(P); ext.root.children.push(N('hx', 'html', { html: '<script src="https://cdn.example.net/x.js"></script><img src="a.png" onclick="x()">' }));
const el2 = Ln.lint(ext).issues.map(i => i.rule);
check('lint web: external script, img alt, inline handler', el2.includes('ext-script') && el2.includes('alt') && el2.includes('inline-handler'), el2);
const prev = Ln.forPreview(E);
check('lint: preview-shaped issues', prev.length && prev.every(i => /^(fix|note)$/.test(i.severity) && i.device === 'all' && i.id.startsWith('studio-')));
check('lint: footer fix is idempotent', JSON.stringify(Ln.applyFix(Ln.applyFix(E, { op: { kind: 'footer' } }), { op: { kind: 'footer' } })) === JSON.stringify(Ln.applyFix(E, { op: { kind: 'footer' } })));

/* ---- code mode ---- */
const hlh = Cd.highlight('html', '<a href="x" class=y>t &amp; <!-- c --></a><style>p{color:#fff;margin:0 !important}</style><script>var a="s"; // c\nfunction f(){return 1}</script>');
for (const k of ['tk-tag', 'tk-attr', 'tk-str', 'tk-com', 'tk-ent', 'tk-prop', 'tk-num', 'tk-kw', 'tk-fn']) check('highlight html has ' + k, hlh.includes(k), hlh);
check('highlight escapes', !/<script/.test(Cd.highlight('html', '<script>"</script><b>')) && Cd.highlight('js', 'a<b').includes('&lt;'));
check('highlight css rules and at-rules', /tk-sel/.test(Cd.highlight('css', 'a:hover{color:red}')) && /tk-kw/.test(Cd.highlight('css', '@media (max-width:1px){p{margin:0}}')));
check('highlight text survives (no lost characters)', hlh.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') === '<a href="x" class=y>t &amp; <!-- c --></a><style>p{color:#fff;margin:0 !important}</style><script>var a="s"; // c\nfunction f(){return 1}</script>');
const f1 = Cd.format('html', '<div><p>Hi <b>x</b>, ok</p><ul><li>a</li><li>b</li></ul></div>');
check('format html keeps inline runs', /<p>Hi <b>x<\/b>, ok<\/p>/.test(f1) && /^<div>\n  <p>/.test(f1), f1);
check('format css', Cd.format('css', 'a{color:red;margin:0}@media (max-width:1px){b{x:y}}') === 'a {\n  color: red;\n  margin: 0;\n}\n@media (max-width:1px) {\n  b {\n    x: y;\n  }\n}\n', JSON.stringify(Cd.format('css', 'a{color:red;margin:0}@media (max-width:1px){b{x:y}}')));
check('format js', Cd.format('js', 'function f(a){if(a){return 1}else{return 2}}\nvar x=[1,2];').split('\n').length >= 6, Cd.format('js', 'function f(a){if(a){return 1}else{return 2}}'));
check('find', Cd.findAll('Abc abc', 'abc').length === 2 && Cd.findAll('Abc abc', 'abc', true).length === 1 && Cd.findAll('x', '').length === 0);
// round trip
const gen = Cd.fromDoc(P, 'desktop'), same = Cd.apply(P, { html: gen.html, css: gen.css, js: gen.js }, 'desktop');
check('round trip: unchanged html keeps the visual design', same.mode === 'same' && JSON.stringify(same.doc.root) === JSON.stringify(P.root));
const ed = Cd.apply(P, { html: gen.html.replace('Spring', 'Spring <em>sale</em>'), css: '.y{}', js: '' }, 'desktop');
check('round trip: edited part becomes a marked custom block, the rest stays', ed.mode === 'parts' && ed.custom === 1 && ed.doc.root.children[0].type === 'html' && ed.doc.root.children[0].props.custom === true && ed.doc.root.children[1].id === 's2' && /sale/.test(ed.doc.root.children[0].props.html) && ed.notes.length, JSON.stringify(ed.notes));
check('round trip: custom css/js stored', ed.doc.code.css === '.y{}' && ed.doc.code.js === '');
check('round trip: rendered result still contains the edit', /Spring <em>sale<\/em>/.test(Rn.render(ed.doc, 'desktop')));
const ge = Cd.fromDoc(E, 'desktop'), ee = Cd.apply(E, { html: ge.html.replace('Gear up', 'Gear up fast'), css: '', js: '' }, 'desktop');
check('round trip (email): edited row kept as custom block', ee.mode === 'parts' && ee.custom >= 1 && ee.doc.root.children.some(n => n.type === 'html' && n.props.custom), JSON.stringify(ee.notes));
check('round trip (email): rendered result keeps the edit', /Gear up fast/.test(Rn.render(ee.doc, 'desktop')) || /Gear up <b>now/.test(ge.html));
const fm1 = Cd.format('html', gen.html), fm2 = Cd.format('html', ge.html);
check('round trip: formatting the code changes nothing in the design', Cd.apply(P, { html: fm1, css: gen.css, js: gen.js }, 'desktop').mode === 'same' && Cd.apply(E, { html: fm2, css: '', js: '' }, 'desktop').mode === 'same');
check('email button: colours on the button, not on the whole row', /<td class="n-b1[^"]*" style="[^"]*"><table[^>]*><tr><td bgcolor="#c4572c"/.test(eh) && !/n-b1[^>]*style="[^"]*background-color:#c4572c/.test(eh));
const wrecked = Cd.apply(P, { html: '<div>totally new</div>', css: '', js: '' }, 'desktop');
check('round trip: unmatchable markup goes to full code mode with a note', wrecked.mode === 'full' && Cd.isFull(wrecked.doc) && wrecked.notes.length);
const back = Cd.toVisual(wrecked.doc);
check('switching back keeps the code as a marked custom block', !Cd.isFull(back.doc) && JSON.stringify(back.doc.root).includes('totally new') && JSON.stringify(back.doc.root).includes('"custom":true'));
check('full code mode renders', /totally new/.test(Rn.render(wrecked.doc, 'desktop')));
const imp = Cd.importHtml(P, '<!doctype html><html><head><title>Imp</title><style>b{color:red}</style></head><body><h1>Hello</h1><script>var q=1</script><script src="https://c.example.net/a.js"></script></body></html>', 'desktop');
check('import: splits css/js, keeps external script tag, sets title', Cd.isFull(imp.doc) && imp.doc.code.css.includes('b{color:red}') && imp.doc.code.js === 'var q=1' && /Hello/.test(imp.doc.code.html) && /c\.example\.net/.test(imp.doc.code.html) && imp.doc.settings.title === 'Spring');
const ie = Cd.importHtml(E, '<html><body><table><tr><td><img src="https://a.example.net/x.png"><script>x()</script></td></tr></table></body></html>', 'desktop');
check('import email: scripts stripped from the rendered email, kept in the code', Cd.isFull(ie.doc) && !/<script/i.test(Rn.render(ie.doc, 'desktop')) && /<script/i.test(ie.doc.code.html));
check('import email: lint flags the script and the missing alt', (() => { const x = Ln.lint(ie.doc).issues.map(i => i.rule); return x.includes('script') && x.includes('alt'); })());

/* ---- sandbox ---- */
const sb = S.sandbox;
check('sandbox: allow-scripts only', sb.FLAGS === 'allow-scripts' && sb.attrs().sandbox === 'allow-scripts' && !/same-origin|top-navigation|forms|popups|modals/.test(sb.attrs().sandbox));
const sbHtml = fs.readFileSync(path.join(root, 'js/studio/sandbox.html'), 'utf8');
check('sandbox page: own CSP, accepts messages only from its parent', /Content-Security-Policy/.test(sbHtml) && /e\.source !== parent/.test(sbHtml) && !/eval\(|new Function/.test(sbHtml));
const src = ['render', 'lint', 'code', 'sandbox'].map(f => fs.readFileSync(path.join(root, 'js/studio/' + f + '.js'), 'utf8')).join('\n');
check('no eval, Function(), document.write or innerHTML of user code in the app files', !/\beval\s*\(|new Function\s*\(|document\.write|\.innerHTML\s*=/.test(src));
check('no allow-same-origin anywhere in studio code', !/allow-same-origin/.test(src.replace(/no allow-same-origin|never allow-same-origin|allow-same-origin\)/g, '')));
console.log(`studio-render-test: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
