// Grocery price estimates. These are NOT live store prices: none of these stores offers a price feed the app can use.
// Each line: ingredient | typical Walmart package price | package | packages needed to feed 4.
// Other stores are scaled from Walmart using a 2025 Twin Cities basket comparison. A price you enter yourself always wins.
const STORES = { ALDI: 0.95, Walmart: 1, Target: 1.2, 'Hy-Vee': 1.3, 'Cub Foods': 1.36 };
const CATALOG = Object.fromEntries(`
tortillas|2.6|pack|1
chicken|7|2 lb|0.75
shredded cheese|2.3|8 oz bag|0.75
salsa|2.5|jar|0.5
sour cream|2|16 oz|0.5
spaghetti|1|1 lb|1
shrimp|8|1 lb|1
butter|4|1 lb|0.25
garlic|0.6|head|0.5
parmesan|3|8 oz|0.4
lemon|0.6|each|1
flank steak|11|1.25 lb|1
broccoli|2.5|12 oz|1.5
soy sauce|1.8|bottle|0.25
ginger|1|piece|0.5
rice|2|2 lb bag|0.25
bread|2|loaf|0.5
bacon|5|12 oz|1
lettuce|2|head|0.75
tomatoes|1.8|1 lb|1
mayo|3.5|jar|0.15
tomato soup|1.2|can|2
italian sausage|4|5 links|1
bell peppers|0.9|each|3
onion|0.8|each|1
hoagie rolls|2.5|6 pack|1
eggs|3|dozen|0.5
pancake mix|2.5|box|0.35
syrup|3|bottle|0.25
fruit|4|bag|1
ground beef|6|1 lb|1.25
breadcrumbs|1.8|canister|0.25
ketchup|1.8|bottle|0.15
potatoes|4|5 lb bag|0.4
milk|3|gallon|0.15
green beans|2|1 lb|1
pie crust|3|2 pack|1
frozen mixed vegetables|1.2|12 oz|1
cream of chicken soup|1.1|can|2
kidney beans|0.9|can|2
crushed tomatoes|1.6|28 oz can|1
chili powder|1.5|jar|0.2
elbow macaroni|1.2|1 lb|1
cheddar cheese|2.5|8 oz|1.5
flour|2.5|5 lb bag|0.05
chicken broth|1.8|32 oz|1
biscuit dough|2|can|1
carrots|1.2|1 lb|0.5
celery|1.8|bunch|0.4
frozen peas and carrots|1.2|12 oz|1
beef broth|1.8|32 oz|1
chicken breast|8|2.5 lb|0.6
zucchini|0.8|each|2
red onion|1|each|1
olive oil|6|bottle|0.1
salmon fillets|10|1 lb|1.25
asparagus|3.5|1 lb|1
ground turkey|4|1 lb|1.25
romaine lettuce|3|3 pack|1
avocado|0.8|each|2
taco seasoning|0.7|packet|1
cucumber|0.7|each|1
feta|3|6 oz|0.75
tzatziki|3.5|tub|1
spinach|2.5|bag|0.75
snap peas|2.5|8 oz|1
brown rice|2|2 lb bag|0.25
taco shells|1.8|12 ct|1
enchilada sauce|2|can|1
fajita seasoning|0.8|packet|1
guacamole|3.5|tub|1
black beans|0.9|can|2
corn|0.7|can|1
pork shoulder|9|4 lb|0.6
orange|0.8|each|1
cilantro|0.7|bunch|0.5
limes|0.35|each|3
tortilla chips|2.5|bag|1
jalapeños|0.15|each|3
meatballs|7|26 oz bag|0.75
marinara sauce|2.2|jar|1
garlic bread|2.5|loaf|1
mozzarella|2.3|8 oz|1
lasagna noodles|1.8|box|1
ricotta|2.8|15 oz|1
fettuccine|1.2|1 lb|1
heavy cream|3|pint|0.75
pizza dough|1.8|ball|2
pizza sauce|1.6|jar|1
pepperoni|3|bag|0.5
tortellini|4|bag|1
diced tomatoes|1|can|1
green onions|1|bunch|0.5
chicken thighs|6|2.5 lb|0.75
teriyaki sauce|2.5|bottle|0.6
lo mein noodles|2.5|pack|1
pork|7|2 lb|0.6
cabbage|2.5|head|0.5
sesame oil|3|bottle|0.15
curry paste|3|jar|0.4
coconut milk|1.8|can|1
ramen noodles|0.3|pack|4
mushrooms|2|8 oz|1
breaded chicken|8|25 oz bag|1
orange sauce|2.5|bottle|0.75
hamburger buns|1.8|8 pack|0.5
cheese slices|2.5|pack|0.4
pickles|2.5|jar|0.15
chips|3|bag|1
steaks|10|1 lb|1.5
salad mix|2.8|bag|1
chicken pieces|7|3 lb|1
bbq sauce|2|bottle|0.4
corn on the cob|0.6|ear|4
coleslaw|3|tub|1
bratwurst|5|5 links|1
buns|1.8|8 pack|0.75
mustard|1.2|bottle|0.1
sauerkraut|2|jar|0.5
potato salad|4|tub|1
marinade|2.5|bottle|0.75
skewers|1.5|pack|0.25
pork chops|7|1.75 lb|1
applesauce|2.2|jar|0.5
chuck roast|18|3 lb|0.8
onion soup mix|1.2|box|0.5
stew beef|10|1.75 lb|1
tomato paste|0.6|can|1
white beans|0.9|can|2
green chiles|1|can|1
pepperoncini|2.5|jar|0.3
italian seasoning|1.5|jar|0.1
provolone|2.5|8 oz|1
tofu|2|block|1.25
chickpeas|0.9|can|2
sweet potatoes|1|each|2
eggplant|1.8|each|2
arborio rice|3.5|bag|0.6
vegetable broth|1.8|32 oz|1.25
`.trim().split('\n').map((line) => { const [name, price, pack, per4] = line.split('|'); return [name, { price: +price, pack, per4: +per4 }]; }));

