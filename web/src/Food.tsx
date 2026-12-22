import { recentProducts } from "./activity";
import { Load, Skeleton } from "./Load";
import { pages, read } from "./pages";
import { Macros } from "./Macros";
import { t } from "./i18n";
import { shiftDay } from "./sample";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api, message } from "./api";
import { energy, categoryAt, localTime, nextMeal } from "./goals";
import { WaterLog } from "./Hydration";
import { Ingredient, Recipe, Category, format, localDay, Meal, mealNames, macroLabels, Nutrition } from "./domain";
import { round, serving, loadCatalog, macros, Nutrient, nutrients, Portion, Product, scale, searchProducts, summary } from "./nutrition";
import { Remove } from "./Remove";
import { BarcodeScan, PhotoScan } from "./Scanners";
import { Journal } from "./useDiary";


const suggestions = ["5900531000010", "5906827021585", "5900531004537", "5902057001748", "5900977011502"];
type Selection = Portion & Partial<Pick<Product, "barcode" | "brand" | "unit" | "serving">>;

function Credits() {
    return <small className="credits">
        © <a href="https://world.openfoodfacts.org/data" target="_blank" rel="noreferrer">Open Food Facts</a>
        {" · "}<a href="https://www.feed-me-app.com/open-data.html" target="_blank" rel="noreferrer">Feed Me</a>
        {" · "}<a href="/data/LICENSE.txt" target="_blank" rel="noreferrer">ODbL</a>
        {" · "}<a href="/data/produkty-pl.tsv" download>{t("Pobierz bazę")}</a>
    </small>;
}

type SearchProps = { query: string; change: (value: string) => void; select: (product: Product) => void };

function Catalog({ query, change, select }: SearchProps) {
    const [products, setProducts] = useState<Product[]>([]);
    const [error, setError] = useState("");
    const [limit, setLimit] = useState(8);
    useEffect(() => {
        loadCatalog().then(setProducts).catch(error => setError(message(error)));
    }, []);

    const results = useMemo(() => query.trim()
        ? searchProducts(products, query)
        : products.filter(item => suggestions.includes(item.barcode)), [products, query]);

    return <div className="catalog">
        <input type="search" aria-label={t("Szukaj produktu")} placeholder={t("Nazwa, marka lub kod kreskowy")} autoComplete="off"
            value={query} onChange={event => { change(event.target.value); setLimit(8); }} />
        {error ? <p role="alert">{error}</p> : !products.length ? <Skeleton compact label={t("Wczytuję produkty…")} /> : <>
            <div className="row search-info">
                <b>{query.trim() ? t("Wyniki (") + results.length + ")" : t("Na początek")}</b>
                <small>{products.length.toLocaleString(t("pl-PL"))} {t("produktów")}</small>
            </div>
            {!results.length && <p>{t("Spróbuj krótszej nazwy, zeskanuj kod lub wybierz „Własny”.")}</p>}
            {results.slice(0, limit).map(product => <button className="result" key={product.barcode} onClick={() => select(product)}>
                <span><b>{product.name}</b><small>{product.brand || product.barcode}</small></span>
                <span>{format(product.calories)} kcal<small>{t("na 100")} {product.unit}</small></span>
            </button>)}
            {results.length > limit && <button className="link wide" onClick={() => setLimit(limit + 15)}>{t("Pokaż więcej")}</button>}
        </>}
    </div>;
}

function MacroGrid({ values, partial = new Set(), extra = false }: {
    values: Nutrition;
    partial?: Set<Nutrient>;
    extra?: boolean;
}) {
    return <div className="nutrients">
        {(extra ? macros.slice(3) : macros.slice(0, 3)).map(key => {
            const amount = values[key];
            return <div key={key} className={key}>
                <small>{macroLabels[key]}</small>
                <b>{amount == null ? t("b.d.") : format(amount) + " g" + (partial.has(key) ? "*" : "")}</b>
            </div>;
        })}
    </div>;
}

