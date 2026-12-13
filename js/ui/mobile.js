/* Phone layer (mobile round, lane A): tells CSS how tall the screen really is when the on-screen keyboard is up.
   Sets --kb (keyboard height, px) and --vvh (visible height) on <html> and the class kb-open, so bottom sheets sit above the keyboard
   and the bottom bar steps aside while you type. UI only: nothing here touches the world or the action log. */
(function () {
  'use strict';
  var vv = window.visualViewport;
  if (!vv || !document.documentElement) return;
  var root = document.documentElement, last = -1;
  function set() {
    var kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    if (kb === last) return;
    last = kb;
    root.style.setProperty('--kb', kb + 'px');
    root.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    root.classList.toggle('kb-open', kb > 120);
    if (kb > 120 && document.activeElement && document.activeElement.scrollIntoView && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
      try { document.activeElement.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
    }
  }
  vv.addEventListener('resize', set);
  vv.addEventListener('scroll', set);
  set();
})();
