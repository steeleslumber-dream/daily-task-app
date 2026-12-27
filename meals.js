// The Meals tab: tonight, the week, and dinner ideas by the kind of meal you feel like.
const IDEAS = {
  Quick: [
    ['Chicken quesadillas', 'tortillas, chicken, shredded cheese, salsa, sour cream'],
    ['Garlic butter shrimp pasta', 'spaghetti, shrimp, butter, garlic, parmesan, lemon'],
    ['Beef and broccoli stir fry', 'flank steak, broccoli, soy sauce, garlic, ginger, rice'],
    ['BLT sandwiches and soup', 'bread, bacon, lettuce, tomatoes, mayo, tomato soup'],
    ['Sausage and peppers', 'Italian sausage, bell peppers, onion, hoagie rolls'],
    ['Breakfast for dinner', 'eggs, bacon, pancake mix, syrup, fruit'],
  ],
  Comfort: [
    ['Meatloaf and mashed potatoes', 'ground beef, breadcrumbs, eggs, onion, ketchup, potatoes, butter, milk, green beans'],
    ['Chicken pot pie', 'chicken, pie crust, frozen mixed vegetables, cream of chicken soup, milk'],
    ['Beef chili', 'ground beef, kidney beans, crushed tomatoes, onion, chili powder, shredded cheese'],
    ['Baked mac and cheese', 'elbow macaroni, cheddar cheese, milk, butter, flour, breadcrumbs'],
    ['Chicken and dumplings', 'chicken, chicken broth, biscuit dough, carrots, celery, onion'],
    ['Shepherd’s pie', 'ground beef, potatoes, frozen peas and carrots, beef broth, onion, butter'],
  ],
  Healthy: [
    ['Lemon chicken and roasted vegetables', 'chicken breast, zucchini, bell peppers, red onion, lemon, olive oil'],
    ['Salmon with asparagus', 'salmon fillets, asparagus, lemon, garlic, olive oil, rice'],
    ['Turkey taco lettuce wraps', 'ground turkey, romaine lettuce, tomatoes, avocado, taco seasoning'],
    ['Greek chicken bowls', 'chicken, rice, cucumber, tomatoes, feta, tzatziki'],
    ['Chicken vegetable soup', 'chicken, chicken broth, carrots, celery, onion, spinach'],
    ['Shrimp and vegetable stir fry', 'shrimp, snap peas, bell peppers, carrots, soy sauce, brown rice'],
  ],
  Mexican: [
    ['Tacos', 'ground beef, taco shells, taco seasoning, lettuce, tomatoes, shredded cheese, sour cream'],
    ['Chicken enchiladas', 'chicken, tortillas, enchilada sauce, shredded cheese, sour cream'],
    ['Fajitas', 'flank steak, bell peppers, onion, tortillas, fajita seasoning, guacamole'],
    ['Burrito bowls', 'chicken, rice, black beans, corn, salsa, avocado, shredded cheese'],
    ['Carnitas', 'pork shoulder, orange, onion, garlic, tortillas, cilantro, limes'],
    ['Loaded nachos', 'tortilla chips, ground beef, black beans, shredded cheese, jalapeños, salsa'],
  ],
  Italian: [
    ['Spaghetti and meatballs', 'spaghetti, meatballs, marinara sauce, parmesan, garlic bread'],
    ['Chicken parmesan', 'chicken breast, breadcrumbs, eggs, marinara sauce, mozzarella, spaghetti'],
    ['Lasagna', 'lasagna noodles, ground beef, marinara sauce, ricotta, mozzarella, eggs'],
    ['Chicken alfredo', 'fettuccine, chicken, heavy cream, parmesan, butter, garlic'],
    ['Homemade pizza', 'pizza dough, pizza sauce, mozzarella, pepperoni, bell peppers'],
    ['Tortellini soup', 'tortellini, Italian sausage, chicken broth, diced tomatoes, spinach'],
  ],
  Asian: [
    ['Chicken fried rice', 'rice, chicken, eggs, frozen peas and carrots, soy sauce, green onions'],
    ['Teriyaki chicken', 'chicken thighs, teriyaki sauce, rice, broccoli'],
    ['Pork lo mein', 'lo mein noodles, pork, cabbage, carrots, soy sauce, sesame oil'],
    ['Chicken curry', 'chicken, curry paste, coconut milk, onion, bell peppers, rice'],
    ['Ramen with egg', 'ramen noodles, chicken broth, eggs, mushrooms, green onions, soy sauce'],
    ['Orange chicken', 'breaded chicken, orange sauce, rice, green beans'],
  ],
  Grill: [
    ['Burgers', 'ground beef, hamburger buns, cheese slices, lettuce, tomatoes, pickles, chips'],
    ['Steak and baked potatoes', 'steaks, potatoes, butter, sour cream, salad mix'],
    ['BBQ chicken', 'chicken pieces, BBQ sauce, corn on the cob, coleslaw'],
    ['Brats and potato salad', 'bratwurst, buns, mustard, sauerkraut, potato salad'],
    ['Kebabs', 'chicken, bell peppers, red onion, mushrooms, marinade, skewers'],
    ['Pork chops and corn', 'pork chops, corn on the cob, butter, applesauce'],
  ],
  'Slow cooker': [
    ['Pot roast', 'chuck roast, potatoes, carrots, onion, beef broth, onion soup mix'],
    ['Pulled pork', 'pork shoulder, BBQ sauce, onion, hamburger buns, coleslaw'],
    ['Salsa chicken', 'chicken breast, salsa, taco seasoning, tortillas, rice'],
    ['Beef stew', 'stew beef, potatoes, carrots, celery, beef broth, tomato paste'],
    ['White chicken chili', 'chicken, white beans, green chiles, chicken broth, sour cream'],
    ['Italian beef', 'chuck roast, pepperoncini, Italian seasoning, beef broth, hoagie rolls, provolone'],
  ],
  Vegetarian: [
    ['Veggie stir fry', 'tofu, broccoli, bell peppers, carrots, soy sauce, rice'],
    ['Black bean tacos', 'black beans, tortillas, avocado, salsa, shredded cheese, cabbage'],
    ['Vegetable curry', 'chickpeas, coconut milk, curry paste, spinach, sweet potatoes, rice'],
    ['Grilled cheese and tomato soup', 'bread, cheese slices, butter, tomato soup'],
    ['Eggplant parmesan', 'eggplant, breadcrumbs, eggs, marinara sauce, mozzarella'],
    ['Mushroom risotto', 'arborio rice, mushrooms, vegetable broth, parmesan, onion, butter'],
  ],
};