type EditorProps = {
    recipe?: boolean;
    existing?: Meal;
    choice?: Selection;
    source: Meal["source"];
    busy: boolean;
    back: () => void;
    save: (item: Omit<Meal, "id" | "day">) => Promise<void>;
};

function Editor({ recipe = false, existing, choice, source, busy, back, save }: EditorProps) {
    const [time, setTime] = useState(() => existing?.eatenAt ?? localTime());
    const [category, setCategory] = useState<Category>(() => existing?.category ?? categoryAt(time));
    const [picked, setPicked] = useState(!!existing);
    const manual = source === "manual";
    const ai = source === "ai";
    const [name, setName] = useState([choice?.name, choice?.brand].filter(Boolean).join(" · ").slice(0, 100));
    const [unit, setUnit] = useState(choice?.unit ?? "g");
    const [amount, setAmount] = useState(String(choice?.grams ?? 100));
    const [edit, setEdit] = useState(manual || !!existing);
    const [fields, setFields] = useState<Record<Nutrient, string>>(() =>
        Object.fromEntries(nutrients.map(key => [key, String(choice?.[key] ?? "")])) as Record<Nutrient, string>);
    const base = Object.fromEntries(nutrients.map(key => [key, fields[key] === "" ? null : Number(fields[key])])) as Nutrition;
    const valid = +amount >= 1 && +amount <= 10000;
    const values = manual ? base : scale(base, +amount, choice?.grams ?? 100);
    const tooMuch = values.calories > 50000 || macros.some(key => (values[key] ?? 0) > 10000);
    const basis = manual ? t("Wartości dla całej porcji") : t("Wartości dla ") + choice?.grams + " " + unit;
    const sizes = [...new Set([choice?.serving, choice?.grams, 50, 100, 150, 200].filter((n): n is number => !!n && n >= 1))].sort((a, b) => a - b);

    function field(key: Nutrient) {
        const calories = key === "calories";
        return <label key={key}>{calories ? t("Kalorie (kcal)") : macroLabels[key] + " (g)"}
            <input type="number" step="any" inputMode="decimal" min="0" max={calories ? 50000 : 10000}
                placeholder={calories ? "kcal" : "g"} required={calories} value={fields[key]}
                onChange={event => setFields({ ...fields, [key]: event.target.value })} />
        </label>;
    }

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!valid || !name.trim() || values.calories == null || tooMuch) return;
        await save({ ...values, category, eatenAt: time, name: name.trim(), grams: +amount, unit, barcode: choice?.barcode ?? null, source });
    }

    return <form className="meal-editor" autoComplete="off" onSubmit={submit}>
        {!existing && !manual && <button type="button" className="link back" onClick={back}>{recipe ? t("Wróć do przepisów") : ai ? t("Nowe zdjęcie") : t("Zmień produkt")}</button>}
        {ai && <p className="hint">{t("To szacunek AI. Wielkość porcji, kalorie i makroskładniki mogą być niedokładne.")}</p>}
        {edit ? <label>{t("Nazwa posiłku")}<input required maxLength={100} placeholder={t("np. Omlet z warzywami")} value={name} onChange={event => setName(event.target.value)} /></label> :
            <div className="selected-product">
                <h3>{choice?.name}</h3>
                <small>{[choice?.brand, choice?.barcode].filter(Boolean).join(" · ")}</small>
            </div>}
        <div className="columns meal-time">
            <label>{t("Rodzaj posiłku")}<select value={category} onChange={event => {
                setCategory(event.target.value as Category);
                setPicked(true);
            }}>
                {Object.entries(mealNames).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
            </select></label>
            <label>{t("Godzina")}<input type="time" required value={time} onChange={event => {
                setTime(event.target.value);
                if (!picked) setCategory(categoryAt(event.target.value));
            }} /></label>
        </div>
        <div>
            <div className="amount">
                <label>{t("Porcja (")}{unit})<input type="number" step="0.01" min="1" max="10000" inputMode="decimal" required
                    value={amount} onFocus={event => event.currentTarget.select()} onChange={event => setAmount(event.target.value)} /></label>
                {manual && <label>{t("Jednostka")}<select value={unit} onChange={event => setUnit(event.target.value as Meal["unit"])}><option>g</option><option>ml</option></select></label>}
            </div>
            {!manual && <div className="servings">
                {sizes.map(size => <button type="button" key={size} aria-pressed={+amount === size} onClick={() => setAmount(String(size))}>{format(size)} {unit}</button>)}
            </div>}
        </div>
        {!manual && <div className="calculated">
            <div className="row"><b>{t("Twoja porcja")}</b><strong>{valid && values.calories != null ? format(values.calories) + " kcal" : t("b.d.")}</strong></div>
            {valid && <><MacroGrid values={values} /><MacroGrid extra values={values} /></>}
            {macros.some(key => values[key] === null) && <small>{t("Skrót b.d. oznacza brak danych na etykiecie w bazie.")}</small>}
        </div>}
        {!manual && <button type="button" className="link back" onClick={() => setEdit(!edit)}>{edit ? t("Zwiń edycję") : t("Popraw dane")}</button>}
        {edit && <fieldset className="custom-fields">
            <legend>{basis}</legend>
            <div>{nutrients.map(field)}</div>
            <small>{manual ? t("Wpisz wartości porcji. Pola bez danych możesz zostawić puste, poza kaloriami.") : t("Po zmianie wielkości porcji przeliczymy wszystko proporcjonalnie.")}</small>
        </fieldset>}
        {tooMuch && <p role="alert">{t("Sprawdź wielkość porcji i wartości odżywcze.")}</p>}
        {values.calories == null && !edit && <p role="alert">{t("Uzupełnij kalorie w edycji.")}</p>}
        <button className="primary" disabled={busy || !valid || !name.trim() || values.calories == null || tooMuch}>{existing ? t("Zapisz posiłek") : t("Dodaj posiłek")}</button>
        {existing && <button type="button" className="link" onClick={back}>{t("Anuluj")}</button>}
    </form>;
}

