/* Marketing Cloud - content studio sandbox (Phase 5b, lane S2): MC.studio.sandbox and the <Sandbox> frame.
   Every preview of user HTML, CSS or JavaScript is drawn in an iframe with sandbox="allow-scripts" and nothing else: not
   the same-origin flag (the page gets an opaque origin, so it cannot read the app's storage, cookies, DOM, API or other pages),
   no top navigation, no forms, no popups, no modals. The app never evals user code in its own context.
   How the HTML gets in: the first idea was srcdoc, but a srcdoc frame inherits the app's own Content-Security-Policy, which
   forbids inline styles and scripts, so previews would be unstyled and scripts dead. Instead the frame loads the static page
   js/studio/sandbox.html (it carries its own, more open, policy that applies only inside the frame) and the app posts the
   document to it with postMessage after the frame says it is ready. index.html allows frame-src 'self' for this.
   Pure parts (attributes, the message names) load in Node. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var B = S.sandbox = S.sandbox || {};

  // The only sandbox flag. Anything more (same-origin, forms, popups, top navigation, modals) is a security bug.
  B.FLAGS = 'allow-scripts';
  B.PAGE = 'js/studio/sandbox.html';
  B.src = function () { return B.PAGE + '?v=' + encodeURIComponent((MC.BUILD || '0')); };
  // The attributes every preview frame carries.
  B.attrs = function (extra) {
    var a = { sandbox: B.FLAGS, src: B.src(), referrerPolicy: 'no-referrer', loading: 'eager', allow: '' };
    if (extra) for (var k in extra) a[k] = extra[k];
    return a;
  };

  if (!MC.html || !window.React) return;
  var React = window.React, h = MC.html;

  // <Sandbox html width height title scale onDrawn id className>  one frame per distinct html (a new document remounts the frame).
  function Sandbox(p) {
    var ref = React.useRef(null), au = React.useState(640), auto = au[0], setAuto = au[1], key = p.html ? String(p.html.length) + ':' + hashStr(p.html) : 'empty';
    React.useEffect(function () {
      function onMsg(e) {
        var f = ref.current;
        if (!f || e.source !== f.contentWindow || !e.data || typeof e.data !== 'object') return;   // only our own frame
        if (e.data.mcSandbox === 'ready') { try { f.contentWindow.postMessage({ mcSandbox: 'render', html: String(p.html || '') }, '*'); } catch (x) { /* frame gone */ } }
        else if (e.data.mcSandbox === 'drawn' && p.onDrawn) p.onDrawn();
        else if (e.data.mcSandbox === 'size' && !p.height && typeof e.data.h === 'number') setAuto(Math.max(120, Math.min(4000, Math.ceil(e.data.h))));
      }
      window.addEventListener('message', onMsg);
      return function () { window.removeEventListener('message', onMsg); };
    }, [key]);
    var w = p.width || '100%', ht = p.height || auto, sc = p.scale || 1;
    var style = { width: w, height: ht, border: 0, background: '#fff', display: 'block' };
    if (sc !== 1) { style.transform = 'scale(' + sc + ')'; style.transformOrigin = '0 0'; }
    return h`<iframe ref=${ref} key=${key} id=${p.id} className=${'sb-frame' + (p.className ? ' ' + p.className : '')} title=${p.title || 'Preview'} sandbox=${B.FLAGS} src=${B.src()} style=${style} referrerPolicy="no-referrer" />`;
  }
  function hashStr(s) { var x = 5381; for (var i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return (x >>> 0).toString(36); }
  MC.ui = MC.ui || {};
  MC.ui.Sandbox = B.Frame = Sandbox;
})();