// Dinners you have planned before, most recent first, so favorites are one tap away.
function ourMeals() {
  const seen = new Map();
  for (const meal of [...state.meals].sort((a, b) => b.day.localeCompare(a.day))) {
    if (!seen.has(meal.name.toLowerCase())) seen.set(meal.name.toLowerCase(), [meal.name, meal.ingredients || '']);
  }
  return [...seen.values()].slice(0, 30);
}
const saved = (list) => list.map((r) => [r.title, r.ingredients]);
// The household's own recipes come first within their kind.
const ideasFor = (type) => {
  if (type === 'Recipes') return saved(state.recipes);
  if (type === 'Ours') return ourMeals();
  const mine = saved(state.recipes.filter((r) => r.type === type));
  return [...mine, ...(IDEAS[type] || []).filter(([name]) => !recipeFor(name))];
};

async function planMeal(day, name, ingredients, people) {
  await run(db.from('meals').upsert({ day, name, ingredients, people }));
  state.meals = await run(db.from('meals').select('*'));
  render();
}

const dayName = (day) => day === today() ? 'Tonight' : day === addDays(today(), 1) ? 'Tomorrow' : niceDay(day, { weekday: 'long', month: 'short', day: 'numeric' });

// Choose a night for an idea.
function useIdea(name, ingredients, day) {
  const days = Array.from({ length: 14 }, (_, n) => addDays(today(), n));
  const when = h('select', {}, days.map((d) => h('option', { value: d }, mealOn(d) ? `${dayName(d)} (replaces ${mealOn(d).name})` : dayName(d))));
  when.value = day || days.find((d) => !mealOn(d)) || days[0];
  let people = prefs.people;
  const recipe = recipeFor(name);
  const method = h('div', { class: 'recipe' });
  const drawMethod = () => recipe && method.replaceChildren(
    h('h2', {}, `Ingredients for ${people}`),
    h('ul', {}, recipeLines(recipe, people).split('\n').map((l) => h('li', {}, l))),
    recipe.steps && h('h2', {}, 'Steps'),
    recipe.steps && h('ol', {}, recipe.steps.split('\n').filter((l) => l.trim()).map((l) => h('li', {}, l.replace(/^\s*\d+[.)]\s+/, '')))));
  drawMethod();
  // A saved recipe's amounts follow the number of people.
  const amounts = () => recipe ? recipeLines(recipe, people) : ingredients;
  const prices = priceBox(amounts, () => people);
  const save = (shop) => async () => {
    await planMeal(when.value, name, amounts(), people);
    d.close();
    if (shop) await addToGroceries(amounts(), people); else toast(`${name} is on the plan`);
  };
  const d = sheet(h('div', { class: 'push' },
    h('h2', {}, name),
    h('div', { class: 'two' },
      h('label', { class: 'field' }, 'People eating', peopleInput(people, (n) => { people = n; prices.draw(); drawMethod(); })),
      h('label', { class: 'field' }, 'Store', storeSelect(prefs.store, (s) => { prefs.store = s; prices.draw(); render(); }))),
    recipe && method,
    prices.box,
    h('label', { class: 'field' }, 'Which night', when),
    ingredients && h('button', { type: 'button', class: 'primary', onclick: save(true) }, 'Plan it and add to Groceries'),
    h('button', { type: 'button', class: ingredients ? 'secondary' : 'primary', onclick: save(false) }, 'Just plan it'),
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Cancel'),
    h('button', { type: 'button', class: 'textbtn', onclick: () => { d.close(); editRecipe(recipe, { title: name, ingredients: splitList(ingredients).join('\n') }); } }, recipe ? 'Edit recipe' : 'Save to our recipes')));
}

