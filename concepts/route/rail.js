// Shared minimal icon rail (names on hover), injected into each concept.
const ICONS = {
  plus:'<path d="M12 5v14M5 12h14"/>', home:'<path d="M4 11l8-6 8 6v8h-5v-5H9v5H4z"/>', goal:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
  inbox:'<path d="M4 13l2.5-7h11L20 13v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>', camp:'<path d="M4 10v4h3l7 4V6L7 10z"/><path d="M17 9a4 4 0 010 6"/>',
  aud:'<circle cx="9" cy="9" r="3"/><circle cx="16.5" cy="10" r="2.5"/><path d="M3.5 19a5.5 5.5 0 0111 0M14 19a4 4 0 017 0"/>',
  data:'<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>',
  pen:'<path d="M5 19l1-4 10-10 3 3-10 10z"/>', chart:'<path d="M5 19V9M10 19V5M15 19v-7M20 19H3"/>', team:'<circle cx="12" cy="5" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M12 7L5 16M12 7l7 9M7 18h10"/>'
};
function rail(cls) {
  const items = [['plus','New'],['home','Home',1],['goal','Goals'],['inbox','Approvals',0,2],['camp','Campaigns'],['aud','Audiences'],['data','Data'],['pen','Content'],['chart','Results'],['team','Agents']];
  return `<nav class="${cls}" aria-label="Main">` + items.map(([i,n,on,badge]) =>
    `<a href="#" class="${on?'on':''}" aria-label="${n}" title="${n}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[i]}</svg>${badge?`<b>${badge}</b>`:''}</a>`).join('') + '</nav>';
}
document.querySelectorAll('[data-rail]').forEach(el => el.outerHTML = rail(el.dataset.rail));