function NextMeal({ meals }: { meals: Meal[] }) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const id = setInterval(() => setNow(new Date()), 30000);
        return () => clearInterval(id);
    }, []);
    const plan = nextMeal(meals, now);
    if (!plan) return <small>{t("Po pierwszym posiłku z godziną zobaczysz tu orientacyjną porę kolejnego.")}</small>;
    const { last, window } = plan;
    return <div className="meal-plan">
        <b>{last.category ? mealNames[last.category] : t("Ostatni posiłek")} · {last.eatenAt}</b>
        {window ? <>
            <span>{plan.passed ? t("Sugerowana pora minęła") : t("Kolejny posiłek")} · {window}</span>
            <small>{t("Orientacyjnie 3–4 godziny później. Uwzględnij głód i swój plan dnia.")}</small>
        </> : <small>{t("Po kolacji lub późnym posiłku nie wyznaczamy kolejnej pory na dziś.")}</small>}
    </div>;
}

function DailyMeals({ meals, journal, day }: { meals: Meal[]; journal: Journal; day: string }) {
    const [filter, setFilter] = useState("");
    const [editing, setEditing] = useState<number>();
    const previous = journal.data.meals.filter(meal => meal.day === shiftDay(day, -1));
    const [notice, setNotice] = useState("");

    async function copy() {
        if (!confirm(t("Dodać wszystkie posiłki z poprzedniego dnia? Obecne wpisy zostaną zachowane."))) return;
        if (await journal.copy(day)) {
            setFilter("");
            setNotice(t("Skopiowano posiłki (") + previous.length + ").");
        }
    }

    const target = journal.goals.body ? energy(journal.goals.body).target : null;
    const visible = meals.filter(meal => !filter || meal.category === filter)
        .sort((a, b) => (a.eatenAt ?? "24:00").localeCompare(b.eatenAt ?? "24:00"));
    const { totals, partial } = summary(meals);
    const list = useRef<HTMLElement>(null);

    function showEditor() {
        const panel = document.getElementById("meal-form");
        panel?.focus({ preventScroll: true });
        panel?.scrollIntoView({ block: "start" });
    }

    function showMeals() {
        setFilter("");
        list.current?.focus({ preventScroll: true });
        list.current?.scrollIntoView({ block: "start" });
    }

    return <div className="stack">
        <section className="rest nutrition">
            <div className="row daily-heading">
                <h2>{t("Podsumowanie dnia")}</h2>
                <div className="meal-links">
                    <button className="meal-jump" onClick={showEditor}>{t("Dodaj")}</button>
                    <button className="meal-jump" onClick={showMeals}>{t("Posiłki (")}{meals.length})</button>
                </div>
            </div>
            <strong>{format(totals.calories)} <span>kcal</span></strong>
            {target && <div className="balance">
                <progress aria-label={t("Dzienne kalorie")} max={target} value={Math.min(totals.calories, target)} />
                <span>{t("Cel")} {format(target)} kcal · {totals.calories > target ? t("ponad cel ") : t("pozostało ")}{format(Math.abs(target - totals.calories))} kcal</span>
            </div>}
            {target ? <Macros kcal={target} totals={totals} partial={partial} /> : <MacroGrid values={totals} partial={partial} />}
            <details>
                <summary>{t("Cukry, tłuszcze nasycone i błonnik")}</summary>
                <MacroGrid values={totals} partial={partial} extra />
                {partial.size > 0 && <small>{t("Skrót b.d. oznacza brak danych. Gwiazdka oznacza sumę tylko z posiłków ze znaną wartością.")}</small>}
            </details>
            {day === localDay() && <NextMeal meals={meals} />}
        </section>
        <WaterLog journal={journal} day={day} />
        <section className="meals" tabIndex={-1} ref={list} aria-label={t("Twoje posiłki")}>
            <div className="row"><h2>{t("Twoje posiłki")}</h2><span className="tag">{meals.length}</span></div>
            <div className="meal-shortcuts">
                {previous.length > 0 && <button disabled={journal.busy} className="link" onClick={copy}>{t("Kopiuj z poprzedniego dnia (")}{previous.length})</button>}
                <details>
                    <summary>{t("Ulubione (")}{journal.data.favorites.length})</summary>
                    {!journal.data.favorites.length && <small>{t("Zapisz posiłek z dziennika, aby użyć go ponownie.")}</small>}
                    {journal.data.favorites.map(item => <div key={item.id} className="row">
                        <div><b>{item.name}</b><small>{format(item.grams)} {item.unit} · {format(item.calories)} kcal</small></div>
                        <button className="link" disabled={journal.busy} onClick={async () => {
                            if (await journal.add("meals", { ...item, day, eatenAt: localTime() })) {
                                setFilter("");
                                setNotice(t("Dodano posiłek z ulubionych."));
                            }
                        }}>{t("Dodaj")}</button>
                        <Remove label={item.name} busy={journal.busy} action={() => journal.remove("favorites", item.id)} />
                    </div>)}
                </details>
                {notice && <small role="status">{notice}</small>}
            </div>
            {!meals.length && <div className="empty"><p>{t("Brak posiłków w tym dniu.")}</p></div>}
            {!!meals.length && <div className="meal-filters">
                <button aria-pressed={!filter} onClick={() => setFilter("")}>{t("Wszystkie")}</button>
                {Object.entries(mealNames).map(([id, title]) => <button key={id} aria-pressed={filter === id}
                    onClick={() => setFilter(id)}>{title}</button>)}
            </div>}
            {filter && <small>{visible.length ? t("Razem ") + format(summary(visible).totals.calories) + " kcal" : t("Brak wpisów w tej kategorii.")}</small>}
            {visible.map(meal => <div key={meal.id} className="logged">
                <small className="meal-stamp">{meal.category ? mealNames[meal.category] : t("Bez kategorii")} · {meal.eatenAt ?? t("Bez godziny")}</small>
                <div className="row">
                    <div><b>{meal.name}</b><small>{format(meal.grams)} {meal.unit} · {meal.source === "ai" ? t("Szacunek AI") : meal.source === "manual" ? t("Własny posiłek") : "Open Food Facts"}</small></div>
                    <div className="actions"><b>{format(meal.calories)} kcal</b><Remove label={meal.name} busy={journal.busy} action={() => journal.remove("meals", meal.id)} /></div>
                </div>
                <MacroGrid values={meal} />
                <div className="quick-actions">
                    <button className="link" onClick={() => setEditing(editing === meal.id ? undefined : meal.id)}>{t("Edytuj posiłek")}</button>
                    <button className="link" disabled={journal.busy} onClick={async () => {
                        if (await journal.add("favorites", meal)) setNotice(t("Zapisano w ulubionych."));
                    }}>{t("Do ulubionych")}</button>
                </div>
                {editing === meal.id && <Editor existing={meal} source={meal.source} choice={{ ...meal, barcode: meal.barcode ?? undefined }}
                    busy={journal.busy} back={() => setEditing(undefined)} save={async item => {
                        if (await journal.edit("meals", { ...meal, ...item })) {
                            setEditing(undefined);
                            setFilter("");
                        }
                    }} />}
                <details><summary>{t("Więcej wartości")}</summary><MacroGrid extra values={meal} />
                    {meal.barcode && <a href={"https://world.openfoodfacts.org/product/" + meal.barcode} target="_blank" rel="noreferrer">{t("Produkt w Open Food Facts")}</a>}
                </details>
            </div>)}
        </section>
    </div>;
}