const prefs = {
  get people() { return Math.min(30, Math.max(1, +localStorage.getItem('people') || 4)); },
  set people(n) { localStorage.setItem('people', n); },
  get store() { const s = localStorage.getItem('store'); return s in STORES ? s : 'ALDI'; },
  set store(s) { localStorage.setItem('store', s); },
};
const dollars = (n) => n < 1 ? 'under $1' : `$${Math.round(n)}`;
const myPrice = (name, store) => state.prices.find((p) => p.store === store && p.item === name.toLowerCase());

function packsFromAmount(text, pack) {
  const found = text.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+)\s*(lbs?|pounds?|oz|cans?|jars?|bottles?|bags?|box(?:es)?|packets?|dozen)?(?![a-z])/);
  if (!found) return null;
  const amount = found[1].split(/\s+/).reduce((a, part) => { const [x, y] = part.split('/'); return a + (y ? x / y : +x); }, 0);
  const unit = (u) => (u || 'each').replace(/^pounds?$|^lbs$/, 'lb').replace(/^boxes$/, 'box').replace(/(can|jar|bottle|bag|packet)s$/, '$1');
  // "8 oz bag" can be counted in ounces or in bags.
  const words = pack.replace(/^[\d.]+\s*/, '').split(' '), size = parseFloat(pack) || 1;
  if (unit(found[2]) === unit(words[0])) return amount / size;
  return unit(found[2]) === unit(words[words.length - 1]) ? amount : null;
}

