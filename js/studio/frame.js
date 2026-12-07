/* Marketing Cloud - MC.studio.ChannelFrame (P9-C, AUDIT-UX-2 M-3): one preview frame for every channel, used by the studio preview, the channel
   studio and anywhere else a design is shown. kind: 'inapp' (a phone with the app dimmed behind and a close control), 'web' (a browser with the page
   dimmed and a close control, placement top/centre/bottom), 'email' (an inbox row, the sender, subject and preheader above the message; dark toggle),
   'sms' (lock-screen notification) and 'page' (a browser window). `dark` shows the dark inbox or dark app. It only draws: children are the content. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React;
  if (!React || !MC.html) return;
  var h = MC.html;
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function Dim() { return h`<div className="cf-app" aria-hidden="true"><span className="cf-bar cf-bar--1"></span><span className="cf-bar cf-bar--2"></span><span className="cf-bar cf-bar--3"></span><span className="cf-bar cf-bar--4"></span></div>`; }
  /* Lane D: layout ('modal'|'corner'|'top'|'bottom'|'full' for web, 'modal'|'full'|'slideup'|'banner' in-app) and close ({ button: 'x'|'text'|'none', label }) draw the
     chosen layout and close control. Without them the frame is the old centred card with an x. */
  var PLACE = { modal: 'center', corner: 'corner', top: 'top', bottom: 'bottom', full: 'full', slideup: 'bottom', banner: 'top' };
  var SAYS = { modal: 'in the middle', corner: 'in the corner', top: 'as a bar at the top', bottom: 'as a bar at the bottom', full: 'over the whole screen', slideup: 'sliding up from the bottom', banner: 'as a bar at the top' };
  function CloseX(p) { var c = p.close; return !c || c.button === 'none' || c.button === 'text' ? null : h`<span className="cf-close" aria-hidden="true" title=${p.title}>${'\u00d7'}</span>`; }
  function CloseText(p) { var c = p.close; return c && c.button === 'text' ? h`<p className="cf-nothanks" aria-hidden="true">${c.label || 'No thanks'}</p>` : null; }
  S.ChannelFrame = function ChannelFrame(p) {
    var kind = p.kind, dark = !!p.dark, place = p.layout && PLACE[p.layout] || p.placement || (kind === 'inapp' ? 'center' : 'top'), lay = p.layout ? ' cf-l-' + p.layout : '';
    if (p.layout && (kind === 'inapp' || kind === 'web')) {
      var app = kind === 'inapp';
      return h`<div className=${cx('cf', 'cf-lay', app ? 'cf-inapp' : 'cf-web', dark && 'is-dark')} role="group" aria-label=${(app ? 'In-app message on a phone' : 'Web pop-up in a browser') + ', ' + SAYS[p.layout]}>
        <div className=${app ? 'cf-phone' : 'cf-browser'}>${app ? h`<div className="cf-status" aria-hidden="true"><span>9:41</span><span>5G</span></div>` : h`<div className="cf-chrome" aria-hidden="true"><span></span><span></span><span></span><em>${p.host || 'fernway.co'}</em></div>`}<${Dim} />
          <div className=${cx('cf-scrim', 'is-' + place + lay)}><div className=${cx('cf-card', !app && 'cf-card--wide')}>${p.close && p.close.drawn ? null : h`<${CloseX} close=${p.close} title=${app ? 'The close control people tap' : 'The close control people click'} />`}${p.children}${p.close && p.close.drawn ? null : h`<${CloseText} close=${p.close} />`}</div></div></div>
        <p className="cf-note">${p.note || 'The ' + (app ? 'app' : 'page') + (p.layout === 'modal' || p.layout === 'full' ? ' is dimmed behind it. It shows ' : ' stays as it is. It shows ') + SAYS[p.layout] + '. A simulated preview; nothing is sent.'}</p></div>`;
    }
    if (kind === 'inapp') {
      return h`<div className=${cx('cf', 'cf-inapp', dark && 'is-dark')} role="group" aria-label="In-app message on a phone, the app dimmed behind it">
        <div className="cf-phone"><div className="cf-status" aria-hidden="true"><span>9:41</span><span>5G</span></div><${Dim} /><div className=${cx('cf-scrim', 'is-' + place)}><div className="cf-card"><span className="cf-close" aria-hidden="true" title="The close control people tap">${'\u00d7'}</span>${p.children}</div></div></div>
        <p className="cf-note">${p.note || 'The app is dimmed behind the message. People close it with the x. A simulated preview; nothing is sent.'}</p></div>`;
    }
    if (kind === 'web') {
      return h`<div className=${cx('cf', 'cf-web', dark && 'is-dark')} role="group" aria-label="Web pop-up in a browser, the page dimmed behind it">
        <div className="cf-browser"><div className="cf-chrome" aria-hidden="true"><span></span><span></span><span></span><em>${p.host || 'fernway.co'}</em></div><${Dim} /><div className=${cx('cf-scrim', 'is-' + place)}><div className="cf-card cf-card--wide"><span className="cf-close" aria-hidden="true" title="The close control people click">${'\u00d7'}</span>${p.children}</div></div></div>
        <p className="cf-note">${p.note || 'The page is dimmed behind the pop-up. It shows ' + (place === 'bottom' ? 'at the bottom' : place === 'top' ? 'at the top' : 'in the middle') + ' and closes with the x. A simulated preview.'}</p></div>`;
    }
    if (kind === 'email') {
      return h`<div className=${cx('cf', 'cf-email', dark && 'is-dark')} role="group" aria-label=${(dark ? 'Dark' : 'Light') + ' inbox with the message open'}>
        <div className="cf-inbox"><span className="cf-av" aria-hidden="true">${String(p.sender || 'F').charAt(0)}</span><div><strong>${p.sender || 'Your brand'}</strong><span className="cf-subj">${p.subject || ''}</span><span className="cf-pre">${p.preheader || ''}</span></div></div>
        <div className="cf-mail">${p.children}</div></div>`;
    }
    if (kind === 'sms') {
      return h`<div className=${cx('cf', 'cf-lock', dark && 'is-dark')} role="group" aria-label="Text message on a lock screen"><div className="cf-lockscreen"><p className="cf-time" aria-hidden="true">9:41</p><div className="cf-notif"><div className="cf-notif-h"><strong>${p.sender || 'Your brand'}</strong><span>now</span></div><p>${p.text || ''}</p></div></div>
        <p className="cf-note">The lock screen shows the first lines. A simulated preview.</p></div>`;
    }
    return h`<div className=${cx('cf', 'cf-page', dark && 'is-dark')} role="group" aria-label="Page in a browser"><div className="cf-browser"><div className="cf-chrome" aria-hidden="true"><span></span><span></span><span></span><em>${p.host || 'fernway.co'}</em></div><div className="cf-pagebody">${p.children}</div></div></div>`;
  };
})();