function Recipes({ journal, select }: { journal: Journal; select: (choice: Selection) => void }) {
    const [active, setActive] = useState<Recipe>();
    const [query, setQuery] = useState("");
    const [weight, setWeight] = useState("");
    const recipes = journal.data.recipes;
    const ingredients = active?.ingredients ?? [];
    const amount = !ingredients.some(item => item.unit === "ml") ? round(ingredients.reduce((sum, item) => sum + item.amount, 0)) : 0;
    const yieldGrams = weight ? Number(weight) : amount;
    const preview = active && active.portions > 0 && ingredients.length ? serving({ ...active, yieldGrams }) : undefined;

    function edit(recipe?: Recipe) {
        setActive(recipe);
        setQuery("");
        document.getElementById("meal-form")?.scrollIntoView({ block: "start" });
        setWeight(recipe?.yieldGrams ? String(recipe.yieldGrams) : "");
    }

    function change(next: Ingredient[]) {
        if (active) setActive({ ...active, ingredients: next });
        setWeight("");
    }

    function add(product: Product) {
        const { name, brand, unit } = product;
        change([...ingredients, { ...scale(product, 100, 100), name: [name, brand].filter(Boolean).join(" · ").slice(0, 200), unit, amount: 100 }]);
        setQuery("");
    }

    async function save(event: FormEvent) {
        event.preventDefault();
        if (!active || !active.name.trim() || !ingredients.length || journal.busy) return;
        const data = { ...active, yieldGrams, name: active.name.trim() };
        const saved = data.id ? await journal.edit("recipes", data) : await journal.add("recipes", data);
        if (saved) edit();
    }

    if (!active) return <div className="recipes">
        <button className="outline wide" onClick={() => edit({ id: 0, name: "", ingredients: [], portions: 1, yieldGrams: 0 })}>{t("Nowy przepis")}</button>
        {!recipes.length && <small>{t("Połącz produkty z bazy i zapisz gotowe porcje na później.")}</small>}
        {recipes.map(recipe => {
            const portion = serving(recipe);
            return <div key={recipe.id} className="recipe">
                <div className="row"><h3>{recipe.name}</h3><Remove label={recipe.name} action={() => journal.remove("recipes", recipe.id)} busy={journal.busy} /></div>
                <small>{t("1 porcja ·")} {format(portion.grams)} g · {format(portion.calories)} kcal</small>
                <MacroGrid values={portion} />
                <details><summary>{t("Składniki (")}{recipe.ingredients.length})</summary>
                    {recipe.ingredients.map((item, index) => <p key={index}>{item.name} · {format(item.amount)} {item.unit}</p>)}
                </details>
                <div className="row">
                    <button className="link" onClick={() => edit(recipe)}>{t("Edytuj przepis")}</button>
                    <button className="primary" onClick={() => select(portion)}>{t("Dodaj porcję")}</button>
                </div>
            </div>;
        })}
    </div>;

    return <div className="recipes">
        <form onSubmit={save}>
            <label>{t("Nazwa przepisu")}<input required maxLength={100} value={active.name} placeholder={t("np. Owsianka z jogurtem")}
                onChange={event => setActive({ ...active, name: event.target.value })} /></label>
            {ingredients.map((item, index) => <div className="ingredient" key={index}>
                <label>{item.name} ({item.unit})
                    <input type="number" inputMode="decimal" min="0.01" max="10000" step="0.01" required value={item.amount || ""}
                        onChange={event => change(ingredients.map((row, i) => index === i ? { ...row, amount: +event.target.value } : row))} />
                </label>
                <Remove label={item.name} busy={journal.busy} action={() => change(ingredients.filter((_, i) => i !== index))} />
            </div>)}
            <div className="columns">
                <label>{t("Liczba porcji")}<input type="number" min="1" max="100" step="1" required value={active.portions || ""}
                    onChange={event => setActive({ ...active, portions: +event.target.value })} /></label>
                <label>{t("Waga całości (g)")}<input type="number" step="0.01" min={active.portions} max={Math.min(999999, active.portions * 10000)}
                    value={weight} placeholder={amount ? String(amount) : ""} required={!amount} onChange={event => setWeight(event.target.value)} /></label>
            </div>
            <small>{!ingredients.length ? t("Wybierz składnik z listy poniżej.") : amount ? t("Domyślnie sumujemy gramy. Po ugotowaniu możesz wpisać końcową wagę.") : t("Przy składnikach w ml zważ gotową potrawę i wpisz jej wagę w gramach.")}</small>
            {preview && <div className="calculated">
                <b>{t("1 porcja ·")} {format(preview.calories)} kcal</b>
                <MacroGrid values={preview} /><MacroGrid extra values={preview} />
                {macros.some(key => preview[key] == null) && <small>{t("Skrót b.d. oznacza brak danych dla co najmniej jednego składnika.")}</small>}
            </div>}
            <button className="primary" disabled={!active.name.trim() || !ingredients.length || journal.busy || yieldGrams < active.portions || yieldGrams > 10000 * active.portions}>{t("Zapisz przepis")}</button>
            <button type="button" className="link" onClick={() => edit()}>{t("Anuluj")}</button>
        </form>
        {ingredients.length < 50 && <>
            <h3>{t("Dodaj składnik")}</h3>
            <Catalog query={query} change={setQuery} select={add} />
            <Credits />
        </>}
    </div>;
}