function ideaList(type, day, before) {
  const list = ideasFor(type);
  if (!list.length) return [h('div', { class: 'muted' }, type === 'Recipes' ? 'No recipes saved yet.' : 'Dinners you plan will show up here.')];
  return list.map(([name, ingredients]) => h('button', { type: 'button', class: 'idea', onclick: () => { before?.(); useIdea(name, ingredients, day); } },
    h('span', { class: 'title' }, recipeFor(name) ? `📖 ${name}` : name, ingredients && h('em', {}, `about ${dollars(estimate(recipeFor(name) ? recipeLines(recipeFor(name), prefs.people) : ingredients, prefs.people, prefs.store).checkout)}`)),
    ingredients && h('span', { class: 'muted' }, splitList(ingredients).join(', '))));
}

function typeSelect(value, onchange) {
  const select = h('select', { 'aria-label': 'Kind of meal', onchange: () => onchange(select.value) },
    Object.keys(IDEAS).map((t) => h('option', { value: t }, t)), h('option', { value: 'Recipes' }, 'Our recipes'), h('option', { value: 'Ours' }, 'Our past dinners'));
  select.value = value;
  return select;
}

// Ideas for one particular night, opened from that day.
function browseIdeas(day) {
  const results = h('div', { class: 'results' });
  const draw = (type) => { state.mealType = type; results.replaceChildren(...ideaList(type, day, () => d.close())); };
  const d = sheet(h('div', { class: 'push' }, h('h2', {}, `Ideas for ${dayName(day)}`),
    h('label', { class: 'field' }, 'What sounds good?', typeSelect(state.mealType, draw)), results,
    h('button', { type: 'button', class: 'secondary', onclick: () => d.close() }, 'Close')));
  draw(state.mealType);
}