// One ingredient for this many people at this store. price is null when there is nothing to go on.
function priceLine(name, people, store) {
  const text = name.toLowerCase();
  // "2 lb ground beef" is still ground beef: fall back to the longest known ingredient inside the line.
  const key = [text, `${text}s`, text.replace(/s$/, '')].find((k) => CATALOG[k])
    || Object.keys(CATALOG).filter((k) => new RegExp(`(^|[^a-z])${k}(s|es)?($|[^a-z])`).test(text)).sort((a, b) => b.length - a.length)[0];
  const info = CATALOG[key], item = key || text;
  const own = myPrice(item, store);
  const price = own ? Number(own.price) : info ? info.price * STORES[store] : null;
  // An amount written in a recipe wins over the typical amount, when it is in the same unit as the package.
  const need = info && packsFromAmount(text, info.pack) || (info?.per4 ?? 1) * people / 4;
  const packs = Math.max(1, Math.ceil(need - 0.001));
  return { name, item, price, packs, pack: info?.pack, mine: !!own, used: price === null ? 0 : price * need, checkout: price === null ? 0 : price * packs };
}
function estimate(ingredients, people, store) {
  const lines = splitList(ingredients || '').map((i) => priceLine(i, people, store));
  return { lines, used: lines.reduce((a, l) => a + l.used, 0), checkout: lines.reduce((a, l) => a + l.checkout, 0), missing: lines.filter((l) => l.price === null).length };
}
const shoppingList = (ingredients, people) => estimate(ingredients, people, prefs.store).lines.map((l) => l.packs > 1 && !/^\d/.test(l.name) ? `${l.name} ×${l.packs}` : l.name);

function peopleInput(value, onchange) {
  const input = h('input', { type: 'number', min: 1, max: 30, inputmode: 'numeric', value: String(value) });
  input.addEventListener('input', () => { const n = Math.round(+input.value); if (n >= 1 && n <= 30) onchange(n); });
  return input;
}
function storeSelect(value, onchange) {
  const select = h('select', { onchange: () => onchange(select.value) }, Object.keys(STORES).map((s) => h('option', { value: s }, s)));
  select.value = value;
  return select;
}

// Enter the real shelf price once and every later estimate at that store uses it.
function editPrice(line, store, done) {
  const input = h('input', { type: 'number', min: '0.01', max: '1000', step: '0.01', inputmode: 'decimal', value: line.price === null ? '' : line.price.toFixed(2) });
  const item = line.item;
  const reload = async () => { state.prices = await run(db.from('prices').select('*')); d.close(); done(); render(); };
  const d = sheet(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!input.value) return;
    await run(db.from('prices').upsert({ store, item, price: +input.value }));
    await reload();
  } },
    h('h2', {}, line.name),
    h('label', { class: 'field' }, `Price at ${store}${line.pack ? ` for one ${line.pack}` : ''}`, input),
    h('button', { class: 'primary' }, 'Save price'),
    line.mine && h('button', { type: 'button', class: 'secondary', onclick: async () => { await run(db.from('prices').delete().eq('store', store).eq('item', item)); await reload(); } }, 'Go back to the estimate'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel')));
}

// Ingredient amounts, the total at the chosen store, and the other stores for comparison.
function priceBox(getIngredients, getPeople) {
  const box = h('div', { class: 'prices' });
  const draw = () => {
    const ingredients = getIngredients(), people = getPeople(), store = prefs.store;
    const e = estimate(ingredients, people, store);
    if (!e.lines.length) return box.replaceChildren();
    box.replaceChildren(
      h('div', { class: 'pricelist' }, e.lines.map((l) => h('button', { type: 'button', class: 'priceline', onclick: () => editPrice(l, store, draw) },
        h('span', {}, l.name, h('small', {}, l.pack ? ` ${l.packs} × ${l.pack}` : '')),
        h('b', { class: l.mine ? 'mine' : '' }, l.price === null ? 'Add price' : `$${l.checkout.toFixed(2)}`)))),
      h('div', { class: 'total' }, h('b', {}, `About ${dollars(e.checkout)} at ${store}`),
        h('small', {}, `For ${people}, buying full packages. The part you use: ${e.used < 1 ? '' : 'about '}${dollars(e.used)}.`),
        e.missing > 0 && h('small', {}, `Not counted: ${e.missing} without a price.`)),
      h('div', { class: 'stores' }, Object.keys(STORES).map((s) => h('button', { type: 'button', class: s === store ? 'on' : '', onclick: () => { prefs.store = s; draw(); render(); } },
        h('small', {}, s), h('b', {}, dollars(estimate(ingredients, people, s).checkout))))),
      h('small', { class: 'muted' }, 'Estimates, not live store prices. Tap an item to enter what it really costs.'));
  };
  draw();
  return { box, draw };
}