export function Food({ journal, day }: { journal: Journal; day: string }) {
    return <Load journal={journal} request={async signal => {
        const [meals, water, favorites, recipes, recent] = await Promise.all([
            pages("meals", { from: shiftDay(day, -1), to: day }, signal),
            pages("water", { from: day, to: day }, signal),
            read<Meal[]>("meals/favorites", signal), read<Recipe[]>("recipes", signal), read<Meal[]>("meals/recent", signal)
        ]);
        const earlier = recent.filter(item => item.day < shiftDay(day, -1) || item.day > day);
        return { data: { meals: [...earlier, ...meals], water, favorites, recipes } };
    }}>{() => <FoodDiary journal={journal} day={day} />}</Load>;
}

function FoodDiary({ journal, day }: { journal: Journal; day: string }) {
    const modes = [
        { id: "catalog", name: t("Baza PL") },
        { id: "barcode", name: t("Kod") },
        { id: "ai", name: t("Skan AI") },
        { id: "manual", name: t("Własny") }
    ] as const;
    const [recipes, setRecipes] = useState(false);
    const [mode, setMode] = useState<Meal["source"]>("catalog");
    const [choice, setChoice] = useState<Selection>();
    const [query, setQuery] = useState("");
    const [saved, setSaved] = useState("");
    const request = useRef(0);
    const meals = useMemo(() => journal.data.meals.filter(meal => meal.day === day), [journal.data.meals, day]);
    const recent = useMemo(() => recentProducts(journal.data.meals), [journal.data.meals]);

    function reset(source: Meal["source"]) {
        request.current++;
        setRecipes(false);
        setMode(source);
        setChoice(undefined);
        setSaved("");
    }

    async function lookup(code: string) {
        const id = ++request.current;
        const products = await loadCatalog().catch(() => []);
        const local = products.find(product => product.barcode === code);
        const item = local ? { ...local, grams: 100 } : await api<Selection>("/engine/product/" + code);
        if (request.current === id) setChoice(item);
    }

    async function save(item: Omit<Meal, "day" | "id">) {
        if (await journal.add("meals", { ...item, day })) {
            reset("catalog");
            setQuery("");
            setSaved(t("Dodano do dziennika · ") + item.name);
        }
    }

    return <div className="grid food-layout">
        <section className="food-panel" id="meal-form" tabIndex={-1}>
            <div className="row">
                <h2>{t("Nowy posiłek")}</h2>
                <button className="link recipe-tab" aria-pressed={recipes} onClick={() => { reset("catalog"); setRecipes(!recipes); }}>{t("Moje przepisy")}</button>
            </div>
            <div className="columns methods">
                {modes.map(({ id, name }) => <button key={id} disabled={journal.busy} aria-pressed={!recipes && mode === id} onClick={() => reset(id)}>{name}</button>)}
            </div>
            {saved && <small role="status">{saved}</small>}
            {!recipes && !choice && mode === "catalog" && !query && recent.length > 0 && <details className="recent-products">
                <summary>{t("Ostatnio używane produkty")}</summary>
                {recent.map(meal => <button key={meal.barcode} className="result" onClick={() => {
                    reset(meal.source);
                    setChoice({ ...meal, barcode: meal.barcode ?? undefined });
                }}>
                    <span>{meal.name}</span><b>{format(meal.grams)} {meal.unit}</b>
                </button>)}
            </details>}
            {recipes ? choice ? <Editor recipe choice={choice} source="catalog" busy={journal.busy} back={() => setChoice(undefined)}
                save={item => save({ ...item, source: "manual" })} /> : <Recipes journal={journal} select={portion => {
                    setChoice(portion);
                    document.getElementById("meal-form")?.scrollIntoView({ block: "start" });
                }} /> :
                mode === "manual" || choice ?
                    <Editor key={mode} choice={choice} source={mode} busy={journal.busy} back={() => reset(mode)} save={save} /> :
                    mode === "catalog" ? <Catalog query={query} change={value => { setSaved(""); setQuery(value); }} select={item => setChoice({ ...item, grams: 100 })} /> :
                        mode === "barcode" ? <BarcodeScan lookup={lookup} /> : <PhotoScan guest={journal.guest} select={setChoice} />}
            {!recipes && (mode === "catalog" || mode === "barcode") && <Credits />}
        </section>
        <DailyMeals meals={meals} journal={journal} day={day} />
    </div>;
}
