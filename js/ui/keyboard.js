/* Marketing Cloud - the on-screen keyboard (the phone layer). On iOS the keyboard covers the bottom of the layout viewport instead
   of resizing it, so fixed sheets and the builders would sit under it. The visual viewport knows: --kb is the height of whatever covers
   the bottom (0 when nothing does, and on browsers that resize the page themselves: interactive-widget=resizes-content), and
   <html data-kb> is set while it is up. css/mobile.css lifts the builders, sheets and drawers by --kb and hides the bottom bar.
   A focused field is kept in view above it. Nothing here changes state or logs anything. */
(function () {
  'use strict';
  var vv = window.visualViewport, root = document.documentElement;
  if (!vv || !root) return;
  var last = -1;
  function update() {
    var kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    if (kb < 60) kb = 0;   /* browser chrome sliding in and out is not a keyboard */
    if (kb === last) return;
    last = kb;
    root.style.setProperty('--kb', kb + 'px');
    root.style.setProperty('--vvh', Math.round(vv.height) + 'px');   /* visible height, for full-height sheets */
    if (kb) root.setAttribute('data-kb', ''); else root.removeAttribute('data-kb');
    root.classList.toggle('kb-open', !!kb);
  }
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  document.addEventListener('focusin', function (e) {
    var t = e.target;
    if (!t || !(/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    window.setTimeout(function () { update(); if (root.hasAttribute('data-kb') && t.scrollIntoView) { try { t.scrollIntoView({ block: 'center' }); } catch (err) { /* detached */ } } }, 300);
  });
  update();
})();
