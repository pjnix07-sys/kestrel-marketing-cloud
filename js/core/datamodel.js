/* Marketing Cloud - MC.datamodel: the data model, mappings, identity rules, quality, governance and destinations (Phase 8, lane P8D;
   docs/research/data-management.md stages 0 to 2). Owned by the Data Architect (js/agents/architect.js); the Data & Deliverability Steward
   watches the health side.

   Reading API (pure functions of the world passed in; never the live store). Exposed early so forms, audiences, reports and agents read
   attributes from one place:
     MC.datamodel.objects(world)               -> [{ key, name, kind:'core'|'custom', description, primaryKey, status, rows, updated, fieldCount, sample }]
     MC.datamodel.attributes(world, objectKey) -> [{ ref:'people.tier', object, key, name, type, description, required, enum, label, purposes,
                                                     usable, source, fill, status:'published'|'draft', core }]
     MC.datamodel.attribute(world, ref)        -> one attribute or null (ref is 'object.key'; a bare people key such as 'tier' also works)
     MC.datamodel.relationships(world)         -> [{ id, from, to, fromField, toField, cardinality, label, status }]
     MC.datamodel.events(world)                -> [{ key, name, description, props:[{key,type}], source, inUse:[{kind,id,name}], count }]
     MC.datamodel.isUsable(world, ref, use?)   -> true when the field is reviewed and may be used for use 'audience' (default) | 'message' | 'form' |
                                                  'agent' | 'destination'. Unreviewed and Credentials fields are never usable. Called with one argument
                                                  isUsable(ref), the built-in defaults are used (no workspace state).
   Logged catalog actions (state is world.datamodel; every edit goes through them so replay reproduces it):
     model/define-object, model/add-field, model/change-field, model/remove-field, model/remove-object, model/relate, model/unrelate,
     model/event, model/event-remove, model/trait, model/load-rows, model/publish, model/discard, model/restore,
     label/set, map/set, contract/set, identity/rule, identity/decide, destination/define, destination/remove, destination/run,
     quality/replay, quality/drop, data/run, destination/retry-reject (P9-E). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var DM = MC.datamodel = MC.datamodel || {};
  var assign = Object.assign;
  var EMPTY_LIST = [];

  /* ---------------- small helpers ---------------- */
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clean(s, n) { return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : ''; }
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function plural(n, a, b) { return fmtNum(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function fmtNum(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function C() { return MC.catalog; }
  function sorted(o) { return Object.keys(o || {}).sort(); }
  function keyOk(k) { return typeof k === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(k); }

  /* ---------------- vocabulary ---------------- */
  DM.TYPES = [
    { id: 'text', label: 'Text' }, { id: 'number', label: 'Number' }, { id: 'money', label: 'Money' }, { id: 'boolean', label: 'Yes or no' },
    { id: 'datetime', label: 'Date and time' }, { id: 'enum', label: 'One of a list' }, { id: 'list', label: 'List' }, { id: 'reference', label: 'Link to another object' }
  ];
  DM.TYPE_IDS = DM.TYPES.map(function (t) { return t.id; });
  // label: the sensitivity of a field. 'unreviewed' fields are not usable anywhere until a person reviews them.
  DM.LABELS = [
    { id: 'unreviewed', label: 'Unreviewed', text: 'Not usable in audiences, messages, agent prompts or destinations until someone reviews it.' },
    { id: 'public', label: 'Not sensitive', text: 'Safe to use anywhere.' },
    { id: 'personal', label: 'Personal', text: 'Name, email, phone, address, purchases. Usable for the purposes it is tied to.' },
    { id: 'sensitive', label: 'Sensitive', text: 'Health, finances, precise location, children. Masked from agents and destinations.' },
    { id: 'secret', label: 'Credentials', text: 'Keys and tokens. Never usable.' }
  ];
  DM.LABEL_IDS = DM.LABELS.map(function (l) { return l.id; });
  DM.PURPOSES = [
    { id: 'service', label: 'Service messages' }, { id: 'marketing_email', label: 'Marketing email' }, { id: 'marketing_sms', label: 'Marketing SMS' },
    { id: 'ad_matching', label: 'Ad matching' }, { id: 'analytics', label: 'Analytics' }
  ];
  DM.PURPOSE_IDS = DM.PURPOSES.map(function (p) { return p.id; });
  DM.CARDINALITIES = [
    { id: 'one-to-one', label: 'One to one' }, { id: 'one-to-many', label: 'One to many' }, { id: 'many-to-one', label: 'Many to one' }, { id: 'many-to-many', label: 'Many to many (through a link)' }
  ];
  DM.TRANSFORMS = [
    { id: 'none', label: 'As it arrives' }, { id: 'trim', label: 'Trim spaces' }, { id: 'lowercase', label: 'Lower case' }, { id: 'email', label: 'Normalise email' },
    { id: 'phone', label: 'Normalise phone' }, { id: 'number', label: 'As a number' }, { id: 'date', label: 'Parse date (ISO, UTC)' }, { id: 'default', label: 'Default if empty' },
    { id: 'hash', label: 'Hash (one way)' }
  ];
  DM.ENFORCEMENT = [
    { id: 'observe', label: 'Observe', text: 'Let everything in and count the violations.' },
    { id: 'quarantine', label: 'Quarantine', text: 'Hold invalid rows in the reject queue; the rest goes in.' },
    { id: 'block', label: 'Block', text: 'Reject the whole batch when any row is invalid.' }
  ];

  /* ---------------- the built-in model (what every workspace has) ---------------- */
  // Core objects are fixed. Their People attributes mirror the audience catalogue (MC.segments) so one model describes what audiences use.
  var CORE = [
    { key: 'people', name: 'People', description: 'Everyone you know: customers and contacts.', primaryKey: 'id' },
    { key: 'orders', name: 'Orders', description: 'What people bought, from the store.', primaryKey: 'order_id' },
    { key: 'events', name: 'Events', description: 'What people did: viewed, started checkout, ordered, opened.', primaryKey: 'event_id' }
  ];
  // Custom objects the sample workspace ships with (decided Nov 29: Products and Loyalty membership).
  var SAMPLE_CUSTOM = [
    { key: 'products', name: 'Products', description: 'The catalogue: what you sell.', primaryKey: 'id', sample: true },
    { key: 'loyalty', name: 'Loyalty membership', description: 'Each person’s place in the loyalty programme.', primaryKey: 'person', sample: true }
  ];
  function F(key, name, type, description, label, extra) { return assign({ key: key, name: name, type: type, description: description, label: label, required: false, source: 'store' }, extra || {}); }
  var PEOPLE_FIELDS = [
    F('id', 'Customer ID', 'text', 'The ID that identifies one person.', 'public', { required: true, seg: null, source: 'store' }),
    F('name', 'Name', 'text', 'First and last name.', 'personal', { real: true }),
    F('email', 'Email', 'text', 'Email address. Matched to find the same person twice.', 'personal', { real: true, purposes: ['service', 'marketing_email'] }),
    F('phone', 'Phone', 'text', 'Mobile number in international form.', 'personal', { real: true, purposes: ['service', 'marketing_sms'] }),
    F('state', 'State', 'enum', 'Where they live (state).', 'public', { seg: 'state' }),
    F('region', 'Region', 'enum', 'The sales region.', 'public', { seg: 'region' }),
    F('age', 'Age', 'number', 'Age in years.', 'personal', { seg: 'age', purposes: ['analytics', 'marketing_email'] }),
    F('tier', 'Loyalty tier', 'enum', 'Base, Trailhead, Summit or Peak.', 'public', { seg: 'tier' }),
    F('tenure_days', 'Customer for (days)', 'number', 'Days since they first appeared.', 'public', { seg: 'tenureDays' }),
    F('can_email', 'Can receive email', 'boolean', 'Opted in to email and not unsubscribed.', 'personal', { seg: 'canEmail', source: 'consent', purposes: ['marketing_email'] }),
    F('can_sms', 'Can receive SMS', 'boolean', 'Opted in to SMS and not unsubscribed.', 'personal', { seg: 'canSms', source: 'consent', purposes: ['marketing_sms'] }),
    F('can_push', 'Can receive push', 'boolean', 'Opted in to push and not unsubscribed.', 'personal', { seg: 'canPush', source: 'consent', purposes: ['service'] }),
    F('can_ads', 'Reachable by ads', 'boolean', 'Agreed to ad matching.', 'personal', { seg: 'canAds', source: 'consent', purposes: ['ad_matching'] }),
    F('last_order_days', 'Last order (days ago)', 'number', 'Days since the latest order.', 'personal', { seg: 'lastOrderDays', fillOf: 'ordered' }),
    F('orders', 'Orders', 'number', 'How many orders they have placed.', 'personal', { seg: 'orders', purposes: ['analytics', 'marketing_email', 'marketing_sms'] }),
    F('spend', 'Lifetime spend', 'money', 'Total paid across all orders.', 'personal', { seg: 'spend', purposes: ['analytics', 'marketing_email', 'marketing_sms'] }),
    F('aov', 'Average order value', 'money', 'Spend divided by orders.', 'personal', { seg: 'aov', fillOf: 'ordered' }),
    F('visits_30', 'Site visits (30 days)', 'number', 'Visits to the site in the last 30 days.', 'public', { seg: 'visits30', source: 'web' }),
    F('top_category', 'Top category', 'enum', 'The category they are most drawn to.', 'public', { seg: 'topCategory', source: 'model' })
  ];
  var ORDER_FIELDS = [
    F('order_id', 'Order ID', 'text', 'The store’s order number.', 'public', { required: true }),
    F('person', 'Customer', 'reference', 'Who placed it.', 'personal', { ref: 'people', required: true }),
    F('total', 'Order total', 'money', 'What the customer paid, after discounts.', 'personal', { required: true }),
    F('placed_at', 'Placed at', 'datetime', 'When the order was placed.', 'public', { required: true }),
    F('items', 'Items', 'list', 'What was in the order.', 'personal'),
    F('discount_codes', 'Discount codes', 'list', 'Codes used at checkout.', 'public')
  ];
  var EVENT_FIELDS = [
    F('event_id', 'Event ID', 'text', 'A unique ID for the event.', 'public', { required: true }),
    F('person', 'Person', 'reference', 'Who did it (when known).', 'personal', { ref: 'people' }),
    F('type', 'Event type', 'enum', 'What happened.', 'public', { required: true }),
    F('at', 'When', 'datetime', 'When it happened.', 'public', { required: true }),
    F('source', 'Source', 'text', 'Which tool reported it.', 'public')
  ];
  var PRODUCT_FIELDS = [
    F('id', 'Product ID', 'text', 'The SKU or product ID.', 'public', { required: true, source: 'store' }),
    F('name', 'Name', 'text', 'What the product is called.', 'public', { required: true }),
    F('category', 'Category', 'enum', 'Which category it is sold in.', 'public'),
    F('price', 'Price', 'money', 'The list price.', 'public'),
    F('margin', 'Margin', 'number', 'Share of the price you keep (0 to 1).', 'public')
  ];
  var LOYALTY_FIELDS = [
    F('person', 'Person', 'reference', 'Who the membership belongs to.', 'personal', { ref: 'people', required: true, source: 'store' }),
    F('tier', 'Tier', 'enum', 'Base, Trailhead, Summit or Peak.', 'public'),
    F('points', 'Points', 'number', 'Points earned: one per dollar spent.', 'public')
  ];
  var BUILTIN_FIELDS = { people: PEOPLE_FIELDS, orders: ORDER_FIELDS, events: EVENT_FIELDS, products: PRODUCT_FIELDS, loyalty: LOYALTY_FIELDS };
  var BUILTIN_RELATIONS = [
    { id: 'rel-orders-people', from: 'orders', to: 'people', fromField: 'person', toField: 'id', cardinality: 'many-to-one', label: 'An order belongs to one person', builtin: true },
    { id: 'rel-events-people', from: 'events', to: 'people', fromField: 'person', toField: 'id', cardinality: 'many-to-one', label: 'An event belongs to one person (when known)', builtin: true },
    { id: 'rel-loyalty-people', from: 'loyalty', to: 'people', fromField: 'person', toField: 'id', cardinality: 'one-to-one', label: 'One membership per person', builtin: true, sample: true },
    { id: 'rel-orders-products', from: 'orders', to: 'products', fromField: 'items', toField: 'id', cardinality: 'many-to-many', label: 'An order has many products; a product is in many orders', builtin: true, sample: true, through: 'order lines' }
  ];
  // The event catalogue (what the ledger and the tools report). inUse comes from programs and audiences.
  var EVENT_DEFS = [
    { key: 'signup', name: 'Signed up', description: 'Someone joined your list or created an account.', props: [{ key: 'source', type: 'text' }], source: 'store' },
    { key: 'browse', name: 'Browsed', description: 'Someone looked at a product or category.', props: [{ key: 'product', type: 'reference' }, { key: 'category', type: 'enum' }], source: 'web' },
    { key: 'checkout', name: 'Started checkout', description: 'Someone began checkout.', props: [{ key: 'total', type: 'money' }, { key: 'items', type: 'number' }], source: 'store' },
    { key: 'order', name: 'Ordered', description: 'Someone placed an order.', props: [{ key: 'total', type: 'money' }, { key: 'items', type: 'list' }, { key: 'discount_codes', type: 'list' }], source: 'store' },
    { key: 'vip', name: 'Reached Summit', description: 'Someone reached the Summit tier.', props: [{ key: 'tier', type: 'enum' }], source: 'model' },
    { key: 'birthday', name: 'Birthday', description: 'It is someone’s birthday.', props: [], source: 'store' },
    { key: 'message_delivered', name: 'Message delivered', description: 'A message reached the person.', props: [{ key: 'channel', type: 'enum' }, { key: 'campaign', type: 'reference' }], source: 'email and SMS tools' }
  ];
  var LEDGER_OF = { ordered: 'order' };   // audience event conditions and the ledger event they read

  /* ---------------- state ---------------- */
  var EMPTY = { seq: 0, version: 0, published: { objects: {}, fields: {}, relations: {}, events: {}, traits: {} }, draft: null, versions: [], labels: {}, records: {}, quarantine: { byId: {}, order: [] },
    maps: {}, contracts: {}, identity: { rules: null, policy: {}, decisions: {} }, destinations: { byId: {}, order: [], snap: {}, runs: [] }, runs: [], reveals: [] };
  /* P9-E: the sample workspace starts with a worked example you can see and test: three rows held back by their contract (one per rule that failed), and one
     webhook destination with a run log and one rejected row. Constants, no clock: the same on every run and on replay. A real workspace starts empty. */
  var SEED_Q = [
    { id: 'q-s1', source: 'sample-store', object: 'orders', rule: 'person', row: { order_id: '#10518', person: '', total: '58.00', placed_at: '2026-11-27' }, index: 14, reasons: ['person is missing'], state: 'open', tick: -9, seeded: true },
    { id: 'q-s2', source: 'sample-store', object: 'orders', rule: 'total', row: { order_id: '#10533', person: 'c-4411', total: 'free', placed_at: '2026-11-28' }, index: 31, reasons: ['total should be an amount of money'], state: 'open', tick: -6, seeded: true },
    { id: 'q-s3', source: 'sample-feed', object: 'products', rule: 'price', row: { id: 'p-lantern-2', name: 'Camp lantern 2', price: 'twenty-four' }, index: 7, reasons: ['price should be an amount of money'], state: 'open', tick: -3, seeded: true }
  ];
  var SEED_DEST = { id: 'dest-seed', name: 'Gift givers to the ads team', kind: 'webhook', url: 'https://hooks.fernway.example/audiences', purpose: 'analytics', audience: 's-gift', fields: ['people.tier', 'people.state'], schedule: 'daily', tick: -96, approved: true, seeded: true };
  var SEED_DRUNS = [
    { id: 'dr-dest-seed--24', destination: 'dest-seed', tick: -24, added: 31, removed: 9, sent: 40, excluded: 0, status: 'Completed with errors', sample: true, note: 'Sample: the address answered for 39 of 40 rows.',
      rejects: [{ id: 'dj-1', ref: 'c-2041', state: 'open', error: 'The address answered 422: state must be a two-letter code', rule: { field: 'state', pattern: '^[A-Z]{2}$' }, row: { id: 'c-2041', state: 'Oregon', tier: 'Summit' } }] },
    { id: 'dr-dest-seed--48', destination: 'dest-seed', tick: -48, added: 212, removed: 0, sent: 212, excluded: 0, status: 'Completed', sample: true, note: 'Sample: the first run sent the whole audience.', rejects: [] }
  ];
  var SEEDED = null;
  function seeded() {
    if (SEEDED) return SEEDED;
    var by = {}, order = [];
    SEED_Q.forEach(function (q) { by[q.id] = clone(q); order.push(q.id); });
    var dby = {}; dby[SEED_DEST.id] = clone(SEED_DEST);
    SEEDED = assign({}, EMPTY, { quarantine: { byId: by, order: order }, destinations: { byId: dby, order: [SEED_DEST.id], snap: {}, runs: clone(SEED_DRUNS) } });
    return SEEDED;
  }
  DM.slice = function (w) { return (w && w.datamodel) || (isReal(w) ? EMPTY : seeded()); };
  function put(w, patch) { w.datamodel = assign({}, DM.slice(w), patch); }
  function nextId(w, pre) { var n = (DM.slice(w).seq || 0) + 1; put(w, { seq: n }); return pre + n; }
  function emptyDef() { return { objects: {}, fields: {}, relations: {}, events: {}, traits: {} }; }
  function defOf(w) { return DM.slice(w).draft || DM.slice(w).published; }
  function setDraft(w, fn) {
    var s = DM.slice(w), d = clone(s.draft || s.published) || emptyDef();
    fn(d); put(w, { draft: d });
  }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }

  /* ---------------- facts from the world ---------------- */
  function profiles(w) { return w && w.profiles && w.profiles.n ? w.profiles : null; }
  DM.facts = function (w) {
    var P = profiles(w), out = { people: 0, orders: 0, events: 0, ordered: 0, products: 0, sample: !isReal(w) };
    if (!P) return out;
    out.people = P.n;
    for (var i = 0; i < P.n; i++) { if (P.orders) { out.orders += P.orders[i]; if (P.orders[i] > 0) out.ordered++; } if (P.visits30) out.events += P.visits30[i]; }
    out.events += out.orders;
    out.products = ((w.catalog && w.catalog.products) || EMPTY_LIST).length;
    return out;
  };
  function segAttr(k) { try { return MC.segments && MC.segments.attr ? MC.segments.attr(k) : null; } catch (e) { return null; } }
  function enumOf(w, f, obj) {
    if (f.seg) { var a = segAttr(f.seg); if (a && a.values) return a.values.map(function (v) { return v.value; }); }
    if (obj === 'loyalty' && f.key === 'tier') return ((MC.data && MC.data.TIERS) || []).map(function (t) { return t.id; });
    if (obj === 'products' && f.key === 'category') return ((w && w.catalog && w.catalog.categories) || EMPTY_LIST).map(function (c) { return c.id; });
    if (obj === 'events' && f.key === 'type') return EVENT_DEFS.map(function (e) { return e.key; });
    return null;
  }

  /* ---------------- objects, attributes, relationships ---------------- */
  function labelOverride(w, ref) { return DM.slice(w).labels[ref] || null; }
  function usableFor(label, use) {
    if (label === 'unreviewed' || label === 'secret') return false;
    if ((use === 'agent' || use === 'destination') && label === 'sensitive') return false;
    return true;
  }
  function builtinAttr(w, obj, f) {
    var ref = obj + '.' + f.key, o = labelOverride(w, ref), label = o ? o.label : f.label, purposes = o ? o.purposes : (f.purposes && f.purposes.length ? f.purposes : (f.label === 'personal' ? ['service', 'analytics'] : []));
    return { ref: ref, object: obj, key: f.key, name: f.name, type: f.type, description: f.description, required: !!f.required, enum: enumOf(w, f, obj), refObject: f.ref || null,
      label: label, purposes: purposes.slice(), usable: usableFor(label, 'audience'), source: f.source, fill: fillOf(w, obj, f), status: 'published', core: true, real: !!f.real, seg: f.seg || null };
  }
  function fillOf(w, obj, f) {
    var P = profiles(w), facts = null;
    if (!P) return null;
    if (obj === 'people') {
      if (f.real && !isReal(w)) return null;          // the sample holds no names, emails or phone numbers
      if (f.fillOf === 'ordered') { facts = DM.facts(w); return facts.people ? facts.ordered / facts.people : null; }
      return 1;
    }
    if (obj === 'products') return (w.catalog && w.catalog.products || EMPTY_LIST).length ? 1 : null;
    if (obj === 'loyalty') return 1;
    return null;   // orders and events are not held per row in the browser world
  }
  function customDefs(w) { return defOf(w); }
  DM.objects = function (w) {
    var s = DM.slice(w), d = defOf(w), pub = s.published, facts = DM.facts(w), out = [];
    function rowsOf(k) { return k === 'people' ? facts.people : k === 'orders' ? facts.orders : k === 'events' ? facts.events : k === 'products' ? facts.products : k === 'loyalty' ? facts.people : ((s.records[k] || EMPTY_LIST).length); }
    CORE.forEach(function (o) {
      out.push({ key: o.key, name: o.name, kind: 'core', description: o.description, primaryKey: o.primaryKey, status: 'published', rows: rowsOf(o.key), fieldCount: BUILTIN_FIELDS[o.key].length, sample: !facts.sample ? false : true });
    });
    if (!isReal(w)) SAMPLE_CUSTOM.forEach(function (o) {
      out.push({ key: o.key, name: o.name, kind: 'custom', description: o.description, primaryKey: o.primaryKey, status: 'published', rows: rowsOf(o.key), fieldCount: BUILTIN_FIELDS[o.key].length + extraCount(d, o.key), sample: true, builtinSample: true });
    });
    sorted(d.objects).forEach(function (k) {
      var o = d.objects[k], isDraft = !pub.objects[k];
      out.push({ key: k, name: o.name, kind: 'custom', description: o.description || '', primaryKey: o.primaryKey, status: isDraft ? 'draft' : 'published', rows: rowsOf(k), fieldCount: fieldsOf(d, k).length, sample: false, updated: o.tick });
    });
    return out;
  };
  function extraCount(d, k) { return fieldsOf(d, k).length; }
  function fieldsOf(d, objKey) { return sorted(d.fields).filter(function (r) { return d.fields[r].object === objKey; }).map(function (r) { return d.fields[r]; }); }
  DM.attributes = function (w, objKey) {
    var s = DM.slice(w), d = defOf(w), pub = s.published, out = [];
    (BUILTIN_FIELDS[objKey] || EMPTY_LIST).forEach(function (f) { if (!f.real || true) out.push(builtinAttr(w, objKey, f)); });
    fieldsOf(d, objKey).forEach(function (f) {
      var ref = objKey + '.' + f.key, o = labelOverride(w, ref), label = o ? o.label : (f.label || 'unreviewed');
      out.push({ ref: ref, object: objKey, key: f.key, name: f.name, type: f.type, description: f.description || '', required: !!f.required, enum: f.enum || null, refObject: f.refObject || null,
        label: label, purposes: (o ? o.purposes : f.purposes || []).slice(), usable: usableFor(label, 'audience'), source: f.source || 'you', fill: f.fill === undefined ? null : f.fill,
        status: pub.fields[ref] ? 'published' : 'draft', core: false, seg: null });
    });
    return out;
  };
  DM.attribute = function (w, ref) {
    ref = String(ref || '');
    if (ref.indexOf('.') < 0) { var m = DM.attributes(w, 'people').filter(function (a) { return a.key === ref || a.seg === ref; })[0]; return m || null; }
    var obj = ref.split('.')[0], hit = DM.attributes(w, obj).filter(function (a) { return a.ref === ref; })[0];
    return hit || null;
  };
  DM.isUsable = function (w, ref, use) {
    if (typeof w === 'string' || w === undefined || w === null) { use = ref; ref = w; w = null; }   // isUsable(ref, use?): built-in defaults
    var a = DM.attribute(w || {}, ref);
    if (!a) return false;
    return usableFor(a.label, use || 'audience');
  };
  DM.relationships = function (w) {
    var d = defOf(w), pub = DM.slice(w).published, out = [];
    BUILTIN_RELATIONS.forEach(function (r) { if (r.sample && isReal(w)) return; out.push(assign({}, r, { status: 'published' })); });
    sorted(d.relations).forEach(function (id) { out.push(assign({}, d.relations[id], { status: pub.relations[id] ? 'published' : 'draft' })); });
    return out;
  };
  // Plain sentence for a relationship.
  DM.relationText = function (r, w) {
    var nm = function (k) { var o = DM.objects(w).filter(function (x) { return x.key === k; })[0]; return o ? o.name : k; };
    var c = r.cardinality;
    return c === 'many-to-one' ? 'Each ' + nm(r.from).toLowerCase() + ' belongs to one ' + nm(r.to).toLowerCase() : c === 'one-to-many' ? 'Each ' + nm(r.from).toLowerCase() + ' has many ' + nm(r.to).toLowerCase()
      : c === 'one-to-one' ? 'Each ' + nm(r.from).toLowerCase() + ' has one ' + nm(r.to).toLowerCase() : nm(r.from) + ' and ' + nm(r.to).toLowerCase() + ' link to many of each other';
  };

  /* ---------------- events, traits ---------------- */
  function programsUsing(w, ev) {
    var out = [];
    try {
      if (MC.programs && MC.programs.list) MC.programs.list(w).forEach(function (c) {
        var tr = MC.programs.norm(c.program).trigger, def = MC.programs.TRIGGERS[tr.type];
        if (def && def.ev === ev && c.status !== 'draft') out.push({ kind: 'journey', id: c.id, name: c.name, live: c.status === 'live' || c.status === 'scheduled' || c.status === 'paused' });
      });
    } catch (e) { /* programs not loaded */ }
    return out;
  }
  function segmentsUsingAttr(w, segKey) {
    var out = [], S = w && w.segments;
    if (!S || !S.order || !MC.segments || !MC.segments.leaves) return out;
    S.order.forEach(function (id) {
      var s = S.byId[id]; if (!s || !s.rule) return;
      var hit = MC.segments.leaves(s.rule).filter(function (l) { return l.cond && (l.cond.attr === segKey || (segKey === 'ordered' && l.cond.attr === 'ev:ordered')); }).length;
      if (hit) out.push({ kind: 'audience', id: id, name: s.name || id });
    });
    return out;
  }
  function segmentsUsingEvent(w, ledger) {
    var out = [], S = w && w.segments, sk = null;
    Object.keys(LEDGER_OF).forEach(function (k) { if (LEDGER_OF[k] === ledger) sk = 'ev:' + k; });
    if (!S || !S.order || !sk) return out;
    S.order.forEach(function (id) {
      var s = S.byId[id]; if (!s || !s.rule) return;
      if (MC.segments.leaves(s.rule).some(function (l) { return l.cond && l.cond.attr === sk; })) out.push({ kind: 'audience', id: id, name: s.name || id });
    });
    return out;
  }
  DM.events = function (w) {
    var d = defOf(w), facts = DM.facts(w), out = [];
    EVENT_DEFS.concat(sorted(d.events).map(function (k) { return assign({ custom: true }, d.events[k]); })).forEach(function (e) {
      var use = programsUsing(w, e.key).concat(segmentsUsingEvent(w, e.key));
      out.push({ key: e.key, name: e.name, description: e.description, props: (e.props || []).slice(), source: e.source || 'you', inUse: use, custom: !!e.custom,
        count: e.key === 'order' ? facts.orders : null });
    });
    return out;
  };
  DM.traits = function (w) {
    var d = defOf(w), out = [];
    var A = (MC.segments && MC.segments.ATTRS) || [];
    A.forEach(function (a) { if (a.group === 'Predictions') out.push({ key: a.key, name: a.label, formula: 'predicted by the model', builtin: true }); });
    sorted(d.traits).forEach(function (k) { out.push(assign({ key: k }, d.traits[k])); });
    return out;
  };

  /* ---------------- used by (L1) and impact (L2) ---------------- */
  // Who reads this field: audiences, journeys, metrics, destinations, forms and sources that fill it.
  DM.usedBy = function (w, ref) {
    var a = DM.attribute(w, ref), out = { audiences: [], journeys: [], metrics: [], destinations: [], sources: [], transforms: [], forms: [] };
    if (!a) return out;
    if (a.seg) out.audiences = segmentsUsingAttr(w, a.seg);
    if (a.ref === 'people.last_order_days' || a.ref === 'people.orders' || a.ref === 'orders.total' || a.ref === 'people.spend' || a.ref === 'people.aov') {
      var ev = 'order';
      out.journeys = programsUsing(w, ev);
      out.audiences = out.audiences.concat(segmentsUsingEvent(w, ev).filter(function (x) { return !out.audiences.some(function (y) { return y.id === x.id; }); }));
    }
    if (a.ref === 'people.tier' || a.ref === 'loyalty.tier') out.journeys = programsUsing(w, 'vip');
    var metricMap = { 'orders.total': ['revenue', 'aov'], 'people.spend': ['ltv'], 'people.aov': ['aov'], 'people.orders': ['repeat_rate'], 'people.last_order_days': ['active_rate'], 'people.can_email': ['reach'], 'people.can_sms': ['reach'] };
    (metricMap[a.ref] || []).forEach(function (id) {
      var m = MC.dict && MC.dict.get ? MC.dict.get(id, w) : null;
      if (m) out.metrics.push({ kind: 'metric', id: id, name: m.name });
    });
    var s = DM.slice(w);
    sorted(s.maps).forEach(function (k) { (s.maps[k].fields || []).forEach(function (f) { if (f.to === a.ref) { out.sources.push({ kind: 'source', id: k, name: sourceName(k) + ' → ' + f.from }); if (f.transform && f.transform !== 'none') out.transforms.push({ kind: 'transform', id: k + ':' + f.from, name: (DM.TRANSFORMS.filter(function (t) { return t.id === f.transform; })[0] || {}).label || f.transform }); } }); });
    s.destinations.order.forEach(function (id) { var x = s.destinations.byId[id]; if (x && (x.fields || []).indexOf(a.ref) >= 0) out.destinations.push({ kind: 'destination', id: id, name: x.name }); });
    /* P9-E (M-10): forms read their field map (published and draft), consent gating, personalisation tokens and the models that read the field */
    var F = w && w.forms, mapKeys = FORM_ALIAS[a.ref] || [a.key];
    if (F && F.byId && F.order) F.order.forEach(function (id) {
      var f = F.byId[id]; if (!f) return;
      var hit = [f.published && f.published.def, f.draft && f.draft.def, f.def].some(function (def) { return def && (def.fields || []).some(function (x) { return x && x.map && (mapKeys.indexOf(x.map) >= 0 || x.map === a.ref); }); });
      if (hit && !out.forms.some(function (x) { return x.id === id; })) out.forms.push({ kind: 'form', id: id, name: f.name || id });
    });
    out.consent = []; out.messages = []; out.models = [];
    var gate = CONSENT_GATE[a.ref];
    if (gate) out.consent.push({ kind: 'consent', id: gate.id, name: gate.name });
    var M = w && w.content && w.content.messages, nMsg = M && M.order ? M.order.length : 0;
    if (a.ref === 'people.email' && nMsg) out.messages.push({ kind: 'messages', id: 'email', name: 'Every email message (' + nMsg + ') goes to this address' });
    if (a.ref === 'people.phone' && nMsg) { var nSms = M.order.filter(function (k) { return M.byId[k] && M.byId[k].channelOverrides && M.byId[k].channelOverrides.sms; }).length; if (nSms) out.messages.push({ kind: 'messages', id: 'sms', name: plural(nSms, 'text message') + ' go to this number' }); }
    if (a.ref === 'people.name') { var nTok = w && w.content && w.content.blocks ? countTokens(w.content.blocks, 'first_name') : 0; if (nTok) out.messages.push({ kind: 'messages', id: 'first_name', name: plural(nTok, 'content block') + ' say the first name' }); }
    (MODEL_USES[a.ref] || []).forEach(function (m) { out.models.push({ kind: 'model', id: m.id, name: m.name }); });
    return out;
  };
  var FORM_ALIAS = { 'people.name': ['first_name', 'last_name', 'name'], 'people.email': ['email'], 'people.phone': ['phone', 'mobile'], 'people.state': ['state'], 'people.age': ['age'] };
  var CONSENT_GATE = {
    'people.email': { id: 'email', name: 'Email consent: nobody is emailed without an opt-in and this address' },
    'people.can_email': { id: 'email', name: 'Email consent: the gate on every email send' },
    'people.phone': { id: 'sms', name: 'Text consent: nobody is texted without an opt-in and this number' },
    'people.can_sms': { id: 'sms', name: 'Text consent: the gate on every text send' },
    'people.can_push': { id: 'push', name: 'Push consent: the gate on every push send' },
    'people.can_ads': { id: 'ads', name: 'Ad matching consent: the gate on every ad audience' }
  };
  // What the built-in models read (code, not configuration): the same field list the scoring uses.
  var MODEL_USES = {
    'people.age': [{ id: 'affinity', name: 'Product affinity and win-back scores' }],
    'people.tenure_days': [{ id: 'affinity', name: 'Product affinity and win-back scores' }],
    'people.state': [{ id: 'region', name: 'Sales region (worked out from state)' }],
    'people.tier': [{ id: 'affinity', name: 'Product affinity and win-back scores' }]
  };
  function countTokens(blocks, tok) { var n = 0; try { var by = blocks.byId || blocks; Object.keys(by).forEach(function (k) { if (JSON.stringify(by[k]).indexOf(tok) >= 0) n++; }); } catch (e) { /* blocks not loaded */ } return n; }
  DM.usedByCount = function (u) { return u.audiences.length + u.journeys.length + u.metrics.length + u.destinations.length + u.forms.length + (u.consent || EMPTY_LIST).length + (u.messages || EMPTY_LIST).length + (u.models || EMPTY_LIST).length; };
  // One plain line: what reads this field.
  DM.usedByText = function (u) {
    var bits = [];
    if (u.audiences.length) bits.push(plural(u.audiences.length, 'audience'));
    if (u.journeys.length) bits.push(plural(u.journeys.length, 'journey'));
    if (u.forms.length) bits.push(plural(u.forms.length, 'form'));
    if ((u.consent || EMPTY_LIST).length) bits.push('consent checks');
    if ((u.messages || EMPTY_LIST).length) bits.push('messages');
    if (u.metrics.length) bits.push(u.metrics.map(function (m) { return m.name; }).join(', '));
    if ((u.models || EMPTY_LIST).length) bits.push(u.models.map(function (m) { return m.name.toLowerCase(); }).join(', '));
    if (u.destinations.length) bits.push(plural(u.destinations.length, 'destination'));
    return bits.length ? bits.join(' · ') : 'Nothing yet';
  };
  // Impact of removing or retyping something: what would be affected, with people counts where an audience is involved.
  DM.impact = function (w, target) {
    var parts = String(target || '').split('.'), res = { target: target, audiences: [], journeys: [], metrics: [], destinations: [], forms: [], people: 0, blocking: [], text: '' };
    if (parts.length === 2) {
      var u = DM.usedBy(w, target);
      res.audiences = u.audiences; res.journeys = u.journeys; res.metrics = u.metrics; res.destinations = u.destinations; res.forms = u.forms;
    } else {
      DM.attributes(w, target).forEach(function (a) { var u = DM.usedBy(w, a.ref); ['audiences', 'journeys', 'metrics', 'destinations', 'forms'].forEach(function (k) { u[k].forEach(function (x) { if (!res[k].some(function (y) { return y.id === x.id; })) res[k].push(x); }); }); });
      if (target === 'order' || target === 'orders') res.journeys = res.journeys.concat(programsUsing(w, 'order').filter(function (x) { return !res.journeys.some(function (y) { return y.id === x.id; }); }));
    }
    if (parts.length === 2) { var u2 = DM.usedBy(w, target); res.consent = u2.consent; res.messages = u2.messages; res.models = u2.models; } else { res.consent = []; res.messages = []; res.models = []; }
    res.journeys.forEach(function (j) { if (j.live) res.blocking.push(j); });
    var S = w && w.segments;
    res.audiences.forEach(function (a) { var s = S && S.byId[a.id]; if (s && isNum(s.count)) res.people = Math.max(res.people, s.count); });
    var bits = [];
    if (res.audiences.length) bits.push(plural(res.audiences.length, 'audience'));
    if (res.journeys.length) bits.push(plural(res.journeys.length, 'journey'));
    if (res.metrics.length) bits.push(plural(res.metrics.length, 'metric'));
    if (res.destinations.length) bits.push(plural(res.destinations.length, 'destination'));
    if (res.forms.length) bits.push(plural(res.forms.length, 'form'));
    if (res.consent.length) bits.push('the consent check');
    if (res.messages.length) bits.push('your messages');
    if (res.models.length) bits.push(res.models.map(function (m) { return m.name.toLowerCase(); }).join(', '));
    res.text = bits.length ? 'Used by ' + bits.join(', ') + (res.people ? '; up to ' + fmtNum(res.people) + ' people affected' : '') + '.' : 'Nothing uses this yet.';
    return res;
  };

  /* ---------------- type inference and mapping from a sample (A2: works without Claude) ---------------- */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function guessType(values, key) {
    var v = values.filter(function (x) { return x !== null && x !== undefined && String(x).trim() !== ''; });
    if (!v.length) return { type: 'text', confidence: 0.3, mixed: false };
    var kinds = { number: 0, boolean: 0, datetime: 0, text: 0, money: 0 };
    v.forEach(function (x) {
      var s = String(x).trim();
      if (/^(true|false|yes|no)$/i.test(s) && typeof x !== 'number') kinds.boolean++;
      else if (/^[$£€]\s?-?\d[\d,]*(\.\d+)?$/.test(s)) kinds.money++;
      else if (/^-?\d+(\.\d+)?$/.test(s)) kinds.number++;
      else if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(s)) kinds.datetime++;
      else kinds.text++;
    });
    var best = 'text', n = 0, total = v.length;
    Object.keys(kinds).forEach(function (k) { if (kinds[k] > n) { n = kinds[k]; best = k; } });
    var mixed = n < total;
    if (best === 'number' && /(price|total|amount|spend|revenue|cost|value)/i.test(key || '')) best = 'money';
    if (best === 'text') {
      var uniq = {}; v.forEach(function (x) { uniq[String(x)] = 1; });
      var u = Object.keys(uniq);
      if (v.length >= 6 && u.length <= Math.max(2, Math.floor(v.length / 3)) && u.length <= 12) best = 'enum';
    }
    return { type: best, confidence: Math.round((n / total) * 100) / 100, mixed: mixed, values: best === 'enum' ? Object.keys((function () { var o = {}; v.forEach(function (x) { o[String(x)] = 1; }); return o; })()).sort() : null };
  }
  function sensitivityGuess(key, type, values) {
    var k = String(key || '').toLowerCase(), v = (values || []).filter(Boolean).map(String);
    if (/(password|secret|token|api_?key|credential)/.test(k)) return { label: 'secret', why: 'The name looks like a credential.' };
    if (/(health|diagnos|medical|ssn|passport|card|iban|salary|income|religio|ethnic|child|kid|lat|lng|longitude|latitude|gps)/.test(k)) return { label: 'sensitive', why: 'The name suggests health, finances, children or precise location.' };
    if (/(email|phone|mobile|first_?name|last_?name|^name$|full_?name|address|street|zip|postcode|birth|dob|ip_?address)/.test(k) || (v.length && v.filter(function (x) { return EMAIL_RE.test(x); }).length >= Math.ceil(v.length / 2))) return { label: 'personal', why: 'The name or the sample values look like contact details.' };
    return { label: 'public', why: 'Looks like a plain business attribute.' };
  }
  // rows: [{col: value}], returns typed fields with fill rate, confidence, a suggested sensitivity (never applied) and mixed-type flags.
  DM.infer = function (rows, opts) {
    opts = opts || {}; rows = Array.isArray(rows) ? rows.slice(0, 1000) : [];
    var cols = [], seen = {};
    rows.forEach(function (r) { Object.keys(r || {}).forEach(function (k) { if (!seen[k]) { seen[k] = 1; cols.push(k); } }); });
    var fields = cols.map(function (c) {
      var vals = rows.map(function (r) { return r ? r[c] : undefined; }), filled = vals.filter(function (x) { return x !== null && x !== undefined && String(x).trim() !== ''; }), g = guessType(vals, c);
      var key = String(c).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^([0-9])/, 'f_$1').slice(0, 40) || 'field';
      var sg = sensitivityGuess(c, g.type, filled.slice(0, 50));
      return { column: c, key: key, name: String(c).replace(/[_-]+/g, ' ').replace(/^./, function (m) { return m.toUpperCase(); }), type: g.type, confidence: g.confidence, mixed: g.mixed, values: g.values,
        fill: rows.length ? filled.length / rows.length : 0, sample: filled.slice(0, 3).map(String), suggestLabel: sg.label, suggestWhy: sg.why, unique: filled.length > 0 && new Set(filled.map(String)).size === filled.length };
    });
    var pk = null;
    fields.forEach(function (f) { if (!pk && f.unique && f.fill === 1 && /(^id$|_id$|^sku$|^key$|number$)/i.test(f.key)) pk = f.key; });
    if (!pk) fields.forEach(function (f) { if (!pk && f.unique && f.fill === 1) pk = f.key; });
    return { rows: rows.length, fields: fields, primaryKey: pk, mixed: fields.filter(function (f) { return f.mixed; }).map(function (f) { return f.key; }) };
  };
  // A mapping from source fields to attributes of an object: name match first, then a small synonym table.
  var SYN = { total_price: 'total', order_total: 'total', amount: 'total', price: 'price', customer_id: 'id', mobile: 'phone', phone_number: 'phone', first_name: 'name', created_at: 'placed_at', ordered_at: 'placed_at', sku: 'id' };
  DM.proposeMapping = function (w, objKey, sourceFields) {
    var attrs = DM.attributes(w, objKey), used = {};
    return sourceFields.map(function (sf) {
      var name = typeof sf === 'string' ? sf : sf.name, key = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_');
      var hit = attrs.filter(function (a) { return a.key === key; })[0], conf = hit ? 0.95 : 0;
      if (!hit && SYN[key]) { hit = attrs.filter(function (a) { return a.key === SYN[key]; })[0]; conf = hit ? 0.7 : 0; }
      if (hit && used[hit.ref]) hit = null;
      if (hit) used[hit.ref] = 1;
      return { from: name, to: hit ? hit.ref : null, transform: hit && hit.key === 'email' ? 'email' : hit && hit.key === 'phone' ? 'phone' : 'none', confidence: hit ? conf : 0,
        note: hit ? (conf >= 0.9 ? 'Same name.' : 'Looks like the same thing under another name; check the sample.') : 'No matching attribute. Add one or leave it out.' };
    });
  };
  /* ---------------- transforms (T2): small, safe, no user code ---------------- */
  function normPhone(v) {
    var s = String(v == null ? '' : v).trim(); if (!s) return null;
    var plus = s.charAt(0) === '+', d = s.replace(/\D/g, '');
    if (!d) return null;
    if (!plus && d.length === 10) d = '1' + d;
    return '+' + d;
  }
  DM.transform = function (id, v, opt) {
    opt = opt || {};
    var empty = v === null || v === undefined || String(v).trim() === '';
    switch (id) {
      case 'trim': return empty ? null : String(v).trim();
      case 'lowercase': return empty ? null : String(v).trim().toLowerCase();
      case 'email': { if (empty) return null; var e = String(v).trim().toLowerCase(); return EMAIL_RE.test(e) ? e : null; }
      case 'phone': return empty ? null : normPhone(v);
      case 'number': { if (empty) return null; var n = Number(String(v).replace(/[$£€,\s]/g, '')); return isFinite(n) ? n : null; }
      case 'date': {
        if (empty) return null;
        var s = String(v).trim(), m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
        if (!m) { var t = Date.parse(s); return isFinite(t) ? new Date(t).toISOString() : null; }
        var ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
        if (m[7] && m[7] !== 'Z') { var sign = m[7].charAt(0) === '-' ? -1 : 1, hh = +m[7].slice(1, 3), mm = +m[7].replace(':', '').slice(3, 5); ms -= sign * (hh * 60 + mm) * 60000; }
        else if (!m[7] && opt.offsetHours) ms -= opt.offsetHours * 3600000;   // the stated time zone of the source
        return new Date(ms).toISOString();
      }
      case 'default': return empty ? (opt.value === undefined ? null : opt.value) : v;
      case 'hash': { if (empty) return null; var h = MC.util && MC.util.fnv1a ? MC.util.hex8(MC.util.fnv1a(String(v))) : String(v).length; return 'h_' + h; }
      default: return empty ? null : v;
    }
  };
  // Preview a mapping on sample rows: the before and after for every mapped field (T1).
  DM.previewMapping = function (w, fields, rows, n) {
    n = n || 5;
    return (rows || []).slice(0, n).map(function (r) {
      var o = { before: {}, after: {} };
      (fields || []).forEach(function (f) { o.before[f.from] = r[f.from]; if (f.to) o.after[String(f.to).split('.').pop()] = DM.transform(f.transform || 'none', r[f.from], f.opt); });
      return o;
    });
  };
  /* ---------------- contracts and validation (Q1, Q2) ---------------- */
  DM.contractFrom = function (rows) {
    var inf = DM.infer(rows), rules = {};
    inf.fields.forEach(function (f) { rules[f.key] = { type: f.type, required: f.fill === 1, values: f.type === 'enum' ? f.values : undefined, unique: f.unique && f.fill === 1 ? true : undefined, humanCheck: f.mixed }; });
    return { rules: rules, rows: inf.rows, needsDecision: inf.mixed };
  };
  function typeOk(type, v) {
    if (v === null || v === undefined || v === '') return true;
    switch (type) {
      case 'number': case 'money': return isFinite(Number(String(v).replace(/[$£€,]/g, '')));
      case 'boolean': return typeof v === 'boolean' || /^(true|false|yes|no|0|1)$/i.test(String(v));
      case 'datetime': return isFinite(Date.parse(String(v)));
      case 'list': return Array.isArray(v) || typeof v === 'string';
      default: return true;
    }
  }
  // Validate rows against field rules {key: {type, required, values, unique}}; returns {valid, rejects:[{row, index, reasons}]}.
  DM.validate = function (rows, rules, opts) {
    var valid = [], rejects = [], seen = {};
    (rows || []).forEach(function (r, i) {
      var why = [];
      Object.keys(rules || {}).forEach(function (k) {
        var rl = rules[k], v = r ? r[k] : undefined, blank = v === null || v === undefined || String(v).trim() === '';
        if (rl.required && blank) why.push(k + ' is missing');
        else if (!blank && rl.type && !typeOk(rl.type, v)) why.push(k + ' should be ' + ({ datetime: 'a date', money: 'an amount of money', number: 'a number', boolean: 'yes or no', list: 'a list' }[rl.type] || 'a ' + rl.type));
        else if (!blank && rl.values && rl.values.length && rl.values.indexOf(String(v)) < 0) why.push(k + ' is not one of the allowed values');
        if (!blank && rl.type === 'text' && /email/.test(k) && !EMAIL_RE.test(String(v).trim())) why.push(k + ' is not a valid email');
        if (!blank && rl.unique) { var sk = k + '|' + String(v); if (seen[sk]) why.push(k + ' is a duplicate of row ' + (seen[sk])); else seen[sk] = i + 1; }
      });
      if (why.length) rejects.push({ row: r, index: i + 1, reasons: why }); else valid.push(r);
    });
    return { valid: valid, rejects: rejects };
  };
  // M2: what changing a field's type would lose, given the rows held.
  DM.typeChangeLoss = function (w, objKey, key, newType) {
    var rows = DM.slice(w).records[objKey] || [], bad = [];
    rows.forEach(function (r, i) { var v = r[key]; if (v !== null && v !== undefined && v !== '' && !typeOk(newType, v)) bad.push({ row: i + 1, value: String(v).slice(0, 40) }); });
    return { count: bad.length, examples: bad.slice(0, 5) };
  };

  /* ---------------- relationships verified, not trusted (M4) ---------------- */
  // Parent key sets and child rows come from the world: People, Products, Loyalty are held in the browser; held rows for custom objects too.
  function keysOf(w, objKey) {
    var P = profiles(w);
    if (objKey === 'people') return P ? { keys: Array.prototype.slice.call(P.id, 0, P.n).map(String), complete: true } : null;
    if (objKey === 'products') return { keys: ((w.catalog && w.catalog.products) || EMPTY_LIST).map(function (p) { return String(p.id); }), complete: true };
    if (objKey === 'orders' || objKey === 'events') return null;   // the browser world holds counts, not individual rows
    var s = DM.slice(w), d = defOf(w), o = d.objects[objKey]; if (!o) return null;
    return { keys: (s.records[objKey] || EMPTY_LIST).map(function (r) { return String(r[o.primaryKey]); }), complete: true };
  }
  DM.dryRun = function (w) {
    var d = defOf(w), s = DM.slice(w), report = { relations: [], duplicates: [], blocked: false, text: '' }, facts = DM.facts(w);
    sorted(d.objects).forEach(function (k) {
      var o = d.objects[k], rows = s.records[k] || EMPTY_LIST, seen = {}, dup = {};
      rows.forEach(function (r) { var v = String(r[o.primaryKey]); if (seen[v]) dup[v] = 1; seen[v] = 1; });
      var dk = Object.keys(dup).sort();
      if (dk.length) { report.duplicates.push({ object: k, name: o.name, keys: dk.slice(0, 10), count: dk.length }); report.blocked = true; }
    });
    DM.relationships(w).forEach(function (r) {
      var row = { id: r.id, from: r.from, to: r.to, cardinality: r.cardinality, status: r.status, orphans: null, fanOut: null, note: '' };
      var child = r.from, parent = keysOf(w, r.to), rows = s.records[child] || null;
      if (r.id === 'rel-orders-people') { row.fanOut = facts.ordered ? Math.round(facts.orders / facts.ordered * 10) / 10 : null; row.note = facts.ordered ? 'Each person who ordered has ' + row.fanOut + ' orders on average.' : 'Not enough data yet.'; row.orphans = 0; }
      else if (r.id === 'rel-loyalty-people') { row.orphans = 0; row.fanOut = 1; row.note = 'One membership per person.'; }
      else if (r.id === 'rel-events-people') { row.note = 'Events without a known person are kept; counted when the person is identified.'; }
      else if (r.id === 'rel-orders-products') { row.note = 'Links come from order lines; checkable once order lines are loaded.'; }
      else if (rows && parent) {
        var set = {}; parent.keys.forEach(function (x) { set[x] = 1; });
        var orphans = rows.filter(function (x) { return !set[String(x[r.fromField])]; });
        row.orphans = orphans.length;
        var per = {}; rows.forEach(function (x) { var k = String(x[r.fromField]); per[k] = (per[k] || 0) + 1; });
        var keys = Object.keys(per); row.fanOut = keys.length ? Math.round(rows.length / keys.length * 10) / 10 : null;
        row.note = orphans.length ? plural(orphans.length, 'row has', 'rows have') + ' no matching ' + r.to + ' (' + orphans.slice(0, 3).map(function (x) { return String(x[r.fromField]); }).join(', ') + ').' : (rows.length ? 'Every row links to a ' + r.to + '.' : 'No rows loaded yet.');
      } else if (!parent) row.note = 'Not checkable here: the ' + r.to + ' keys are not held in the browser.';
      else row.note = 'No rows loaded yet.';
      report.relations.push(row);
    });
    report.text = report.blocked ? 'Duplicate keys: ' + report.duplicates.map(function (x) { return x.name + ' (' + x.keys.join(', ') + ')'; }).join('; ') + '. Fix them before publishing.' : 'No duplicate keys. ' + plural(report.relations.length, 'relationship') + ' checked.';
    return report;
  };
  // What the draft changes against what is published.
  DM.diff = function (w) {
    var s = DM.slice(w), d = s.draft, p = s.published, out = { added: [], changed: [], removed: [], empty: true };
    if (!d) return out;
    ['objects', 'fields', 'relations', 'events', 'traits'].forEach(function (kind) {
      sorted(d[kind]).forEach(function (k) {
        if (!p[kind][k]) out.added.push({ kind: kind, key: k, name: (d[kind][k].name || k) });
        else if (JSON.stringify(d[kind][k]) !== JSON.stringify(p[kind][k])) out.changed.push({ kind: kind, key: k, name: (d[kind][k].name || k) });
      });
      sorted(p[kind]).forEach(function (k) { if (!d[kind][k]) out.removed.push({ kind: kind, key: k, name: (p[kind][k].name || k) }); });
    });
    out.empty = !(out.added.length || out.changed.length || out.removed.length);
    return out;
  };
  DM.diffText = function (df) {
    var bits = [];
    ['added', 'changed', 'removed'].forEach(function (k) { if (df[k].length) bits.push(df[k].length + ' ' + k); });
    return bits.length ? bits.join(', ') : 'No changes';
  };

  /* ---------------- governance (G1 to G4) ---------------- */
  DM.governance = function (w) {
    var objs = DM.objects(w), attrs = [], counts = { unreviewed: 0, public: 0, personal: 0, sensitive: 0, secret: 0 }, noPurpose = [];
    objs.forEach(function (o) { DM.attributes(w, o.key).forEach(function (a) { attrs.push(a); counts[a.label]++; if (a.label === 'personal' && !a.purposes.length) noPurpose.push(a); }); });
    var rt = (w.admin && w.admin.retention) || {};
    return { attributes: attrs, counts: counts, unreviewed: attrs.filter(function (a) { return a.label === 'unreviewed'; }), noPurpose: noPurpose, retention: rt, reveals: DM.slice(w).reveals };
  };
  // What an agent may read: only fields that are reviewed and not sensitive (G3). Returns the refs.
  DM.agentFields = function (w) {
    var out = [];
    DM.objects(w).forEach(function (o) { DM.attributes(w, o.key).forEach(function (a) { if (usableFor(a.label, 'agent')) out.push(a.ref); }); });
    return out;
  };
  // Pre-flight before an audience, form or destination uses a field (Q4).
  DM.preflight = function (w, ref) {
    var a = DM.attribute(w, ref), warns = [];
    if (!a) return { ok: false, warns: ['That field is not in the model.'] };
    if (a.label === 'unreviewed') warns.push('“' + a.name + '” has not been reviewed yet, so it cannot be used.');
    if (a.label === 'secret') warns.push('“' + a.name + '” is marked as credentials and can never be used.');
    if (isNum(a.fill) && a.fill < 0.5 && a.fill > 0) warns.push('Only ' + Math.round(a.fill * 100) + '% of people have this.');
    if (a.fill === 0) warns.push('Nobody has this yet.');
    return { ok: a.usable && !warns.length, usable: a.usable, warns: warns, attr: a };
  };

  /* ---------------- identity (I1 to I4): pure matching and merge so a rule can be tried before it is used ---------------- */
  DM.IDENTIFIERS = [
    { id: 'external_id', label: 'External ID (store customer ID)', unique: true },
    { id: 'email', label: 'Email address', unique: true },
    { id: 'phone', label: 'Phone number', unique: false }
  ];
  DM.DEFAULT_RULES = [{ id: 'external_id', unique: true }, { id: 'email', unique: true }, { id: 'phone', unique: false }];
  var ROLE_ADDR = /^(info|support|sales|admin|hello|contact|help|billing|team|office|noreply|no-reply)@/i;
  DM.identityRules = function (w) { var r = DM.slice(w).identity.rules; return r ? r.map(function (x) { return assign({}, x); }) : DM.DEFAULT_RULES.map(function (x) { return assign({}, x); }); };
  DM.mergePolicy = function (w) { return assign({ default: 'newest' }, DM.slice(w).identity.policy || {}); };
  // Do two records describe one person under the rules? Shared-inbox addresses never link. Non-unique identifiers (phone) never link alone.
  DM.match = function (rules, a, b) {
    rules = rules || DM.DEFAULT_RULES;
    for (var i = 0; i < rules.length; i++) {
      var id = rules[i].id, x = a[id], y = b[id];
      if (x === undefined || x === null || x === '' || y === undefined || y === null || y === '') continue;
      var nx = id === 'email' ? String(x).trim().toLowerCase() : id === 'phone' ? normPhone(x) : String(x), ny = id === 'email' ? String(y).trim().toLowerCase() : id === 'phone' ? normPhone(y) : String(y);
      if (nx !== ny) continue;
      if (id === 'email' && ROLE_ADDR.test(nx)) return { match: false, flagged: 'shared-address', why: nx + ' looks like a shared inbox, so it does not link people.' };
      if (!rules[i].unique) return { match: false, flagged: 'shared-identifier', why: 'The same ' + id + ' is shared, but ' + id + ' is not set as unique, so these stay separate.' };
      return { match: true, by: id, why: 'The same ' + id + '.' };
    }
    return { match: false, why: 'No unique identifier is shared.' };
  };
  // Merge two records by policy: 'newest' (by updated), 'priority' (source order), 'first' (first non-empty). Consent is conservative (I4).
  DM.mergeRecords = function (policy, a, b, priority) {
    policy = policy || { default: 'newest' };
    var out = {}, losers = [], keys = {};
    Object.keys(a).concat(Object.keys(b)).forEach(function (k) { if (k !== 'updated' && k !== 'source' && k !== 'consent') keys[k] = 1; });
    Object.keys(keys).sort().forEach(function (k) {
      var av = a[k], bv = b[k], pol = policy[k] || policy.default || 'newest', ae = av === undefined || av === null || av === '', be = bv === undefined || bv === null || bv === '';
      if (ae && be) return;
      if (ae) { out[k] = bv; return; }
      if (be) { out[k] = av; return; }
      if (av === bv) { out[k] = av; return; }
      var win;
      if (pol === 'first') win = 'a';
      else if (pol === 'priority') { var pr = priority || []; win = pr.indexOf(a.source) <= pr.indexOf(b.source) && pr.indexOf(a.source) >= 0 ? 'a' : (pr.indexOf(b.source) >= 0 ? 'b' : 'a'); }
      else win = (b.updated || 0) > (a.updated || 0) ? 'b' : 'a';
      out[k] = win === 'a' ? av : bv; losers.push({ field: k, kept: out[k], lost: win === 'a' ? bv : av, policy: pol });
    });
    var ca = a.consent || {}, cb = b.consent || {}, cons = {};
    ['email', 'sms', 'push'].forEach(function (ch) {
      var x = ca[ch], y = cb[ch];
      if (x === 'unsubscribed' || y === 'unsubscribed') cons[ch] = 'unsubscribed';
      else if (x === 'subscribed' && y === 'subscribed') cons[ch] = 'subscribed';
      else if (x || y) cons[ch] = x && y ? 'none' : (x || y) === 'subscribed' ? 'none' : (x || y);
    });
    out.consent = cons;
    return { record: out, losers: losers };
  };
  DM.identitySummary = function (w) {
    var AD = MC.admin, cand = AD && AD.candidates ? AD.candidates(w, 200) : { available: false, pairs: [] }, dec = DM.slice(w).identity.decisions || {};
    var open = cand.pairs.filter(function (p) { return !dec[p.keep + '|' + p.merge]; });
    var links = AD && AD.slice ? AD.slice(w).links.order.map(function (id) { return AD.slice(w).links.byId[id]; }).filter(Boolean) : [];
    return { available: cand.available, candidates: open, decided: sorted(dec).length, merges: links, rules: DM.identityRules(w), policy: DM.mergePolicy(w) };
  };

  /* ---------------- sources: status words, runs, freshness and volume (S1, Y1, Q3) ---------------- */
  var SAMPLE_SOURCES = [
    { id: 'sample-store', conn: 'shopify', name: 'Shopify store', kind: 'Store', streams: [
      { name: 'customers', target: 'people', cursor: 'updated_at', primaryKey: 'id', modes: ['full', 'incremental'], limit: '2 requests a second' },
      { name: 'orders', target: 'orders', cursor: 'updated_at', primaryKey: 'id', modes: ['full', 'incremental'], limit: '2 requests a second' },
      { name: 'products', target: 'products', cursor: 'updated_at', primaryKey: 'id', modes: ['full', 'incremental'], limit: '2 requests a second' }], fields: ['total_price', 'email', 'sku'] },
    { id: 'sample-email', conn: 'email', name: 'Email service', kind: 'Email', streams: [{ name: 'delivery events', target: 'events', cursor: 'at', primaryKey: 'id', modes: ['incremental'], limit: 'by webhook' }], fields: ['opened'] },
    { id: 'sample-sms', conn: 'sms', name: 'SMS service', kind: 'SMS', streams: [{ name: 'delivery and replies', target: 'events', cursor: 'at', primaryKey: 'id', modes: ['incremental'], limit: 'by webhook' }], fields: [] },
    /* P9-E (M-8): a JSON feed read over HTTPS. The backend discovers its fields, you pick the key and the cursor, then it reads incrementally. */
    { id: 'sample-feed', conn: 'http', name: 'Product feed (JSON over HTTPS)', kind: 'Feed', streams: [
      { name: 'products', target: 'products', cursor: 'updated_at', primaryKey: 'sku', modes: ['full', 'incremental'], limit: '1 request a second' }], fields: ['sku', 'title', 'price', 'updated_at'] }
  ];
  DM.SAMPLE_SOURCES = SAMPLE_SOURCES;
  function sourceName(id) { var s = SAMPLE_SOURCES.filter(function (x) { return x.id === id || x.conn === id; })[0]; return s ? s.name : id; }
  function hashN(str, mod) { var h = MC.util && MC.util.fnv1a ? MC.util.fnv1a(String(str)) : 7; return (h >>> 0) % mod; }
  // Plain status word per source with the reason and the next action in one sentence.
  DM.sources = function (w) {
    var A = MC.autonomy, conns = A && A.sampleConnections ? A.sampleConnections(w) : [], s = DM.slice(w), sched = (w.admin && w.admin.schedules) || {}, tick = w.meta ? w.meta.tick : 0;
    return SAMPLE_SOURCES.map(function (src) {
      var c = conns.filter(function (x) { return x.id === src.id; })[0] || { status: 'connected', lastSyncHoursAgo: 1, scheduleHours: 1, rows: 0, baseline: [], current: [] };
      var man = s.runs.filter(function (r) { return r.source === src.id && r.status === 'Completed'; })[0];   // a sync you ran counts as the last good sync
      if (man && tick - man.tick <= c.lastSyncHoursAgo) c = assign({}, c, { lastSyncHoursAgo: tick - man.tick });
      var sc = sched[src.conn] || {}, every = isNum(sc.everyHours) ? sc.everyHours : c.scheduleHours, paused = !!sc.paused, runs = DM.runs(w, src.id), last = runs[0] || null;
      var late = c.lastSyncHoursAgo > every * 1.5, word, reason, next, route = null;
      if (paused) { word = 'Paused'; reason = 'Syncing is paused.'; next = 'Resume'; }
      else if (c.status === 'error') { word = 'Broken'; reason = c.error || 'The last sync failed.'; next = 'Fix the key'; }
      else if (late) { word = 'Delayed'; reason = 'The last good sync was ' + c.lastSyncHoursAgo + ' hours ago; it should run every ' + every + '.'; next = 'Sync now'; }
      else { word = 'Connected'; reason = 'Last good sync ' + (c.lastSyncHoursAgo === 1 ? 'an hour' : c.lastSyncHoursAgo + ' hours') + ' ago.'; next = null; }
      var drift = A && A.drift ? A.drift(c.id, c.baseline, c.current, A.driftDecisions ? A.driftDecisions(w) : {}) : { open: [] };
      var mapped = s.maps[src.id];
      return { id: src.id, conn: src.conn, name: src.name, kind: src.kind, status: word, reason: reason, next: next, everyHours: every, paused: paused, lastSyncHoursAgo: c.lastSyncHoursAgo, rows: c.rows,
        streams: src.streams, fields: c.current.map(function (f) { return f.name; }), drift: drift.open || [], mapped: !!mapped, lastRun: last, sample: true };
    });
  };
  // Run history (Y1): scheduled runs derived deterministically from the schedule, plus runs people started (data/run).
  DM.runs = function (w, sourceId) {
    var s = DM.slice(w), tick = w.meta ? w.meta.tick : 0, src = SAMPLE_SOURCES.filter(function (x) { return x.id === sourceId; })[0], out = [];
    if (!src) return out;
    var c = (MC.autonomy && MC.autonomy.sampleConnections ? MC.autonomy.sampleConnections(w) : []).filter(function (x) { return x.id === sourceId; })[0];
    var every = c ? c.scheduleHours : 1, lastAgo = c ? c.lastSyncHoursAgo : 1, broken = c && c.status === 'error';
    for (var i = 0; i < 6; i++) {
      var at = tick - lastAgo - i * every;
      if (at < -720) break;   // P9-E: the sample has a month of history before tick 0, so a fresh workspace already shows runs
      var base = Math.max(1, Math.round((c ? c.rows : 100) / 40)), failed = broken && i === 0 ? false : false;
      var read = base + hashN(sourceId + ':' + at, Math.max(2, Math.round(base / 3))), rej = hashN(sourceId + '|' + at, 9) === 0 ? 1 + hashN(sourceId + at, 3) : 0;
      out.push({ id: 'r-' + sourceId + '-' + at, source: sourceId, trigger: 'schedule', tick: at, durationSec: 4 + hashN(String(at), 20), read: read, created: Math.round(read * 0.2), updated: Math.round(read * 0.7), skipped: read - Math.round(read * 0.2) - Math.round(read * 0.7) - rej, rejected: rej,
        status: rej ? 'Completed with errors' : 'Completed', cursor: 'updated_at ' + at });
    }
    if (broken) out.unshift({ id: 'r-' + sourceId + '-fail', source: sourceId, trigger: 'schedule', tick: tick - lastAgo, durationSec: 1, read: 0, created: 0, updated: 0, skipped: 0, rejected: 0, status: 'Failed', cursor: null, error: c.error });
    s.runs.filter(function (r) { return r.source === sourceId; }).forEach(function (r) { out.unshift(r); });
    return out.sort(function (a, b) { return b.tick - a.tick || (a.id < b.id ? 1 : -1); }).slice(0, 12);
  };
  // Volume check with a day-of-week-aware baseline and a stated band (Q3). series: counts per day, oldest first; today is the last value.
  DM.volumeCheck = function (series, opts) {
    opts = opts || {};
    var n = series.length;
    if (n < 8) return { enough: false, verdict: 'Not enough data yet to judge volume.' };
    var today = series[n - 1], same = [], i;
    for (i = n - 1 - 7; i >= 0; i -= 7) same.push(series[i]);
    var pool = same.length >= 3 ? same : series.slice(0, n - 1);
    var mean = pool.reduce(function (a, b) { return a + b; }, 0) / pool.length, sd = Math.sqrt(pool.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / pool.length);
    var lo = Math.max(0, Math.round(mean - 2 * sd)), hi = Math.round(mean + 2 * sd), zeroDays = 0;
    for (i = n - 1; i >= 0 && series[i] === 0; i--) zeroDays++;
    var what = opts.what || 'records';
    var verdict = zeroDays >= 2 && mean >= 5 ? (opts.label || 'Orders') + ' stopped arriving' + (opts.source ? ' from ' + opts.source : '') + ' ' + zeroDays + ' days ago (usually about ' + Math.round(mean) + ' a day).'
      : today < lo ? 'Lower than usual: ' + fmtNum(today) + ' ' + what + ' today against a usual ' + fmtNum(lo) + ' to ' + fmtNum(hi) + '.'
      : today > hi ? 'Higher than usual: ' + fmtNum(today) + ' ' + what + ' today against a usual ' + fmtNum(lo) + ' to ' + fmtNum(hi) + '.' : 'Normal: ' + fmtNum(today) + ' ' + what + ' today, inside the usual ' + fmtNum(lo) + ' to ' + fmtNum(hi) + '.';
    return { enough: true, today: today, mean: mean, lo: lo, hi: hi, zeroDays: zeroDays, verdict: verdict, anomaly: zeroDays >= 2 && mean >= 5 || today < lo || today > hi };
  };
  DM.volume = function (w) {
    var out = { orders: null, series: [] };
    try {
      if (MC.dict && MC.dict.series) {
        var sr = MC.dict.series(w, 'orders', null, { range: 35 });
        if (sr && sr.length) { out.series = sr.filter(function (p) { return !p.partial; }).map(function (p) { return p.value || 0; }); out.days = sr.filter(function (p) { return !p.partial; }).map(function (p) { return p.day; }); }
      }
    } catch (e) { /* no series yet */ }
    out.orders = DM.volumeCheck(out.series, { label: 'Orders', source: 'Shopify store', what: 'orders' });
    return out;
  };
  // Quality: reject queue (quarantine plus the error queue), open problems in plain words.
  DM.rejects = function (w) {
    var s = DM.slice(w), out = s.quarantine.order.map(function (id) { return s.quarantine.byId[id]; }).filter(Boolean);
    var ad = MC.admin && MC.admin.errors ? MC.admin.errors(w) : [];
    return { quarantined: out, errors: ad };
  };
  /* P9-E (M-9): a contract is proposed from what the source actually sends the moment you open Quality; it is not enforced until you accept it. */
  DM.contractFor = function (w, src) { var c = DM.slice(w).contracts[src]; return c || { enforcement: 'quarantine', rules: {}, default: true }; };
  DM.sampleRowsFor = function (srcId) { var r = MC.agents && MC.agents.sampleRows && MC.agents.sampleRows[srcId]; return r && r.length ? r : (SAMPLE_ROWS[srcId] || []); };
  var SAMPLE_ROWS = {
    'sample-store': [{ total_price: '58.00', email: 'ada@example.com', sku: 'p-trail-boot' }, { total_price: '129.50', email: 'sam@example.com', sku: 'p-day-pack' }, { total_price: '12.00', email: 'lee@example.com', sku: 'p-lantern' }, { total_price: '84.00', email: 'kim@example.com', sku: 'p-shell' }],
    'sample-feed': [{ sku: 'p-trail-boot', title: 'Trail boot', price: '149.00', updated_at: '2026-11-27T09:10:00Z' }, { sku: 'p-day-pack', title: 'Day pack', price: '89.00', updated_at: '2026-11-27T11:42:00Z' }, { sku: 'p-lantern', title: 'Camp lantern', price: '24.00', updated_at: '2026-11-28T08:05:00Z' }, { sku: 'p-shell', title: 'Rain shell', price: '210.00', updated_at: '2026-11-28T14:30:00Z' }],
    'sample-email': [{ id: 'e1', type: 'delivered', at: '2026-11-28T08:00:00Z' }, { id: 'e2', type: 'opened', at: '2026-11-28T08:09:00Z' }, { id: 'e3', type: 'clicked', at: '2026-11-28T08:11:00Z' }],
    'sample-sms': [{ id: 's1', type: 'delivered', at: '2026-11-27T17:00:00Z' }, { id: 's2', type: 'reply', at: '2026-11-27T17:05:00Z' }]
  };
  // Schema discovery for a source (M-8, S3): fields with types, the key and the cursor it would use. A real workspace asks the backend (POST /api/connections/:id/discover); the sample reads its held sample rows.
  DM.discover = function (w, srcId) {
    var rows = DM.sampleRowsFor(srcId), inf = DM.infer(rows), cursor = null;
    inf.fields.forEach(function (f) { if (!cursor && f.type === 'datetime' && /(updated|modified|changed|at)$/i.test(f.key)) cursor = f.key; });
    return { rows: inf.rows, fields: inf.fields.map(function (f) { return { key: f.key, type: f.type, fill: f.fill, sample: f.sample, label: f.suggestLabel }; }), primaryKey: inf.primaryKey, cursor: cursor,
      text: inf.rows ? 'Read ' + plural(inf.rows, 'sample row') + ': ' + plural(inf.fields.length, 'field') + (inf.primaryKey ? ', key ' + inf.primaryKey : ', no unique key found') + (cursor ? ', cursor ' + cursor : ', no cursor, so each run reads everything') + '.' : 'The source returned no rows to learn from.' };
  };
  // The contract the Architect proposes for a source (never applied by itself); { rules, rows, needsDecision, ruleCount }.
  DM.proposedContract = function (w, srcId) {
    var rows = DM.sampleRowsFor(srcId), c = DM.contractFrom(rows);
    return { rules: c.rules, rows: c.rows, needsDecision: c.needsDecision, ruleCount: Object.keys(c.rules).length };
  };
  // The contract a source shows on Quality: the one you set, or the proposal waiting for your yes.
  DM.contractView = function (w, srcId) {
    var set = DM.slice(w).contracts[srcId];
    if (set && Object.keys(set.rules || {}).length) return { state: 'enforced', enforcement: set.enforcement, rules: set.rules, ruleCount: Object.keys(set.rules).length, rows: null, needsDecision: [] };
    var pc = DM.proposedContract(w, srcId);
    return { state: pc.ruleCount ? 'proposed' : 'none', enforcement: set ? set.enforcement : 'quarantine', rules: pc.rules, ruleCount: pc.ruleCount, rows: pc.rows, needsDecision: pc.needsDecision };
  };
  // Reject queue: rows a contract held back (with the rule that failed), and, apart from them, sync problems (a source that is late or broken).
  DM.rejectQueue = function (w) {
    var s = DM.slice(w), rows = s.quarantine.order.map(function (id) { return s.quarantine.byId[id]; }).filter(Boolean);
    return { open: rows.filter(function (q) { return q.state === 'open'; }), closed: rows.filter(function (q) { return q.state !== 'open'; }),
      health: DM.sources(w).filter(function (x) { return x.status === 'Broken' || x.status === 'Delayed' || x.status === 'Paused'; }) };
  };
  // Destination reject rows (D3): the destination's own error text, per row, with a retry once the row is fixed.
  DM.destinationRejects = function (w) {
    var dd = DM.slice(w).destinations, out = [];
    dd.runs.forEach(function (r) { (r.rejects || EMPTY_LIST).forEach(function (j) { out.push(assign({}, j, { run: r.id, destination: r.destination, tick: r.tick })); }); });
    return out;
  };

  /* P9-E (M-11, G4): retention per kind of record with a dry run, from what this workspace holds. A real workspace gets the same table from the server. */
  DM.RETENTION_KINDS = [
    { key: 'eventsDays', label: 'Events', text: 'What people did: views, checkouts, opens.', suggest: 365 },
    { key: 'sendsDays', label: 'Sends', text: 'Each message that was sent and what became of it.', suggest: 180 },
    { key: 'auditDays', label: 'Audit log', text: 'Who changed what.', suggest: 365 },
    { key: 'webhooksDays', label: 'Webhook deliveries', text: 'Requests received from and sent to other tools.', suggest: 30 },
    { key: 'errorsDays', label: 'Rejected rows and sync errors', text: 'Rows held back by a contract and failed syncs.', suggest: 30 }
  ];
  DM.retention = function (w, policy) {
    var cur = (w.admin && w.admin.retention) || {}, pol = policy || cur, facts = DM.facts(w), tick = w.meta ? w.meta.tick : 0, s = DM.slice(w);
    var windowDays = 60;   // the sample holds 60 days of events
    function age(t) { return Math.max(0, Math.round((tick - t) / 24)); }
    var held = {
      eventsDays: { n: facts.events, olderThan: function (d) { return d >= windowDays ? 0 : Math.round(facts.events * (windowDays - d) / windowDays); }, est: true },
      sendsDays: { n: null, olderThan: function () { return null; }, est: true },
      auditDays: { n: (w.hist && w.hist.entries ? w.hist.entries.length : 0), olderThan: function (d) { return (w.hist && w.hist.entries ? w.hist.entries : EMPTY_LIST).filter(function (e) { return isNum(e.tick) && age(e.tick) > d; }).length; } },
      webhooksDays: { n: s.destinations.runs.length, olderThan: function (d) { return s.destinations.runs.filter(function (r) { return age(r.tick) > d; }).length; } },
      errorsDays: { n: s.quarantine.order.length, olderThan: function (d) { return s.quarantine.order.filter(function (id) { var q = s.quarantine.byId[id]; return q && q.state !== 'open' && age(q.tick) > d; }).length; } }
    };
    return DM.RETENTION_KINDS.map(function (k) {
      var days = isNum(pol[k.key]) ? pol[k.key] : null, h = held[k.key], would = days === null ? null : h.olderThan(days), atSuggest = h.olderThan(k.suggest);
      return { key: k.key, label: k.label, text: k.text, days: days, current: isNum(cur[k.key]) ? cur[k.key] : null, suggest: k.suggest, held: h.n, wouldRemove: would, wouldRemoveAtSuggest: atSuggest, estimate: !!h.est, counted: h.n !== null };
    });
  };

  /* ---------------- destinations (D1 to D3) ---------------- */
  var PURPOSE_BIT = { marketing_email: 1, marketing_sms: 2, ad_matching: 8 };
  DM.DESTINATION_KINDS = [
    { id: 'csv', label: 'CSV download', ready: true, text: 'A file of the audience you can download.' },
    { id: 'webhook', label: 'Webhook', ready: true, text: 'Sends the audience as added and removed lists to a web address you own.' },
    { id: 'meta', label: 'Meta custom audiences', ready: false, text: 'Coming next: needs the ads connection.' },
    { id: 'google', label: 'Google Ads customer match', ready: false, text: 'Coming next: needs the ads connection.' },
    { id: 'warehouse', label: 'Warehouse write-back', ready: false, text: 'Coming next with Snowflake, BigQuery, Databricks and Postgres.' }
  ];
  DM.COMING_SOURCES = [
    { id: 'snowflake', name: 'Snowflake', text: 'Read tables and views as a source. Needs a background worker, so it is not available yet.' },
    { id: 'bigquery', name: 'BigQuery', text: 'Read tables as a source. Not available yet.' },
    { id: 'databricks', name: 'Databricks', text: 'Read tables as a source. Not available yet.' },
    { id: 'postgres', name: 'Postgres', text: 'Read a database table as a source. Not available yet.' },
    { id: 's3', name: 'S3 or GCS file drop', text: 'Pick up files from a bucket. Not available yet.' },
    { id: 'meta', name: 'Meta Ads', text: 'Spend and results by campaign. Not available yet.' },
    { id: 'googleads', name: 'Google Ads', text: 'Spend and results by campaign. Not available yet.' }
  ];
  function eligibleFor(w, i, purpose) {
    var P = w.profiles, bit = PURPOSE_BIT[purpose];
    if (P.erasedMask && P.erasedMask[i]) return { ok: false, why: 'erased' };
    if (!bit) return { ok: true };
    if (!(P.consent[i] & bit)) return { ok: false, why: 'no consent' };
    if (P.unsub[i] & bit) return { ok: false, why: 'unsubscribed' };
    return { ok: true };
  }
  // Who would be sent: audience members, minus people whose consent does not cover the purpose; diff against the last run.
  DM.destinationPreview = function (w, dest) {
    var P = profiles(w), seg = dest.audience && w.segments ? w.segments.byId[dest.audience] : null;
    if (!P || !seg || !MC.segments || !MC.segments.members) return { ok: false, text: 'Pick an audience first.' };
    var members = MC.segments.members(w, dest.audience), ids = [], excl = { 'no consent': 0, unsubscribed: 0, erased: 0 };
    var list = members && members.length !== undefined ? members : [];
    for (var k = 0; k < list.length; k++) {
      var i = list[k], e = eligibleFor(w, i, dest.purpose);
      if (e.ok) ids.push(i); else excl[e.why]++;
      if (MC.admin && MC.admin.isErased && MC.admin.isErased(w, P.id[i])) { /* counted as erased when also ok */ }
    }
    var prev = DM.slice(w).destinations.snap[dest.id] || [], ps = {}, cs = {};
    prev.forEach(function (x) { ps[x] = 1; }); ids.forEach(function (x) { cs[x] = 1; });
    var added = ids.filter(function (x) { return !ps[x]; }).length, removed = prev.filter(function (x) { return !cs[x]; }).length;
    return { ok: true, audience: seg.name || dest.audience, inAudience: list.length, excluded: excl, excludedTotal: excl['no consent'] + excl.unsubscribed + excl.erased, willSend: ids.length, added: added, removed: removed, ids: ids };
  };
  // The single-row test: the request that would be sent for one person, with contact data masked.
  DM.destinationTestRow = function (w, dest) {
    var pv = DM.destinationPreview(w, dest);
    if (!pv.ok || !pv.ids.length) return { ok: false, text: 'Nobody would be sent yet.' };
    var P = w.profiles, i = pv.ids[0], row = { id: String(P.id[i]) };
    (dest.fields || []).forEach(function (ref) { var k = ref.split('.')[1]; if (usableFor((DM.attribute(w, ref) || {}).label, 'destination')) row[k] = '(value)'; });
    return { ok: true, request: dest.kind === 'webhook' ? { method: 'POST', url: dest.url || '(webhook address)', body: { purpose: dest.purpose, added: [row], removed: [] } } : { file: (dest.name || 'audience') + '.csv', header: Object.keys(row), row: row }, response: dest.kind === 'webhook' ? 'Sample: nothing was sent.' : 'Sample: the file is built when you download it.' };
  };

  /* ---------------- lineage in words (L1, L4 fallback) ---------------- */
  DM.lineage = function (w, ref) {
    var a = DM.attribute(w, ref);
    if (!a) return { ok: false, text: 'I could not find “' + ref + '” in the model.', steps: [] };
    var u = DM.usedBy(w, a.ref), s = DM.slice(w), steps = [];
    var src = a.source === 'consent' ? 'the consent ledger' : a.source === 'web' ? 'the website events' : a.source === 'model' ? 'the model' : a.source === 'you' ? 'a value you add yourself' : 'your store';
    steps.push('It comes from ' + src + '.');
    var maps = []; sorted(s.maps).forEach(function (k) { (s.maps[k].fields || []).forEach(function (f) { if (f.to === a.ref) maps.push(f); }); });
    if (maps.length) steps.push('The mapping reads “' + maps[0].from + '”' + (maps[0].transform && maps[0].transform !== 'none' ? ' and applies “' + ((DM.TRANSFORMS.filter(function (t) { return t.id === maps[0].transform; })[0] || {}).label || maps[0].transform) + '”' : '') + '.');
    else if (a.core) steps.push('The built-in connection fills it; no custom mapping.');
    if (isNum(a.fill)) steps.push(Math.round(a.fill * 100) + '% of people have a value.');
    if (u.metrics.length) steps.push('It feeds ' + u.metrics.map(function (m) { return m.name; }).join(', ') + '.');
    if (u.audiences.length) steps.push('Audiences that read it: ' + u.audiences.slice(0, 3).map(function (m) { return m.name; }).join(', ') + (u.audiences.length > 3 ? ' and ' + (u.audiences.length - 3) + ' more' : '') + '.');
    steps.push('Labelled ' + (DM.LABELS.filter(function (l) { return l.id === a.label; })[0] || {}).label + '.');
    return { ok: true, attr: a, usedBy: u, steps: steps, text: '“' + a.name + '”: ' + steps.join(' ') };
  };

  /* ---------------- coverage: what arrives that the model does not know (Architect duty) ---------------- */
  DM.coverage = function (w) {
    var s = DM.slice(w), A = MC.autonomy, out = [], conns = A && A.sampleConnections ? A.sampleConnections(w) : [];
    conns.forEach(function (c) {
      var src = SAMPLE_SOURCES.filter(function (x) { return x.id === c.id; })[0]; if (!src) return;
      var mapped = {}; ((s.maps[c.id] || {}).fields || []).forEach(function (f) { mapped[f.from] = 1; });
      var admMap = w.admin && w.admin.maps && w.admin.maps[src.conn] ? w.admin.maps[src.conn] : [];
      admMap.forEach(function (f) { mapped[f.from] = 1; });
      var dec = A.driftDecisions ? A.driftDecisions(w) : {};
      var dr = A.drift ? A.drift(c.id, c.baseline, c.current, dec) : { open: [] };
      c.current.forEach(function (f) {
        if (mapped[f.name]) return;
        var inModel = DM.proposeMapping(w, src.streams[0].target, [f.name])[0];
        if (inModel.to && inModel.confidence >= 0.95) return;   // the built-in connection already fills a same-named attribute
        out.push({ source: c.id, sourceName: src.name, field: f.name, suggest: inModel });
      });
      (dr.open || []).forEach(function (d) { out.forEach(function (x) { if (x.field === (d.to || d.name || d.field)) x.drift = true; }); });
    });
    return out;
  };


  /* ---------------- "Add something to track": templates for the custom objects people ask for first ---------------- */
  DM.TEMPLATES = [
    { id: 'returns', key: 'returns', name: 'Returns', blurb: 'Which orders came back and why.', primaryKey: 'return_id',
      fields: [{ key: 'return_id', name: 'Return ID', type: 'text', required: true }, { key: 'order_id', name: 'Order', type: 'reference', refObject: 'orders', required: true },
        { key: 'reason', name: 'Reason', type: 'enum', enum: ['too small', 'too large', 'defective', 'changed mind', 'other'] }, { key: 'amount', name: 'Refund amount', type: 'money' }, { key: 'returned_at', name: 'Returned at', type: 'datetime' }],
      relate: { to: 'orders', fromField: 'order_id', toField: 'order_id', cardinality: 'many-to-one', label: 'Many returns can belong to one order' } },
    { id: 'subscriptions', key: 'subscriptions', name: 'Subscriptions', blurb: 'Repeat deliveries and when they renew.', primaryKey: 'subscription_id',
      fields: [{ key: 'subscription_id', name: 'Subscription ID', type: 'text', required: true }, { key: 'person', name: 'Person', type: 'reference', refObject: 'people', required: true },
        { key: 'plan', name: 'Plan', type: 'text' }, { key: 'renews_at', name: 'Renews at', type: 'datetime' }, { key: 'active', name: 'Active', type: 'boolean' }],
      relate: { to: 'people', fromField: 'person', toField: 'id', cardinality: 'many-to-one', label: 'A person can have many subscriptions' } },
    { id: 'stores', key: 'stores', name: 'Stores', blurb: 'Your shops and where they are.', primaryKey: 'store_id',
      fields: [{ key: 'store_id', name: 'Store ID', type: 'text', required: true }, { key: 'name', name: 'Name', type: 'text', required: true }, { key: 'region', name: 'Region', type: 'text' }], relate: null },
    { id: 'reviews', key: 'reviews', name: 'Reviews', blurb: 'What customers say about products.', primaryKey: 'review_id',
      fields: [{ key: 'review_id', name: 'Review ID', type: 'text', required: true }, { key: 'product', name: 'Product', type: 'reference', refObject: 'products', required: true }, { key: 'rating', name: 'Rating', type: 'number' }, { key: 'body', name: 'Review', type: 'text' }],
      relate: { to: 'products', fromField: 'product', toField: 'id', cardinality: 'many-to-one', label: 'Many reviews per product' } }
  ];
  DM.template = function (id) { return DM.TEMPLATES.filter(function (t) { return t.id === id; })[0] || null; };

  /* ---------------- actions ---------------- */
  function defs() {
    var Cat = C();
    function d(type, def) { def.by = def.by || ['user', 'agent:*']; def.entity = def.entity || function () { return undefined; }; Cat.define(type, def); }
    function adm(ctx, what) { if (ctx.user && ctx.by && !Cat.can(ctx.by, 'settings')) return 'Only an admin can ' + what + '.'; return null; }
    function objOf(w, k) { var o = defOf(w).objects[k]; return o || null; }
    function known(w, k) { return CORE.some(function (o) { return o.key === k; }) || (!isReal(w) && SAMPLE_CUSTOM.some(function (o) { return o.key === k; })) || !!objOf(w, k); }
    function refKnown(w, ref) { return !!DM.attribute(w, ref); }

    d('model/define-object', {
      label: 'Add an object',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p) || !keyOk(p.key) || !clean(p.name, 60)) return 'Give the object a short key (letters, numbers and _) and a name.';
        if (known(w, p.key)) return 'There is already an object called “' + p.key + '”.';
        if (!keyOk(p.primaryKey || 'id')) return 'The primary key must be a field name.';
        if (sorted(defOf(w).objects).length >= 30) return 'Thirty custom objects is the limit.';
        if (p.template !== undefined && !DM.template(p.template)) return 'Unknown template.';
        if (p.fields !== undefined) {
          if (!Array.isArray(p.fields) || p.fields.length > 40) return 'Send up to 40 fields.';
          for (var i = 0; i < p.fields.length; i++) { var f = p.fields[i]; if (!isObj(f) || !keyOk(f.key) || DM.TYPE_IDS.indexOf(f.type) < 0 || !clean(f.name, 60)) return 'Each field needs a key, a name and a type.'; }
        }
        return null;
      },
      reduce: function (w, p, ctx) {
        var tpl = p.template ? DM.template(p.template) : null, pk = p.primaryKey || (tpl && tpl.primaryKey) || 'id', k = p.key, flds = p.fields || (tpl && tpl.fields) || null;
        setDraft(w, function (df) {
          df.objects[k] = { key: k, name: clean(p.name || (tpl && tpl.name), 60), description: clean(p.description || (tpl && tpl.blurb) || '', 200), primaryKey: pk, tick: ctx.tick };
          df.fields[k + '.' + pk] = { object: k, key: pk, name: p.primaryKeyName ? clean(p.primaryKeyName, 60) : 'ID', type: 'text', description: 'The key that identifies one row.', required: true, label: 'unreviewed', source: 'you', purposes: [] };
          (flds || []).forEach(function (f) {
            df.fields[k + '.' + f.key] = { object: k, key: f.key, name: clean(f.name, 60), type: f.type, description: clean(f.description || '', 200), required: !!f.required || f.key === pk, enum: f.type === 'enum' && f.enum ? f.enum.slice(0, 40) : null,
              refObject: f.type === 'reference' ? (f.refObject === '$self' ? k : f.refObject) : null, label: 'unreviewed', purposes: [], source: clean(f.source || 'you', 40), tick: ctx.tick };
          });
          var rel = p.relate || (tpl && tpl.relate);
          if (rel && (CORE.some(function (o) { return o.key === rel.to; }) || (!isReal(w) && SAMPLE_CUSTOM.some(function (o) { return o.key === rel.to; })) || df.objects[rel.to])) {
            var id = 'rel-' + k + '-' + rel.to + '-' + rel.fromField;
            df.relations[id] = { id: id, from: k, to: rel.to, fromField: rel.fromField, toField: rel.toField || 'id', cardinality: rel.cardinality || 'many-to-one', label: clean(rel.label || '', 120), tick: ctx.tick };
          }
        });
      },
      inverse: function (w, p) { return [{ type: 'model/remove-object', payload: { key: p.key, force: true } }]; },
      describe: function (w, p) { return 'You added the object ' + clean(p.name, 60) + ' to the model (draft)'; }
    });
    d('model/add-field', {
      label: 'Add a field',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p) || !known(w, p.object) || !keyOk(p.key) || !clean(p.name, 60)) return 'Pick an object, a field key and a name.';
        if (DM.TYPE_IDS.indexOf(p.type) < 0) return 'Pick one of the field types.';
        if (DM.attribute(w, p.object + '.' + p.key)) return 'That object already has a field “' + p.key + '”.';
        if (p.type === 'enum' && (!Array.isArray(p.enum) || !p.enum.length)) return 'List the allowed values.';
        if (p.type === 'reference' && !known(w, p.refObject)) return 'Pick the object this links to.';
        if (p.label !== undefined && p.label !== 'unreviewed' && ctx.agent) return 'An agent cannot set a sensitivity label; it starts Unreviewed until a person reviews it.';
        if (p.label !== undefined && DM.LABEL_IDS.indexOf(p.label) < 0) return 'Unknown sensitivity label.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var ref = p.object + '.' + p.key;
        setDraft(w, function (df) {
          if (!df.objects[p.object] && !CORE.some(function (o) { return o.key === p.object; }) && !SAMPLE_CUSTOM.some(function (o) { return o.key === p.object; })) return;
          df.fields[ref] = { object: p.object, key: p.key, name: clean(p.name, 60), type: p.type, description: clean(p.description || '', 200), required: !!p.required, enum: p.type === 'enum' ? p.enum.map(function (x) { return clean(String(x), 40); }).filter(Boolean).slice(0, 40) : null,
            refObject: p.type === 'reference' ? p.refObject : null, label: p.label || 'unreviewed', purposes: [], source: clean(p.source || 'you', 40), tick: ctx.tick, evidence: p.evidence || undefined };
        });
      },
      inverse: function (w, p) { return [{ type: 'model/remove-field', payload: { ref: p.object + '.' + p.key } }]; },
      describe: function (w, p) { return 'You added the field ' + clean(p.name, 60) + ' to ' + p.object + ' (draft, Unreviewed)'; }
    });
    d('model/change-field', {
      label: 'Change a field',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p) || !refKnown(w, p.ref)) return 'That field is not in the model.';
        var a = DM.attribute(w, p.ref); if (a.core) return 'Built-in fields cannot be retyped. Add a new field instead.';
        if (p.type !== undefined) {
          if (DM.TYPE_IDS.indexOf(p.type) < 0) return 'Pick one of the field types.';
          var loss = DM.typeChangeLoss(w, a.object, a.key, p.type);
          if (loss.count) return 'Changing ' + a.name + ' to ' + p.type + ' would lose ' + plural(loss.count, 'value') + ' (for example ' + loss.examples.map(function (x) { return '“' + x.value + '” in row ' + x.row; }).join(', ') + ').';
        }
        return null;
      },
      reduce: function (w, p, ctx) {
        setDraft(w, function (df) {
          var f = df.fields[p.ref]; if (!f) return;
          ['name', 'description', 'type', 'required'].forEach(function (k) { if (p[k] !== undefined) f[k] = k === 'name' || k === 'description' ? clean(p[k], 200) : p[k]; });
          if (p.enum !== undefined) f.enum = p.enum;
        });
      },
      inverse: function (w, p) { var a = DM.attribute(w, p.ref); return a ? [{ type: 'model/change-field', payload: { ref: p.ref, name: a.name, description: a.description, type: a.type, required: a.required } }] : []; },
      describe: function (w, p) { return 'You changed the field ' + p.ref + ' (draft)'; }
    });
    d('model/remove-field', {
      label: 'Remove a field',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p) || !defOf(w).fields[p.ref]) return 'That field is not part of the custom model.';
        var imp = DM.impact(w, p.ref);
        if (imp.blocking.length) return 'Live journey “' + imp.blocking[0].name + '” uses this field. Edit the journey first.';
        return null;
      },
      reduce: function (w, p) { setDraft(w, function (df) { delete df.fields[p.ref]; }); },
      inverse: function (w, p) { var f = defOf(w).fields[p.ref]; return f ? [{ type: 'model/add-field', payload: { object: f.object, key: f.key, name: f.name, type: f.type, description: f.description, required: f.required, enum: f.enum || undefined, refObject: f.refObject || undefined } }] : []; },
      describe: function (w, p) { return 'You removed the field ' + p.ref + ' (draft)'; }
    });
    d('model/remove-object', {
      label: 'Remove an object',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p) || !objOf(w, p.key)) return 'That object is not part of the custom model.';
        if (!p.force) { var imp = DM.impact(w, p.key); if (imp.blocking.length) return 'Live journey “' + imp.blocking[0].name + '” uses this object. Edit the journey first.'; }
        return null;
      },
      reduce: function (w, p) {
        setDraft(w, function (df) {
          delete df.objects[p.key];
          sorted(df.fields).forEach(function (r) { if (df.fields[r].object === p.key) delete df.fields[r]; });
          sorted(df.relations).forEach(function (r) { var x = df.relations[r]; if (x.from === p.key || x.to === p.key) delete df.relations[r]; });
        });
        var rec = assign({}, DM.slice(w).records); delete rec[p.key]; put(w, { records: rec });
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You removed the object ' + p.key + ' (draft)'; }
    });
    d('model/relate', {
      label: 'Relate two objects',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p) || !known(w, p.from) || !known(w, p.to) || p.from === p.to) return 'Pick two different objects.';
        if (!DM.CARDINALITIES.some(function (c) { return c.id === p.cardinality; })) return 'Pick one to one, one to many, many to one or many to many.';
        if (!DM.attribute(w, p.from + '.' + p.fromField)) return 'The “' + p.fromField + '” field is not on ' + p.from + '.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var id = p.id || ('rel-' + p.from + '-' + p.to + '-' + p.fromField);
        setDraft(w, function (df) { df.relations[id] = { id: id, from: p.from, to: p.to, fromField: p.fromField, toField: p.toField || (objOf(w, p.to) ? objOf(w, p.to).primaryKey : 'id'), cardinality: p.cardinality, label: clean(p.label || '', 120), tick: ctx.tick }; });
      },
      inverse: function (w, p) { return [{ type: 'model/unrelate', payload: { id: p.id || ('rel-' + p.from + '-' + p.to + '-' + p.fromField) } }]; },
      describe: function (w, p) { return 'You related ' + p.from + ' to ' + p.to + ' (' + p.cardinality + ', draft)'; }
    });
    d('model/unrelate', {
      label: 'Remove a relationship',
      validate: function (w, p, ctx) { var e = adm(ctx, 'change the model'); if (e) return e; return isObj(p) && defOf(w).relations[p.id] ? null : 'That relationship is not part of the custom model.'; },
      reduce: function (w, p) { setDraft(w, function (df) { delete df.relations[p.id]; }); },
      inverse: function () { return []; },
      describe: function () { return 'You removed a relationship (draft)'; }
    });
    d('model/event', {
      label: 'Define an event',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p) || !keyOk(p.key) || !clean(p.name, 60)) return 'Give the event a key and a name.';
        if (!Array.isArray(p.props || [])) return 'List the properties.';
        return null;
      },
      reduce: function (w, p, ctx) { setDraft(w, function (df) { df.events[p.key] = { key: p.key, name: clean(p.name, 60), description: clean(p.description || '', 200), props: (p.props || []).slice(0, 30).map(function (x) { return { key: clean(String(x.key), 40), type: DM.TYPE_IDS.indexOf(x.type) >= 0 ? x.type : 'text' }; }), source: clean(p.source || 'you', 40), tick: ctx.tick }; }); },
      inverse: function (w, p) { return [{ type: 'model/event-remove', payload: { key: p.key } }]; },
      describe: function (w, p) { return 'You defined the event ' + clean(p.name, 60) + ' (draft)'; }
    });
    d('model/event-remove', {
      label: 'Remove an event',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p)) return 'Pick an event.';
        var ev = DM.events(w).filter(function (x) { return x.key === p.key; })[0];
        if (!ev) return 'That event is not defined.';
        if (!ev.custom) return 'Built-in events cannot be removed.';
        var live = ev.inUse.filter(function (x) { return x.kind === 'journey' && x.live; })[0];
        if (live) return 'The journey “' + live.name + '” uses this event. Edit the journey first.';
        return null;
      },
      reduce: function (w, p) { setDraft(w, function (df) { delete df.events[p.key]; }); },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You removed the event ' + p.key + ' (draft)'; }
    });
    d('model/trait', {
      label: 'Define a computed trait',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change the model'); if (e) return e;
        if (!isObj(p) || !keyOk(p.key) || !clean(p.name, 60)) return 'Give the trait a key and a name.';
        if (['count', 'sum', 'last', 'first', 'days_since'].indexOf(p.fn) < 0) return 'Pick count, sum, last, first or days since.';
        return null;
      },
      reduce: function (w, p, ctx) { setDraft(w, function (df) { df.traits[p.key] = { key: p.key, name: clean(p.name, 60), fn: p.fn, of: clean(p.of || 'orders', 40), windowDays: isNum(p.windowDays) ? p.windowDays : null, formula: p.fn.replace('_', ' ') + ' of ' + clean(p.of || 'orders', 40) + (isNum(p.windowDays) ? ' in ' + p.windowDays + ' days' : ''), tick: ctx.tick }; }); },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You defined the trait ' + clean(p.name, 60) + ' (draft)'; }
    });
    d('model/load-rows', {
      label: 'Load sample rows',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'load rows'); if (e) return e;
        if (!isObj(p) || !objOf(w, p.object)) return 'Pick one of your custom objects.';
        if (!Array.isArray(p.rows) || !p.rows.length || p.rows.length > 200) return 'Send 1 to 200 rows.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var o = objOf(w, p.object), rules = {};
        DM.attributes(w, p.object).forEach(function (a) { rules[a.key] = { type: a.type === 'reference' ? 'text' : a.type, required: a.required, values: a.enum || undefined }; });
        var res = DM.validate(p.rows, rules), rec = assign({}, DM.slice(w).records), q = DM.slice(w).quarantine, byId = assign({}, q.byId), order = q.order.slice();
        rec[p.object] = (rec[p.object] || []).concat(res.valid).slice(-200);
        res.rejects.forEach(function (r) { var id = nextId(w, 'q-'); byId[id] = { id: id, source: 'object:' + p.object, object: p.object, row: r.row, index: r.index, reasons: r.reasons, state: 'open', tick: ctx.tick }; order.push(id); });
        put(w, { records: rec, quarantine: { byId: byId, order: order.slice(-200) } });
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You loaded ' + plural(p.rows.length, 'row') + ' into ' + p.object; }
    });
    d('model/publish', {
      label: 'Publish model changes', by: ['user', 'agent:*'],
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'publish model changes'); if (e) return e;
        var s = DM.slice(w); if (!s.draft) return 'There are no model changes to publish.';
        var df = DM.diff(w); if (df.empty) return 'There are no model changes to publish.';
        var dr = DM.dryRun(w); if (dr.blocked) return dr.text;
        var blocked = DM.diff(w).removed.filter(function (x) { return x.kind === 'fields'; }).map(function (x) { return DM.impact(w, x.key); }).filter(function (i) { return i.blocking.length; })[0];
        if (blocked) return 'Live journey “' + blocked.blocking[0].name + '” uses a field you removed. Edit the journey first.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = DM.slice(w), df = DM.diff(w), v = (s.version || 0) + 1, vers = s.versions.concat([{ version: v, tick: ctx.tick, by: ctx.agentId || ctx.by || 'user', summary: DM.diffText(df), before: clone(s.published) }]).slice(-20);
        put(w, { published: clone(s.draft), draft: null, version: v, versions: vers });
      },
      inverse: function (w) { var s = DM.slice(w); return [{ type: 'model/restore', payload: { version: (s.version || 0) + 1 } }]; },
      describe: function (w, p) { return 'You published the model (' + DM.diffText(DM.diff(w)) + ')'; }
    });
    d('model/discard', {
      label: 'Discard model changes', by: ['user'],
      validate: function (w, p, ctx) { var e = adm(ctx, 'discard model changes'); if (e) return e; return DM.slice(w).draft ? null : 'There is nothing to discard.'; },
      reduce: function (w) {
        var s = DM.slice(w), rec = assign({}, s.records);
        Object.keys((s.draft && s.draft.objects) || {}).forEach(function (k) { if (!s.published.objects[k]) delete rec[k]; });   // rows held for an object that never went live go with the draft
        put(w, { draft: null, records: rec });
      },
      inverse: function () { return []; },
      describe: function () { return 'You discarded the draft model changes'; }
    });
    d('model/restore', {
      label: 'Restore an earlier model', by: ['user'],
      validate: function (w, p, ctx) { var e = adm(ctx, 'restore the model'); if (e) return e; var s = DM.slice(w); return isObj(p) && s.versions.some(function (x) { return x.version === p.version; }) ? null : 'That version is not available.'; },
      reduce: function (w, p, ctx) {
        var s = DM.slice(w), v = s.versions.filter(function (x) { return x.version === p.version; })[0], nv = (s.version || 0) + 1;
        put(w, { published: clone(v.before), draft: null, version: nv, versions: s.versions.concat([{ version: nv, tick: ctx.tick, by: ctx.by || 'user', summary: 'Restored version ' + (p.version - 1), before: clone(s.published) }]).slice(-20) });
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You restored the model from before version ' + p.version; }
    });

    d('label/set', {
      label: 'Set a sensitivity label', by: ['user', 'agent:architect'],   /* the Architect only proposes: it never runs on autopilot, so a person approves every label */
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'review a field'); if (e) return e;
        if (!isObj(p) || !refKnown(w, p.ref)) return 'That field is not in the model.';
        if (DM.LABEL_IDS.indexOf(p.label) < 0) return 'Pick a sensitivity label.';
        if (p.purposes !== undefined && (!Array.isArray(p.purposes) || p.purposes.some(function (x) { return DM.PURPOSE_IDS.indexOf(x) < 0; }))) return 'Pick purposes from the list.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var l = assign({}, DM.slice(w).labels), cur = DM.attribute(w, p.ref);
        l[p.ref] = { label: p.label, purposes: (p.purposes !== undefined ? p.purposes : (cur ? cur.purposes : [])).slice(), tick: ctx.tick, by: ctx.by || 'user' };
        put(w, { labels: l });
      },
      inverse: function (w, p) { var a = DM.attribute(w, p.ref); return a ? [{ type: 'label/set', payload: { ref: p.ref, label: a.label, purposes: a.purposes.slice() } }] : []; },
      describe: function (w, p) { return 'You labelled ' + p.ref + ' as ' + p.label; }
    });
    d('map/set', {
      label: 'Save a field mapping',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change a mapping'); if (e) return e;
        if (!isObj(p) || !clean(p.source, 60) || !clean(p.stream, 60) || !known(w, p.target)) return 'Pick a source, a stream and a target object.';
        if (!Array.isArray(p.fields) || p.fields.length > 100) return 'Send up to 100 field mappings.';
        var seen = {};
        for (var i = 0; i < p.fields.length; i++) {
          var f = p.fields[i];
          if (!isObj(f) || !clean(f.from, 80)) return 'Each mapping needs a source field.';
          if (f.to) { if (!refKnown(w, f.to)) return '“' + f.to + '” is not in the model.'; if (seen[f.to]) return 'Two fields map to ' + f.to + '.'; seen[f.to] = 1; }
          if (f.transform && DM.TRANSFORMS.every(function (t) { return t.id !== f.transform; })) return 'Unknown transform.';
        }
        return null;
      },
      reduce: function (w, p, ctx) {
        var m = assign({}, DM.slice(w).maps), prev = m[p.source];
        m[p.source] = { stream: clean(p.stream, 60), target: p.target, fields: p.fields.map(function (f) { return { from: clean(f.from, 80), to: f.to || null, transform: f.transform || 'none', confidence: isNum(f.confidence) ? f.confidence : null }; }),
          version: (prev ? prev.version : 0) + 1, status: p.status === 'draft' ? 'draft' : 'live', tick: ctx.tick, conflict: p.conflict === 'fill-blanks' || p.conflict === 'newest' ? p.conflict : 'replace', deletes: p.deletes === 'soft' || p.deletes === 'remove' ? p.deletes : 'ignore' };
        put(w, { maps: m });
      },
      inverse: function (w, p) { var o = DM.slice(w).maps[p.source]; return o ? [{ type: 'map/set', payload: { source: p.source, stream: o.stream, target: o.target, fields: o.fields.slice(), conflict: o.conflict, deletes: o.deletes } }] : []; },
      describe: function (w, p) { return 'You saved ' + plural(p.fields.length, 'field mapping') + ' for ' + sourceName(p.source); }
    });
    d('contract/set', {
      label: 'Set a data contract',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change a contract'); if (e) return e;
        if (!isObj(p) || !clean(p.source, 60)) return 'Pick a source.';
        if (!DM.ENFORCEMENT.some(function (x) { return x.id === p.enforcement; })) return 'Pick Observe, Quarantine or Block.';
        return null;
      },
      reduce: function (w, p, ctx) { var c = assign({}, DM.slice(w).contracts); c[p.source] = { enforcement: p.enforcement, rules: isObj(p.rules) ? clone(p.rules) : (c[p.source] ? c[p.source].rules : {}), tick: ctx.tick, version: (c[p.source] ? c[p.source].version : 0) + 1 }; put(w, { contracts: c }); },
      inverse: function (w, p) { var o = DM.slice(w).contracts[p.source]; return o ? [{ type: 'contract/set', payload: { source: p.source, enforcement: o.enforcement, rules: clone(o.rules) } }] : []; },
      describe: function (w, p) { return 'You set ' + sourceName(p.source) + ' to ' + p.enforcement; }
    });
    d('identity/rule', {
      label: 'Change identity rules', by: ['user', 'agent:architect'],
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'change identity rules'); if (e) return e;
        if (!isObj(p)) return 'Send the rules.';
        if (p.rules !== undefined) {
          if (!Array.isArray(p.rules) || !p.rules.length || p.rules.some(function (r) { return !isObj(r) || DM.IDENTIFIERS.every(function (i) { return i.id !== r.id; }); })) return 'Pick identifiers from the list.';
          if (!p.rules.some(function (r) { return r.unique; })) return 'At least one identifier must be unique, or nobody can be matched.';
        }
        if (p.policy !== undefined && (!isObj(p.policy) || Object.keys(p.policy).some(function (k) { return ['newest', 'priority', 'first'].indexOf(p.policy[k]) < 0; }))) return 'Merge policy is newest, source priority or first value.';
        return null;
      },
      reduce: function (w, p) { var id = assign({}, DM.slice(w).identity); if (p.rules) id.rules = p.rules.map(function (r) { return { id: r.id, unique: !!r.unique }; }); if (p.policy) id.policy = assign({}, p.policy); put(w, { identity: id }); },
      inverse: function (w) { var id = DM.slice(w).identity; return [{ type: 'identity/rule', payload: { rules: DM.identityRules(w), policy: assign({}, id.policy) } }]; },
      describe: function () { return 'You changed the identity rules'; }
    });
    d('identity/decide', {
      label: 'Decide a possible duplicate', by: ['user'],
      validate: function (w, p, ctx) { var e = adm(ctx, 'decide duplicates'); if (e) return e; return isObj(p) && clean(p.keep, 80) && clean(p.merge, 80) && (p.decision === 'merge' || p.decision === 'keep') ? null : 'Choose merge or keep separate.'; },
      reduce: function (w, p) {
        var id = assign({}, DM.slice(w).identity), dec = assign({}, id.decisions); dec[p.keep + '|' + p.merge] = p.decision; id.decisions = dec; put(w, { identity: id });
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You ' + (p.decision === 'merge' ? 'merged' : 'kept separate') + ' two possible duplicates'; }
    });
    d('destination/define', {
      label: 'Set up a destination',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'set up a destination'); if (e) return e;
        if (!isObj(p) || !clean(p.name, 60)) return 'Name the destination.';
        var kind = DM.DESTINATION_KINDS.filter(function (k) { return k.id === p.kind; })[0];
        if (!kind || !kind.ready) return 'That kind of destination is not available yet.';
        if (DM.PURPOSE_IDS.indexOf(p.purpose) < 0) return 'Pick the purpose it is for.';
        if (!w.segments || !w.segments.byId[p.audience]) return 'Pick an audience.';
        if (p.kind === 'webhook' && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(String(p.url || ''))) return 'A webhook needs an https:// address.';
        (p.fields || []).forEach(function () { /* checked below */ });
        for (var i = 0; i < (p.fields || []).length; i++) { var pf = DM.preflight(w, p.fields[i]); if (!pf.usable) return pf.warns[0] || 'A field is not usable.'; if (!usableFor(pf.attr.label, 'destination')) return '“' + pf.attr.name + '” is Sensitive and cannot be sent to a destination.'; }
        if (p.id && !DM.slice(w).destinations.byId[p.id]) return 'That destination is gone.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var dd = DM.slice(w).destinations, id = p.id || nextId(w, 'dest-'), by = assign({}, DM.slice(w).destinations.byId), order = DM.slice(w).destinations.order.slice();
        if (order.indexOf(id) < 0) order.push(id);
        by[id] = { id: id, name: clean(p.name, 60), kind: p.kind, url: p.kind === 'webhook' ? String(p.url) : null, purpose: p.purpose, audience: p.audience, fields: (p.fields || []).slice(0, 30), schedule: p.schedule || 'manual', tick: ctx.tick, approved: true };
        ctx.created.push(id);
        put(w, { destinations: assign({}, DM.slice(w).destinations, { byId: by, order: order }) });
      },
      inverse: function (w, p) { return p.id ? [] : [{ type: 'destination/remove', payload: { id: '$created:0' } }]; },
      describe: function (w, p) { return 'You set up the destination ' + clean(p.name, 60); }
    });
    d('destination/remove', {
      label: 'Remove a destination', by: ['user'],
      validate: function (w, p, ctx) { var e = adm(ctx, 'remove a destination'); if (e) return e; return isObj(p) && DM.slice(w).destinations.byId[p.id] ? null : 'That destination is gone.'; },
      reduce: function (w, p) { var dd = DM.slice(w).destinations, by = assign({}, dd.byId), snap = assign({}, dd.snap); delete by[p.id]; delete snap[p.id]; put(w, { destinations: assign({}, dd, { byId: by, order: dd.order.filter(function (x) { return x !== p.id; }), snap: snap }) }); },
      inverse: function () { return []; },
      describe: function () { return 'You removed a destination'; }
    });
    d('destination/run', {
      label: 'Run a destination',
      validate: function (w, p, ctx) { var e = adm(ctx, 'run a destination'); if (e) return e; var x = isObj(p) && DM.slice(w).destinations.byId[p.id]; if (!x) return 'That destination is gone.'; var pv = DM.destinationPreview(w, x); return pv.ok ? null : pv.text; },
      reduce: function (w, p, ctx) {
        var dd = DM.slice(w).destinations, x = dd.byId[p.id], pv = DM.destinationPreview(w, x), snap = assign({}, dd.snap);
        snap[p.id] = pv.ids.slice();
        var run = { id: 'dr-' + p.id + '-' + ctx.tick, destination: p.id, tick: ctx.tick, added: pv.added, removed: pv.removed, sent: pv.added + pv.removed, excluded: pv.excludedTotal, status: 'Completed', sample: !isReal(w), note: x.kind === 'webhook' ? 'Sample: nothing was sent to the address.' : 'Sample: the file is built when you download it.' };
        put(w, { destinations: assign({}, dd, { snap: snap, runs: [run].concat(dd.runs).slice(0, 40) }) });
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You ran a destination'; }
    });
    d('destination/retry-reject', {
      label: 'Retry a row a destination rejected',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'retry a row'); if (e) return e;
        var j = isObj(p) && DM.destinationRejects(w).filter(function (x) { return x.id === p.id; })[0];
        if (!j) return 'That row is gone.'; if (j.state !== 'open') return 'That row is already closed.'; if (!isObj(p.row)) return 'Send the corrected row.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var dd = DM.slice(w).destinations, found = null;
        dd.runs.forEach(function (r) { (r.rejects || EMPTY_LIST).forEach(function (j) { if (j.id === p.id) found = j; }); });
        var ok = !found.rule || new RegExp(found.rule.pattern).test(String(p.row[found.rule.field] === undefined ? '' : p.row[found.rule.field]));
        var runs = dd.runs.map(function (r) { return (r.rejects || EMPTY_LIST).some(function (j) { return j.id === p.id; }) ? assign({}, r, { rejects: r.rejects.map(function (j) { return j.id !== p.id ? j : (ok ? assign({}, j, { state: 'sent', row: p.row, tickDone: ctx.tick }) : assign({}, j, { row: p.row, error: 'Still rejected: ' + found.rule.field + ' must match ' + found.rule.pattern })); }) }) : r; });
        put(w, { destinations: assign({}, dd, { runs: runs }) });
      },
      inverse: function () { return []; },
      describe: function () { return 'You fixed and retried a row a destination rejected'; }
    });
    d('quality/replay', {
      label: 'Replay a rejected row',
      validate: function (w, p, ctx) { var e = adm(ctx, 'replay a row'); if (e) return e; var q = isObj(p) && DM.slice(w).quarantine.byId[p.id]; if (!q) return 'That row is gone.'; if (q.state !== 'open') return 'That row is already closed.'; if (!isObj(p.row)) return 'Send the corrected row.'; return null; },
      reduce: function (w, p, ctx) {
        var s = DM.slice(w), q = s.quarantine.byId[p.id], o = objOf(w, q.object), rules = {};
        DM.attributes(w, q.object).forEach(function (a) { rules[a.key] = { type: a.type === 'reference' ? 'text' : a.type, required: a.required, values: a.enum || undefined }; });
        var res = DM.validate([p.row], rules), byId = assign({}, s.quarantine.byId);
        if (res.valid.length) { var rec = assign({}, s.records); rec[q.object] = (rec[q.object] || []).concat(res.valid).slice(-200); byId[p.id] = assign({}, q, { state: 'replayed', tick: ctx.tick }); put(w, { records: rec, quarantine: assign({}, s.quarantine, { byId: byId }) }); }
        else { byId[p.id] = assign({}, q, { reasons: res.rejects[0].reasons, row: p.row }); put(w, { quarantine: assign({}, s.quarantine, { byId: byId }) }); }
      },
      inverse: function () { return []; },
      describe: function () { return 'You replayed a rejected row'; }
    });
    d('quality/drop', {
      label: 'Drop a rejected row',
      validate: function (w, p, ctx) { var e = adm(ctx, 'drop a row'); if (e) return e; var q = isObj(p) && DM.slice(w).quarantine.byId[p.id]; return q && q.state === 'open' ? null : 'That row is already closed.'; },
      reduce: function (w, p, ctx) { var s = DM.slice(w), byId = assign({}, s.quarantine.byId); byId[p.id] = assign({}, byId[p.id], { state: 'dropped', tick: ctx.tick }); put(w, { quarantine: assign({}, s.quarantine, { byId: byId }) }); },
      inverse: function () { return []; },
      describe: function () { return 'You dropped a rejected row'; }
    });
    d('data/run', {
      label: 'Run a sync',
      validate: function (w, p, ctx) {
        var e = adm(ctx, 'run a sync'); if (e) return e;
        var src = isObj(p) && DM.sources(w).filter(function (x) { return x.id === p.source; })[0];
        if (!src) return 'Pick a source.';
        if (src.status === 'Broken') return src.name + ' is broken: ' + src.reason;
        if (src.paused) return src.name + ' is paused.';
        var s = DM.slice(w), tick = w.meta.tick;
        if (s.runs.some(function (r) { return r.source === p.source && r.tick === tick && r.trigger === 'manual'; })) return 'A sync is already running for ' + src.name + '.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = DM.slice(w), n = hashN(p.source + ':' + ctx.tick, 40) + 3;
        put(w, { runs: [{ id: 'rm-' + p.source + '-' + ctx.tick, source: p.source, trigger: 'manual', tick: ctx.tick, durationSec: 6, read: n, created: Math.round(n * 0.15), updated: Math.round(n * 0.8), skipped: n - Math.round(n * 0.15) - Math.round(n * 0.8), rejected: 0, status: 'Completed', cursor: 'updated_at ' + ctx.tick, mode: p.mode === 'full' ? 'full' : 'incremental', sample: true }].concat(s.runs).slice(0, 40) });
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You ran a sync for ' + sourceName(p.source); }
    });
    if (Cat.UNDO_TABLE) {
      var U = Cat.UNDO_TABLE;
      ['model/define-object', 'model/add-field', 'model/change-field', 'model/remove-field', 'model/remove-object', 'model/relate', 'model/unrelate', 'model/event', 'model/event-remove', 'model/trait', 'model/load-rows', 'model/publish', 'model/discard', 'model/restore',
        'label/set', 'map/set', 'contract/set', 'identity/rule', 'identity/decide', 'destination/define', 'destination/remove', 'destination/run', 'quality/replay', 'quality/drop', 'data/run', 'destination/retry-reject'].forEach(function (t) { U[t] = ['setting', 'restores the previous data setting']; });
    }
  }
  function register() { if (MC.catalog && typeof MC.catalog.define === 'function') defs(); }
  register();
  DM.defineActions = defs;
  DM.register = register;
})();