function tonightCard() {
  const t = today(), meal = mealOn(t);
  return h('section', { class: 'card tonight' },
    h('div', { class: 'muted' }, 'Tonight'),
    h('b', { class: 'dish' }, meal ? meal.name : 'Nothing planned yet'),
    meal?.ingredients && h('div', { class: 'muted' }, splitList(meal.ingredients).join(', ')),
    meal?.ingredients && h('b', {}, mealCost(meal)),
    h('div', { class: 'find' },
      h('button', { class: 'primary', onclick: () => browseIdeas(t) }, meal ? 'Swap it' : 'Get ideas'),
      h('button', { class: 'secondary', onclick: () => editMeal(t) }, meal ? 'Edit' : 'Add my own')),
    meal && recipeFor(meal.name) && h('button', { class: 'textbtn', onclick: () => useIdea(meal.name, meal.ingredients, t) }, '📖 View recipe'),
    meal?.ingredients && h('button', { class: 'textbtn', onclick: () => addToGroceries(meal.ingredients, meal.people || prefs.people) }, 'Add ingredients to Groceries'));
}

const mealCost = (meal) => `For ${meal.people || prefs.people} · about ${dollars(estimate(meal.ingredients, meal.people || prefs.people, prefs.store).checkout)}`;

function mealsView() {
  const start = state.mealWeek ? 7 : 1;
  const days = Array.from({ length: state.mealWeek ? 7 : 6 }, (_, n) => addDays(today(), start + n));
  const planned = Array.from({ length: 7 }, (_, n) => addDays(today(), (state.mealWeek ? 7 : 0) + n)).filter(mealOn).length;
  const week = Array.from({ length: 7 }, (_, n) => mealOn(addDays(today(), (state.mealWeek ? 7 : 0) + n))).filter((m) => m?.ingredients);
  const total = week.reduce((sum, m) => sum + estimate(m.ingredients, m.people || prefs.people, prefs.store).checkout, 0);
  return {
    title: 'Meals', sub: `${planned} of 7 dinners planned${week.length ? ` · about ${dollars(total)}` : ''}`,
    body: [h('div', { class: 'scroll' },
      h('div', { class: 'two' },
        h('label', { class: 'field' }, 'Cooking for', Object.assign(peopleInput(prefs.people, (n) => { prefs.people = n; }), { onchange: render })),
        h('label', { class: 'field' }, 'Shopping at', storeSelect(prefs.store, (s) => { prefs.store = s; render(); }))),
      tonightCard(),
      h('div', { class: 'pills' }, ['This week', 'Next week'].map((label, n) => pill(label, state.mealWeek === n, () => { state.mealWeek = n; render(); }))),
      h('section', { class: 'card week' }, days.map((day) => {
        const meal = mealOn(day);
        return h('button', { class: 'night', onclick: () => editMeal(day) },
          h('span', { class: 'date' }, h('small', {}, niceDay(day, { weekday: 'short' })), h('b', {}, String(fromIso(day).getDate()))),
          h('span', { class: meal ? 'title' : 'muted' }, meal ? meal.name : 'Open night', meal?.ingredients && h('small', {}, mealCost(meal))),
          h('span', { class: 'plus', 'aria-hidden': 'true' }, meal ? '›' : '+'));
      })),
      h('h2', {}, 'Meal ideas'),
      h('button', { class: 'secondary', onclick: () => editRecipe() }, '+ Add our own recipe'),
      h('label', { class: 'field' }, 'What sounds good?', typeSelect(state.mealType, (type) => { state.mealType = type; render(); })),
      ideaList(state.mealType))],
  };
}
